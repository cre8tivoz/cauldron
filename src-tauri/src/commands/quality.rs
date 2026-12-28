//! Serialized quality audit, Git publishing, static export, and cloud deploy commands.

use std::path::PathBuf;

use cauldron_core::read_direction;
use cauldron_quality::{
    PublishOptions, deploy_cloudflare_pages, deploy_github_pages, deploy_vercel,
    export_static_site, publish_git, repo_state, resolve_astro_out_dir, run_static_quality_audit,
    serve_dist,
};
use serde_json::{Value, json};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::state::AppState;

/// Runs a serialized site quality check (`astro build` + SEO + taste/side-stripe rules).
#[tauri::command]
pub async fn cauldron_quality_run(
    state: State<'_, AppState>,
    payload: Option<Value>,
) -> Result<Value, String> {
    let _gate = state.quality_gate.lock().await;
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({
            "built": false,
            "builtAt": "",
            "buildLog": "No site is currently open.",
            "findings": [],
            "measured": [],
        }));
    };

    let pages = payload
        .as_ref()
        .and_then(|p| p.get("pages"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect::<Vec<_>>()
        });
    let direction = read_direction(&site_root).direction;
    let report = run_static_quality_audit(&site_root, direction.as_ref(), pages.as_deref()).await;
    Ok(json!(report))
}

/// Returns the Git repository state for the currently open site.
#[tauri::command]
pub async fn cauldron_repo_state(state: State<'_, AppState>) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({
            "isRepo": false,
            "branch": "",
            "changes": [],
            "hasRemote": false,
            "remote": Value::Null,
            "lastCommit": "",
            "unpushed": 0,
        }));
    };
    Ok(json!(repo_state(&site_root).await))
}

/// Commits and optionally pushes changes after enforcing all 5 pre-publish safety gates.
#[tauri::command]
pub async fn cauldron_publish(
    state: State<'_, AppState>,
    payload: PublishOptions,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    Ok(json!(
        publish_git(&site_root, &state.user_data_dir, &payload).await
    ))
}

/// Builds a static export into `dist/`, starts a loopback preview server, and opens it in the browser.
#[tauri::command]
pub async fn cauldron_export_static(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };

    let res = {
        let _gate = state.quality_gate.lock().await;
        export_static_site(&site_root).await
    };
    if !res.ok {
        return Ok(json!(res));
    }

    let mut open_problem: Option<String> = None;
    let preview_url = if let Some(ref dist_path) = res.dist_path {
        match serve_dist(dist_path).await {
            Ok(srv) => {
                let url = srv.url.clone();
                let old = {
                    let mut guard = state.inner.lock().await;
                    guard.dist_server.replace(srv)
                };
                if let Some(prev) = old {
                    prev.stop();
                }
                Some(url)
            }
            Err(err) => {
                let msg = format!("Static site built, but the local preview server failed: {err}");
                eprintln!("[export] {msg}");
                open_problem = Some(msg);
                None
            }
        }
    } else {
        None
    };

    let skip_open = std::env::var("CAULDRON_SMOKE").is_ok_and(|v| v == "1")
        || std::env::var("CAULDRON_BACKGROUND_TEST").is_ok_and(|v| v == "1");
    let mut opened = false;
    if let Some(ref url) = preview_url
        && !skip_open
    {
        match app.opener().open_url(url, None::<&str>) {
            Ok(()) => opened = true,
            Err(err) => {
                let msg = format!("Could not open local preview in your browser: {err}");
                eprintln!("[export] {msg}");
                open_problem = Some(msg);
            }
        }
    }

    Ok(json!({
        "ok": true,
        "distPath": res.dist_path.map(|p| p.to_string_lossy().to_string()),
        "previewUrl": preview_url,
        "opened": opened,
        "openProblem": open_problem,
        "log": res.log,
    }))
}

/// Opens the built `dist/` folder in the OS file manager.
#[tauri::command]
pub async fn cauldron_open_dist_folder(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let dist = resolve_astro_out_dir(&site_root).dist;
    if !dist.is_dir() {
        return Ok(json!({ "ok": false, "problem": "Build output folder does not exist yet." }));
    }
    let path_str = dist.to_string_lossy().to_string();
    Ok(match app.opener().open_path(&path_str, None::<&str>) {
        Ok(()) => json!({ "ok": true, "distPath": path_str }),
        Err(err) => json!({ "ok": false, "problem": err.to_string() }),
    })
}

/// Deploys the built `dist/` folder to Cloudflare Pages via `wrangler`.
#[tauri::command]
pub async fn cauldron_deploy_cloudflare(
    state: State<'_, AppState>,
    project_name: Option<String>,
    write_wrangler_config: Option<bool>,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let _gate = state.quality_gate.lock().await;
    Ok(json!(
        deploy_cloudflare_pages(
            &site_root,
            project_name.as_deref(),
            write_wrangler_config.unwrap_or(false)
        )
        .await
    ))
}

/// Deploys the built `dist/` folder to Vercel via the `vercel` CLI.
#[tauri::command]
pub async fn cauldron_deploy_vercel(
    state: State<'_, AppState>,
    project_name: Option<String>,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let _gate = state.quality_gate.lock().await;
    Ok(json!(
        deploy_vercel(&site_root, project_name.as_deref()).await
    ))
}

/// Deploys or prepares the built `dist/` folder for GitHub Pages via `gh`.
#[tauri::command]
pub async fn cauldron_deploy_github_pages(
    state: State<'_, AppState>,
    repo_name: Option<String>,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let _gate = state.quality_gate.lock().await;
    Ok(json!(
        deploy_github_pages(&site_root, repo_name.as_deref()).await
    ))
}
