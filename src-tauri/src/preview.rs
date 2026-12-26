//! Isolated child preview webviews and multi-width compare frames.
//!
//! Security boundary (`AGENTS.md` Rule #8):
//! - Child preview webviews (`preview`, `compare-*`) are NOT listed in any Tauri capability
//!   file, so Tauri's runtime ACL denies every editor IPC command from them.
//! - Pop-ups / new windows are denied.
//! - The injected bridge script only observes trusted (`event.isTrusted`) click, hover,
//!   height, and Escape intents, posting them to a per-session nonce-authenticated loopback
//!   receiver that validates the active dev-server origin before forwarding read-only selection
//!   metadata to the main editor webview.

use std::path::{Path, PathBuf};

use cauldron_core::{is_inside, read_file};
use cauldron_edit::{Location, snapshot_element};
use serde::Deserialize;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;
use uuid::Uuid;

use crate::state::{
    ActiveSelection, AppState, CompareFrameSpec, HistoryFlags, PreviewBounds, SelectionAttribute,
    read_responsive_selection_meta,
};

/// Label of the primary live-preview child webview.
pub const PREVIEW_LABEL: &str = "preview";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewIntentEnvelope {
    token: String,
    origin: String,
    is_compare: bool,
    kind: String,
    #[serde(default)]
    payload: serde_json::Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickPayload {
    file: String,
    line: usize,
    column: usize,
    name: String,
    path: String,
    url: String,
}

/// Starts the loopback-only HTTP intent receiver (`127.0.0.1:0`) used by isolated preview
/// webviews to report trusted user interactions without granting any Tauri IPC capabilities.
///
/// # Errors
/// Returns an I/O error if binding a loopback port fails.
pub async fn start_intent_receiver(
    app: AppHandle,
    state_slot: std::sync::Arc<tokio::sync::OnceCell<AppState>>,
) -> std::io::Result<(u16, String)> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let token = Uuid::new_v4().to_string();
    let expected_token = token.clone();

    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                continue;
            };
            let app_handle = app.clone();
            let slot = std::sync::Arc::clone(&state_slot);
            let tok = expected_token.clone();

            tokio::spawn(async move {
                let mut buf = vec![0u8; 32 * 1024];
                let Ok(n) = socket.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let raw = String::from_utf8_lossy(&buf[..n]);
                let first_line = raw.lines().next().unwrap_or("");
                if first_line.starts_with("OPTIONS ") {
                    let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = socket.write_all(resp.as_bytes()).await;
                    return;
                }
                let body = raw.split("\r\n\r\n").nth(1).unwrap_or("");
                let status =
                    if let Ok(envelope) = serde_json::from_str::<PreviewIntentEnvelope>(body) {
                        if envelope.token == tok {
                            if let Some(state) = slot.get() {
                                handle_preview_intent(&app_handle, state, envelope).await;
                            }
                            "200 OK"
                        } else {
                            "403 Forbidden"
                        }
                    } else {
                        "400 Bad Request"
                    };
                let resp = format!(
                    "HTTP/1.1 {status}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });

    Ok((port, token))
}

async fn handle_preview_intent(app: &AppHandle, state: &AppState, envelope: PreviewIntentEnvelope) {
    let (active_origin, site_root, history_flags) = {
        let guard = state.inner.lock().await;
        let origin = guard
            .server
            .as_ref()
            .and_then(|s| Url::parse(&s.url).ok())
            .map(|u| u.origin().ascii_serialization());
        let root = guard.site.as_ref().map(|s| PathBuf::from(&s.root));
        let h = guard.history.state();
        (
            origin,
            root,
            HistoryFlags {
                can_undo: h.can_undo,
                can_redo: h.can_redo,
            },
        )
    };

    // Reject intents if preview navigated away from our active loopback Astro server.
    if active_origin.as_deref() != Some(envelope.origin.as_str()) {
        return;
    }

    match envelope.kind.as_str() {
        "exit-preview" => {
            let _ = app.emit_to("main", "cauldron:exit-preview", serde_json::Value::Null);
        }
        "height" if !envelope.is_compare => {
            if let Some(height) = envelope.payload.as_f64() {
                let _ = app.emit_to("main", "cauldron:preview-height", height);
            }
        }
        "pick" => {
            if envelope.payload.is_null() {
                state.inner.lock().await.selection = None;
                let _ = app.emit_to("main", "cauldron:selection", serde_json::Value::Null);
                return;
            }
            let Ok(pick) = serde_json::from_value::<PickPayload>(envelope.payload) else {
                return;
            };
            let Some(root) = site_root else {
                return;
            };
            let file_path = Path::new(&pick.file);
            if !is_inside(&root, file_path) {
                return;
            }
            let Ok(file_snap) = read_file(file_path) else {
                return;
            };
            let loc = Location {
                file: pick.file.clone(),
                line: pick.line,
                column: pick.column,
                name: pick.name.clone(),
            };
            let Some(snap) = snapshot_element(&file_snap.text, &loc) else {
                return;
            };

            let attributes: Vec<SelectionAttribute> = snap
                .attributes
                .into_iter()
                .map(|a| SelectionAttribute {
                    name: a.name,
                    value: a.value,
                })
                .collect();
            let (responsive_id, responsive_styles) =
                read_responsive_selection_meta(&root, &attributes);
            let selection = ActiveSelection {
                id: Uuid::new_v4().to_string(),
                base_hash: file_snap.hash,
                file: pick.file,
                line: pick.line,
                column: pick.column,
                name: pick.name,
                text: snap.text,
                text_editable: snap.text_editable,
                text_edit_reason: snap.text_edit_reason,
                attributes,
                style: snap.style,
                responsive_id,
                responsive_styles: Some(responsive_styles),
                page_url: pick.url,
                dom_path: pick.path,
                history: history_flags,
            };

            state.inner.lock().await.selection = Some(selection.clone());
            let _ = app.emit_to("main", "cauldron:selection", selection);
        }
        _ => {}
    }
}

/// Builds the isolated preview bridge script injected into child preview webviews.
/// Never exposes editor/filesystem powers; only forwards trusted clicks, height, and Escape.
#[allow(clippy::too_many_lines)]
pub fn build_preview_init_script(
    port: u16,
    token: &str,
    is_compare: bool,
    initial_pick_mode: bool,
) -> String {
    let compare_flag = if is_compare { "true" } else { "false" };
    let pick_flag = if initial_pick_mode { "true" } else { "false" };
    format!(
        r#"(function() {{
  if (window.__cauldronPreviewBridgeInstalled) return;
  window.__cauldronPreviewBridgeInstalled = true;
  const ENDPOINT = "http://127.0.0.1:{port}/intent";
  const TOKEN = "{token}";
  const IS_COMPARE = {compare_flag};
  let storedPick = null;
  try {{ storedPick = sessionStorage.getItem("__cauldronPickMode"); }} catch (_err) {{}}
  window.__cauldronPickMode = storedPick === null ? {pick_flag} : storedPick === "true";

  const ANNOTATIONS = ["data-astro-source-file", "data-astro-source-loc"];
  const preserve = (el) => {{
    for (const attr of ANNOTATIONS) {{
      const val = el.getAttribute(attr);
      if (val) el.setAttribute(attr.replace("astro", "cauldron"), val);
    }}
  }};

  const observer = new MutationObserver((records) => {{
    for (const r of records) {{
      if (r.type === "attributes" && r.target instanceof Element) {{
        const val = r.target.getAttribute(r.attributeName) || r.oldValue;
        if (val) r.target.setAttribute(r.attributeName.replace("astro", "cauldron"), val);
      }} else {{
        for (const node of r.addedNodes) {{
          if (!(node instanceof Element)) continue;
          preserve(node);
          node.querySelectorAll("[data-astro-source-file]").forEach(preserve);
        }}
      }}
    }}
  }});
  observer.observe(document, {{
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ANNOTATIONS,
    attributeOldValue: true,
  }});

  function sendIntent(kind, payload) {{
    try {{
      fetch(ENDPOINT, {{
        method: "POST",
        mode: "cors",
        headers: {{ "Content-Type": "application/json" }},
        body: JSON.stringify({{
          token: TOKEN,
          origin: window.location.origin,
          isCompare: IS_COMPARE,
          kind,
          payload,
        }}),
      }}).catch(() => {{}});
    }} catch (_err) {{}}
  }}

  function sourceOf(el) {{
    const file = el.getAttribute("data-cauldron-source-file") || el.getAttribute("data-astro-source-file");
    const loc = el.getAttribute("data-cauldron-source-loc") || el.getAttribute("data-astro-source-loc") || "";
    const parts = loc.split(":").map(Number);
    if (!file || !parts[0] || !parts[1]) return null;
    return {{ file, line: parts[0], column: parts[1], name: el.tagName.toLowerCase() }};
  }}

  function cssPath(el) {{
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 8) {{
      const parent = cur.parentElement;
      if (!parent) {{ parts.unshift(cur.tagName.toLowerCase()); break; }}
      const idx = Array.from(parent.children).indexOf(cur) + 1;
      parts.unshift(cur.tagName.toLowerCase() + ":nth-child(" + idx + ")");
      cur = parent;
    }}
    return parts.join(" > ");
  }}

  let hovered = null;
  let selected = null;
  function ensureStyle() {{
    if (document.querySelector('style[data-cauldron-ui="1"]')) return;
    const style = document.createElement("style");
    style.setAttribute("data-cauldron-ui", "1");
    style.textContent = '[data-cauldron-hover="1"]{{outline:1.5px dashed rgba(91,60,196,.78)!important;outline-offset:2px!important;}}[data-cauldron-selected="1"]{{outline:2px solid #5b3cc4!important;outline-offset:2px!important;}}';
    (document.head || document.documentElement).appendChild(style);
  }}

  document.addEventListener("mousemove", (event) => {{
    if (!event.isTrusted || !window.__cauldronPickMode) return;
    ensureStyle();
    const target = event.target instanceof Element ? event.target.closest("[data-cauldron-source-file],[data-astro-source-file]") : null;
    if (hovered === target) return;
    if (hovered) hovered.removeAttribute("data-cauldron-hover");
    hovered = target;
    if (hovered) hovered.setAttribute("data-cauldron-hover", "1");
  }}, true);

  document.addEventListener("click", (event) => {{
    if (!event.isTrusted || !window.__cauldronPickMode) return;
    const target = event.target instanceof Element ? event.target.closest("[data-cauldron-source-file],[data-astro-source-file]") : null;
    if (!target) return;
    const src = sourceOf(target);
    if (!src) return;
    event.preventDefault();
    event.stopPropagation();
    ensureStyle();
    if (selected) selected.removeAttribute("data-cauldron-selected");
    selected = target;
    selected.setAttribute("data-cauldron-selected", "1");
    sendIntent("pick", {{
      file: src.file,
      line: src.line,
      column: src.column,
      name: src.name,
      path: cssPath(target),
      url: window.location.href,
    }});
  }}, true);

  document.addEventListener("keydown", (event) => {{
    if (!event.isTrusted) return;
    if (event.key === "Escape") sendIntent("exit-preview", null);
  }}, true);

  if (!IS_COMPARE && typeof ResizeObserver !== "undefined") {{
    window.addEventListener("DOMContentLoaded", () => {{
      const ro = new ResizeObserver(() => {{
        const h = document.documentElement ? document.documentElement.scrollHeight : 0;
        if (h > 0) sendIntent("height", h);
      }});
      if (document.documentElement) ro.observe(document.documentElement);
    }});
  }}
}})();"#
    )
}

fn titlebar_inset_y(app: &AppHandle, viewport_height: Option<f64>) -> f64 {
    let Some(vh) = viewport_height.filter(|h| *h > 0.0) else {
        return 0.0;
    };
    let Some(window) = app.get_window("main") else {
        return 0.0;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let Ok(inner) = window.inner_size() else {
        return 0.0;
    };
    let content_h = inner.to_logical::<f64>(scale).height;
    (content_h - vh).clamp(0.0, 120.0)
}

/// Ensures the primary isolated child preview webview exists inside the main window,
/// loading `url` at `bounds` with zero Tauri capabilities.
///
/// # Errors
/// Returns an error string if the main window is missing, URL is invalid, or webview creation fails.
pub fn show_or_navigate_preview(
    app: &AppHandle,
    state: &AppState,
    url_str: &str,
    bounds: PreviewBounds,
) -> Result<(), String> {
    let parsed = Url::parse(url_str).map_err(|err| format!("Invalid preview URL: {err}"))?;
    if let Some(webview) = app.get_webview(PREVIEW_LABEL) {
        let _ = webview.navigate(parsed);
        apply_webview_bounds(app, &webview, bounds);
        return Ok(());
    }

    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window is not available.".to_string())?;
    let initial_pick = state
        .pick_mode_flag
        .load(std::sync::atomic::Ordering::Relaxed);
    let init_script = build_preview_init_script(
        state.preview_intent_port,
        &state.preview_intent_token,
        false,
        initial_pick,
    );

    let app_for_load = app.clone();
    let pick_flag = std::sync::Arc::clone(&state.pick_mode_flag);
    let y = bounds.y.max(0.0) + titlebar_inset_y(app, bounds.viewport_height);
    let width = bounds.width.max(1.0);
    let height = bounds.height.max(1.0);
    let builder = WebviewBuilder::new(PREVIEW_LABEL, WebviewUrl::External(parsed))
        .initialization_script(&init_script)
        .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
        .on_page_load(move |webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                let pick = pick_flag.load(std::sync::atomic::Ordering::Relaxed);
                let flag = if pick { "true" } else { "false" };
                let clear_hover = if pick {
                    ""
                } else {
                    "document.querySelectorAll('[data-cauldron-hover]').forEach((el) => el.removeAttribute('data-cauldron-hover'));"
                };
                let _ = webview.eval(format!(
                    "window.__cauldronPickMode = {flag}; try {{ sessionStorage.setItem('__cauldronPickMode', '{flag}'); }} catch (_err) {{}} {clear_hover}"
                ));
                if payload.url().host_str() == Some("127.0.0.1") {
                    let _ = app_for_load.emit_to(
                        "main",
                        "cauldron:preview",
                        serde_json::json!({ "running": true, "url": payload.url().as_str() }),
                    );
                }
            }
        });

    let child = window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x.max(0.0), y),
            LogicalSize::new(width, height),
        )
        .map_err(|err| format!("Could not attach preview webview: {err}"))?;

    if bounds.width < 1.0 || bounds.height < 1.0 {
        let _ = child.hide();
    }
    Ok(())
}

/// Repositions or hides the primary preview child webview.
pub fn apply_webview_bounds(app: &AppHandle, webview: &tauri::Webview, bounds: PreviewBounds) {
    if bounds.width < 1.0 || bounds.height < 1.0 {
        let _ = webview.hide();
        return;
    }
    let y = bounds.y.max(0.0) + titlebar_inset_y(app, bounds.viewport_height);
    let _ = webview.set_bounds(tauri::Rect {
        position: LogicalPosition::new(bounds.x.max(0.0), y).into(),
        size: LogicalSize::new(bounds.width, bounds.height).into(),
    });
    let _ = webview.show();
}

/// Updates multi-width compare child webviews (`compare-phone`, `compare-tablet`, `compare-desktop`).
/// Preserves existing views on resize/hide and destroys views removed from `frames`.
///
/// # Errors
/// Returns an error string if creating a new child webview fails.
pub fn sync_compare_frames(
    app: &AppHandle,
    state: &AppState,
    preview_url: Option<&str>,
    frames: &[CompareFrameSpec],
    existing_labels: &mut Vec<String>,
) -> Result<(), String> {
    let wanted_labels: Vec<String> = frames.iter().map(|f| format!("compare-{}", f.id)).collect();

    for old in existing_labels.iter() {
        if !wanted_labels.contains(old) {
            if let Ok(mut zooms) = state.compare_zooms.lock() {
                zooms.remove(old);
            }
            if let Some(view) = app.get_webview(old) {
                let _ = view.close();
            }
        }
    }
    existing_labels.retain(|l| wanted_labels.contains(l));

    let Some(url_str) = preview_url else {
        return Ok(());
    };
    let parsed = Url::parse(url_str).map_err(|err| format!("Invalid compare URL: {err}"))?;
    let Some(window) = app.get_window("main") else {
        return Ok(());
    };

    for frame in frames {
        let label = format!("compare-{}", frame.id);
        let zoom = frame.zoom.clamp(0.25, 1.0);
        if let Ok(mut zooms) = state.compare_zooms.lock() {
            zooms.insert(label.clone(), zoom);
        }
        let bounds = PreviewBounds {
            x: frame.x,
            y: frame.y,
            width: if frame.hidden { 0.0 } else { frame.width },
            height: if frame.hidden { 0.0 } else { frame.height },
            viewport_height: frame.viewport_height,
        };

        if let Some(view) = app.get_webview(&label) {
            let _ = view.set_zoom(zoom);
            apply_webview_bounds(app, &view, bounds);
        } else {
            let y = frame.y.max(0.0) + titlebar_inset_y(app, frame.viewport_height);
            let initial_pick = state
                .pick_mode_flag
                .load(std::sync::atomic::Ordering::Relaxed);
            let init_script = build_preview_init_script(
                state.preview_intent_port,
                &state.preview_intent_token,
                true,
                initial_pick,
            );
            let pick_flag = std::sync::Arc::clone(&state.pick_mode_flag);
            let zooms_for_load = std::sync::Arc::clone(&state.compare_zooms);
            let label_for_load = label.clone();
            let builder = WebviewBuilder::new(&label, WebviewUrl::External(parsed.clone()))
                .initialization_script(&init_script)
                .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
                .on_page_load(move |webview, payload| {
                    if payload.event() == tauri::webview::PageLoadEvent::Finished {
                        let pick = pick_flag.load(std::sync::atomic::Ordering::Relaxed);
                        let flag = if pick { "true" } else { "false" };
                        let clear_hover = if pick {
                            ""
                        } else {
                            "document.querySelectorAll('[data-cauldron-hover]').forEach((el) => el.removeAttribute('data-cauldron-hover'));"
                        };
                        let _ = webview.eval(format!(
                            "window.__cauldronPickMode = {flag}; try {{ sessionStorage.setItem('__cauldronPickMode', '{flag}'); }} catch (_err) {{}} {clear_hover}"
                        ));
                        let latest_zoom = zooms_for_load
                            .lock()
                            .ok()
                            .and_then(|map| map.get(&label_for_load).copied())
                            .unwrap_or(zoom);
                        let _ = webview.set_zoom(latest_zoom);
                    }
                });

            let child = window
                .add_child(
                    builder,
                    LogicalPosition::new(frame.x.max(0.0), y),
                    LogicalSize::new(frame.width.max(1.0), frame.height.max(1.0)),
                )
                .map_err(|err| format!("Could not attach compare webview {label}: {err}"))?;
            let _ = child.set_zoom(zoom);
            if frame.hidden || frame.width < 1.0 || frame.height < 1.0 {
                let _ = child.hide();
            }
            existing_labels.push(label);
        }
    }

    Ok(())
}

/// Closes the primary preview and all compare child webviews cleanly.
pub fn close_all_previews(app: &AppHandle, compare_labels: &mut Vec<String>) {
    if let Some(view) = app.get_webview(PREVIEW_LABEL) {
        let _ = view.close();
    }
    for label in compare_labels.drain(..) {
        if let Some(view) = app.get_webview(&label) {
            let _ = view.close();
        }
    }
}
