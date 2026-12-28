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

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use cauldron_core::{HighlightedPart, is_inside, read_file};
use cauldron_edit::{Location, snapshot_element};
use cauldron_mcp::PageElement;
use serde::Deserialize;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewBuilder, WebviewUrl,
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use url::Url;
use uuid::Uuid;

use crate::state::{
    ActiveSelection, AppState, CompareFrameSpec, HistoryFlags, PreviewBounds, SelectionAttribute,
    read_responsive_selection_meta,
};

/// Label of the primary live-preview child webview.
pub const PREVIEW_LABEL: &str = "preview";

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const MAX_SNAPSHOT_ELEMENTS: usize = 10_000;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);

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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DomSnapshotPayload {
    request_id: String,
    #[serde(default)]
    elements: Vec<PageElement>,
}

fn parse_content_length(headers: &str) -> Option<usize> {
    for line in headers.lines().skip(1) {
        if let Some((name, value)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("content-length")
        {
            return value.trim().parse::<usize>().ok();
        }
    }
    None
}

async fn read_http_request(socket: &mut TcpStream) -> Result<(String, Vec<u8>), &'static str> {
    tokio::time::timeout(REQUEST_TIMEOUT, async {
        let mut buf = Vec::with_capacity(4096);
        let mut chunk = [0_u8; 8192];
        let header_end = loop {
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos;
            }
            if buf.len() > MAX_HEADER_BYTES {
                return Err("431 Request Header Fields Too Large");
            }
            let read = socket
                .read(&mut chunk)
                .await
                .map_err(|_| "400 Bad Request")?;
            if read == 0 {
                return Err("400 Bad Request");
            }
            buf.extend_from_slice(&chunk[..read]);
            if buf.len() > MAX_HEADER_BYTES && !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                return Err("431 Request Header Fields Too Large");
            }
        };

        let headers = String::from_utf8_lossy(&buf[..header_end]).into_owned();
        let request_line = headers.lines().next().unwrap_or("").to_string();
        if request_line.starts_with("OPTIONS ") {
            return Ok((request_line, Vec::new()));
        }

        let content_length = parse_content_length(&headers).unwrap_or(0);
        if content_length > MAX_BODY_BYTES {
            return Err("413 Payload Too Large");
        }

        let body_start = header_end + 4;
        let mut body = buf.split_off(body_start);
        while body.len() < content_length {
            let remaining = content_length - body.len();
            let to_read = remaining.min(chunk.len());
            let read = socket
                .read(&mut chunk[..to_read])
                .await
                .map_err(|_| "400 Bad Request")?;
            if read == 0 {
                return Err("400 Bad Request");
            }
            body.extend_from_slice(&chunk[..read]);
        }
        body.truncate(content_length);
        Ok((request_line, body))
    })
    .await
    .map_err(|_| "408 Request Timeout")?
}

/// Starts the loopback-only HTTP intent receiver (`127.0.0.1:0`) used by isolated preview
/// webviews to report trusted user interactions without granting any Tauri IPC capabilities.
///
/// # Errors
/// Returns an I/O error if binding a loopback port fails.
pub async fn start_intent_receiver(
    app: AppHandle,
    state_slot: Arc<tokio::sync::OnceCell<AppState>>,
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
            let slot = Arc::clone(&state_slot);
            let tok = expected_token.clone();

            tokio::spawn(async move {
                let (request_line, body) = match read_http_request(&mut socket).await {
                    Ok(req) => req,
                    Err(status) => {
                        let resp = format!(
                            "HTTP/1.1 {status}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                        return;
                    }
                };
                if request_line.starts_with("OPTIONS ") {
                    let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = socket.write_all(resp.as_bytes()).await;
                    return;
                }
                let status =
                    if let Ok(envelope) = serde_json::from_slice::<PreviewIntentEnvelope>(&body) {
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
        "dom-snapshot" if !envelope.is_compare => {
            let Ok(mut snap) = serde_json::from_value::<DomSnapshotPayload>(envelope.payload)
            else {
                return;
            };
            snap.elements.truncate(MAX_SNAPSHOT_ELEMENTS);
            if let Some(tx) = state
                .dom_snapshot_waiters
                .lock()
                .await
                .remove(&snap.request_id)
            {
                let _ = tx.send(snap.elements);
            }
        }
        "pick" => {
            handle_pick_intent(app, state, site_root, history_flags, envelope.payload).await;
        }
        _ => {}
    }
}

async fn handle_pick_intent(
    app: &AppHandle,
    state: &AppState,
    site_root: Option<PathBuf>,
    history_flags: HistoryFlags,
    payload: serde_json::Value,
) {
    if payload.is_null() {
        state.inner.lock().await.selection = None;
        let _ = app.emit_to("main", "cauldron:selection", serde_json::Value::Null);
        return;
    }
    let Ok(pick) = serde_json::from_value::<PickPayload>(payload) else {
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
    let (responsive_id, responsive_styles) = read_responsive_selection_meta(&root, &attributes);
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

/// Builds the script that snapshots annotated DOM elements in the preview webview
/// and POSTs them to the nonce-authenticated loopback `/intent` receiver.
pub fn build_dom_snapshot_script(port: u16, token: &str, request_id: &str) -> String {
    let token_json = serde_json::to_string(token).unwrap_or_else(|_| "\"\"".to_string());
    let req_json = serde_json::to_string(request_id).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(function() {{
  try {{
    const elements = [...document.querySelectorAll("[data-cauldron-source-loc], [data-astro-source-loc]")]
      .map((el) => {{
        const attributes = [...el.attributes]
          .filter((attr) => !/^data-(cauldron|astro)-source-(file|loc)$/.test(attr.name) && !/^data-cauldron-(hover|selected|highlight)$/.test(attr.name))
          .map((attr) => attr.name + "=" + attr.value)
          .sort();
        return {{
          file: el.getAttribute("data-cauldron-source-file") || el.getAttribute("data-astro-source-file") || "",
          loc: el.getAttribute("data-cauldron-source-loc") || el.getAttribute("data-astro-source-loc") || "",
          tag: el.tagName.toLowerCase(),
          text: [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent || "").join("").trim().slice(0, 160),
          attributes: attributes.join("|"),
          class: el.getAttribute("class") || "",
          style: el.getAttribute("style") || "",
        }};
      }})
      .filter((item) => item.file !== "" && item.loc !== "");
    fetch("http://127.0.0.1:{port}/intent", {{
      method: "POST",
      mode: "cors",
      headers: {{ "Content-Type": "application/json" }},
      body: JSON.stringify({{
        token: {token_json},
        origin: window.location.origin,
        isCompare: false,
        kind: "dom-snapshot",
        payload: {{
          requestId: {req_json},
          elements,
        }},
      }}),
    }}).catch(() => {{}});
  }} catch (_err) {{}}
}})();"#
    )
}

/// Captures annotated DOM elements from the primary preview webview.
///
/// Must NOT be called while holding `state.inner`, because `handle_preview_intent`
/// locks `state.inner` before completing the snapshot waiter.
///
/// # Errors
/// Returns an error string if the preview webview is absent, script evaluation fails,
/// or the snapshot times out.
pub async fn collect_preview_locs(
    app: &AppHandle,
    state: &AppState,
) -> Result<Vec<PageElement>, String> {
    let webview = app
        .get_webview(PREVIEW_LABEL)
        .ok_or_else(|| "Preview webview is not open.".to_string())?;
    let request_id = Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    state
        .dom_snapshot_waiters
        .lock()
        .await
        .insert(request_id.clone(), tx);

    let script = build_dom_snapshot_script(
        state.preview_intent_port,
        &state.preview_intent_token,
        &request_id,
    );
    if let Err(err) = webview.eval(script) {
        state.dom_snapshot_waiters.lock().await.remove(&request_id);
        return Err(format!("Could not snapshot preview DOM: {err}"));
    }

    match tokio::time::timeout(Duration::from_secs(3), rx).await {
        Ok(Ok(elements)) => Ok(elements),
        Ok(Err(_)) => {
            state.dom_snapshot_waiters.lock().await.remove(&request_id);
            Err("Preview DOM snapshot waiter was cancelled.".to_string())
        }
        Err(_) => {
            state.dom_snapshot_waiters.lock().await.remove(&request_id);
            Err("Timed out waiting for preview DOM snapshot.".to_string())
        }
    }
}

/// Reloads the primary preview and compare webviews, waiting for the primary load to finish.
pub async fn reload_preview_and_wait(app: &AppHandle, state: &AppState, compare_labels: &[String]) {
    let mut rx = state.preview_load_tx.subscribe();
    let _ = rx.borrow_and_update();

    let mut reloaded_primary = false;
    if let Some(view) = app.get_webview(PREVIEW_LABEL) {
        reloaded_primary = view.eval("window.location.reload()").is_ok();
    }
    for label in compare_labels {
        if let Some(view) = app.get_webview(label) {
            let _ = view.eval("window.location.reload()");
        }
    }

    if reloaded_primary {
        let _ = tokio::time::timeout(Duration::from_secs(8), rx.changed()).await;
    }
}

fn css_attr_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\a "),
            '\r' => out.push_str("\\d "),
            '\0' => out.push_str("\\fffd "),
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

/// Builds the JS snippet that applies or clears `<style id="cauldron-highlight">`
/// outlines for changed elements in the live preview webview.
pub fn build_highlight_script(parts: &[HighlightedPart], on: bool) -> String {
    let css = if on {
        let mut seen = HashSet::new();
        let mut selectors = Vec::new();
        for part in parts {
            if part.removed || part.loc.is_empty() {
                continue;
            }
            let loc = css_attr_quote(&part.loc);
            let pair = if part.file.is_empty() {
                [
                    format!("[data-cauldron-source-loc={loc}]"),
                    format!("[data-astro-source-loc={loc}]"),
                ]
            } else {
                let file = css_attr_quote(&part.file);
                [
                    format!("[data-cauldron-source-file={file}][data-cauldron-source-loc={loc}]"),
                    format!("[data-astro-source-file={file}][data-astro-source-loc={loc}]"),
                ]
            };
            for sel in pair {
                if seen.insert(sel.clone()) {
                    selectors.push(sel);
                }
            }
        }
        if selectors.is_empty() {
            String::new()
        } else {
            format!(
                "{}{{outline:2px solid #a58cf0 !important;outline-offset:2px !important}}",
                selectors.join(",")
            )
        }
    } else {
        String::new()
    };

    let css_json = serde_json::to_string(&css).unwrap_or_else(|_| "\"\"".to_string());
    let clear_attrs = if on {
        ""
    } else {
        "document.querySelectorAll('[data-cauldron-highlight]').forEach((el) => el.removeAttribute('data-cauldron-highlight'));"
    };
    format!(
        r#"(function() {{
  let style = document.getElementById("cauldron-highlight");
  if (!style) {{
    style = document.createElement("style");
    style.id = "cauldron-highlight";
    (document.head || document.documentElement).appendChild(style);
  }}
  style.textContent = {css_json};
  {clear_attrs}
  return true;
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
    let state_for_load = state.clone();
    let pick_flag = Arc::clone(&state.pick_mode_flag);
    let load_tx = Arc::clone(&state.preview_load_tx);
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
                load_tx.send_modify(|seq| *seq = seq.wrapping_add(1));
                if payload.url().host_str() == Some("127.0.0.1") {
                    let loaded_url = payload.url().clone();
                    let state_sync = state_for_load.clone();
                    tauri::async_runtime::spawn(async move {
                        let mut guard = state_sync.inner.lock().await;
                        if guard
                            .server
                            .as_ref()
                            .is_some_and(|srv| loaded_url.port() == Some(srv.port))
                        {
                            guard.preview_url = Some(loaded_url.as_str().to_string());
                        }
                    });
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
        if frames.is_empty() {
            return Ok(());
        }
        return Err("Main window is not available.".to_string());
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
            let pick_flag = Arc::clone(&state.pick_mode_flag);
            let zooms_for_load = Arc::clone(&state.compare_zooms);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_content_length_case_insensitively() {
        let headers = "POST /intent HTTP/1.1\r\nHost: 127.0.0.1\r\ncontent-length: 42\r\n";
        assert_eq!(parse_content_length(headers), Some(42));
        let missing = "POST /intent HTTP/1.1\r\nHost: 127.0.0.1\r\n";
        assert_eq!(parse_content_length(missing), None);
    }

    #[test]
    fn builds_dom_snapshot_script_with_escaped_tokens() {
        let script = build_dom_snapshot_script(4321, "tok\"en", "req-1");
        assert!(script.contains("http://127.0.0.1:4321/intent"));
        assert!(script.contains("\"tok\\\"en\""));
        assert!(script.contains("\"req-1\""));
        assert!(script.contains("kind: \"dom-snapshot\""));
        assert!(script.contains("data-cauldron-(hover|selected|highlight)"));
    }

    #[test]
    fn builds_highlight_script_escaping_deduplicating_and_clearing() {
        let parts = vec![
            HighlightedPart {
                file: "src/pages/a\"b\\c\n.astro".to_string(),
                loc: "10:2".to_string(),
                text: "Hello".to_string(),
                label: "Changed".to_string(),
                removed: false,
            },
            HighlightedPart {
                file: "src/pages/a\"b\\c\n.astro".to_string(),
                loc: "10:2".to_string(),
                text: "Hello".to_string(),
                label: "Duplicate".to_string(),
                removed: false,
            },
            HighlightedPart {
                file: "src/pages/gone.astro".to_string(),
                loc: "5:1".to_string(),
                text: String::new(),
                label: "Removed".to_string(),
                removed: true,
            },
            HighlightedPart {
                file: String::new(),
                loc: "9:3".to_string(),
                text: "Inline".to_string(),
                label: "No file".to_string(),
                removed: false,
            },
        ];

        let on_script = build_highlight_script(&parts, true);
        assert!(on_script.contains("outline:2px solid #a58cf0 !important"));
        assert!(on_script.contains(r#"a\\\"b\\\\c\\a .astro"#));
        assert!(!on_script.contains("gone.astro"));
        assert!(on_script.contains("[data-cauldron-source-loc=\\\"9:3\\\"]"));
        // Deduplicated: 10:2 appears twice total (cauldron + astro), not four times.
        assert_eq!(on_script.matches("10:2").count(), 2);

        let off_script = build_highlight_script(&parts, false);
        assert!(off_script.contains("style.textContent = \"\""));
        assert!(off_script.contains("removeAttribute('data-cauldron-highlight')"));
    }
}
