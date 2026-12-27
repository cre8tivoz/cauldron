//! Preview dev-server lifecycle, isolated child webview positioning, and compare frames.

use std::path::PathBuf;

use cauldron_quality::start_dev_server;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

use crate::preview::{
    PREVIEW_LABEL, apply_webview_bounds, close_all_previews, show_or_navigate_preview,
    sync_compare_frames,
};
use crate::state::{AppState, CompareFrameSpec, PreviewBounds};

/// Starts `astro dev` for the currently open site and attaches the isolated child preview webview.
pub(crate) async fn start_preview_internal(app: &AppHandle, state: &AppState) -> Value {
    let (site_root, existing_url, bounds) = {
        let guard = state.inner.lock().await;
        (
            guard.site.as_ref().map(|s| PathBuf::from(&s.root)),
            guard.server.as_ref().map(|s| s.url.clone()),
            guard.preview_bounds,
        )
    };

    if let Some(url) = existing_url {
        if let Err(err) = show_or_navigate_preview(app, state, &url, bounds) {
            eprintln!("[preview] Could not re-attach preview webview: {err}");
        }
        return json!({ "url": url });
    }

    let Some(root) = site_root else {
        return json!({
            "problem": "No site is currently open.",
            "detail": "Open or create an Astro site first.",
        });
    };

    let registry = state.server_registry_path();
    let app_for_log = app.clone();
    let handle = match start_dev_server(&root, Some(&registry), move |line| {
        let lower = line.to_ascii_lowercase();
        if lower.contains("error") || lower.contains("warn") {
            let _ = app_for_log.emit_to("main", "cauldron:status", line.to_string());
        }
    })
    .await
    {
        Ok(h) => h,
        Err(err) => {
            eprintln!("[preview] Could not start Astro dev server: {err}");
            return json!({
                "problem": "Could not start Astro dev server.",
                "detail": err.to_string(),
            });
        }
    };

    let url = handle.url.clone();
    let fresh_bounds = {
        let mut guard = state.inner.lock().await;
        guard.server = Some(handle);
        guard.preview_url = Some(url.clone());
        guard.preview_bounds
    };

    if let Err(err) = show_or_navigate_preview(app, state, &url, fresh_bounds) {
        eprintln!(
            "[preview] Astro dev server started, but preview webview failed to attach: {err}"
        );
        return json!({
            "problem": "Astro dev server started, but the preview webview failed to attach.",
            "detail": err,
        });
    }

    let _ = app.emit_to(
        "main",
        "cauldron:preview",
        json!({ "running": true, "url": url }),
    );
    json!({ "url": url })
}

/// Starts `astro dev` for the currently open site and attaches the isolated child preview webview.
#[tauri::command]
pub async fn cauldron_start_preview(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    Ok(start_preview_internal(&app, &state).await)
}

/// Stops the active Astro dev server and closes all child preview webviews.
#[tauri::command]
pub async fn cauldron_stop_preview(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state.shutdown().await;
    {
        let mut guard = state.inner.lock().await;
        close_all_previews(&app, &mut guard.compare_labels);
    }
    let _ = app.emit_to(
        "main",
        "cauldron:preview",
        json!({ "running": false, "url": Value::Null }),
    );
    Ok(true)
}

/// Reloads the primary preview webview and all active multi-width compare webviews.
#[tauri::command]
pub async fn cauldron_preview_reload(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let labels = {
        let guard = state.inner.lock().await;
        guard.compare_labels.clone()
    };
    if let Some(view) = app.get_webview(PREVIEW_LABEL) {
        let _ = view.eval("window.location.reload()");
    }
    for label in labels {
        if let Some(view) = app.get_webview(&label) {
            let _ = view.eval("window.location.reload()");
        }
    }
    Ok(true)
}

/// Navigates the preview webview to a same-origin page path (e.g. `"/about"`).
#[tauri::command]
pub async fn cauldron_preview_open_page(
    app: AppHandle,
    state: State<'_, AppState>,
    page: String,
) -> Result<Value, String> {
    let (base_url, bounds, compare_labels) = {
        let guard = state.inner.lock().await;
        (
            guard.server.as_ref().map(|s| s.url.clone()),
            guard.preview_bounds,
            guard.compare_labels.clone(),
        )
    };
    let Some(base) = base_url else {
        return Ok(json!({ "ok": false, "problem": "Preview server is not running." }));
    };

    let clean_path = page.trim().trim_start_matches('/');
    if clean_path.starts_with("//") || clean_path.contains("://") {
        return Ok(json!({ "ok": false, "problem": "Refused off-origin preview navigation." }));
    }
    let target = format!("{}/{clean_path}", base.trim_end_matches('/'));
    let Ok(parsed) = Url::parse(&target) else {
        return Ok(json!({ "ok": false, "problem": "Invalid page route." }));
    };

    if let Err(err) = show_or_navigate_preview(&app, &state, parsed.as_str(), bounds) {
        return Ok(json!({ "ok": false, "problem": err }));
    }
    for label in compare_labels {
        if let Some(view) = app.get_webview(&label) {
            let _ = view.navigate(parsed.clone());
        }
    }
    {
        let mut guard = state.inner.lock().await;
        guard.preview_url = Some(parsed.to_string());
        guard.selection = None;
    }
    let _ = app.emit_to("main", "cauldron:selection", Value::Null);
    let _ = app.emit_to(
        "main",
        "cauldron:preview",
        json!({ "running": true, "url": parsed.as_str() }),
    );
    Ok(json!({ "ok": true, "url": parsed.as_str() }))
}

/// Updates the logical position and size of the primary child preview webview.
#[tauri::command]
pub async fn cauldron_preview_bounds(
    app: AppHandle,
    state: State<'_, AppState>,
    bounds: PreviewBounds,
) -> Result<bool, String> {
    state.inner.lock().await.preview_bounds = bounds;
    if let Some(view) = app.get_webview(PREVIEW_LABEL) {
        apply_webview_bounds(&app, &view, bounds);
    }
    Ok(true)
}

/// Toggles click-to-select pick mode inside the preview and compare webviews.
#[tauri::command]
pub async fn cauldron_pick_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    on: bool,
) -> Result<bool, String> {
    let labels = {
        let mut guard = state.inner.lock().await;
        guard.pick_mode = on;
        guard.compare_labels.clone()
    };
    state
        .pick_mode_flag
        .store(on, std::sync::atomic::Ordering::Relaxed);
    let flag = if on { "true" } else { "false" };
    let clear_hover = if on {
        ""
    } else {
        "document.querySelectorAll('[data-cauldron-hover]').forEach((el) => el.removeAttribute('data-cauldron-hover'));"
    };
    let script = format!(
        "window.__cauldronPickMode = {flag}; try {{ sessionStorage.setItem('__cauldronPickMode', '{flag}'); }} catch (_err) {{}} {clear_hover}"
    );
    if let Some(view) = app.get_webview(PREVIEW_LABEL) {
        let _ = view.eval(&script);
    }
    for label in labels {
        if let Some(view) = app.get_webview(&label) {
            let _ = view.eval(&script);
        }
    }
    Ok(true)
}

fn parse_compare_frames(frames: Value) -> Result<Vec<CompareFrameSpec>, String> {
    serde_json::from_value(frames).map_err(|err| format!("Invalid compare frames payload: {err}"))
}

/// Creates, updates, hides, or removes multi-width compare child webviews (`phone`, `tablet`, `desktop`).
#[tauri::command]
pub async fn cauldron_preview_compare(
    app: AppHandle,
    state: State<'_, AppState>,
    frames: Value,
) -> Result<bool, String> {
    let parsed = parse_compare_frames(frames).map_err(|err| {
        eprintln!("[preview] {err}");
        err
    })?;
    let mut guard = state.inner.lock().await;
    let url = guard.preview_url.clone();
    sync_compare_frames(
        &app,
        &state,
        url.as_deref(),
        &parsed,
        &mut guard.compare_labels,
    )
    .map_err(|err| {
        eprintln!("[preview] Failed to sync compare frames: {err}");
        err
    })?;
    Ok(true)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn parse_compare_frames_accepts_valid_array_and_rejects_invalid_payload() {
        let valid = json!([{
            "id": "phone",
            "x": 0.0,
            "y": 0.0,
            "width": 375.0,
            "height": 640.0,
            "zoom": 0.5,
            "hidden": false
        }]);
        let frames = parse_compare_frames(valid).unwrap();
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].id, "phone");

        let invalid = json!({ "not": "an array" });
        assert!(parse_compare_frames(invalid).is_err());
    }
}
