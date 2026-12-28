//! Native application menu bar and `cauldron:menu` event routing.
//!
//! Mirrors the previous Electron menu layout while keeping `Undo` / `Redo`
//! routed through `cauldron:menu` so `src/App.tsx` decides between editor
//! text undo/redo and site-history undo/redo.

use serde_json::{Value, json};
use tauri::menu::{
    AboutMetadata, HELP_SUBMENU_ID, Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_opener::OpenerExt;

pub const MENU_NEW_PROJECT: &str = "cauldron.file.new-project";
pub const MENU_OPEN_PROJECT: &str = "cauldron.file.open-project";
pub const MENU_PROJECT_HOME: &str = "cauldron.file.project-home";
pub const MENU_UNDO: &str = "cauldron.edit.undo";
pub const MENU_REDO: &str = "cauldron.edit.redo";
pub const MENU_HELP_GITHUB: &str = "cauldron.help.github";

const GITHUB_REPO_URL: &str = "https://github.com/cre8tivoz/cauldron";

/// Trusted app-level actions triggered by the native menu bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MenuAction {
    NewProject,
    OpenProject,
    ProjectHome,
    Undo,
    Redo,
    OpenGitHub,
}

/// Maps a native menu item ID to its corresponding [`MenuAction`].
pub fn menu_action_for_id(id: &str) -> Option<MenuAction> {
    match id {
        MENU_NEW_PROJECT => Some(MenuAction::NewProject),
        MENU_OPEN_PROJECT => Some(MenuAction::OpenProject),
        MENU_PROJECT_HOME => Some(MenuAction::ProjectHome),
        MENU_UNDO => Some(MenuAction::Undo),
        MENU_REDO => Some(MenuAction::Redo),
        MENU_HELP_GITHUB => Some(MenuAction::OpenGitHub),
        _ => None,
    }
}

/// Builds the `cauldron:menu` event payload expected by `src/App.tsx`.
pub fn menu_event_payload(action: MenuAction) -> Option<Value> {
    match action {
        MenuAction::NewProject => Some(json!({ "action": "new-project" })),
        MenuAction::OpenProject => Some(json!({ "action": "open-project" })),
        MenuAction::ProjectHome => Some(json!({ "action": "project-home" })),
        MenuAction::Undo => Some(json!({ "action": "undo", "editorFocused": true })),
        MenuAction::Redo => Some(json!({ "action": "redo", "editorFocused": true })),
        MenuAction::OpenGitHub => None,
    }
}

fn app_display_name<R: Runtime>(app: &AppHandle<R>) -> String {
    app.config()
        .product_name
        .clone()
        .unwrap_or_else(|| "Cauldron".to_string())
}

fn about_metadata<R: Runtime>(app: &AppHandle<R>, app_name: &str) -> AboutMetadata<'static> {
    let config = app.config();
    AboutMetadata {
        name: Some(app_name.to_string()),
        version: Some(app.package_info().version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    }
}

#[cfg(target_os = "macos")]
fn build_app_submenu<R: Runtime>(app: &AppHandle<R>, app_name: &str) -> tauri::Result<Submenu<R>> {
    Submenu::with_items(
        app,
        app_name,
        true,
        &[
            &PredefinedMenuItem::about(
                app,
                Some(&format!("About {app_name}")),
                Some(about_metadata(app, app_name)),
            )?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(&format!("Hide {app_name}")))?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(&format!("Quit {app_name}")))?,
        ],
    )
}

fn build_file_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let new_project = MenuItem::with_id(
        app,
        MENU_NEW_PROJECT,
        "New Project…",
        true,
        Some("CmdOrCtrl+N"),
    )?;
    let open_project = MenuItem::with_id(
        app,
        MENU_OPEN_PROJECT,
        "Open Project…",
        true,
        Some("CmdOrCtrl+O"),
    )?;
    let project_home = MenuItem::with_id(
        app,
        MENU_PROJECT_HOME,
        "Project Home",
        true,
        Some("CmdOrCtrl+Shift+H"),
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let close = PredefinedMenuItem::close_window(app, None)?;

    #[cfg(not(target_os = "macos"))]
    {
        let quit = PredefinedMenuItem::quit(app, None)?;
        Submenu::with_items(
            app,
            "File",
            true,
            &[
                &new_project,
                &open_project,
                &project_home,
                &sep,
                &close,
                &quit,
            ],
        )
    }

    #[cfg(target_os = "macos")]
    {
        Submenu::with_items(
            app,
            "File",
            true,
            &[&new_project, &open_project, &project_home, &sep, &close],
        )
    }
}

fn build_edit_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let undo = MenuItem::with_id(app, MENU_UNDO, "Undo", true, Some("CmdOrCtrl+Z"))?;
    let redo = MenuItem::with_id(app, MENU_REDO, "Redo", true, Some("CmdOrCtrl+Shift+Z"))?;
    let sep = PredefinedMenuItem::separator(app)?;
    let cut = PredefinedMenuItem::cut(app, None)?;
    let copy = PredefinedMenuItem::copy(app, None)?;
    let paste = PredefinedMenuItem::paste(app, None)?;
    let select_all = PredefinedMenuItem::select_all(app, None)?;

    Submenu::with_items(
        app,
        "Edit",
        true,
        &[&undo, &redo, &sep, &cut, &copy, &paste, &select_all],
    )
}

#[cfg(target_os = "macos")]
fn build_view_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
    Submenu::with_items(app, "View", true, &[&fullscreen])
}

fn build_window_submenu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Submenu<R>> {
    let minimize = PredefinedMenuItem::minimize(app, None)?;
    let maximize = PredefinedMenuItem::maximize(app, None)?;
    let close = PredefinedMenuItem::close_window(app, None)?;

    #[cfg(target_os = "macos")]
    {
        let sep_before = PredefinedMenuItem::separator(app)?;
        let front = PredefinedMenuItem::bring_all_to_front(app, None)?;
        let sep_after = PredefinedMenuItem::separator(app)?;
        Submenu::with_id_and_items(
            app,
            WINDOW_SUBMENU_ID,
            "Window",
            true,
            &[
                &minimize,
                &maximize,
                &sep_before,
                &front,
                &sep_after,
                &close,
            ],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        Submenu::with_id_and_items(
            app,
            WINDOW_SUBMENU_ID,
            "Window",
            true,
            &[&minimize, &maximize, &close],
        )
    }
}

fn build_help_submenu<R: Runtime>(app: &AppHandle<R>, app_name: &str) -> tauri::Result<Submenu<R>> {
    let github = MenuItem::with_id(
        app,
        MENU_HELP_GITHUB,
        "Cauldron on GitHub",
        true,
        None::<&str>,
    )?;

    #[cfg(not(target_os = "macos"))]
    {
        let about = PredefinedMenuItem::about(
            app,
            Some(&format!("About {app_name}")),
            Some(about_metadata(app, app_name)),
        )?;
        Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[&github, &about])
    }

    #[cfg(target_os = "macos")]
    {
        let _ = app_name;
        Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[&github])
    }
}

/// Builds the native Cauldron application menu bar.
///
/// # Errors
/// Returns a Tauri error if creating any native menu item or submenu fails.
pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let app_name = app_display_name(app);
    let file_menu = build_file_submenu(app)?;
    let edit_menu = build_edit_submenu(app)?;
    let window_menu = build_window_submenu(app)?;
    let help_menu = build_help_submenu(app, &app_name)?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = build_app_submenu(app, &app_name)?;
        let view_menu = build_view_submenu(app)?;
        Menu::with_items(
            app,
            &[
                &app_menu,
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        Menu::with_items(app, &[&file_menu, &edit_menu, &window_menu, &help_menu])
    }
}

/// Dispatches native menu clicks and shortcuts to the `"main"` webview or OS opener.
pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let Some(action) = menu_action_for_id(id) else {
        return;
    };

    if action == MenuAction::OpenGitHub {
        if let Err(err) = app.opener().open_url(GITHUB_REPO_URL, None::<&str>) {
            let message = format!("Could not open Cauldron on GitHub: {err}");
            eprintln!("{message}");
            let _ = app.emit_to("main", "cauldron:problem", message);
        }
        return;
    }

    if matches!(
        action,
        MenuAction::NewProject | MenuAction::OpenProject | MenuAction::ProjectHome
    ) && let Some(win) = app.get_webview_window("main")
    {
        if let Err(err) = win.unminimize() {
            eprintln!("Could not unminimize main window from menu action: {err}");
        }
        if let Err(err) = win.show() {
            eprintln!("Could not show main window from menu action: {err}");
        }
        if let Err(err) = win.set_focus() {
            eprintln!("Could not focus main window from menu action: {err}");
        }
    }

    if let Some(payload) = menu_event_payload(action)
        && let Err(err) = app.emit_to("main", "cauldron:menu", payload)
    {
        eprintln!("Could not emit cauldron:menu event: {err}");
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn menu_ids_are_unique_and_map_to_actions() {
        let ids = [
            MENU_NEW_PROJECT,
            MENU_OPEN_PROJECT,
            MENU_PROJECT_HOME,
            MENU_UNDO,
            MENU_REDO,
            MENU_HELP_GITHUB,
        ];
        let unique: HashSet<&str> = ids.into_iter().collect();
        assert_eq!(unique.len(), ids.len());

        assert_eq!(
            menu_action_for_id(MENU_NEW_PROJECT),
            Some(MenuAction::NewProject)
        );
        assert_eq!(
            menu_action_for_id(MENU_OPEN_PROJECT),
            Some(MenuAction::OpenProject)
        );
        assert_eq!(
            menu_action_for_id(MENU_PROJECT_HOME),
            Some(MenuAction::ProjectHome)
        );
        assert_eq!(menu_action_for_id(MENU_UNDO), Some(MenuAction::Undo));
        assert_eq!(menu_action_for_id(MENU_REDO), Some(MenuAction::Redo));
        assert_eq!(
            menu_action_for_id(MENU_HELP_GITHUB),
            Some(MenuAction::OpenGitHub)
        );
        assert_eq!(menu_action_for_id("unknown.item"), None);
    }

    #[test]
    fn menu_event_payloads_match_app_contract() {
        assert_eq!(
            menu_event_payload(MenuAction::NewProject),
            Some(json!({ "action": "new-project" }))
        );
        assert_eq!(
            menu_event_payload(MenuAction::OpenProject),
            Some(json!({ "action": "open-project" }))
        );
        assert_eq!(
            menu_event_payload(MenuAction::ProjectHome),
            Some(json!({ "action": "project-home" }))
        );
        assert_eq!(
            menu_event_payload(MenuAction::Undo),
            Some(json!({ "action": "undo", "editorFocused": true }))
        );
        assert_eq!(
            menu_event_payload(MenuAction::Redo),
            Some(json!({ "action": "redo", "editorFocused": true }))
        );
        assert_eq!(menu_event_payload(MenuAction::OpenGitHub), None);
    }
}
