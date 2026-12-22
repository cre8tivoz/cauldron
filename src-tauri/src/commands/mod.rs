//! Tauri v2 IPC commands exposed exclusively to the `"main"` editor webview.
//!
//! `#[tauri::command]` requires owned command arguments (`State`, `String`, JSON payloads)
//! and `Result<T, String>` return types on async handlers.
#![allow(clippy::needless_pass_by_value, clippy::missing_errors_doc)]

pub mod agents;
pub mod catalogue;
pub mod edit;
pub mod preview;
pub mod quality;
pub mod site;
