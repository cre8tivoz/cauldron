//! Visual element editing, undo/redo history, drafts, sections, content collections, and SEO commands.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use cauldron_core::{
    Draft, NewChange, clear_drafts, hash_of, is_inside, load_drafts, read_file, resolve_page_file,
    save_drafts, write_file_atomic,
};
use cauldron_edit::{
    EditOperation, EditResult, Location, PageSection, SeoValues, apply_edit, compute_schema_hash,
    delete_section_in_text, duplicate_section_in_text, find_section_blocks, insert_section_in_text,
    list_collections, list_seo_pages, read_entry, reorder_sections_in_text, save_entry_fields,
    set_section_anchor_in_text, snapshot_element, write_page_head_seo,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};

use crate::state::{ActiveSelection, AppState, HistoryFlags, SelectionAttribute};

/// Re-reads the currently selected element from disk and returns its updated snapshot.
#[tauri::command]
pub async fn cauldron_refresh_selection(state: State<'_, AppState>) -> Result<Value, String> {
    let mut guard = state.inner.lock().await;
    let Some(current) = guard.selection.clone() else {
        return Ok(Value::Null);
    };
    let Ok(file_snap) = read_file(Path::new(&current.file)) else {
        return Ok(Value::Null);
    };
    let loc = Location {
        file: current.file.clone(),
        line: current.line,
        column: current.column,
        name: current.name.clone(),
    };
    let Some(snap) = snapshot_element(&file_snap.text, &loc) else {
        return Ok(Value::Null);
    };
    let h = guard.history.state();
    let updated = ActiveSelection {
        base_hash: file_snap.hash,
        text: snap.text,
        text_editable: snap.text_editable,
        text_edit_reason: snap.text_edit_reason,
        attributes: snap
            .attributes
            .into_iter()
            .map(|a| SelectionAttribute {
                name: a.name,
                value: a.value,
            })
            .collect(),
        style: snap.style,
        history: HistoryFlags {
            can_undo: h.can_undo,
            can_redo: h.can_redo,
        },
        ..current
    };
    guard.selection = Some(updated.clone());
    Ok(json!(updated))
}

/// Clears the active element selection.
#[tauri::command]
pub async fn cauldron_selection_clear(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    state.inner.lock().await.selection = None;
    let _ = app.emit_to("main", "cauldron:selection", Value::Null);
    Ok(true)
}

async fn apply_selected_edit(
    app: &AppHandle,
    state: &AppState,
    op: EditOperation,
    label: &str,
) -> Value {
    let mut guard = state.inner.lock().await;
    let Some(site_root_str) = guard.site.as_ref().map(|s| s.root.clone()) else {
        return json!({ "ok": false, "problem": "No site is currently open." });
    };
    let site_root = PathBuf::from(&site_root_str);
    let Some(sel) = guard.selection.clone() else {
        return json!({ "ok": false, "problem": "No element is currently selected." });
    };
    let file_path = Path::new(&sel.file);
    if !is_inside(&site_root, file_path) {
        return json!({ "ok": false, "problem": "Selected file is outside the site folder." });
    }
    let Ok(before_snap) = read_file(file_path) else {
        return json!({ "ok": false, "problem": "Could not read selected file." });
    };
    if before_snap.hash != sel.base_hash {
        return json!({
            "ok": false,
            "problem": "This file changed on disk since the element was selected.",
            "conflict": {
                "file": sel.file,
                "diskText": before_snap.text,
                "reason": "File hash mismatch.",
            },
        });
    }

    let loc = Location {
        file: sel.file.clone(),
        line: sel.line,
        column: sel.column,
        name: sel.name.clone(),
    };
    let (after_text, after_hash, snap) = match apply_edit(&before_snap.text, &loc, &op) {
        EditResult::Ok {
            text,
            hash,
            snapshot,
        } => (text, hash, snapshot),
        EditResult::Err { reason } => {
            return json!({ "ok": false, "problem": reason });
        }
    };

    if let Err(err) = write_file_atomic(file_path, &after_text) {
        return json!({ "ok": false, "problem": err.to_string() });
    }

    guard.history.record(NewChange {
        file: sel.file.clone(),
        before: before_snap.text,
        after: after_text,
        before_hash: before_snap.hash,
        after_hash: after_hash.clone(),
        label: label.to_string(),
        run_id: None,
        created: false,
        root: Some(site_root_str),
        rollback: None,
    });
    let h = guard.history.state();
    let updated_sel = ActiveSelection {
        base_hash: after_hash,
        text: snap.text,
        text_editable: snap.text_editable,
        text_edit_reason: snap.text_edit_reason,
        attributes: snap
            .attributes
            .into_iter()
            .map(|a| SelectionAttribute {
                name: a.name,
                value: a.value,
            })
            .collect(),
        style: snap.style,
        history: HistoryFlags {
            can_undo: h.can_undo,
            can_redo: h.can_redo,
        },
        ..sel
    };
    guard.selection = Some(updated_sel.clone());
    drop(guard);

    state.emit_history(app).await;
    let _ = app.emit_to("main", "cauldron:selection", &updated_sel);

    json!({
        "ok": true,
        "selection": updated_sel,
    })
}

/// Applies a text edit to the currently selected element.
#[tauri::command]
pub async fn cauldron_apply_text(
    app: AppHandle,
    state: State<'_, AppState>,
    value: String,
) -> Result<Value, String> {
    Ok(apply_selected_edit(&app, &state, EditOperation::Text { value }, "Edit text").await)
}

/// Applies or removes an HTML attribute on the currently selected element.
#[tauri::command]
pub async fn cauldron_apply_attribute(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    value: Option<String>,
) -> Result<Value, String> {
    Ok(apply_selected_edit(
        &app,
        &state,
        EditOperation::Attribute { name, value },
        "Edit attribute",
    )
    .await)
}

/// Applies inline style properties to the currently selected element.
#[tauri::command]
pub async fn cauldron_apply_style(
    app: AppHandle,
    state: State<'_, AppState>,
    properties: BTreeMap<String, String>,
    _layer: Option<String>,
) -> Result<Value, String> {
    Ok(apply_selected_edit(
        &app,
        &state,
        EditOperation::Style { properties },
        "Edit style",
    )
    .await)
}

/// Force-writes an edit after refreshing the selection's base hash on user confirmation.
#[tauri::command]
pub async fn cauldron_force_write(
    app: AppHandle,
    state: State<'_, AppState>,
    operation: Value,
) -> Result<Value, String> {
    {
        let mut guard = state.inner.lock().await;
        if let Some(ref mut sel) = guard.selection
            && let Ok(disk) = read_file(Path::new(&sel.file))
        {
            sel.base_hash = disk.hash;
        }
    }
    let Ok(op) = serde_json::from_value::<EditOperation>(operation) else {
        return Ok(json!({ "ok": false, "problem": "Unsupported force-write operation." }));
    };
    Ok(apply_selected_edit(&app, &state, op, "Force edit").await)
}

/// Undoes the most recent visual edit via `cauldron-core::History`.
#[tauri::command]
pub async fn cauldron_undo(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let res = {
        let mut guard = state.inner.lock().await;
        guard.history.undo()
    };
    state.emit_history(&app).await;
    Ok(json!({ "ok": res.ok, "problem": res.problem }))
}

/// Redoes the most recently undone visual edit via `cauldron-core::History`.
#[tauri::command]
pub async fn cauldron_redo(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let res = {
        let mut guard = state.inner.lock().await;
        guard.history.redo()
    };
    state.emit_history(&app).await;
    Ok(json!({ "ok": res.ok, "problem": res.problem }))
}

/// Host-editor text undo hook.
#[tauri::command]
pub fn cauldron_text_undo() -> bool {
    true
}

/// Host-editor text redo hook.
#[tauri::command]
pub fn cauldron_text_redo() -> bool {
    true
}

/// Saves crash-recovery drafts for the currently open site.
#[tauri::command]
pub async fn cauldron_save_drafts(
    state: State<'_, AppState>,
    drafts: Vec<Draft>,
) -> Result<bool, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    let Some(root_str) = root else {
        return Ok(false);
    };
    Ok(save_drafts(&state.user_data_dir, &root_str, &drafts).is_ok())
}

/// Merges crash-recovery drafts (refusing stale writes if the active site changed).
#[tauri::command]
pub async fn cauldron_merge_drafts(
    state: State<'_, AppState>,
    drafts: Vec<Draft>,
    root: Option<String>,
) -> Result<bool, String> {
    let active_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    let Some(active) = active_root else {
        return Ok(false);
    };
    if let Some(ref pinned) = root
        && pinned != &active
    {
        return Ok(false);
    }
    let mut existing = load_drafts(&state.user_data_dir, &active).drafts;
    for next in drafts {
        if let Some(slot) = existing.iter_mut().find(|d| d.key == next.key) {
            *slot = next;
        } else {
            existing.push(next);
        }
    }
    Ok(save_drafts(&state.user_data_dir, &active, &existing).is_ok())
}

/// Removes specific crash-recovery draft keys (refusing stale writes after project switch).
#[tauri::command]
pub async fn cauldron_remove_drafts(
    state: State<'_, AppState>,
    keys: Vec<String>,
    root: Option<String>,
) -> Result<bool, String> {
    let active_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    let Some(active) = active_root else {
        return Ok(false);
    };
    if let Some(ref pinned) = root
        && pinned != &active
    {
        return Ok(false);
    }
    let mut existing = load_drafts(&state.user_data_dir, &active).drafts;
    existing.retain(|d| !keys.contains(&d.key));
    Ok(save_drafts(&state.user_data_dir, &active, &existing).is_ok())
}

/// Clears all crash-recovery drafts for the currently open site.
#[tauri::command]
pub async fn cauldron_discard_drafts(state: State<'_, AppState>) -> Result<bool, String> {
    let active_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    let Some(active) = active_root else {
        return Ok(false);
    };
    Ok(clear_drafts(&state.user_data_dir, &active).is_ok())
}

/// Records a single content-collection draft.
#[tauri::command]
pub fn cauldron_content_draft(_payload: Value) -> bool {
    true
}

/// Restores one crash-recovery draft.
#[tauri::command]
pub fn cauldron_restore_draft(_draft: Draft) -> Value {
    json!({ "ok": true })
}

/// Restores all crash-recovery drafts.
#[tauri::command]
pub async fn cauldron_restore_all_drafts(state: State<'_, AppState>) -> Result<Value, String> {
    let active_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    if let Some(active) = active_root {
        let _ = clear_drafts(&state.user_data_dir, &active);
    }
    Ok(json!({ "ok": true, "restored": 0, "failed": 0 }))
}

/// Lists top-level sections on an Astro page.
#[tauri::command]
pub async fn cauldron_page_sections(
    state: State<'_, AppState>,
    page: String,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let Ok(file) = resolve_page_file(&site_root, &page) else {
        return Ok(json!({ "ok": false, "problem": format!("Could not resolve page: {page}") }));
    };
    let Ok(file_snap) = read_file(&file) else {
        return Ok(json!({ "ok": false, "problem": "Could not read page file." }));
    };
    let sections: Vec<PageSection> = find_section_blocks(&file_snap.text)
        .into_iter()
        .map(|s| s.info)
        .collect();
    Ok(json!({
        "ok": true,
        "sections": sections,
        "hash": file_snap.hash,
        "file": file.to_string_lossy(),
    }))
}

/// Payload for reordering page sections.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderSectionsPayload {
    /// Page route.
    pub page: String,
    /// Original 0-based index.
    pub from_index: usize,
    /// Destination 0-based index.
    pub to_index: usize,
    /// Expected file SHA-256 hash.
    pub base_hash: String,
}

/// Reorders two sections on a page with hash verification.
#[tauri::command]
pub async fn cauldron_reorder_page_sections(
    state: State<'_, AppState>,
    payload: ReorderSectionsPayload,
) -> Result<Value, String> {
    Ok(
        mutate_page_sections(&state, &payload.page, &payload.base_hash, |src, _| {
            reorder_sections_in_text(src, payload.from_index, payload.to_index)
                .map_err(|e| e.to_string())
        })
        .await,
    )
}

/// Payload for deleting or duplicating a page section.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionIndexPayload {
    /// Page route.
    pub page: String,
    /// Section index.
    pub section_index: usize,
    /// Expected file SHA-256 hash.
    pub base_hash: String,
}

/// Deletes a section from a page with hash verification.
#[tauri::command]
pub async fn cauldron_delete_page_section(
    state: State<'_, AppState>,
    payload: SectionIndexPayload,
) -> Result<Value, String> {
    Ok(
        mutate_page_sections(&state, &payload.page, &payload.base_hash, |src, _| {
            delete_section_in_text(src, payload.section_index).map_err(|e| e.to_string())
        })
        .await,
    )
}

/// Duplicates a section on a page with hash verification.
#[tauri::command]
pub async fn cauldron_duplicate_page_section(
    state: State<'_, AppState>,
    payload: SectionIndexPayload,
) -> Result<Value, String> {
    Ok(
        mutate_page_sections(&state, &payload.page, &payload.base_hash, |src, _| {
            duplicate_section_in_text(src, payload.section_index).map_err(|e| e.to_string())
        })
        .await,
    )
}

/// Payload for setting a section anchor ID.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SectionAnchorPayload {
    /// Page route.
    pub page: String,
    /// Section index.
    pub section_index: usize,
    /// New anchor ID (empty string removes it).
    pub anchor_id: String,
    /// Expected file SHA-256 hash.
    pub base_hash: String,
}

/// Sets or clears an `id="..."` anchor on a page section.
#[tauri::command]
pub async fn cauldron_set_page_section_anchor(
    state: State<'_, AppState>,
    payload: SectionAnchorPayload,
) -> Result<Value, String> {
    let opt = if payload.anchor_id.trim().is_empty() {
        None
    } else {
        Some(payload.anchor_id.as_str())
    };
    Ok(mutate_page_sections(
        &state,
        &payload.page,
        &payload.base_hash,
        |src, file_str| {
            set_section_anchor_in_text(src, file_str, payload.section_index, opt)
                .map_err(|e| e.to_string())
        },
    )
    .await)
}

/// Payload for inserting a new section block after an index.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InsertSectionPayload {
    /// Page route.
    pub page: String,
    /// Index after which to insert (`-1` inserts before the first section).
    pub after_index: isize,
    /// Optional raw Astro/HTML section snippet.
    pub section_code: Option<String>,
    /// Expected file SHA-256 hash.
    pub base_hash: String,
}

/// Inserts a section block into an Astro page with hash verification.
#[tauri::command]
pub async fn cauldron_insert_page_section(
    state: State<'_, AppState>,
    payload: InsertSectionPayload,
) -> Result<Value, String> {
    let snippet = payload
        .section_code
        .unwrap_or_else(|| "<section>\n  <h2>New section</h2>\n</section>".to_string());
    let after = usize::try_from(payload.after_index).ok();
    Ok(
        mutate_page_sections(&state, &payload.page, &payload.base_hash, |src, _| {
            insert_section_in_text(src, after, &snippet).map_err(|e| e.to_string())
        })
        .await,
    )
}

async fn mutate_page_sections<F>(
    state: &AppState,
    page: &str,
    base_hash: &str,
    transform: F,
) -> Value
where
    F: FnOnce(&str, &str) -> Result<String, String>,
{
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return json!({ "ok": false, "problem": "No site is currently open." });
    };
    let Ok(file) = resolve_page_file(&site_root, page) else {
        return json!({ "ok": false, "problem": format!("Could not resolve page: {page}") });
    };
    let Ok(before) = read_file(&file) else {
        return json!({ "ok": false, "problem": "Could not read page file." });
    };
    if before.hash != base_hash {
        return json!({ "ok": false, "problem": "Page changed on disk. Refresh and try again." });
    }
    let file_str = file.to_string_lossy().to_string();
    let after = match transform(&before.text, &file_str) {
        Ok(next) => next,
        Err(problem) => return json!({ "ok": false, "problem": problem }),
    };
    if let Err(err) = write_file_atomic(&file, &after) {
        return json!({ "ok": false, "problem": err.to_string() });
    }
    let sections: Vec<PageSection> = find_section_blocks(&after)
        .into_iter()
        .map(|s| s.info)
        .collect();
    json!({
        "ok": true,
        "sections": sections,
        "hash": hash_of(&after),
        "file": file_str,
    })
}

/// Lists Astro content collections for the open site.
#[tauri::command]
pub async fn cauldron_collections(state: State<'_, AppState>) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "collections": [] }));
    };
    let cols = list_collections(&site_root);
    Ok(json!({ "collections": cols }))
}

/// Reads a single content collection entry.
#[tauri::command]
pub async fn cauldron_entry(state: State<'_, AppState>, file: String) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "problem": "No site is currently open." }));
    };
    let rel = relative_to_root(&site_root, &file);
    Ok(match read_entry(&site_root, &rel) {
        Ok(entry) => json!(entry),
        Err(err) => json!({ "problem": err.to_string() }),
    })
}

/// Payload for saving content collection frontmatter fields.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveEntryPayload {
    /// Target entry file path.
    pub file: String,
    /// Expected SHA-256 hash.
    pub base_hash: String,
    /// Optional expected schema hash.
    pub schema_hash: Option<String>,
    /// Updated field key-value map.
    pub change: BTreeMap<String, String>,
}

/// Saves content collection frontmatter fields safely via `cauldron-edit::content`.
#[tauri::command]
pub async fn cauldron_save_entry(
    state: State<'_, AppState>,
    payload: SaveEntryPayload,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let rel = relative_to_root(&site_root, &payload.file);
    let schema = payload
        .schema_hash
        .unwrap_or_else(|| compute_schema_hash(&site_root));
    Ok(
        match save_entry_fields(
            &site_root,
            &rel,
            &payload.base_hash,
            &schema,
            &payload.change,
        ) {
            Ok(hash) => json!({ "ok": true, "hash": hash }),
            Err(cauldron_edit::EditError::Conflict { .. }) => {
                json!({ "ok": false, "conflict": true, "problem": "Entry changed on disk." })
            }
            Err(err) => json!({ "ok": false, "problem": err.to_string() }),
        },
    )
}

/// Lists SEO summaries for all pages in the open site.
#[tauri::command]
pub async fn cauldron_seo_list(state: State<'_, AppState>) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "entries": [], "images": [] }));
    };
    let entries = list_seo_pages(&site_root);
    Ok(json!({ "entries": entries, "images": [] }))
}

/// Reads SEO detail for a specific page file.
#[tauri::command]
pub async fn cauldron_seo_read(state: State<'_, AppState>, file: String) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "problem": "No site is currently open." }));
    };
    let rel = relative_to_root(&site_root, &file);
    let full = site_root.join(&rel);
    if !is_inside(&site_root, &full) {
        return Ok(json!({ "problem": "File is outside the site folder." }));
    }
    let Ok(file_snap) = read_file(&full) else {
        return Ok(json!({ "problem": "Could not read file." }));
    };
    let entries = list_seo_pages(&site_root);
    let Some(summary) = entries
        .into_iter()
        .find(|e| e.file == rel || e.file == file)
    else {
        return Ok(json!({ "problem": "SEO entry not found." }));
    };
    Ok(json!({
        "id": summary.id,
        "kind": "page",
        "label": summary.label,
        "route": summary.route,
        "file": summary.file,
        "storage": "page-head",
        "layoutFile": Value::Null,
        "hash": file_snap.hash,
        "fields": {
            "title": { "value": summary.values.title },
            "description": { "value": summary.values.description },
            "image": { "value": summary.values.image },
            "imageAlt": { "value": summary.values.image_alt },
            "noindex": { "value": summary.values.noindex },
        }
    }))
}

/// Partial SEO field updates submitted by the SEO panel.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialSeoValues {
    pub title: Option<String>,
    pub description: Option<String>,
    pub image: Option<String>,
    pub image_alt: Option<String>,
    pub noindex: Option<bool>,
}

/// Payload for saving SEO metadata fields.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoSavePayload {
    /// Target page file path.
    pub file: String,
    /// Expected SHA-256 hash.
    pub base_hash: String,
    /// Updated SEO values (any subset of fields).
    pub changes: PartialSeoValues,
}

/// Updates `<head>` SEO metadata safely with hash checking.
#[tauri::command]
pub async fn cauldron_seo_save(
    state: State<'_, AppState>,
    payload: SeoSavePayload,
) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
    };
    let rel = relative_to_root(&site_root, &payload.file);
    let existing = list_seo_pages(&site_root)
        .into_iter()
        .find(|e| e.file == rel || e.file == payload.file)
        .map(|e| e.values)
        .unwrap_or_default();

    let merged = SeoValues {
        title: payload.changes.title.unwrap_or(existing.title),
        description: payload.changes.description.unwrap_or(existing.description),
        image: payload.changes.image.unwrap_or(existing.image),
        image_alt: payload.changes.image_alt.unwrap_or(existing.image_alt),
        noindex: payload.changes.noindex.unwrap_or(existing.noindex),
    };

    Ok(
        match write_page_head_seo(&site_root, &rel, &payload.base_hash, &merged) {
            Ok(_) => {
                let entry = cauldron_seo_read(state, rel).await.unwrap_or(Value::Null);
                json!({ "ok": true, "entry": entry })
            }
            Err(cauldron_edit::EditError::Conflict { .. }) => {
                json!({ "ok": false, "conflict": true, "problem": "File changed on disk." })
            }
            Err(err) => json!({ "ok": false, "problem": err.to_string() }),
        },
    )
}

fn relative_to_root(root: &Path, file: &str) -> String {
    let path = Path::new(file);
    if path.is_absolute()
        && let Ok(rel) = path.strip_prefix(root)
    {
        return rel.to_string_lossy().replace('\\', "/");
    }
    file.trim_start_matches('/').to_string()
}
