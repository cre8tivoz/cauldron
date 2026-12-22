//! Catalogue (library pieces, directions, showcase palettes) and asset image commands.

use std::path::{Path, PathBuf};

use base64::Engine as _;
use cauldron_catalogue::{
    find_direction, find_piece, load_directions, load_links_shelf, load_pieces,
    load_showcase_config, piece_preview, showcase_direction_by_id,
};
use cauldron_core::{read_direction, write_direction, write_file_atomic};
use cauldron_quality::{
    CollisionPolicy, download_and_save_stock_photo, get_curated_photos, save_asset_file,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::State;

use crate::state::{AppState, direction_to_summary, read_direction_summary};

/// Returns all 10 design directions from the embedded Rust catalogue.
#[tauri::command]
pub fn cauldron_directions() -> Value {
    let dirs = load_directions().unwrap_or_default();
    Value::Array(dirs.iter().map(direction_to_summary).collect())
}

/// Returns the active design direction for the currently open site.
#[tauri::command]
pub async fn cauldron_direction(state: State<'_, AppState>) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    Ok(root
        .and_then(|r| read_direction_summary(&r))
        .unwrap_or(Value::Null))
}

/// Sets the site's active design direction and writes `cauldron/{tokens.css,DESIGN.md,design.json}`.
#[tauri::command]
pub async fn cauldron_set_direction(
    state: State<'_, AppState>,
    id: String,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let Ok(Some(dir)) = find_direction(&id) else {
        return Ok(json!({ "ok": false, "problem": format!("Unknown design direction: {id}") }));
    };
    if let Err(err) = write_direction(&site_root, &dir) {
        return Ok(json!({ "ok": false, "problem": err.to_string() }));
    }
    Ok(json!({ "ok": true }))
}

/// Reference-URL direction extraction placeholder (requires external fetch; wired in M4).
#[tauri::command]
pub fn cauldron_reference_direction(_url: String) -> Value {
    json!({
        "ok": false,
        "problem": "Reference URL direction extraction will be wired in Milestone 4 alongside the agent tools.",
    })
}

/// Returns all 33 embedded library pieces, reference links, and 8 showcase palettes.
#[tauri::command]
pub async fn cauldron_library(state: State<'_, AppState>) -> Result<Value, String> {
    let active_dir = {
        let guard = state.inner.lock().await;
        guard
            .site
            .as_ref()
            .and_then(|s| read_direction(Path::new(&s.root)).direction)
    };
    let default_dir = active_dir.or_else(|| find_direction("clear-ground").ok().flatten());
    let pieces = load_pieces().unwrap_or_default();
    let showcase = load_showcase_config().ok();

    let piece_items: Vec<Value> = pieces
        .iter()
        .map(|p| {
            let preview_html = default_dir
                .as_ref()
                .map(|d| piece_preview(p, d, true))
                .unwrap_or_default();
            json!({
                "id": p.id,
                "name": p.name,
                "category": p.category,
                "description": p.description,
                "licence": p.licence,
                "source": p.source,
                "needsScript": p.needs_script,
                "codeAllowed": true,
                "previewHtml": preview_html,
                "directionName": default_dir.as_ref().map_or("Clear Ground", |d| d.name.as_str()),
            })
        })
        .collect();

    let palettes = showcase.map(|s| s.palettes).unwrap_or_default();
    let links = load_links_shelf().unwrap_or_default();
    Ok(json!({
        "pieces": piece_items,
        "links": links,
        "palettes": palettes,
    }))
}

/// Payload for rendering a single library piece preview under a showcase palette.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPreviewPayload {
    /// Piece ID from `catalogue/pieces/`.
    pub piece_id: String,
    /// Showcase palette ID.
    pub palette_id: String,
}

/// Renders isolated preview HTML for a library piece + showcase palette pair.
#[tauri::command]
pub fn cauldron_library_preview(payload: LibraryPreviewPayload) -> Value {
    let Ok(Some(piece)) = find_piece(&payload.piece_id) else {
        return json!({ "ok": false, "problem": format!("Unknown piece: {}", payload.piece_id) });
    };
    let dir = showcase_direction_by_id(&payload.palette_id)
        .ok()
        .flatten()
        .or_else(|| find_direction(&payload.palette_id).ok().flatten())
        .or_else(|| find_direction("clear-ground").ok().flatten());
    let Some(direction) = dir else {
        return json!({ "ok": false, "problem": "No design direction available for preview." });
    };
    json!({
        "ok": true,
        "html": piece_preview(&piece, &direction, true),
        "directionName": direction.name,
    })
}

/// Payload for adding a library component into an open site.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPiecePayload {
    /// Library piece ID.
    pub piece_id: String,
    /// Target page route (e.g. `"/"`).
    pub page: String,
}

/// Copies a portable `.astro` component from the embedded catalogue into `src/components/`.
#[tauri::command]
pub async fn cauldron_add_piece(
    state: State<'_, AppState>,
    payload: AddPiecePayload,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let Ok(Some(piece)) = find_piece(&payload.piece_id) else {
        return Ok(
            json!({ "ok": false, "problem": format!("Unknown piece: {}", payload.piece_id) }),
        );
    };

    let component_name = format!("{}.astro", piece.id);
    let dest = site_root.join("src/components").join(&component_name);
    let reused = dest.exists();
    if !reused && let Err(err) = write_file_atomic(&dest, &piece.astro) {
        return Ok(json!({ "ok": false, "problem": err.to_string() }));
    }
    Ok(json!({
        "ok": true,
        "componentFile": format!("src/components/{component_name}"),
        "page": payload.page,
        "reusedExisting": reused,
    }))
}

/// Lists curated stock photos (empty by design per WDL-171).
#[tauri::command]
pub fn cauldron_stock_photos(query: Option<String>, direction_id: Option<String>) -> Value {
    json!(get_curated_photos(
        query.as_deref(),
        direction_id.as_deref()
    ))
}

/// Payload for saving a base64-encoded image into `public/images/`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssetPayload {
    /// Original filename.
    pub file_name: String,
    /// Base64 image data (optionally prefixed with `data:image/...;base64,`).
    pub base64: String,
}

/// Saves an uploaded image atomically into `public/images/` without overwriting existing files.
#[tauri::command]
pub async fn cauldron_save_asset_image(
    state: State<'_, AppState>,
    payload: SaveAssetPayload,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let encoded = payload
        .base64
        .split_once("base64,")
        .map_or(payload.base64.as_str(), |(_, rest)| rest);
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(encoded.trim()) else {
        return Ok(json!({ "ok": false, "problem": "Invalid base64 image payload." }));
    };
    Ok(json!(save_asset_file(
        &site_root,
        &payload.file_name,
        &bytes,
        CollisionPolicy::Rename
    )))
}

/// Payload for downloading and saving a remote stock photo.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveStockPhotoPayload {
    /// Photo identifier used as filename stem.
    pub photo_id: String,
    /// Remote HTTPS URL.
    pub url: String,
}

/// Downloads an HTTPS image through SSRF guards and saves it atomically into `public/images/`.
#[tauri::command]
pub async fn cauldron_save_stock_photo(
    state: State<'_, AppState>,
    payload: SaveStockPhotoPayload,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    Ok(json!(
        download_and_save_stock_photo(&site_root, &payload.photo_id, &payload.url).await
    ))
}
