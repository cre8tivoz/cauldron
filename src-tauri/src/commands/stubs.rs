//! Typed Milestone 4 stubs for agent runs, CLI/OpenRouter drivers, MCP actions, and OS Keychain keys.
//!
//! Surfacing honest, explicit messages here satisfies `AGENTS.md` Rules #4 & #9 while letting
//! the Milestone 3 Tauri shell boot and exercise the entire UI without silent failures.

use cauldron_agent::AgentTool;
use serde_json::{Value, json};

const M4_NOTE: &str =
    "Agent drivers, loopback MCP server, and OS Keychain OpenRouter client arrive in Milestone 4.";

/// Lists tracked agent runs (wired to `cauldron-core::Runs` + MCP in Milestone 4).
#[tauri::command]
pub fn cauldron_runs() -> Value {
    json!([])
}

/// Starts a tracked agent run (Milestone 4).
#[tauri::command]
pub fn cauldron_run_start(_payload: Value) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Finishes a tracked agent run (Milestone 4).
#[tauri::command]
pub fn cauldron_run_finish(_id: String) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Undoes a tracked agent run (Milestone 4).
#[tauri::command]
pub fn cauldron_run_undo(_id: String) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Toggles run diff highlighting in the preview (Milestone 4).
#[tauri::command]
pub fn cauldron_highlight(_id: String, _on: bool) -> bool {
    false
}

/// Dispatches a checked action directly (wired to `cauldron-edit::run_action` + MCP in Milestone 4).
#[tauri::command]
pub fn cauldron_run_action(_request: Value) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Returns the catalogue of checked editing actions.
#[tauri::command]
pub fn cauldron_action_catalogue() -> Value {
    json!([
        { "name": "edit_element", "what": "Update element text, attribute, or inline style" },
        { "name": "edit_css_rule", "what": "Update a CSS rule validated by lightningcss" },
        { "name": "reorder_sections", "what": "Reorder top-level sections on an Astro page" },
        { "name": "create_page", "what": "Create a new Astro page under src/pages/" },
        { "name": "set_seo", "what": "Update page title, description, share image, and noindex" }
    ])
}

/// Sends a prompt to the chosen agent (Antigravity `agy` default -> Codex -> Hermes -> `OpenRouter` -> Claude).
#[tauri::command]
pub fn cauldron_agent_send(_payload: Value) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Cancels an active agent run (Milestone 4).
#[tauri::command]
pub fn cauldron_agent_cancel() -> bool {
    true
}

/// Reports BYOK / `OpenRouter` status and locked agent picker order.
#[tauri::command]
pub fn cauldron_ai_status() -> Value {
    let picker_order: Vec<&str> = AgentTool::PICKER_ORDER
        .iter()
        .map(|tool| match tool {
            AgentTool::Antigravity => "antigravity",
            AgentTool::Codex => "codex",
            AgentTool::Hermes => "hermes",
            AgentTool::OpenRouter => "openrouter",
            AgentTool::Claude => "claude",
        })
        .collect();
    json!({
        "available": false,
        "provider": "openrouter",
        "model": "",
        "hasKey": false,
        "pickerOrder": picker_order,
        "problem": M4_NOTE,
    })
}

/// Saves BYOK provider/model settings (Milestone 4).
#[tauri::command]
pub fn cauldron_ai_settings(_next: Value) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Saves an API key into the OS Keychain (Milestone 4).
#[tauri::command]
pub fn cauldron_ai_key_save(_provider: String, _key: String) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Removes an API key from the OS Keychain (Milestone 4).
#[tauri::command]
pub fn cauldron_ai_key_remove(_provider: String) -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}

/// Tests the saved API key against `OpenRouter` (Milestone 4).
#[tauri::command]
pub fn cauldron_ai_test() -> Value {
    json!({ "ok": false, "problem": M4_NOTE })
}
