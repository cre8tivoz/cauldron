//! Catalogue (library pieces, directions, showcase palettes) and asset image commands.

use std::path::{Path, PathBuf};

use base64::Engine as _;
use cauldron_catalogue::{
    DesignDirection, demo_direction_for, find_direction, find_piece, load_directions,
    load_links_shelf, load_pieces, load_showcase_config, piece_preview, showcase_direction_by_id,
};
use cauldron_core::{
    NewChange, hash_of, is_inside, read_direction, read_file, resolve_page_file, write_direction,
    write_file_atomic,
};
use cauldron_edit::{find_closing_tag, frontmatter_end, is_valid_tag_name, parse_tag};
use cauldron_quality::{
    CollisionPolicy, download_and_save_stock_photo, get_curated_photos, save_asset_file,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, State};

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

/// Reference-URL direction extraction is unavailable in this build.
#[tauri::command]
pub fn cauldron_reference_direction(_url: String) -> Value {
    json!({
        "ok": false,
        "problem": "Reference URL measurement is not available in this build. Choose one of the ten design directions below instead.",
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

/// Resolves the design direction used to preview a library piece for a palette selector.
///
/// Handles the two special selectors (`"site"` and `"showcase"`), explicit showcase palette IDs,
/// explicit direction IDs, and falls back to `"clear-ground"`.
pub(crate) fn resolve_preview_direction(
    piece_id: &str,
    palette_id: &str,
    site_direction: Option<&DesignDirection>,
) -> Option<DesignDirection> {
    match palette_id {
        "site" => site_direction
            .cloned()
            .or_else(|| demo_direction_for(piece_id).ok())
            .or_else(|| find_direction("clear-ground").ok().flatten()),
        "" | "showcase" => demo_direction_for(piece_id)
            .ok()
            .or_else(|| find_direction("clear-ground").ok().flatten()),
        other => showcase_direction_by_id(other)
            .ok()
            .flatten()
            .or_else(|| find_direction(other).ok().flatten())
            .or_else(|| find_direction("clear-ground").ok().flatten()),
    }
}

/// Renders isolated preview HTML for a library piece + showcase palette pair.
#[tauri::command]
pub async fn cauldron_library_preview(
    state: State<'_, AppState>,
    payload: LibraryPreviewPayload,
) -> Result<Value, String> {
    let Ok(Some(piece)) = find_piece(&payload.piece_id) else {
        return Ok(
            json!({ "ok": false, "problem": format!("Unknown piece: {}", payload.piece_id) }),
        );
    };
    let site_dir = if payload.palette_id == "site" {
        let root = {
            let guard = state.inner.lock().await;
            guard.site.as_ref().map(|s| PathBuf::from(&s.root))
        };
        root.and_then(|r| read_direction(&r).direction)
    } else {
        None
    };
    let Some(direction) =
        resolve_preview_direction(&payload.piece_id, &payload.palette_id, site_dir.as_ref())
    else {
        return Ok(json!({ "ok": false, "problem": "No design direction available for preview." }));
    };
    Ok(json!({
        "ok": true,
        "html": piece_preview(&piece, &direction, true),
        "directionName": direction.name,
    }))
}

fn default_add_mode() -> String {
    "add".to_string()
}

/// Payload for adding or replacing a library component on a site page.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPiecePayload {
    /// Library piece ID.
    pub piece_id: String,
    /// Target page route (e.g. `"/"`).
    pub page: String,
    /// `"add"` (default) or `"replace"`.
    #[serde(default = "default_add_mode")]
    pub mode: String,
    /// Existing component tag name to replace when `mode == "replace"`.
    pub replace_selector: Option<String>,
    /// Expected SHA-256 hash of the target page file.
    pub base_hash: Option<String>,
}

#[derive(Debug)]
struct PlacedPiece {
    component_file: String,
    page: String,
    page_abs_path: PathBuf,
    replaced: Option<String>,
    reused_existing: bool,
    before_page_text: String,
    after_page_text: String,
    before_page_hash: String,
    after_page_hash: String,
}

fn relative_posix(from_dir: &Path, target: &Path) -> String {
    let from_parts: Vec<_> = from_dir.components().collect();
    let to_parts: Vec<_> = target.components().collect();
    let mut common = 0;
    while common < from_parts.len()
        && common < to_parts.len()
        && from_parts[common] == to_parts[common]
    {
        common += 1;
    }
    let mut rel = Vec::new();
    for _ in common..from_parts.len() {
        rel.push("..".to_string());
    }
    for part in &to_parts[common..] {
        rel.push(part.as_os_str().to_string_lossy().to_string());
    }
    let joined = rel.join("/");
    if joined.starts_with('.') {
        joined
    } else {
        format!("./{joined}")
    }
}

fn site_relative_posix(site_root: &Path, path: &Path) -> String {
    path.strip_prefix(site_root)
        .unwrap_or(path)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
}

fn component_base_name(piece_name: &str) -> String {
    let clean: String = piece_name
        .chars()
        .filter(char::is_ascii_alphabetic)
        .collect();
    if clean.is_empty() {
        "Section".to_string()
    } else {
        let mut chars = clean.chars();
        match chars.next() {
            Some(first) => first.to_ascii_uppercase().to_string() + chars.as_str(),
            None => "Section".to_string(),
        }
    }
}

fn is_same_piece_file(existing: &str, piece_id: &str, piece_name: &str, astro: &str) -> bool {
    existing == astro
        || existing.contains(&format!("cauldron-{piece_id}"))
        || existing.contains(&format!("// {piece_name} — Cauldron"))
}

fn resolve_component_target(
    site_root: &Path,
    piece_id: &str,
    piece_name: &str,
    astro: &str,
) -> (String, PathBuf, bool) {
    let base = component_base_name(piece_name);
    let components_dir = site_root.join("src/components");
    for suffix in 1..=200_u32 {
        let name = if suffix == 1 {
            base.clone()
        } else {
            format!("{base}{suffix}")
        };
        let file = components_dir.join(format!("{name}.astro"));
        if !file.exists() {
            return (name, file, false);
        }
        if let Ok(existing) = std::fs::read_to_string(&file)
            && is_same_piece_file(&existing, piece_id, piece_name, astro)
        {
            return (name, file, true);
        }
    }
    let fallback = format!("{base}{}", uuid::Uuid::new_v4().simple());
    (
        fallback.clone(),
        components_dir.join(format!("{fallback}.astro")),
        false,
    )
}

fn prepend_frontmatter_line(source: &str, line: &str) -> String {
    if let Some(stripped) = source.strip_prefix("\u{feff}---\n") {
        return format!("\u{feff}---\n{line}{stripped}");
    }
    if let Some(stripped) = source.strip_prefix("\u{feff}---\r\n") {
        return format!("\u{feff}---\r\n{line}{stripped}");
    }
    if let Some(stripped) = source.strip_prefix("---\n") {
        return format!("---\n{line}{stripped}");
    }
    if let Some(stripped) = source.strip_prefix("---\r\n") {
        return format!("---\r\n{line}{stripped}");
    }
    if let Some(rest) = source.strip_prefix('\u{feff}') {
        return format!("\u{feff}---\n{line}---\n{rest}");
    }
    format!("---\n{line}---\n{source}")
}

fn find_existing_default_import(frontmatter: &str, import_path: &str) -> Option<String> {
    for line in frontmatter.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix("import ") else {
            continue;
        };
        let Some((ident, after_from)) = rest.split_once(" from ") else {
            continue;
        };
        let ident = ident.trim();
        let quoted = after_from.trim().trim_end_matches(';').trim();
        let spec = quoted
            .strip_prefix('\'')
            .and_then(|s| s.strip_suffix('\''))
            .or_else(|| quoted.strip_prefix('"').and_then(|s| s.strip_suffix('"')));
        if spec == Some(import_path) && is_valid_tag_name(ident) {
            return Some(ident.to_string());
        }
    }
    None
}

fn has_identifier_word(text: &str, ident: &str) -> bool {
    let mut start = 0;
    while let Some(pos) = text[start..].find(ident) {
        let abs = start + pos;
        let end = abs + ident.len();
        let before_ok = text[..abs]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_' && c != '$');
        let after_ok = text[end..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_' && c != '$');
        if before_ok && after_ok {
            return true;
        }
        start = end;
    }
    false
}

fn bind_component_name(
    source: &str,
    preferred: &str,
    import_path: &str,
) -> (String, Option<String>) {
    let fm_end = frontmatter_end(source);
    let fm = &source[..fm_end];
    if let Some(existing) = find_existing_default_import(fm, import_path) {
        return (existing, None);
    }
    let mut candidate = preferred.to_string();
    let mut counter = 2_u32;
    while has_identifier_word(source, &candidate) {
        candidate = format!("{preferred}{counter}");
        counter += 1;
    }
    let import_line = format!("import {candidate} from '{import_path}';\n");
    (candidate, Some(import_line))
}

fn ensure_tokens_import(site_root: &Path, page_file: &Path, source: String) -> String {
    let tokens_file = site_root.join("cauldron/tokens.css");
    if !tokens_file.exists() || source.contains("cauldron/tokens.css") {
        return source;
    }
    let page_dir = page_file.parent().unwrap_or(site_root);
    let rel = relative_posix(page_dir, &tokens_file);
    prepend_frontmatter_line(&source, &format!("import '{rel}';\n"))
}

fn find_tag_span_in_template(text: &str, target_tag: &str) -> Option<(usize, usize)> {
    let mut cursor = frontmatter_end(text);
    while cursor < text.len() {
        let rel_lt = text[cursor..].find('<')?;
        let lt = cursor + rel_lt;
        if text[lt..].starts_with("<!--") {
            let end_rel = text[lt + 4..].find("-->")?;
            cursor = lt + 4 + end_rel + 3;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text[lt..].find('>').map_or(text.len(), |i| lt + i + 1);
            continue;
        }
        let Some(tag) = parse_tag(text, lt) else {
            cursor = lt + 1;
            continue;
        };
        if tag.name == target_tag {
            if tag.self_closing {
                return Some((tag.start, tag.tag_end));
            }
            if let Some((_, close_end)) = find_closing_tag(text, &tag) {
                return Some((tag.start, close_end));
            }
            return Some((tag.start, tag.tag_end));
        }
        cursor = tag.tag_end;
    }
    None
}

fn find_unmasked_closing_tag(source: &str, needle: &str) -> Option<usize> {
    let mut cursor = frontmatter_end(source);
    let mut found = None;
    while cursor < source.len() {
        let Some(rel_lt) = source[cursor..].find('<') else {
            break;
        };
        let lt = cursor + rel_lt;
        if source[lt..].starts_with("<!--") {
            let Some(end_rel) = source[lt + 4..].find("-->") else {
                break;
            };
            cursor = lt + 4 + end_rel + 3;
            continue;
        }
        if (source[lt..].starts_with("<script") || source[lt..].starts_with("<style"))
            && let Some(tag) = parse_tag(source, lt)
        {
            if !tag.self_closing
                && let Some((_, close_end)) = find_closing_tag(source, &tag)
            {
                cursor = close_end;
                continue;
            }
            cursor = tag.tag_end;
            continue;
        }
        if source[lt..].starts_with(needle) {
            found = Some(lt);
            break;
        }
        cursor = lt + 1;
    }
    found
}

fn find_last_layout_closing_tag(source: &str) -> Option<usize> {
    let fm_end = frontmatter_end(source);
    let mut offset = 0;
    let mut last = None;
    for line in source.split_inclusive('\n') {
        if offset >= fm_end {
            let trimmed = line.trim_end_matches(['\r', '\n', ' ', '\t']);
            if let Some(inner) = trimmed.strip_prefix("</").and_then(|s| s.strip_suffix('>'))
                && !inner.is_empty()
                && inner.as_bytes()[0].is_ascii_uppercase()
                && inner.bytes().all(|b| b.is_ascii_alphanumeric())
            {
                last = Some(offset);
            }
        }
        offset += line.len();
    }
    last
}

fn place_on_page(source: &str, component_name: &str) -> String {
    let tag = format!("<{component_name} />");
    if let Some(idx) = find_unmasked_closing_tag(source, "</main>") {
        let mut out = String::with_capacity(source.len() + tag.len() + 4);
        out.push_str(&source[..idx]);
        if idx > 0 && !source[..idx].ends_with('\n') {
            out.push('\n');
        }
        out.push_str("  ");
        out.push_str(&tag);
        out.push('\n');
        out.push_str(&source[idx..]);
        return out;
    }
    if let Some(idx) = find_unmasked_closing_tag(source, "</body>") {
        let mut out = String::with_capacity(source.len() + tag.len() + 4);
        out.push_str(&source[..idx]);
        if idx > 0 && !source[..idx].ends_with('\n') {
            out.push('\n');
        }
        out.push_str("  ");
        out.push_str(&tag);
        out.push('\n');
        out.push_str(&source[idx..]);
        return out;
    }
    if let Some(idx) = find_last_layout_closing_tag(source) {
        let mut out = String::with_capacity(source.len() + tag.len() + 2);
        out.push_str(&source[..idx]);
        out.push_str(&tag);
        out.push('\n');
        out.push_str(&source[idx..]);
        return out;
    }
    if source.ends_with('\n') {
        format!("{source}{tag}\n")
    } else {
        format!("{source}\n{tag}\n")
    }
}

fn strip_unused_default_import(source: &str, ident: &str) -> String {
    let fm_end = frontmatter_end(source);
    if fm_end == 0 {
        return source.to_string();
    }
    let fm = &source[..fm_end];
    let template = &source[fm_end..];
    if has_identifier_word(template, ident) {
        return source.to_string();
    }
    let mut kept_lines = Vec::new();
    let mut removed = false;
    let mut remaining_fm_body = String::new();
    for line in fm.split_inclusive('\n') {
        let trimmed = line.trim();
        let is_target_import = trimmed
            .strip_prefix("import ")
            .and_then(|rest| rest.split_once(" from "))
            .is_some_and(|(lhs, _)| lhs.trim() == ident);
        if is_target_import && !removed {
            removed = true;
            continue;
        }
        kept_lines.push(line);
        if !trimmed.starts_with("---") {
            remaining_fm_body.push_str(line);
        }
    }
    if !removed || has_identifier_word(&remaining_fm_body, ident) {
        return source.to_string();
    }
    let mut out = kept_lines.concat();
    out.push_str(template);
    out
}

fn place_library_piece(site_root: &Path, payload: &AddPiecePayload) -> Result<PlacedPiece, String> {
    let piece = find_piece(&payload.piece_id)
        .map_err(|err| err.to_string())?
        .ok_or_else(|| format!("Unknown piece: {}", payload.piece_id))?;

    if payload.mode != "add" && payload.mode != "replace" {
        return Err(format!("Unsupported placement mode: {}", payload.mode));
    }
    let replace_selector = if payload.mode == "replace" {
        let sel = payload
            .replace_selector
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Choose the component tag to replace first.".to_string())?;
        if !is_valid_tag_name(sel) {
            return Err(format!("Invalid component selector: {sel}"));
        }
        Some(sel.to_string())
    } else {
        None
    };

    let page_file = resolve_page_file(site_root, &payload.page)
        .map_err(|err| format!("Could not resolve page {}: {err}", payload.page))?;
    if !is_inside(site_root, &page_file) {
        return Err("Target page is outside the site folder.".to_string());
    }
    let original_snap =
        read_file(&page_file).map_err(|err| format!("Could not read target page: {err}"))?;
    if let Some(ref expected) = payload.base_hash
        && (expected.is_empty() || expected != &original_snap.hash)
    {
        return Err(
            "That page changed since the replacement section was selected. Refresh and try again."
                .to_string(),
        );
    }

    let (component_name, component_file, reused) =
        resolve_component_target(site_root, &piece.id, &piece.name, &piece.astro);
    let page_dir = page_file.parent().unwrap_or(site_root);
    let component_import = relative_posix(page_dir, &component_file);

    let mut next = original_snap.text.clone();
    let (local_name, import_line) = bind_component_name(&next, &component_name, &component_import);
    if let Some(line) = import_line {
        next = prepend_frontmatter_line(&next, &line);
    }
    next = ensure_tokens_import(site_root, &page_file, next);

    if let Some(ref selector) = replace_selector {
        let Some((start, end)) = find_tag_span_in_template(&next, selector) else {
            return Err(format!(
                "Could not find <{selector} /> on that page to replace."
            ));
        };
        let replacement = format!("<{local_name} />");
        next = format!("{}{replacement}{}", &next[..start], &next[end..]);
        if selector != &local_name && find_tag_span_in_template(&next, selector).is_none() {
            next = strip_unused_default_import(&next, selector);
        }
    } else {
        next = place_on_page(&next, &local_name);
    }

    if !reused {
        if let Some(parent) = component_file.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|err| format!("Could not create components folder: {err}"))?;
        }
        write_file_atomic(&component_file, &piece.astro)
            .map_err(|err| format!("Could not write component file: {err}"))?;
    }
    if let Err(err) = write_file_atomic(&page_file, &next) {
        if !reused {
            let _ = std::fs::remove_file(&component_file);
        }
        return Err(format!("Could not update page file: {err}"));
    }

    let after_hash = hash_of(&next);
    Ok(PlacedPiece {
        component_file: site_relative_posix(site_root, &component_file),
        page: site_relative_posix(site_root, &page_file),
        page_abs_path: page_file,
        replaced: replace_selector,
        reused_existing: reused,
        before_page_text: original_snap.text,
        after_page_text: next,
        before_page_hash: original_snap.hash,
        after_page_hash: after_hash,
    })
}

/// Copies a portable `.astro` component from the embedded catalogue into `src/components/`
/// and imports/places or replaces it on the requested page.
#[tauri::command]
pub async fn cauldron_add_piece(
    app: AppHandle,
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

    let placed = match place_library_piece(&site_root, &payload) {
        Ok(placed) => placed,
        Err(problem) => return Ok(json!({ "ok": false, "problem": problem })),
    };

    {
        let mut guard = state.inner.lock().await;
        let label = if placed.replaced.is_some() {
            "Replace component"
        } else {
            "Add component"
        };
        guard.history.record(NewChange {
            file: placed.page_abs_path.to_string_lossy().to_string(),
            before: placed.before_page_text,
            after: placed.after_page_text,
            before_hash: placed.before_page_hash,
            after_hash: placed.after_page_hash,
            label: label.to_string(),
            run_id: None,
            created: false,
            root: Some(site_root.to_string_lossy().to_string()),
            rollback: None,
        });
    }
    state.emit_history(&app).await;

    Ok(json!({
        "ok": true,
        "componentFile": placed.component_file,
        "page": placed.page,
        "replaced": placed.replaced,
        "reusedExisting": placed.reused_existing,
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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "cauldron-cat-test-{label}-{}",
                uuid::Uuid::new_v4().simple()
            ));
            std::fs::create_dir_all(&path).expect("create tempdir");
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn write_test_site(page_content: &str) -> (TempDirGuard, String) {
        let tmp = TempDirGuard::new("site");
        std::fs::create_dir_all(tmp.path().join("src/pages")).expect("pages dir");
        std::fs::create_dir_all(tmp.path().join("cauldron")).expect("cauldron dir");
        std::fs::write(tmp.path().join("cauldron/tokens.css"), ":root {}").expect("tokens");
        std::fs::write(tmp.path().join("src/pages/index.astro"), page_content).expect("index");
        let hash = hash_of(page_content);
        (tmp, hash)
    }

    #[test]
    fn add_piece_places_import_tokens_and_component_before_main_close() {
        let page = "---\nconst title = 'Home';\n---\n<main>\n  <h1>Hello</h1>\n</main>\n";
        let (tmp, _hash) = write_test_site(page);
        let pieces = load_pieces().expect("pieces");
        let first_id = pieces[0].id.clone();

        let placed = place_library_piece(
            tmp.path(),
            &AddPiecePayload {
                piece_id: first_id,
                page: "/".to_string(),
                mode: "add".to_string(),
                replace_selector: None,
                base_hash: None,
            },
        )
        .expect("placed");

        assert!(!placed.reused_existing);
        assert!(tmp.path().join(&placed.component_file).exists());
        let updated = std::fs::read_to_string(tmp.path().join("src/pages/index.astro"))
            .expect("updated page");
        assert!(updated.contains("cauldron/tokens.css"));
        assert!(updated.contains("from '../components/"));
        let tag_pos = updated.find("/>").expect("self closing tag");
        let main_close = updated.find("</main>").expect("main close");
        assert!(tag_pos < main_close);
    }

    #[test]
    fn replace_piece_swaps_tag_removes_unused_import_and_rejects_stale_hash() {
        let page = "---\nimport OldHero from '../components/OldHero.astro';\nimport '../../cauldron/tokens.css';\n---\n<main>\n  <OldHero />\n</main>\n";
        let (tmp, hash) = write_test_site(page);
        let pieces = load_pieces().expect("pieces");
        let first_id = pieces[0].id.clone();

        let stale = place_library_piece(
            tmp.path(),
            &AddPiecePayload {
                piece_id: first_id.clone(),
                page: "/".to_string(),
                mode: "replace".to_string(),
                replace_selector: Some("OldHero".to_string()),
                base_hash: Some("deadbeef".to_string()),
            },
        );
        assert!(stale.is_err());
        assert!(
            !tmp.path().join("src/components").exists(),
            "stale replace must not create orphan component file"
        );

        let missing = place_library_piece(
            tmp.path(),
            &AddPiecePayload {
                piece_id: first_id.clone(),
                page: "/".to_string(),
                mode: "replace".to_string(),
                replace_selector: Some("MissingSection".to_string()),
                base_hash: Some(hash.clone()),
            },
        );
        assert!(missing.is_err());
        assert!(!tmp.path().join("src/components").exists());

        let placed = place_library_piece(
            tmp.path(),
            &AddPiecePayload {
                piece_id: first_id,
                page: "/".to_string(),
                mode: "replace".to_string(),
                replace_selector: Some("OldHero".to_string()),
                base_hash: Some(hash),
            },
        )
        .expect("replaced");

        assert_eq!(placed.replaced.as_deref(), Some("OldHero"));
        let updated = std::fs::read_to_string(tmp.path().join("src/pages/index.astro"))
            .expect("updated page");
        assert!(!updated.contains("<OldHero"));
        assert!(!updated.contains("import OldHero"));
    }

    #[test]
    fn resolve_preview_direction_handles_special_and_explicit_palettes() {
        let piece_id = "gradient-headline";
        let expected_demo = demo_direction_for(piece_id).expect("demo direction");
        assert_ne!(expected_demo.id, "clear-ground");

        let showcase_dir =
            resolve_preview_direction(piece_id, "showcase", None).expect("showcase dir");
        assert_eq!(showcase_dir.id, expected_demo.id);
        assert_eq!(showcase_dir.name, expected_demo.name);

        let empty_dir = resolve_preview_direction(piece_id, "", None).expect("empty dir");
        assert_eq!(empty_dir.id, expected_demo.id);

        let site_fallback =
            resolve_preview_direction(piece_id, "site", None).expect("site fallback");
        assert_eq!(site_fallback.id, expected_demo.id);

        let site_dir_fixture = find_direction("long-lunch")
            .expect("direction lookup")
            .expect("long-lunch exists");
        let resolved_site = resolve_preview_direction(piece_id, "site", Some(&site_dir_fixture))
            .expect("site direction");
        assert_eq!(resolved_site.id, "long-lunch");
        assert_eq!(resolved_site.name, site_dir_fixture.name);

        let explicit_palette = resolve_preview_direction(piece_id, "obsidian-violet", None)
            .expect("explicit showcase palette");
        assert_eq!(explicit_palette.id, "demo-obsidian-violet");

        let explicit_direction =
            resolve_preview_direction(piece_id, "after-hours", None).expect("explicit direction");
        assert_eq!(explicit_direction.id, "after-hours");
    }
}
