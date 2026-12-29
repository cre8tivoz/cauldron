//! Rusty Cauldron — Tauri v2 native desktop shell.
//!
//! Enforces strict process isolation (`AGENTS.md` Rule #8):
//! - Only the `"main"` editor webview is listed in `capabilities/main.json`.
//! - Child preview & compare webviews receive zero Tauri capabilities and communicate only
//!   trusted read-only intents over a nonce-authenticated loopback endpoint.
//! - `cauldron-preview://` serves isolated library piece previews directly from the embedded
//!   Rust catalogue without touching the filesystem.

pub mod commands;
pub mod menu;
pub mod preview;
pub mod state;

use std::path::PathBuf;
use std::sync::Arc;

use cauldron_catalogue::{
    DesignDirection, find_piece, load_directions, load_pieces, piece_preview,
};
use cauldron_core::read_direction;
use cauldron_quality::{TASTE_RULES, cleanup_orphaned_dev_servers};
use tauri::{Manager, RunEvent};
use url::Url;

use crate::preview::start_intent_receiver;
use crate::state::AppState;

const PREVIEW_PROTOCOL_CSP: &str = "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data:; script-src 'unsafe-inline'";

fn parse_preview_request(request: &tauri::http::Request<Vec<u8>>) -> (String, String) {
    let uri = request.uri().to_string();
    let parsed = Url::parse(&uri).ok();
    let piece_id = parsed
        .as_ref()
        .and_then(|u| u.path_segments().and_then(|mut s| s.next_back()))
        .unwrap_or("")
        .to_string();
    let palette_id = parsed
        .as_ref()
        .and_then(|u| {
            u.query_pairs()
                .find(|(k, _)| k == "palette")
                .map(|(_, v)| v.to_string())
        })
        .unwrap_or_else(|| "showcase".to_string());
    (piece_id, palette_id)
}

fn build_preview_response(
    piece_id: &str,
    palette_id: &str,
    site_direction: Option<&DesignDirection>,
) -> tauri::http::Response<Vec<u8>> {
    let html = find_piece(piece_id)
        .ok()
        .flatten()
        .and_then(|piece| {
            let dir = commands::catalogue::resolve_preview_direction(
                piece_id,
                palette_id,
                site_direction,
            )?;
            Some(piece_preview(&piece, &dir, true))
        })
        .unwrap_or_else(|| {
            "<!doctype html><html><body><p>Preview unavailable.</p></body></html>".to_string()
        });

    tauri::http::Response::builder()
        .status(200)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", PREVIEW_PROTOCOL_CSP)
        .body(html.into_bytes())
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

/// Launches the Tauri v2 Cauldron desktop application.
///
/// When `CAULDRON_SMOKE=1` is set, boots the app hidden, verifies all Rust engine crates
/// and main window creation, prints `CAULDRON_SMOKE_OK`, and exits cleanly with code 0.
///
/// # Panics
/// Panics if Tauri's generated desktop runtime fails to initialize.
#[allow(clippy::too_many_lines)]
pub fn run() {
    let smoke_mode = std::env::var("CAULDRON_SMOKE").as_deref() == Ok("1");
    let state_slot = Arc::new(tokio::sync::OnceCell::<AppState>::new());
    let slot_for_setup = Arc::clone(&state_slot);
    let slot_for_exit = Arc::clone(&state_slot);

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .on_menu_event(|app, event| {
            menu::handle_menu_event(app, event.id().as_ref());
        })
        .register_asynchronous_uri_scheme_protocol("cauldron-preview", |ctx, req, responder| {
            let (piece_id, palette_id) = parse_preview_request(&req);
            let app_handle = ctx.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                let site_dir = if palette_id == "site" {
                    let root = if let Some(state) = app_handle.try_state::<AppState>() {
                        let guard = state.inner.lock().await;
                        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
                    } else {
                        None
                    };
                    root.and_then(|r| read_direction(&r).direction)
                } else {
                    None
                };
                let resp = build_preview_response(&piece_id, &palette_id, site_dir.as_ref());
                responder.respond(resp);
            });
        })
        .setup(move |app| {
            let app_menu = menu::build_app_menu(app.handle())?;
            app.set_menu(app_menu)?;

            let user_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("cauldron"));
            let _ = std::fs::create_dir_all(&user_data_dir);

            let app_handle = app.handle().clone();
            let (port, token) = tauri::async_runtime::block_on(start_intent_receiver(
                app_handle.clone(),
                Arc::clone(&slot_for_setup),
            ))
            .map_err(|err| Box::new(err) as Box<dyn std::error::Error>)?;

            let app_state = AppState::new(user_data_dir, port, token);
            let _ = slot_for_setup.set(app_state.clone());
            app.manage(app_state.clone());

            if smoke_mode {
                let dir_count = load_directions().map_or(0, |d| d.len());
                let piece_count = load_pieces().map_or(0, |p| p.len());
                let has_main = app.get_webview_window("main").is_some();
                if dir_count == 10 && piece_count == 33 && TASTE_RULES.len() == 15 && has_main {
                    let handle = app.handle().clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
                        println!(
                            "CAULDRON_SMOKE_OK directions={dir_count} pieces={piece_count} taste_rules={}",
                            TASTE_RULES.len()
                        );
                        handle.exit(0);
                    });
                } else {
                    eprintln!(
                        "CAULDRON_SMOKE_FAIL directions={dir_count} pieces={piece_count} has_main={has_main}"
                    );
                    app.handle().exit(1);
                }
            } else {
                let registry = app_state.server_registry_path();
                tauri::async_runtime::spawn(async move {
                    let _ = cleanup_orphaned_dev_servers(&registry).await;
                });
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::site::cauldron_projects_home,
            commands::site::cauldron_open_site_dialog,
            commands::site::cauldron_choose_project_parent,
            commands::site::cauldron_open_site,
            commands::site::cauldron_site_state,
            commands::site::cauldron_starter_templates,
            commands::site::cauldron_create_project,
            commands::site::cauldron_remove_recent,
            commands::site::cauldron_detect_dependencies,
            commands::site::cauldron_prepare_dependencies,
            commands::site::cauldron_prepare_cancel,
            commands::site::cauldron_install_missing_packages,
            commands::site::cauldron_install_packages_cancel,
            commands::site::cauldron_new_page,
            commands::site::cauldron_test_preview_introspect,
            commands::preview::cauldron_start_preview,
            commands::preview::cauldron_stop_preview,
            commands::preview::cauldron_preview_reload,
            commands::preview::cauldron_preview_open_page,
            commands::preview::cauldron_preview_bounds,
            commands::preview::cauldron_pick_mode,
            commands::preview::cauldron_preview_compare,
            commands::edit::cauldron_refresh_selection,
            commands::edit::cauldron_selection_clear,
            commands::edit::cauldron_apply_text,
            commands::edit::cauldron_apply_attribute,
            commands::edit::cauldron_apply_style,
            commands::edit::cauldron_force_write,
            commands::edit::cauldron_undo,
            commands::edit::cauldron_redo,
            commands::edit::cauldron_text_undo,
            commands::edit::cauldron_text_redo,
            commands::edit::cauldron_save_drafts,
            commands::edit::cauldron_merge_drafts,
            commands::edit::cauldron_remove_drafts,
            commands::edit::cauldron_discard_drafts,
            commands::edit::cauldron_content_draft,
            commands::edit::cauldron_restore_draft,
            commands::edit::cauldron_restore_all_drafts,
            commands::edit::cauldron_page_sections,
            commands::edit::cauldron_reorder_page_sections,
            commands::edit::cauldron_delete_page_section,
            commands::edit::cauldron_duplicate_page_section,
            commands::edit::cauldron_set_page_section_anchor,
            commands::edit::cauldron_insert_page_section,
            commands::edit::cauldron_collections,
            commands::edit::cauldron_entry,
            commands::edit::cauldron_save_entry,
            commands::edit::cauldron_seo_list,
            commands::edit::cauldron_seo_read,
            commands::edit::cauldron_seo_save,
            commands::catalogue::cauldron_directions,
            commands::catalogue::cauldron_direction,
            commands::catalogue::cauldron_set_direction,
            commands::catalogue::cauldron_reference_direction,
            commands::catalogue::cauldron_library,
            commands::catalogue::cauldron_library_preview,
            commands::catalogue::cauldron_add_piece,
            commands::catalogue::cauldron_stock_photos,
            commands::catalogue::cauldron_save_asset_image,
            commands::catalogue::cauldron_save_stock_photo,
            commands::quality::cauldron_quality_run,
            commands::quality::cauldron_repo_state,
            commands::quality::cauldron_publish,
            commands::quality::cauldron_export_static,
            commands::quality::cauldron_open_dist_folder,
            commands::quality::cauldron_deploy_cloudflare,
            commands::quality::cauldron_deploy_vercel,
            commands::quality::cauldron_deploy_github_pages,
            commands::agents::cauldron_runs,
            commands::agents::cauldron_run_start,
            commands::agents::cauldron_run_finish,
            commands::agents::cauldron_run_undo,
            commands::agents::cauldron_highlight,
            commands::agents::cauldron_run_action,
            commands::agents::cauldron_action_catalogue,
            commands::agents::cauldron_agent_send,
            commands::agents::cauldron_agent_cancel,
            commands::agents::cauldron_ai_status,
            commands::agents::cauldron_ai_settings,
            commands::agents::cauldron_ai_key_save,
            commands::agents::cauldron_ai_key_remove,
            commands::agents::cauldron_ai_test,
            commands::agents::cauldron_hermes_status,
            commands::agents::cauldron_hermes_create_profile,
            commands::site::cauldron_open_external,
        ]);

    #[allow(clippy::expect_used)]
    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building Cauldron Tauri shell");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event
            && let Some(state) = slot_for_exit.get()
        {
            tauri::async_runtime::block_on(state.shutdown());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_protocol_csp_allows_google_fonts() {
        let req = tauri::http::Request::builder()
            .uri("cauldron-preview://localhost/missing-piece")
            .body(Vec::new());
        assert!(req.is_ok());
        let Ok(req) = req else {
            return;
        };
        let (piece_id, palette_id) = parse_preview_request(&req);
        let resp = build_preview_response(&piece_id, &palette_id, None);
        let csp = resp
            .headers()
            .get("Content-Security-Policy")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(csp.contains("style-src 'unsafe-inline' https://fonts.googleapis.com"));
        assert!(csp.contains("font-src https://fonts.gstatic.com data:"));
    }
}
