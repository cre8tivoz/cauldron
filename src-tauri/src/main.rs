//! Binary entry point for Rusty Cauldron (Tauri v2).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    cauldron_desktop_lib::run();
}
