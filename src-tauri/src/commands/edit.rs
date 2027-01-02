//! Visual element editing, undo/redo history, drafts, sections, content collections, and SEO commands.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use cauldron_core::{
    Draft, History, NewChange, clear_drafts, hash_of, is_inside, load_drafts, read_file,
    resolve_page_file, save_drafts, write_file_atomic,
};
use cauldron_edit::{
    EditOperation, EditResult, Location, PageSection, ResponsiveBreakpoint, SeoChanges, apply_edit,
    compute_schema_hash, delete_section_in_text, duplicate_section_in_text, find_section_blocks,
    find_tag, insert_section_in_text, is_safe_responsive_value, is_valid_css_property,
    is_valid_responsive_id, list_collections, list_public_images, list_seo_pages,
    normalize_css_property, offset_to_line_col, parse_responsive_css, read_entry, read_page_seo,
    reorder_sections_in_text, save_entry_fields, serialize_responsive_css,
    set_section_anchor_in_text, snapshot_element, wire_responsive_import, write_page_seo_changes,
};
use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::state::{
    ActiveSelection, AppState, HistoryFlags, InnerState, SelectionAttribute,
    read_responsive_selection_meta,
};

fn refresh_selection_from_disk(guard: &mut InnerState) -> Option<ActiveSelection> {
    let current = guard.selection.clone()?;
    let site_root = guard.site.as_ref().map(|s| PathBuf::from(&s.root))?;
    let Ok(file_snap) = read_file(Path::new(&current.file)) else {
        guard.selection = None;
        return None;
    };
    let loc = Location {
        file: current.file.clone(),
        line: current.line,
        column: current.column,
        name: current.name.clone(),
    };
    let Some(snap) = snapshot_element(&file_snap.text, &loc) else {
        guard.selection = None;
        return None;
    };
    let h = guard.history.state();
    let attributes: Vec<SelectionAttribute> = snap
        .attributes
        .into_iter()
        .map(|a| SelectionAttribute {
            name: a.name,
            value: a.value,
        })
        .collect();
    let (responsive_id, responsive_styles) =
        read_responsive_selection_meta(&site_root, &attributes);
    let updated = ActiveSelection {
        base_hash: file_snap.hash,
        text: snap.text,
        text_editable: snap.text_editable,
        text_edit_reason: snap.text_edit_reason,
        attributes,
        style: snap.style,
        responsive_id,
        responsive_styles: Some(responsive_styles),
        history: HistoryFlags {
            can_undo: h.can_undo,
            can_redo: h.can_redo,
        },
        ..current
    };
    guard.selection = Some(updated.clone());
    Some(updated)
}

/// Re-reads the currently selected element from disk and returns its updated snapshot.
#[tauri::command]
pub async fn cauldron_refresh_selection(state: State<'_, AppState>) -> Result<Value, String> {
    let mut guard = state.inner.lock().await;
    Ok(refresh_selection_from_disk(&mut guard).map_or(Value::Null, |sel| json!(sel)))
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
    let attributes: Vec<SelectionAttribute> = snap
        .attributes
        .into_iter()
        .map(|a| SelectionAttribute {
            name: a.name,
            value: a.value,
        })
        .collect();
    let (responsive_id, responsive_styles) =
        read_responsive_selection_meta(&site_root, &attributes);
    let updated_sel = ActiveSelection {
        base_hash: after_hash,
        text: snap.text,
        text_editable: snap.text_editable,
        text_edit_reason: snap.text_edit_reason,
        attributes,
        style: snap.style,
        responsive_id,
        responsive_styles: Some(responsive_styles),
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

fn responsive_rel_import(from_file: &Path, target_file: &Path) -> String {
    let from_dir = from_file.parent().unwrap_or(from_file);
    let from_parts: Vec<_> = from_dir.components().collect();
    let to_parts: Vec<_> = target_file.components().collect();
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

fn allocate_responsive_id(
    site_root: &Path,
    source_text: &str,
    rel_file: &str,
    line: usize,
    column: usize,
    name: &str,
) -> String {
    let mut used = HashSet::new();
    let mut cursor = 0;
    while let Some(pos) = source_text[cursor..].find("data-cauldron-r=") {
        let rest = &source_text[cursor + pos + "data-cauldron-r=".len()..];
        let trimmed = rest.trim_start();
        if let Some(q) = trimmed.chars().next().filter(|&c| c == '"' || c == '\'') {
            let after_q = &trimmed[1..];
            if let Some(end) = after_q.find(q) {
                used.insert(after_q[..end].to_string());
            }
        }
        cursor += pos + "data-cauldron-r=".len();
    }
    let css_path = site_root.join("cauldron/responsive.css");
    if let Ok(css) = std::fs::read_to_string(css_path) {
        let parsed = parse_responsive_css(&css);
        for id in parsed.rules.tablet.keys().chain(parsed.rules.phone.keys()) {
            used.insert(id.clone());
        }
    }
    let base_hash = hash_of(&format!("{rel_file}:{line}:{column}:{name}"));
    let base = format!("r-{}", &base_hash[..8]);
    if !used.contains(&base) {
        return base;
    }
    for idx in 2..=1000_u32 {
        let candidate = format!("{base}-{idx}");
        if !used.contains(&candidate) {
            return candidate;
        }
    }
    format!("r-{}", &uuid::Uuid::new_v4().simple().to_string()[..8])
}

fn find_responsive_import_target(site_root: &Path, element_file: &Path) -> PathBuf {
    let layouts_dir = site_root.join("src/layouts");
    if let Ok(entries) = std::fs::read_dir(&layouts_dir) {
        let mut layouts: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "astro") && p.is_file())
            .collect();
        layouts.sort();
        if let Some(with_tokens) = layouts.iter().find(|p| {
            std::fs::read_to_string(p).is_ok_and(|src| src.contains("cauldron/tokens.css"))
        }) {
            return with_tokens.clone();
        }
        if layouts.len() == 1 {
            return layouts[0].clone();
        }
    }
    element_file.to_path_buf()
}

#[allow(clippy::too_many_lines)]
fn apply_responsive_style_to_disk(
    site_root: &Path,
    history: &mut History,
    sel: &ActiveSelection,
    breakpoint: ResponsiveBreakpoint,
    properties: &BTreeMap<String, String>,
    force: bool,
) -> Result<(ActiveSelection, Option<Value>), String> {
    for (prop, val) in properties {
        let norm_prop = normalize_css_property(prop);
        if !is_valid_css_property(&norm_prop) {
            return Err(format!("Unsupported CSS property: {prop}"));
        }
        let trimmed_val = val.trim();
        if !trimmed_val.is_empty() && !is_safe_responsive_value(trimmed_val) {
            return Err(format!("Unsafe CSS value for {prop}."));
        }
    }

    let file_path = PathBuf::from(&sel.file);
    if !is_inside(site_root, &file_path) {
        return Err("Selected file is outside the site folder.".to_string());
    }
    let before_snap =
        read_file(&file_path).map_err(|_| "Could not read selected file.".to_string())?;
    if !force && before_snap.hash != sel.base_hash {
        let conflict = json!({
            "file": sel.file,
            "diskText": before_snap.text,
            "reason": "File hash mismatch.",
        });
        return Ok((sel.clone(), Some(conflict)));
    }

    let existing_id = sel
        .attributes
        .iter()
        .find(|a| a.name == "data-cauldron-r")
        .map(|a| a.value.trim().to_string())
        .filter(|id| is_valid_responsive_id(id));
    let needs_tag = existing_id.is_none();
    let rel_file = relative_to_root(site_root, &sel.file);
    let responsive_id = existing_id.unwrap_or_else(|| {
        allocate_responsive_id(
            site_root,
            &before_snap.text,
            &rel_file,
            sel.line,
            sel.column,
            &sel.name,
        )
    });

    // Update cauldron/responsive.css
    let css_path = site_root.join("cauldron/responsive.css");
    let css_existed = css_path.exists();
    let css_before = std::fs::read_to_string(&css_path).unwrap_or_default();
    let css_before_hash = hash_of(&css_before);
    let mut parsed = parse_responsive_css(&css_before);
    let target_map = match breakpoint {
        ResponsiveBreakpoint::Tablet => &mut parsed.rules.tablet,
        ResponsiveBreakpoint::Phone => &mut parsed.rules.phone,
    };
    let entry = target_map.entry(responsive_id.clone()).or_default();
    for (prop, val) in properties {
        let norm_prop = normalize_css_property(prop);
        let trimmed_val = val.trim();
        if trimmed_val.is_empty() {
            entry.remove(&norm_prop);
        } else {
            entry.insert(norm_prop, trimmed_val.to_string());
        }
    }
    if entry.is_empty() {
        target_map.remove(&responsive_id);
    }
    let css_after = serialize_responsive_css(&parsed.rules, &parsed.preserved);
    let css_after_hash = hash_of(&css_after);

    // Wire import in layout (or element file itself if standalone).
    let import_target = find_responsive_import_target(site_root, &file_path);
    let import_is_self = import_target == file_path;
    let import_spec = responsive_rel_import(&import_target, &css_path);

    let mut pending_writes: Vec<(PathBuf, String, String, String, String, bool)> = Vec::new();
    let mut current_text = before_snap.text.clone();
    let mut current_line = sel.line;

    if import_is_self {
        let wired = wire_responsive_import(&current_text, &import_spec);
        if wired != current_text {
            let added = wired
                .lines()
                .count()
                .saturating_sub(current_text.lines().count());
            let removed = current_text
                .lines()
                .count()
                .saturating_sub(wired.lines().count());
            current_line = current_line
                .saturating_add(added)
                .saturating_sub(removed)
                .max(1);
            current_text = wired;
        }
    } else if let Ok(layout_snap) = read_file(&import_target) {
        let wired = wire_responsive_import(&layout_snap.text, &import_spec);
        if wired != layout_snap.text {
            let after_h = hash_of(&wired);
            pending_writes.push((
                import_target,
                layout_snap.text,
                wired,
                layout_snap.hash,
                after_h,
                false,
            ));
        }
    }

    if needs_tag {
        let loc = Location {
            file: sel.file.clone(),
            line: current_line,
            column: sel.column,
            name: sel.name.clone(),
        };
        let op = EditOperation::Attribute {
            name: "data-cauldron-r".to_string(),
            value: Some(responsive_id.clone()),
        };
        match apply_edit(&current_text, &loc, &op) {
            EditResult::Ok { text, .. } => {
                current_text = text;
            }
            EditResult::Err { reason } => return Err(reason),
        }
    }

    let final_el_hash = hash_of(&current_text);
    if current_text != before_snap.text {
        pending_writes.push((
            file_path.clone(),
            before_snap.text.clone(),
            current_text.clone(),
            before_snap.hash.clone(),
            final_el_hash.clone(),
            false,
        ));
    }
    if css_after != css_before || !css_existed {
        pending_writes.push((
            css_path.clone(),
            css_before,
            css_after,
            css_before_hash,
            css_after_hash,
            !css_existed,
        ));
    }

    // Write atomically with rollback if any later write fails.
    let mut written: Vec<(PathBuf, Option<String>, bool)> = Vec::new();
    for (path, before, after, _, _, created) in &pending_writes {
        if let Some(parent) = path.parent()
            && let Err(err) = std::fs::create_dir_all(parent)
        {
            for (wp, wb, wc) in written.into_iter().rev() {
                if wc {
                    let _ = std::fs::remove_file(wp);
                } else if let Some(b) = wb {
                    let _ = write_file_atomic(&wp, &b);
                }
            }
            return Err(err.to_string());
        }
        if let Err(err) = write_file_atomic(path, after) {
            for (wp, wb, wc) in written.into_iter().rev() {
                if wc {
                    let _ = std::fs::remove_file(wp);
                } else if let Some(b) = wb {
                    let _ = write_file_atomic(&wp, &b);
                }
            }
            return Err(err.to_string());
        }
        written.push((path.clone(), Some(before.clone()), *created));
    }

    let label = match breakpoint {
        ResponsiveBreakpoint::Tablet => "Edit tablet style",
        ResponsiveBreakpoint::Phone => "Edit phone style",
    };
    let root_str = site_root.to_string_lossy().to_string();
    let changes: Vec<NewChange> = pending_writes
        .into_iter()
        .map(
            |(path, before, after, before_hash, after_hash, created)| NewChange {
                file: path.to_string_lossy().to_string(),
                before,
                after,
                before_hash,
                after_hash,
                label: label.to_string(),
                run_id: None,
                created,
                root: Some(root_str.clone()),
                rollback: None,
            },
        )
        .collect();
    if changes.len() > 1 {
        history.record_group(changes);
    } else if let Some(single) = changes.into_iter().next() {
        history.record(single);
    }

    let loc = Location {
        file: sel.file.clone(),
        line: current_line,
        column: sel.column,
        name: sel.name.clone(),
    };
    let snap = snapshot_element(&current_text, &loc);
    let h = history.state();
    let attributes: Vec<SelectionAttribute> = snap.as_ref().map_or_else(
        || sel.attributes.clone(),
        |s| {
            s.attributes
                .iter()
                .map(|a| SelectionAttribute {
                    name: a.name.clone(),
                    value: a.value.clone(),
                })
                .collect()
        },
    );
    let (resp_id, resp_styles) = read_responsive_selection_meta(site_root, &attributes);
    let updated_sel = ActiveSelection {
        base_hash: final_el_hash,
        line: current_line,
        text: snap
            .as_ref()
            .map_or_else(|| sel.text.clone(), |s| s.text.clone()),
        text_editable: snap.as_ref().map_or(sel.text_editable, |s| s.text_editable),
        text_edit_reason: snap
            .as_ref()
            .and_then(|s| s.text_edit_reason.clone())
            .or_else(|| sel.text_edit_reason.clone()),
        attributes,
        style: snap
            .as_ref()
            .map_or_else(|| sel.style.clone(), |s| s.style.clone()),
        responsive_id: resp_id.or(Some(responsive_id)),
        responsive_styles: Some(resp_styles),
        history: HistoryFlags {
            can_undo: h.can_undo,
            can_redo: h.can_redo,
        },
        ..sel.clone()
    };
    Ok((updated_sel, None))
}

async fn apply_responsive_style_edit(
    app: &AppHandle,
    state: &AppState,
    breakpoint: ResponsiveBreakpoint,
    properties: BTreeMap<String, String>,
    force: bool,
) -> Value {
    let mut guard = state.inner.lock().await;
    let Some(site_root_str) = guard.site.as_ref().map(|s| s.root.clone()) else {
        return json!({ "ok": false, "problem": "No site is currently open." });
    };
    let Some(sel) = guard.selection.clone() else {
        return json!({ "ok": false, "problem": "No element is currently selected." });
    };
    let site_root = PathBuf::from(&site_root_str);
    let res = apply_responsive_style_to_disk(
        &site_root,
        &mut guard.history,
        &sel,
        breakpoint,
        &properties,
        force,
    );
    match res {
        Ok((_, Some(conflict))) => json!({
            "ok": false,
            "problem": "This file changed on disk since the element was selected.",
            "conflict": conflict,
        }),
        Ok((updated_sel, None)) => {
            guard.selection = Some(updated_sel.clone());
            drop(guard);
            state.emit_history(app).await;
            let _ = app.emit_to("main", "cauldron:selection", &updated_sel);
            json!({ "ok": true, "selection": updated_sel })
        }
        Err(problem) => json!({ "ok": false, "problem": problem }),
    }
}

/// Applies inline style properties (for `base`) or responsive media-query overrides
/// (for `tablet` / `phone`) to the currently selected element.
#[tauri::command]
pub async fn cauldron_apply_style(
    app: AppHandle,
    state: State<'_, AppState>,
    properties: BTreeMap<String, String>,
    layer: Option<String>,
) -> Result<Value, String> {
    match layer.as_deref() {
        None | Some("base") => Ok(apply_selected_edit(
            &app,
            &state,
            EditOperation::Style { properties },
            "Edit style",
        )
        .await),
        Some("tablet") => Ok(apply_responsive_style_edit(
            &app,
            &state,
            ResponsiveBreakpoint::Tablet,
            properties,
            false,
        )
        .await),
        Some("phone") => Ok(apply_responsive_style_edit(
            &app,
            &state,
            ResponsiveBreakpoint::Phone,
            properties,
            false,
        )
        .await),
        Some(other) => {
            Ok(json!({ "ok": false, "problem": format!("Unknown editing layer: {other}") }))
        }
    }
}

/// Force-writes an edit after refreshing the selection's base hash on user confirmation.
#[tauri::command]
pub async fn cauldron_force_write(
    app: AppHandle,
    state: State<'_, AppState>,
    operation: Value,
) -> Result<Value, String> {
    if operation.get("kind").and_then(Value::as_str) == Some("style") {
        let layer = operation.get("layer").and_then(Value::as_str);
        let bp = match layer {
            Some("tablet") => Some(ResponsiveBreakpoint::Tablet),
            Some("phone") => Some(ResponsiveBreakpoint::Phone),
            _ => None,
        };
        if let Some(breakpoint) = bp {
            let Ok(properties) = operation
                .get("properties")
                .cloned()
                .ok_or(())
                .and_then(|v| {
                    serde_json::from_value::<BTreeMap<String, String>>(v).map_err(|_| ())
                })
            else {
                return Ok(
                    json!({ "ok": false, "problem": "Invalid responsive style properties." }),
                );
            };
            return Ok(
                apply_responsive_style_edit(&app, &state, breakpoint, properties, true).await,
            );
        }
    }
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

/// Undoes the most recent visual edit via `cauldron-core::History` and refreshes selection.
#[tauri::command]
pub async fn cauldron_undo(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let (res, refreshed, emit_sel) = {
        let mut guard = state.inner.lock().await;
        let res = guard.history.undo();
        if res.ok && guard.selection.is_some() {
            (res, refresh_selection_from_disk(&mut guard), true)
        } else {
            (res, None, false)
        }
    };
    state.emit_history(&app).await;
    if emit_sel {
        let payload = refreshed.map_or(Value::Null, |s| json!(s));
        let _ = app.emit_to("main", "cauldron:selection", payload);
    }
    Ok(json!({ "ok": res.ok, "problem": res.problem }))
}

/// Redoes the most recently undone visual edit via `cauldron-core::History` and refreshes selection.
#[tauri::command]
pub async fn cauldron_redo(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let (res, refreshed, emit_sel) = {
        let mut guard = state.inner.lock().await;
        let res = guard.history.redo();
        if res.ok && guard.selection.is_some() {
            (res, refresh_selection_from_disk(&mut guard), true)
        } else {
            (res, None, false)
        }
    };
    state.emit_history(&app).await;
    if emit_sel {
        let payload = refreshed.map_or(Value::Null, |s| json!(s));
        let _ = app.emit_to("main", "cauldron:selection", payload);
    }
    Ok(json!({ "ok": res.ok, "problem": res.problem }))
}

fn text_edit_script(command: &str) -> Option<&'static str> {
    match command {
        "undo" => Some("document.execCommand('undo');"),
        "redo" => Some("document.execCommand('redo');"),
        _ => None,
    }
}

fn run_editor_text_command(app: &AppHandle, command: &str) -> bool {
    let Some(script) = text_edit_script(command) else {
        return false;
    };
    let Some(window) = app.get_webview_window("main") else {
        eprintln!("Could not run text {command}: main window is unavailable.");
        return false;
    };
    match window.eval(script) {
        Ok(()) => true,
        Err(err) => {
            let message = format!("Could not run text {command}: {err}");
            eprintln!("{message}");
            let _ = app.emit_to("main", "cauldron:problem", message);
            false
        }
    }
}

/// Runs native webview text undo inside the focused input in the `"main"` editor webview.
#[tauri::command]
pub fn cauldron_text_undo(app: AppHandle) -> bool {
    run_editor_text_command(&app, "undo")
}

/// Runs native webview text redo inside the focused input in the `"main"` editor webview.
#[tauri::command]
pub fn cauldron_text_redo(app: AppHandle) -> bool {
    run_editor_text_command(&app, "redo")
}

fn load_drafts_checked(
    app: Option<&AppHandle>,
    user_data_dir: &Path,
    site_root: &str,
) -> Result<Vec<Draft>, String> {
    let loaded = load_drafts(user_data_dir, site_root);
    if let Some(problem) = loaded.problem {
        eprintln!("[drafts] {problem}");
        if let Some(handle) = app {
            let _ = handle.emit_to("main", "cauldron:problem", &problem);
        }
        return Err(problem);
    }
    Ok(loaded.drafts)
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
    app: AppHandle,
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
    let Ok(mut existing) = load_drafts_checked(Some(&app), &state.user_data_dir, &active) else {
        return Ok(false);
    };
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
    app: AppHandle,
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
    let Ok(mut existing) = load_drafts_checked(Some(&app), &state.user_data_dir, &active) else {
        return Ok(false);
    };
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

/// Payload for saving or clearing a single content-collection recovery draft.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentDraftPayload {
    /// Site-relative entry file path.
    pub file: String,
    /// Content field name (`"text"` or frontmatter field).
    pub field: String,
    /// Unsaved value, or `None` to clear the draft.
    pub value: Option<String>,
    /// File hash when editing began.
    pub base_hash: String,
    /// Collection schema hash.
    pub schema_hash: String,
}

/// Records or clears a single content-collection recovery draft.
#[tauri::command]
pub async fn cauldron_content_draft(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: ContentDraftPayload,
) -> Result<bool, String> {
    let active_root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| s.root.clone())
    };
    let Some(active) = active_root else {
        return Ok(false);
    };
    let key = format!("content:{}:{}", payload.file, payload.field);
    let Ok(mut existing) = load_drafts_checked(Some(&app), &state.user_data_dir, &active) else {
        return Ok(false);
    };
    existing.retain(|d| d.key != key);
    if let Some(value) = payload.value {
        existing.push(Draft {
            key,
            file: payload.file,
            line: 1,
            column: 1,
            name: "content".to_string(),
            field: format!("content:{}", payload.field),
            value,
            base_hash: Some(payload.base_hash),
            schema_hash: Some(payload.schema_hash),
            saved_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or_else(|_| "0".to_string(), |d| d.as_millis().to_string()),
        });
    }
    let ok = if existing.is_empty() {
        clear_drafts(&state.user_data_dir, &active).is_ok()
    } else {
        save_drafts(&state.user_data_dir, &active, &existing).is_ok()
    };
    if ok {
        let _ = app.emit_to("main", "cauldron:drafts", json!({ "drafts": existing }));
    }
    Ok(ok)
}

fn resolve_draft_path(site_root: &Path, draft_file: &str) -> Option<PathBuf> {
    let raw = Path::new(draft_file);
    let candidate = if raw.is_absolute() {
        raw.to_path_buf()
    } else {
        site_root.join(raw)
    };
    is_inside(site_root, &candidate).then_some(candidate)
}

fn parse_draft_operation(field: &str, value: &str) -> Option<EditOperation> {
    if field == "text" {
        return Some(EditOperation::Text {
            value: value.to_string(),
        });
    }
    if let Some(name) = field.strip_prefix("attribute:")
        && !name.is_empty()
    {
        return Some(EditOperation::Attribute {
            name: name.to_string(),
            value: Some(value.to_string()),
        });
    }
    if let Some(prop) = field.strip_prefix("style:")
        && !prop.is_empty()
    {
        let mut properties = BTreeMap::new();
        properties.insert(prop.to_string(), value.to_string());
        return Some(EditOperation::Style { properties });
    }
    None
}

type DraftGroupKey = (PathBuf, String);
type DraftGroupItem = (usize, usize, Draft);

fn plan_batch_draft_restores(site_root: &Path, queued: &[Draft]) -> Vec<Draft> {
    let mut cache: HashMap<PathBuf, Option<(String, String)>> = HashMap::new();
    let mut groups: HashMap<DraftGroupKey, Vec<DraftGroupItem>> = HashMap::new();
    let mut passthrough: Vec<(usize, Draft)> = Vec::new();

    for (idx, draft) in queued.iter().enumerate() {
        let (Some(base_hash), Some(path)) = (
            draft.base_hash.as_deref().filter(|s| !s.is_empty()),
            resolve_draft_path(site_root, &draft.file),
        ) else {
            passthrough.push((idx, draft.clone()));
            continue;
        };
        if draft.name == "content" {
            passthrough.push((idx, draft.clone()));
            continue;
        }
        let snap = cache
            .entry(path.clone())
            .or_insert_with(|| read_file(&path).ok().map(|s| (s.text, s.hash)));
        let Some((text, hash)) = snap.as_ref() else {
            passthrough.push((idx, draft.clone()));
            continue;
        };
        if hash != base_hash {
            passthrough.push((idx, draft.clone()));
            continue;
        }
        let loc = Location {
            file: path.to_string_lossy().to_string(),
            line: draft.line as usize,
            column: draft.column as usize,
            name: draft.name.clone(),
        };
        let Some(tag) = find_tag(text, &loc) else {
            passthrough.push((idx, draft.clone()));
            continue;
        };
        let (line, col) = offset_to_line_col(text, tag.start);
        let mut anchored = draft.clone();
        anchored.line = u32::try_from(line).unwrap_or(draft.line);
        anchored.column = u32::try_from(col).unwrap_or(draft.column);
        groups
            .entry((path, base_hash.to_string()))
            .or_default()
            .push((idx, tag.start, anchored));
    }

    let mut ordered: Vec<(usize, usize, Draft)> = passthrough
        .into_iter()
        .map(|(idx, d)| (idx, 0, d))
        .collect();
    for (_, mut items) in groups {
        let first_idx = items.iter().map(|(i, _, _)| *i).min().unwrap_or(0);
        items.sort_by_key(|a| std::cmp::Reverse(a.1));
        for (pos, (_, _, draft)) in items.into_iter().enumerate() {
            ordered.push((first_idx, pos, draft));
        }
    }
    ordered.sort_by_key(|(base, pos, _)| (*base, *pos));
    ordered.into_iter().map(|(_, _, d)| d).collect()
}

fn apply_single_draft(
    site_root: &Path,
    history: &mut History,
    draft: &Draft,
    carried_hash: Option<&str>,
) -> Result<String, String> {
    let Some(file_path) = resolve_draft_path(site_root, &draft.file) else {
        return Err("That draft is not from this site.".to_string());
    };
    let disk = read_file(&file_path).map_err(|err| format!("Could not read draft file: {err}"))?;
    let expected_hash = carried_hash.or(draft.base_hash.as_deref());
    let Some(expected) = expected_hash.filter(|h| !h.is_empty()) else {
        return Err(
            "The draft is kept, but its original file version no longer matches. Nothing was overwritten."
                .to_string(),
        );
    };
    if disk.hash != expected {
        return Err(
            "The draft is kept, but its original file version no longer matches. Nothing was overwritten."
                .to_string(),
        );
    }

    if draft.name == "content" {
        let rel = relative_to_root(site_root, &file_path.to_string_lossy());
        let is_full_text = draft.field == "content:__raw_text__" || draft.field == "__raw_text__";
        if is_full_text {
            let live_schema = compute_schema_hash(site_root);
            if let Some(expected_schema) = draft.schema_hash.as_deref().filter(|s| !s.is_empty())
                && expected_schema != live_schema
            {
                return Err(
                    "The content schema changed on disk. Reload before restoring.".to_string(),
                );
            }
            write_file_atomic(&file_path, &draft.value)
                .map_err(|err| format!("Could not write restored draft: {err}"))?;
            let after_hash = hash_of(&draft.value);
            history.record(NewChange {
                file: file_path.to_string_lossy().to_string(),
                before: disk.text,
                after: draft.value.clone(),
                before_hash: disk.hash,
                after_hash: after_hash.clone(),
                label: "Restore draft".to_string(),
                run_id: None,
                created: false,
                root: Some(site_root.to_string_lossy().to_string()),
                rollback: None,
            });
            return Ok(after_hash);
        }
        let field_name = draft
            .field
            .strip_prefix("content:")
            .unwrap_or(&draft.field)
            .to_string();
        let schema = draft
            .schema_hash
            .clone()
            .unwrap_or_else(|| compute_schema_hash(site_root));
        let mut change = BTreeMap::new();
        change.insert(field_name, draft.value.clone());
        return save_entry_fields(site_root, &rel, &disk.hash, &schema, &change)
            .map_err(|err| err.to_string());
    }

    let Some(op) = parse_draft_operation(&draft.field, &draft.value) else {
        return Err(
            "That draft cannot be restored in this version of Cauldron. The draft is kept."
                .to_string(),
        );
    };
    let loc = Location {
        file: file_path.to_string_lossy().to_string(),
        line: draft.line as usize,
        column: draft.column as usize,
        name: draft.name.clone(),
    };
    let (after_text, after_hash) = match apply_edit(&disk.text, &loc, &op) {
        EditResult::Ok { text, hash, .. } => (text, hash),
        EditResult::Err { reason } => return Err(reason),
    };
    write_file_atomic(&file_path, &after_text)
        .map_err(|err| format!("Could not write restored draft: {err}"))?;
    history.record(NewChange {
        file: file_path.to_string_lossy().to_string(),
        before: disk.text,
        after: after_text,
        before_hash: disk.hash,
        after_hash: after_hash.clone(),
        label: "Restore draft".to_string(),
        run_id: None,
        created: false,
        root: Some(site_root.to_string_lossy().to_string()),
        rollback: None,
    });
    Ok(after_hash)
}

/// Restores one crash-recovery draft and removes it only after the edit succeeds.
#[tauri::command]
pub async fn cauldron_restore_draft(
    app: AppHandle,
    state: State<'_, AppState>,
    draft: Draft,
) -> Result<Value, String> {
    let apply_res = {
        let mut guard = state.inner.lock().await;
        let Some(site_root_str) = guard.site.as_ref().map(|s| s.root.clone()) else {
            return Ok(json!({ "ok": false, "problem": "No site is currently open." }));
        };
        let site_root = PathBuf::from(&site_root_str);
        apply_single_draft(&site_root, &mut guard.history, &draft, None).map(|_| site_root_str)
    };
    match apply_res {
        Ok(active) => {
            let mut remaining = match load_drafts_checked(Some(&app), &state.user_data_dir, &active)
            {
                Ok(list) => list,
                Err(problem) => return Ok(json!({ "ok": false, "problem": problem })),
            };
            remaining.retain(|item| item.key != draft.key);
            if remaining.is_empty() {
                let _ = clear_drafts(&state.user_data_dir, &active);
            } else {
                let _ = save_drafts(&state.user_data_dir, &active, &remaining);
            }
            let _ = app.emit_to("main", "cauldron:drafts", json!({ "drafts": remaining }));
            state.emit_history(&app).await;
            Ok(json!({ "ok": true }))
        }
        Err(problem) => Ok(json!({ "ok": false, "problem": problem })),
    }
}

/// Restores all crash-recovery drafts through checked write paths, preserving any that fail.
#[tauri::command]
pub async fn cauldron_restore_all_drafts(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Value, String> {
    let (active, queued, restored_keys, restored, failed, first_problem) = {
        let mut guard = state.inner.lock().await;
        let Some(site_root_str) = guard.site.as_ref().map(|s| s.root.clone()) else {
            return Ok(json!({
                "ok": false,
                "restored": 0,
                "failed": 0,
                "problem": "No site is currently open.",
            }));
        };
        let queued = match load_drafts_checked(Some(&app), &state.user_data_dir, &site_root_str) {
            Ok(list) => list,
            Err(problem) => {
                return Ok(json!({
                    "ok": false,
                    "restored": 0,
                    "failed": 0,
                    "problem": problem,
                }));
            }
        };
        if queued.is_empty() {
            return Ok(json!({ "ok": true, "restored": 0, "failed": 0 }));
        }
        let site_root = PathBuf::from(&site_root_str);
        let planned = plan_batch_draft_restores(&site_root, &queued);
        let mut carried_hashes: HashMap<(PathBuf, String), String> = HashMap::new();
        let mut restored_keys: HashSet<String> = HashSet::new();
        let mut restored = 0_usize;
        let mut failed = 0_usize;
        let mut first_problem: Option<String> = None;

        for draft in &planned {
            let key_opt = resolve_draft_path(&site_root, &draft.file)
                .and_then(|p| draft.base_hash.as_ref().map(|h| (p, h.clone())));
            let carried = key_opt
                .as_ref()
                .and_then(|k| carried_hashes.get(k).map(String::as_str));
            match apply_single_draft(&site_root, &mut guard.history, draft, carried) {
                Ok(new_hash) => {
                    restored += 1;
                    restored_keys.insert(draft.key.clone());
                    if let Some(k) = key_opt {
                        carried_hashes.insert(k, new_hash);
                    }
                }
                Err(err) => {
                    failed += 1;
                    if first_problem.is_none() {
                        first_problem = Some(err);
                    }
                }
            }
        }
        (
            site_root_str,
            queued,
            restored_keys,
            restored,
            failed,
            first_problem,
        )
    };

    if restored > 0 {
        let remaining: Vec<Draft> = queued
            .into_iter()
            .filter(|d| !restored_keys.contains(&d.key))
            .collect();
        if remaining.is_empty() {
            let _ = clear_drafts(&state.user_data_dir, &active);
        } else {
            let _ = save_drafts(&state.user_data_dir, &active, &remaining);
        }
        let _ = app.emit_to("main", "cauldron:drafts", json!({ "drafts": remaining }));
        state.emit_history(&app).await;
    }

    if failed == 0 {
        Ok(json!({ "ok": true, "restored": restored, "failed": 0 }))
    } else {
        Ok(json!({
            "ok": false,
            "restored": restored,
            "failed": failed,
            "problem": first_problem.unwrap_or_else(|| "Some drafts could not be restored.".to_string()),
        }))
    }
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
    app: AppHandle,
    state: State<'_, AppState>,
    payload: ReorderSectionsPayload,
) -> Result<Value, String> {
    Ok(mutate_page_sections(
        &app,
        &state,
        &payload.page,
        &payload.base_hash,
        "Reorder sections",
        |src, _| {
            reorder_sections_in_text(src, payload.from_index, payload.to_index)
                .map_err(|e| e.to_string())
        },
    )
    .await)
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
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SectionIndexPayload,
) -> Result<Value, String> {
    Ok(mutate_page_sections(
        &app,
        &state,
        &payload.page,
        &payload.base_hash,
        "Delete section",
        |src, _| delete_section_in_text(src, payload.section_index).map_err(|e| e.to_string()),
    )
    .await)
}

/// Duplicates a section on a page with hash verification.
#[tauri::command]
pub async fn cauldron_duplicate_page_section(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SectionIndexPayload,
) -> Result<Value, String> {
    Ok(mutate_page_sections(
        &app,
        &state,
        &payload.page,
        &payload.base_hash,
        "Duplicate section",
        |src, _| duplicate_section_in_text(src, payload.section_index).map_err(|e| e.to_string()),
    )
    .await)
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
    app: AppHandle,
    state: State<'_, AppState>,
    payload: SectionAnchorPayload,
) -> Result<Value, String> {
    let opt = if payload.anchor_id.trim().is_empty() {
        None
    } else {
        Some(payload.anchor_id.as_str())
    };
    Ok(mutate_page_sections(
        &app,
        &state,
        &payload.page,
        &payload.base_hash,
        "Set section anchor",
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
    app: AppHandle,
    state: State<'_, AppState>,
    payload: InsertSectionPayload,
) -> Result<Value, String> {
    let snippet = payload
        .section_code
        .unwrap_or_else(|| "<section>\n  <h2>New section</h2>\n</section>".to_string());
    let after = usize::try_from(payload.after_index).ok();
    Ok(mutate_page_sections(
        &app,
        &state,
        &payload.page,
        &payload.base_hash,
        "Insert section",
        |src, _| insert_section_in_text(src, after, &snippet).map_err(|e| e.to_string()),
    )
    .await)
}

fn apply_section_mutation_to_disk<F>(
    site_root: &Path,
    history: &mut History,
    page: &str,
    base_hash: &str,
    label: &str,
    transform: F,
) -> Result<Value, Value>
where
    F: FnOnce(&str, &str) -> Result<String, String>,
{
    let Ok(file) = resolve_page_file(site_root, page) else {
        return Err(json!({ "ok": false, "problem": format!("Could not resolve page: {page}") }));
    };
    let Ok(before) = read_file(&file) else {
        return Err(json!({ "ok": false, "problem": "Could not read page file." }));
    };
    if before.hash != base_hash {
        return Err(
            json!({ "ok": false, "problem": "Page changed on disk. Refresh and try again." }),
        );
    }
    let file_str = file.to_string_lossy().to_string();
    let after = match transform(&before.text, &file_str) {
        Ok(next) => next,
        Err(problem) => return Err(json!({ "ok": false, "problem": problem })),
    };
    if let Err(err) = write_file_atomic(&file, &after) {
        return Err(json!({ "ok": false, "problem": err.to_string() }));
    }
    let after_hash = hash_of(&after);
    history.record(NewChange {
        file: file_str.clone(),
        before: before.text,
        after: after.clone(),
        before_hash: before.hash,
        after_hash: after_hash.clone(),
        label: label.to_string(),
        run_id: None,
        created: false,
        root: Some(site_root.to_string_lossy().to_string()),
        rollback: None,
    });
    let sections: Vec<PageSection> = find_section_blocks(&after)
        .into_iter()
        .map(|s| s.info)
        .collect();
    Ok(json!({
        "ok": true,
        "sections": sections,
        "hash": after_hash,
        "file": file_str,
    }))
}

async fn mutate_page_sections<F>(
    app: &AppHandle,
    state: &AppState,
    page: &str,
    base_hash: &str,
    label: &str,
    transform: F,
) -> Value
where
    F: FnOnce(&str, &str) -> Result<String, String>,
{
    let (result, refreshed, emit_sel) = {
        let mut guard = state.inner.lock().await;
        let Some(site_root) = guard.site.as_ref().map(|s| PathBuf::from(&s.root)) else {
            return json!({ "ok": false, "problem": "No site is currently open." });
        };
        match apply_section_mutation_to_disk(
            &site_root,
            &mut guard.history,
            page,
            base_hash,
            label,
            transform,
        ) {
            Ok(ok_json) => {
                let target_file = ok_json.get("file").and_then(Value::as_str);
                let should_refresh = target_file
                    .is_some_and(|tf| guard.selection.as_ref().is_some_and(|s| s.file == tf));
                let sel = if should_refresh {
                    refresh_selection_from_disk(&mut guard)
                } else {
                    None
                };
                (ok_json, sel, should_refresh)
            }
            Err(err_json) => (err_json, None, false),
        }
    };
    if result.get("ok").and_then(Value::as_bool) == Some(true) {
        state.emit_history(app).await;
        if emit_sel {
            let payload = refreshed.map_or(Value::Null, |s| json!(s));
            let _ = app.emit_to("main", "cauldron:selection", payload);
        }
    }
    result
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
    /// Save payload (`{ field, value, schemaHash }`, `{ text, schemaHash }`, or field map).
    pub change: BTreeMap<String, String>,
    /// When true, write a backup copy of disk content and save over a hash mismatch.
    #[serde(default)]
    pub keep_mine: bool,
}

fn write_conflict_copy(site_root: &Path, full: &Path, disk_text: &str) -> Result<String, String> {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0_u128, |d| d.as_millis());
    let stem = full.file_stem().and_then(|s| s.to_str()).unwrap_or("entry");
    let ext = full.extension().and_then(|s| s.to_str()).unwrap_or("md");
    let copy_name = format!("{stem}.conflict-{stamp}.{ext}");
    let copy_path = full.with_file_name(copy_name);
    write_file_atomic(&copy_path, disk_text)
        .map_err(|err| format!("Could not save conflict copy: {err}"))?;
    Ok(relative_to_root(site_root, &copy_path.to_string_lossy()))
}

fn save_content_entry(site_root: &Path, payload: &SaveEntryPayload) -> Value {
    let rel = relative_to_root(site_root, &payload.file);
    let full = site_root.join(&rel);
    if !is_inside(site_root, &full) {
        return json!({ "ok": false, "problem": "Content entry is outside the site." });
    }
    let live_schema = compute_schema_hash(site_root);
    let supplied_schema = payload
        .schema_hash
        .as_deref()
        .or_else(|| payload.change.get("schemaHash").map(String::as_str));
    if let Some(expected) = supplied_schema
        && expected != live_schema
    {
        return json!({
            "ok": false,
            "problem": "The content schema changed on disk. Reload before saving.",
        });
    }

    if let Some(full_text) = payload.change.get("text") {
        let Ok(disk) = read_file(&full) else {
            return json!({ "ok": false, "problem": "Could not read content file." });
        };
        let mut conflict_copy: Option<String> = None;
        if disk.hash != payload.base_hash {
            if !payload.keep_mine {
                return json!({ "ok": false, "conflict": true, "problem": "Entry changed on disk." });
            }
            match write_conflict_copy(site_root, &full, &disk.text) {
                Ok(copy_rel) => conflict_copy = Some(copy_rel),
                Err(problem) => return json!({ "ok": false, "problem": problem }),
            }
        }
        if let Err(err) = write_file_atomic(&full, full_text) {
            return json!({ "ok": false, "problem": err.to_string() });
        }
        let hash = hash_of(full_text);
        return if let Some(copy) = conflict_copy {
            json!({ "ok": true, "hash": hash, "conflictCopy": copy })
        } else {
            json!({ "ok": true, "hash": hash })
        };
    }

    let updates = if let Some(field) = payload.change.get("field") {
        if field.trim().is_empty() {
            return json!({ "ok": false, "problem": "Missing content field name." });
        }
        let Some(value) = payload.change.get("value") else {
            return json!({ "ok": false, "problem": "Missing content field value." });
        };
        let mut map = BTreeMap::new();
        map.insert(field.clone(), value.clone());
        map
    } else {
        let mut map = payload.change.clone();
        map.remove("schemaHash");
        if map.is_empty() {
            return json!({ "ok": false, "problem": "No content changes were provided." });
        }
        map
    };

    match save_entry_fields(site_root, &rel, &payload.base_hash, &live_schema, &updates) {
        Ok(hash) => json!({ "ok": true, "hash": hash }),
        Err(cauldron_edit::EditError::Conflict { disk_text, .. }) if payload.keep_mine => {
            let copy_rel = match write_conflict_copy(site_root, &full, &disk_text) {
                Ok(c) => c,
                Err(problem) => return json!({ "ok": false, "problem": problem }),
            };
            let current_hash = hash_of(&disk_text);
            match save_entry_fields(site_root, &rel, &current_hash, &live_schema, &updates) {
                Ok(hash) => json!({ "ok": true, "hash": hash, "conflictCopy": copy_rel }),
                Err(err) => json!({ "ok": false, "problem": err.to_string() }),
            }
        }
        Err(cauldron_edit::EditError::Conflict { .. }) => {
            json!({ "ok": false, "conflict": true, "problem": "Entry changed on disk." })
        }
        Err(err) => json!({ "ok": false, "problem": err.to_string() }),
    }
}

/// Saves content collection frontmatter fields or full entry text safely via `cauldron-edit::content`.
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
    Ok(save_content_entry(&site_root, &payload))
}

fn seo_list_value(site_root: &Path) -> Value {
    let entries = list_seo_pages(site_root);
    let images = list_public_images(site_root);
    json!({ "entries": entries, "images": images })
}

fn seo_read_value(site_root: &Path, file: &str) -> Value {
    let rel = relative_to_root(site_root, file);
    match read_page_seo(site_root, &rel) {
        Ok(detail) => serde_json::to_value(detail).unwrap_or_else(
            |err| json!({ "problem": format!("Could not serialize SEO detail: {err}") }),
        ),
        Err(err) => json!({ "problem": err.to_string() }),
    }
}

fn seo_save_value(site_root: &Path, payload: &SeoSavePayload) -> Value {
    let rel = relative_to_root(site_root, &payload.file);
    match write_page_seo_changes(site_root, &rel, &payload.base_hash, &payload.changes) {
        Ok(_) => {
            let entry = seo_read_value(site_root, &rel);
            json!({ "ok": true, "entry": entry })
        }
        Err(cauldron_edit::EditError::Conflict { .. }) => {
            json!({ "ok": false, "conflict": true, "problem": "File changed on disk." })
        }
        Err(err) => json!({ "ok": false, "problem": err.to_string() }),
    }
}

/// Lists SEO summaries for all pages and public image suggestions in the open site.
#[tauri::command]
pub async fn cauldron_seo_list(state: State<'_, AppState>) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "entries": [], "images": [] }));
    };
    Ok(seo_list_value(&site_root))
}

/// Reads SEO detail for a specific page file, including `layoutFile`, `inherited`, and `locked`.
#[tauri::command]
pub async fn cauldron_seo_read(state: State<'_, AppState>, file: String) -> Result<Value, String> {
    let root = {
        let guard = state.inner.lock().await;
        guard.site.as_ref().map(|s| PathBuf::from(&s.root))
    };
    let Some(site_root) = root else {
        return Ok(json!({ "problem": "No site is currently open." }));
    };
    Ok(seo_read_value(&site_root, &file))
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
    pub changes: SeoChanges,
}

/// Updates SEO metadata safely with hash checking, lock enforcement, and expression preservation.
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
    Ok(seo_save_value(&site_root, &payload))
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

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "cauldron-edit-test-{label}-{}",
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

    #[test]
    fn restore_draft_applies_edit_and_refuses_stale_hash() {
        let tmp = TempDirGuard::new("draft");
        let page = tmp.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let initial = "<main>\n  <h1>Old Heading</h1>\n  <p>Old Body</p>\n</main>\n";
        std::fs::write(&page, initial).unwrap();
        let base_hash = hash_of(initial);
        let mut history = History::new();

        // Stale draft must fail without modifying the file.
        let stale = Draft {
            key: "stale".to_string(),
            file: "src/pages/index.astro".to_string(),
            line: 2,
            column: 3,
            name: "h1".to_string(),
            field: "text".to_string(),
            value: "Should Not Write".to_string(),
            base_hash: Some("wronghash".to_string()),
            schema_hash: None,
            saved_at: "2026-12-26T00:00:00Z".to_string(),
        };
        assert!(apply_single_draft(tmp.path(), &mut history, &stale, None).is_err());
        assert_eq!(std::fs::read_to_string(&page).unwrap(), initial);

        // Multi-draft batch on the same snapshot applies bottom-to-top cleanly.
        let d_h1 = Draft {
            key: "h1".to_string(),
            file: "src/pages/index.astro".to_string(),
            line: 2,
            column: 3,
            name: "h1".to_string(),
            field: "text".to_string(),
            value: "New Heading".to_string(),
            base_hash: Some(base_hash.clone()),
            schema_hash: None,
            saved_at: "2026-12-26T00:00:00Z".to_string(),
        };
        let d_p = Draft {
            key: "p".to_string(),
            file: "src/pages/index.astro".to_string(),
            line: 3,
            column: 3,
            name: "p".to_string(),
            field: "text".to_string(),
            value: "New Body".to_string(),
            base_hash: Some(base_hash),
            schema_hash: None,
            saved_at: "2026-12-26T00:00:00Z".to_string(),
        };
        let planned = plan_batch_draft_restores(tmp.path(), &[d_h1, d_p]);
        let mut carried: Option<String> = None;
        for d in &planned {
            carried = Some(
                apply_single_draft(tmp.path(), &mut history, d, carried.as_deref())
                    .expect("draft applies"),
            );
        }
        let after = std::fs::read_to_string(&page).unwrap();
        assert!(after.contains("<h1>New Heading</h1>"));
        assert!(after.contains("<p>New Body</p>"));
    }

    #[test]
    fn responsive_style_writes_media_query_and_layout_import_and_removes_property() {
        let tmp = TempDirGuard::new("responsive");
        let layouts = tmp.path().join("src/layouts");
        let pages = tmp.path().join("src/pages");
        std::fs::create_dir_all(&layouts).unwrap();
        std::fs::create_dir_all(&pages).unwrap();
        std::fs::create_dir_all(tmp.path().join("cauldron")).unwrap();
        std::fs::write(tmp.path().join("cauldron/tokens.css"), ":root {}").unwrap();
        std::fs::write(
            layouts.join("Base.astro"),
            "---\nimport '../../cauldron/tokens.css';\n---\n<html><body><slot /></body></html>\n",
        )
        .unwrap();
        let page_path = pages.join("index.astro");
        let page_src = "---\nimport Base from '../layouts/Base.astro';\n---\n<Base>\n  <h1>Hello</h1>\n</Base>\n";
        std::fs::write(&page_path, page_src).unwrap();

        let sel = ActiveSelection {
            id: "sel-1".to_string(),
            base_hash: hash_of(page_src),
            file: page_path.to_string_lossy().to_string(),
            line: 5,
            column: 3,
            name: "h1".to_string(),
            text: "Hello".to_string(),
            text_editable: true,
            text_edit_reason: None,
            attributes: Vec::new(),
            style: BTreeMap::new(),
            responsive_id: None,
            responsive_styles: None,
            page_url: "http://127.0.0.1:4321/".to_string(),
            dom_path: "h1".to_string(),
            history: HistoryFlags::default(),
        };
        let mut history = History::new();
        let mut props = BTreeMap::new();
        props.insert("font-size".to_string(), "24px".to_string());

        let (updated, conflict) = apply_responsive_style_to_disk(
            tmp.path(),
            &mut history,
            &sel,
            ResponsiveBreakpoint::Phone,
            &props,
            false,
        )
        .expect("phone edit");
        assert!(conflict.is_none());
        let rid = updated.responsive_id.clone().expect("responsive_id set");
        assert_eq!(
            updated
                .responsive_styles
                .as_ref()
                .and_then(|m| m.phone.get("font-size"))
                .map(String::as_str),
            Some("24px")
        );

        let css = std::fs::read_to_string(tmp.path().join("cauldron/responsive.css")).unwrap();
        assert!(css.contains("@media (max-width: 375px)"));
        assert!(css.contains(&format!("[data-cauldron-r=\"{rid}\"]")));
        assert!(css.contains("font-size: 24px !important;"));

        let layout = std::fs::read_to_string(layouts.join("Base.astro")).unwrap();
        assert!(layout.contains("cauldron/responsive.css"));

        let page_after = std::fs::read_to_string(&page_path).unwrap();
        assert!(page_after.contains(&format!("data-cauldron-r=\"{rid}\"")));
        assert!(!page_after.contains("style="));

        // Removing the property clears it from responsive.css cleanly.
        let mut clear = BTreeMap::new();
        clear.insert("font-size".to_string(), String::new());
        let (cleared, _) = apply_responsive_style_to_disk(
            tmp.path(),
            &mut history,
            &updated,
            ResponsiveBreakpoint::Phone,
            &clear,
            false,
        )
        .expect("clear phone edit");
        assert!(
            cleared
                .responsive_styles
                .as_ref()
                .is_none_or(|m| m.phone.is_empty())
        );
    }

    #[test]
    fn save_content_entry_decodes_field_and_text_payloads_and_checks_schema() {
        let tmp = TempDirGuard::new("content-save");
        let entry_path = tmp.path().join("src/content/posts/hello.md");
        std::fs::create_dir_all(entry_path.parent().unwrap()).unwrap();
        let initial = "---\ntitle: \"Old Title\"\n---\nBody copy.\n";
        std::fs::write(&entry_path, initial).unwrap();
        let base_hash = hash_of(initial);
        let schema = compute_schema_hash(tmp.path());

        // Single-field payload from ContentPanel updates `title` without adding literal keys.
        let mut change = BTreeMap::new();
        change.insert("field".to_string(), "title".to_string());
        change.insert("value".to_string(), "Updated Title".to_string());
        change.insert("schemaHash".to_string(), schema.clone());
        let res = save_content_entry(
            tmp.path(),
            &SaveEntryPayload {
                file: "src/content/posts/hello.md".to_string(),
                base_hash,
                schema_hash: None,
                change,
                keep_mine: false,
            },
        );
        assert_eq!(res.get("ok").and_then(Value::as_bool), Some(true), "{res}");
        let after_field = std::fs::read_to_string(&entry_path).unwrap();
        assert!(
            after_field.contains("title: Updated Title")
                || after_field.contains("title: \"Updated Title\"")
        );
        assert!(!after_field.contains("field:"));
        assert!(!after_field.contains("value:"));
        assert!(!after_field.contains("schemaHash:"));

        // Schema mismatch is refused.
        let mut bad_schema = BTreeMap::new();
        bad_schema.insert("field".to_string(), "title".to_string());
        bad_schema.insert("value".to_string(), "Nope".to_string());
        bad_schema.insert("schemaHash".to_string(), "wrong-schema".to_string());
        let refused = save_content_entry(
            tmp.path(),
            &SaveEntryPayload {
                file: "src/content/posts/hello.md".to_string(),
                base_hash: hash_of(&after_field),
                schema_hash: None,
                change: bad_schema,
                keep_mine: false,
            },
        );
        assert_eq!(refused.get("ok").and_then(Value::as_bool), Some(false));

        // Whole-text conflict without keep_mine returns conflict; with keep_mine writes backup copy.
        let mut text_change = BTreeMap::new();
        text_change.insert(
            "text".to_string(),
            "---\ntitle: \"Mine\"\n---\nNew body.\n".to_string(),
        );
        text_change.insert("schemaHash".to_string(), schema);
        let conflict = save_content_entry(
            tmp.path(),
            &SaveEntryPayload {
                file: "src/content/posts/hello.md".to_string(),
                base_hash: "stale-hash".to_string(),
                schema_hash: None,
                change: text_change.clone(),
                keep_mine: false,
            },
        );
        assert_eq!(
            conflict.get("conflict").and_then(Value::as_bool),
            Some(true)
        );

        let forced = save_content_entry(
            tmp.path(),
            &SaveEntryPayload {
                file: "src/content/posts/hello.md".to_string(),
                base_hash: "stale-hash".to_string(),
                schema_hash: None,
                change: text_change,
                keep_mine: true,
            },
        );
        assert_eq!(
            forced.get("ok").and_then(Value::as_bool),
            Some(true),
            "{forced}"
        );
        let copy_rel = forced
            .get("conflictCopy")
            .and_then(Value::as_str)
            .expect("conflict copy path");
        assert!(tmp.path().join(copy_rel).exists());
        assert!(
            std::fs::read_to_string(&entry_path)
                .unwrap()
                .contains("New body.")
        );
    }

    #[test]
    fn section_mutation_records_undo_history_and_undo_restores_page() {
        let tmp = TempDirGuard::new("section-undo");
        let page = tmp.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let initial = "<main>\n  <section><h2>One</h2></section>\n  <section><h2>Two</h2></section>\n</main>\n";
        std::fs::write(&page, initial).unwrap();
        let mut history = History::new();

        let res = apply_section_mutation_to_disk(
            tmp.path(),
            &mut history,
            "/",
            &hash_of(initial),
            "Delete section",
            |src, _| delete_section_in_text(src, 1).map_err(|e| e.to_string()),
        )
        .expect("delete section");
        assert_eq!(res.get("ok").and_then(Value::as_bool), Some(true));
        assert!(history.state().can_undo);
        assert!(!std::fs::read_to_string(&page).unwrap().contains("Two"));

        let undone = history.undo();
        assert!(undone.ok);
        assert_eq!(std::fs::read_to_string(&page).unwrap(), initial);
    }

    #[test]
    fn undo_and_redo_refresh_active_selection_snapshot_and_hash() {
        let tmp = TempDirGuard::new("sel-undo");
        let page = tmp.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let initial = "<main>\n  <h1>Original</h1>\n</main>\n";
        std::fs::write(&page, initial).unwrap();

        let mut inner = InnerState {
            site: Some(cauldron_core::Site {
                root: tmp.path().to_string_lossy().to_string(),
                name: "Demo".to_string(),
                astro_version: "7.4.7".to_string(),
                package_manager: cauldron_core::PackageManager::Npm,
                has_dependencies: true,
                missing_packages: None,
                build_error: None,
            }),
            selection: Some(ActiveSelection {
                id: "s1".to_string(),
                base_hash: hash_of(initial),
                file: page.to_string_lossy().to_string(),
                line: 2,
                column: 3,
                name: "h1".to_string(),
                text: "Original".to_string(),
                text_editable: true,
                text_edit_reason: None,
                attributes: Vec::new(),
                style: BTreeMap::new(),
                responsive_id: None,
                responsive_styles: None,
                page_url: "http://127.0.0.1:4321/".to_string(),
                dom_path: "h1".to_string(),
                history: HistoryFlags::default(),
            }),
            ..InnerState::default()
        };

        let edited_text = "<main>\n  <h1>Updated</h1>\n</main>\n";
        std::fs::write(&page, edited_text).unwrap();
        inner.history.record(NewChange {
            file: page.to_string_lossy().to_string(),
            before: initial.to_string(),
            after: edited_text.to_string(),
            before_hash: hash_of(initial),
            after_hash: hash_of(edited_text),
            label: "Edit text".to_string(),
            run_id: None,
            created: false,
            root: Some(tmp.path().to_string_lossy().to_string()),
            rollback: None,
        });

        let after_edit = refresh_selection_from_disk(&mut inner).expect("selection after edit");
        assert_eq!(after_edit.text, "Updated");
        assert_eq!(after_edit.base_hash, hash_of(edited_text));

        assert!(inner.history.undo().ok);
        let after_undo = refresh_selection_from_disk(&mut inner).expect("selection after undo");
        assert_eq!(after_undo.text, "Original");
        assert_eq!(after_undo.base_hash, hash_of(initial));

        assert!(inner.history.redo().ok);
        let after_redo = refresh_selection_from_disk(&mut inner).expect("selection after redo");
        assert_eq!(after_redo.text, "Updated");
        assert_eq!(after_redo.base_hash, hash_of(edited_text));
    }

    #[test]
    fn seo_commands_return_layout_metadata_images_and_preserve_dynamic_head() {
        let tmp = TempDirGuard::new("seo-cmds");
        let layout = tmp.path().join("src/layouts/Base.astro");
        let layout_page = tmp.path().join("src/pages/about.astro");
        let head_page = tmp.path().join("src/pages/index.astro");
        let pub_img = tmp.path().join("public/images/og.webp");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(layout_page.parent().unwrap()).unwrap();
        std::fs::create_dir_all(pub_img.parent().unwrap()).unwrap();
        std::fs::write(&pub_img, b"webp").unwrap();

        std::fs::write(
            &layout,
            "---\nconst { title } = Astro.props;\n---\n<!doctype html><html><head>\n  <title>{title}</title>\n  <meta name=\"description\" content=\"Site default\" />\n</head><body><slot /></body></html>\n",
        )
        .unwrap();
        std::fs::write(
            &layout_page,
            "---\nimport Base from '../layouts/Base.astro';\n---\n<Base title=\"About\">\n  <main><h1>About</h1></main>\n</Base>\n",
        )
        .unwrap();
        let head_src = "---\nconst dynamicTitle = 'Dyn';\n---\n<!doctype html><html><head>\n  <title>{dynamicTitle}</title>\n  <meta name=\"description\" content=\"Old\" />\n</head><body></body></html>\n";
        std::fs::write(&head_page, head_src).unwrap();

        let listed = seo_list_value(tmp.path());
        assert_eq!(listed["images"], json!(["/images/og.webp"]));
        assert_eq!(listed["entries"].as_array().unwrap().len(), 2);

        let about_detail = seo_read_value(tmp.path(), "src/pages/about.astro");
        assert_eq!(about_detail["layoutFile"], json!("src/layouts/Base.astro"));
        assert_eq!(about_detail["fields"]["title"]["value"], json!("About"));
        assert!(about_detail["fields"]["title"]["locked"].is_null());
        assert_eq!(
            about_detail["fields"]["description"]["inherited"],
            json!("Site default")
        );
        assert!(
            about_detail["fields"]["description"]["locked"]
                .as_str()
                .is_some_and(|s| s.starts_with("set by code in src/layouts/Base.astro:"))
        );

        let index_detail = seo_read_value(tmp.path(), "src/pages/index.astro");
        assert!(index_detail.get("layoutFile").is_some());
        assert!(index_detail["layoutFile"].is_null());
        assert!(
            index_detail["fields"]["title"]["locked"]
                .as_str()
                .is_some_and(|s| s.starts_with("set by code in src/pages/index.astro:"))
        );

        let save_res = seo_save_value(
            tmp.path(),
            &SeoSavePayload {
                file: "src/pages/index.astro".to_string(),
                base_hash: hash_of(head_src),
                changes: SeoChanges {
                    description: Some("Updated desc".to_string()),
                    ..SeoChanges::default()
                },
            },
        );
        assert_eq!(save_res["ok"], json!(true));
        let disk_after = std::fs::read_to_string(&head_page).unwrap();
        assert!(disk_after.contains("<title>{dynamicTitle}</title>"));
        assert!(disk_after.contains("<meta name=\"description\" content=\"Updated desc\" />"));
        assert_eq!(
            save_res["entry"]["fields"]["description"]["value"],
            json!("Updated desc")
        );
    }

    #[test]
    fn sunday_table_seo_reads_unescaped_titles_for_special_site_names() {
        let tmp = TempDirGuard::new("seo-starter-titles");
        let files = cauldron_catalogue::starter_files("sunday-table", "Bread & \"Butter\"");
        for (rel, content) in files {
            let full = tmp.path().join(rel);
            if let Some(parent) = full.parent() {
                std::fs::create_dir_all(parent).unwrap();
            }
            std::fs::write(full, content).unwrap();
        }

        let index = seo_read_value(tmp.path(), "src/pages/index.astro");
        assert_eq!(
            index["fields"]["title"]["value"],
            json!("Bread & \"Butter\" — Cafe & Bakery")
        );
        let visit = seo_read_value(tmp.path(), "src/pages/visit.astro");
        assert_eq!(
            visit["fields"]["title"]["value"],
            json!("Visit & Hours — Bread & \"Butter\"")
        );
    }

    #[test]
    fn text_edit_script_only_allows_undo_and_redo() {
        assert_eq!(
            text_edit_script("undo"),
            Some("document.execCommand('undo');")
        );
        assert_eq!(
            text_edit_script("redo"),
            Some("document.execCommand('redo');")
        );
        assert_eq!(text_edit_script("delete"), None);
        assert_eq!(text_edit_script(""), None);
    }

    #[test]
    fn restore_content_raw_text_draft_writes_full_entry_and_preserves_text_field_drafts() {
        let tmp = TempDirGuard::new("restore-content-text");
        let entry_path = tmp.path().join("src/content/posts/hello.md");
        std::fs::create_dir_all(entry_path.parent().unwrap()).unwrap();
        let original = "---\ntitle: Hello\ntext: Old field value\n---\n\nOriginal body.\n";
        std::fs::write(&entry_path, original).unwrap();
        let schema_hash = compute_schema_hash(tmp.path());

        // A draft for a frontmatter field literally named `text` must update only that field.
        let field_draft = Draft {
            key: "content:src/content/posts/hello.md:text".to_string(),
            file: "src/content/posts/hello.md".to_string(),
            line: 1,
            column: 1,
            name: "content".to_string(),
            field: "content:text".to_string(),
            value: "New field value".to_string(),
            base_hash: Some(hash_of(original)),
            schema_hash: Some(schema_hash.clone()),
            saved_at: "1".to_string(),
        };
        let mut history = History::new();
        let after_field_hash =
            apply_single_draft(tmp.path(), &mut history, &field_draft, None).unwrap();
        let after_field = std::fs::read_to_string(&entry_path).unwrap();
        assert!(after_field.contains("title: Hello"));
        assert!(
            after_field.contains("text: New field value")
                || after_field.contains("text: \"New field value\"")
                || after_field.contains("text: 'New field value'"),
            "unexpected after_field: {after_field}"
        );
        assert!(after_field.contains("Original body."));

        // A whole-file plain-text draft uses the distinct `__raw_text__` discriminator.
        let updated = "---\ntitle: Hello Updated\n---\n\nRestored full body.\n";
        let raw_draft = Draft {
            key: "content:src/content/posts/hello.md:__raw_text__".to_string(),
            file: "src/content/posts/hello.md".to_string(),
            line: 1,
            column: 1,
            name: "content".to_string(),
            field: "content:__raw_text__".to_string(),
            value: updated.to_string(),
            base_hash: Some(after_field_hash),
            schema_hash: Some(schema_hash),
            saved_at: "2".to_string(),
        };
        let after_raw_hash =
            apply_single_draft(tmp.path(), &mut history, &raw_draft, None).unwrap();
        assert_eq!(after_raw_hash, hash_of(updated));
        assert_eq!(std::fs::read_to_string(&entry_path).unwrap(), updated);
        assert!(history.state().can_undo);
    }

    #[test]
    fn load_drafts_checked_refuses_corrupt_recovery_file() {
        let ud = TempDirGuard::new("drafts-ud");
        let site = TempDirGuard::new("drafts-site");
        let site_str = site.path().to_string_lossy().to_string();
        // Seed a non-empty draft so the recovery JSON file is created under `recovery/`.
        let seed = Draft {
            key: "k1".to_string(),
            file: "src/pages/index.astro".to_string(),
            line: 1,
            column: 1,
            name: "h1".to_string(),
            field: "text".to_string(),
            value: "Hi".to_string(),
            base_hash: None,
            schema_hash: None,
            saved_at: "1".to_string(),
        };
        save_drafts(ud.path(), &site_str, &[seed]).unwrap();
        let drafts_dir = ud.path().join("recovery");
        let entry = std::fs::read_dir(&drafts_dir)
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let corrupt = "{ not valid json";
        std::fs::write(&entry, corrupt).unwrap();

        let err = load_drafts_checked(None, ud.path(), &site_str);
        assert!(err.is_err());
        assert_eq!(std::fs::read_to_string(&entry).unwrap(), corrupt);
    }
}
