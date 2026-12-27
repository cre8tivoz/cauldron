//! Multi-file transactional undo/redo history with region merging and
//! compensating rollback on mid-group failures.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::files::{
    create_file_atomic, hash_bytes, hash_of, is_inside, write_bytes_atomic, write_file_atomic,
};

const CONTEXT_WINDOW: usize = 80;

/// Undo/redo availability flags pushed to the renderer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryState {
    /// Whether at least one change/group can be undone.
    pub can_undo: bool,
    /// Whether at least one undone change/group can be redone.
    pub can_redo: bool,
}

/// Optional raw pre-edit bytes for rolling back a partially applied transaction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackPayload {
    /// Original file bytes before the change, or `None` if the file did not exist.
    pub before_bytes: Option<Vec<u8>>,
}

/// A single recorded file edit in the undo/redo stack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    /// Unique change ID.
    pub id: String,
    /// Absolute path to the modified file.
    pub file: String,
    /// Text before the edit (empty when `created == true`).
    pub before: String,
    /// Text after the edit.
    pub after: String,
    /// SHA-256 of `before`.
    pub before_hash: String,
    /// SHA-256 of `after`.
    pub after_hash: String,
    /// Human-readable label shown in the history/undo UI.
    pub label: String,
    /// Unix epoch milliseconds when recorded.
    pub at: i64,
    /// Optional agent run ID owning this change.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    /// Shared group ID for multi-file atomic transactions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    /// Whether this edit created the file from scratch.
    #[serde(default)]
    pub created: bool,
    /// Optional site root path used for `is_inside` scope revalidation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub root: Option<String>,
    /// Optional rollback-only payload (removed from stack once undone).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rollback: Option<RollbackPayload>,
}

/// Input payload for recording a new edit (ID & timestamp filled automatically).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewChange {
    /// Absolute path to the file.
    pub file: String,
    /// Text before the edit.
    pub before: String,
    /// Text after the edit.
    pub after: String,
    /// SHA-256 of `before`.
    pub before_hash: String,
    /// SHA-256 of `after`.
    pub after_hash: String,
    /// Display label.
    pub label: String,
    /// Optional owning agent run ID.
    pub run_id: Option<String>,
    /// Whether the edit created the file.
    pub created: bool,
    /// Optional site root for containment verification.
    pub root: Option<String>,
    /// Optional rollback-only bytes payload.
    pub rollback: Option<RollbackPayload>,
}

/// A file modified by an `undo` or `redo` replay.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayedFile {
    /// Absolute path to the replayed file.
    pub file: String,
    /// Text on disk prior to replay (`None` if missing).
    pub before: Option<String>,
    /// Text written to disk by replay (`None` if removed).
    pub after: Option<String>,
}

/// Summary of an edit written since a timestamp (used for run outside-edit detection).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenEntry {
    /// Absolute file path.
    pub file: String,
    /// Hash before the edit (or `None` if created).
    pub before_hash: Option<String>,
    /// Hash after the edit (or `None` if removed).
    pub after_hash: Option<String>,
}

/// Outcome of an `undo` or `redo` invocation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayResult {
    /// Whether the undo/redo succeeded.
    pub ok: bool,
    /// Human-readable error message when `ok == false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// Files modified by this replay.
    #[serde(default)]
    pub replayed: Vec<ReplayedFile>,
    /// Label of the replayed change/group.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

#[derive(Debug, Clone)]
struct ReplayWriteRecord {
    at: i64,
    file: String,
    before_hash: Option<String>,
    after_hash: Option<String>,
}

/// Attempts to apply a single-region delta from `base` -> `wanted` onto `disk`
/// when `disk` has diverged elsewhere, requiring the 80-char left + right
/// surrounding context to match **uniquely** once in `disk`.
pub fn merge_region(base: &str, wanted: &str, disk: &str) -> Option<String> {
    if disk == base {
        return Some(wanted.to_string());
    }
    let base_chars: Vec<char> = base.chars().collect();
    let wanted_chars: Vec<char> = wanted.chars().collect();

    let mut prefix = 0;
    let max_prefix = base_chars.len().min(wanted_chars.len());
    while prefix < max_prefix && base_chars[prefix] == wanted_chars[prefix] {
        prefix += 1;
    }

    let mut suffix = 0;
    let max_suffix = (base_chars.len() - prefix).min(wanted_chars.len() - prefix);
    while suffix < max_suffix
        && base_chars[base_chars.len() - 1 - suffix]
            == wanted_chars[wanted_chars.len() - 1 - suffix]
    {
        suffix += 1;
    }

    let ctx_left_start = prefix.saturating_sub(CONTEXT_WINDOW);
    let base_mid_end = base_chars.len() - suffix;
    let ctx_right_end = (base_mid_end + CONTEXT_WINDOW).min(base_chars.len());

    let needle: String = base_chars[ctx_left_start..ctx_right_end].iter().collect();
    if needle.is_empty() {
        return None;
    }

    let first_char_len = needle.chars().next()?.len_utf8();
    let first_pos = disk.find(&needle)?;
    if disk[first_pos + first_char_len..].contains(&needle) {
        return None;
    }

    let left_ctx: String = base_chars[ctx_left_start..prefix].iter().collect();
    let wanted_mid: String = wanted_chars[prefix..wanted_chars.len() - suffix]
        .iter()
        .collect();
    let right_ctx: String = base_chars[base_mid_end..ctx_right_end].iter().collect();

    let mut out = String::with_capacity(disk.len() + wanted_mid.len());
    out.push_str(&disk[..first_pos]);
    out.push_str(&left_ctx);
    out.push_str(&wanted_mid);
    out.push_str(&right_ctx);
    out.push_str(&disk[first_pos + needle.len()..]);
    Some(out)
}

#[derive(Debug, Clone)]
struct PlannedStep {
    file: PathBuf,
    root: Option<PathBuf>,
    expected_disk_hash: Option<String>,
    target_content: Option<Vec<u8>>,
    before_bytes: Option<Vec<u8>>,
    before_text: Option<String>,
    after_text: Option<String>,
    use_exclusive_create: bool,
}

#[derive(Debug, Clone)]
struct AppliedSnapshot {
    file: PathBuf,
    root: Option<PathBuf>,
    written_hash: Option<String>,
    before_bytes: Option<Vec<u8>>,
}

/// Unbounded undo/redo stack for an open Astro site.
#[derive(Debug, Default)]
pub struct History {
    changes: Vec<Change>,
    cursor: usize,
    replay_writes: Vec<ReplayWriteRecord>,
}

impl History {
    /// Creates an empty history stack.
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns whether undo and redo actions are currently available.
    pub fn state(&self) -> HistoryState {
        HistoryState {
            can_undo: self.cursor > 0,
            can_redo: self.cursor < self.changes.len(),
        }
    }

    /// Lists all recorded changes currently in the stack.
    pub fn list(&self) -> &[Change] {
        &self.changes
    }

    /// Records a single edit, truncating any undone redo tail.
    pub fn record(&mut self, entry: NewChange) -> Change {
        self.changes.truncate(self.cursor);
        let change = Change {
            id: Uuid::new_v4().to_string(),
            file: entry.file,
            before: entry.before,
            after: entry.after,
            before_hash: entry.before_hash,
            after_hash: entry.after_hash,
            label: entry.label,
            at: Utc::now().timestamp_millis(),
            run_id: entry.run_id,
            group_id: None,
            created: entry.created,
            root: entry.root,
            rollback: entry.rollback,
        };
        self.changes.push(change.clone());
        self.cursor = self.changes.len();
        change
    }

    /// Records a multi-file atomic transaction group. A single-item slice is
    /// stored without a `groupId` just like [`Self::record`].
    pub fn record_group(&mut self, entries: Vec<NewChange>) -> Vec<Change> {
        if entries.is_empty() {
            return Vec::new();
        }
        self.changes.truncate(self.cursor);
        let at = Utc::now().timestamp_millis();
        let group_id = (entries.len() > 1).then(|| Uuid::new_v4().to_string());
        let mut recorded = Vec::with_capacity(entries.len());
        for entry in entries {
            let change = Change {
                id: Uuid::new_v4().to_string(),
                file: entry.file,
                before: entry.before,
                after: entry.after,
                before_hash: entry.before_hash,
                after_hash: entry.after_hash,
                label: entry.label,
                at,
                run_id: entry.run_id,
                group_id: group_id.clone(),
                created: entry.created,
                root: entry.root,
                rollback: entry.rollback,
            };
            self.changes.push(change.clone());
            recorded.push(change);
        }
        self.cursor = self.changes.len();
        recorded
    }

    /// Returns user-owned writes and replay writes occurring at or after `since_ms`.
    pub fn written_since(&self, since_ms: i64) -> Vec<WrittenEntry> {
        let mut out = Vec::new();
        for change in &self.changes[..self.cursor] {
            if change.at >= since_ms && change.run_id.is_none() {
                out.push(WrittenEntry {
                    file: change.file.clone(),
                    before_hash: if change.created {
                        None
                    } else {
                        Some(change.before_hash.clone())
                    },
                    after_hash: Some(change.after_hash.clone()),
                });
            }
        }
        for rw in &self.replay_writes {
            if rw.at >= since_ms {
                out.push(WrittenEntry {
                    file: rw.file.clone(),
                    before_hash: rw.before_hash.clone(),
                    after_hash: rw.after_hash.clone(),
                });
            }
        }
        out
    }

    /// Undoes the most recent change or contiguous transaction group.
    pub fn undo(&mut self) -> ReplayResult {
        if self.cursor == 0 {
            return ReplayResult {
                ok: false,
                problem: Some("Nothing to undo.".to_string()),
                replayed: Vec::new(),
                label: None,
            };
        }
        let end = self.cursor;
        let mut start = end - 1;
        if let Some(gid) = self.changes[start].group_id.clone() {
            while start > 0 && self.changes[start - 1].group_id.as_deref() == Some(gid.as_str()) {
                start -= 1;
            }
        }
        let group: Vec<Change> = self.changes[start..end].iter().rev().cloned().collect();
        let is_rollback_only = group.iter().any(|c| c.rollback.is_some());
        let label = group.first().map(|c| c.label.clone());

        let result = self.execute_replay(&group, true);
        if result.ok {
            self.cursor = start;
            if is_rollback_only {
                self.changes.drain(start..end);
            }
        }
        ReplayResult { label, ..result }
    }

    /// Redoes the next undone change or contiguous transaction group.
    pub fn redo(&mut self) -> ReplayResult {
        if self.cursor >= self.changes.len() {
            return ReplayResult {
                ok: false,
                problem: Some("Nothing to redo.".to_string()),
                replayed: Vec::new(),
                label: None,
            };
        }
        let start = self.cursor;
        let mut end = start + 1;
        if let Some(gid) = self.changes[start].group_id.clone() {
            while end < self.changes.len()
                && self.changes[end].group_id.as_deref() == Some(gid.as_str())
            {
                end += 1;
            }
        }
        let group: Vec<Change> = self.changes[start..end].to_vec();
        let label = group.first().map(|c| c.label.clone());

        let result = self.execute_replay(&group, false);
        if result.ok {
            self.cursor = end;
        }
        ReplayResult { label, ..result }
    }

    fn execute_replay(&mut self, group: &[Change], is_undo: bool) -> ReplayResult {
        let plans = match build_replay_plans(group, is_undo) {
            Ok(plans) => plans,
            Err(problem) => {
                return ReplayResult {
                    ok: false,
                    problem: Some(problem),
                    replayed: Vec::new(),
                    label: None,
                };
            }
        };

        let mut applied: Vec<AppliedSnapshot> = Vec::new();
        let mut replayed: Vec<ReplayedFile> = Vec::new();

        for plan in &plans {
            if let Err(problem) = apply_single_plan(plan, &mut applied, &mut replayed) {
                rollback_applied(&applied);
                return ReplayResult {
                    ok: false,
                    problem: Some(problem),
                    replayed: Vec::new(),
                    label: None,
                };
            }
        }

        let now = Utc::now().timestamp_millis();
        for item in &replayed {
            self.replay_writes.push(ReplayWriteRecord {
                at: now,
                file: item.file.clone(),
                before_hash: item.before.as_deref().map(hash_of),
                after_hash: item.after.as_deref().map(hash_of),
            });
        }

        ReplayResult {
            ok: true,
            problem: None,
            replayed,
            label: None,
        }
    }
}

fn read_disk_bytes(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("Could not read {}: {err}", path.display())),
    }
}

fn build_replay_plans(group: &[Change], is_undo: bool) -> Result<Vec<PlannedStep>, String> {
    // Track virtual disk state per file across multi-step groups touching the same file.
    let mut virtual_disk: HashMap<PathBuf, Option<Vec<u8>>> = HashMap::new();
    let mut initial_disk: HashMap<PathBuf, Option<Vec<u8>>> = HashMap::new();
    let mut order: Vec<(PathBuf, Option<PathBuf>, bool)> = Vec::new();

    for change in group {
        let file = PathBuf::from(&change.file);
        let root = change.root.as_deref().map(PathBuf::from);
        if let Some(ref root_path) = root
            && !is_inside(root_path, &file)
        {
            return Err(format!("Refused replay outside site root: {}", change.file));
        }

        if !virtual_disk.contains_key(&file) {
            let bytes = read_disk_bytes(&file)?;
            initial_disk.insert(file.clone(), bytes.clone());
            virtual_disk.insert(file.clone(), bytes);
        }
        let current_bytes = virtual_disk.get(&file).cloned().flatten();

        let (next_bytes, exclusive) =
            compute_step_target(change, current_bytes.as_deref(), is_undo)?;
        virtual_disk.insert(file.clone(), next_bytes);
        if !order.iter().any(|(p, _, _)| p == &file) {
            order.push((file, root, exclusive));
        }
    }

    let mut plans = Vec::with_capacity(order.len());
    for (file, root, use_exclusive_create) in order {
        let before_bytes = initial_disk.remove(&file).flatten();
        let target_content = virtual_disk.remove(&file).flatten();
        let expected_disk_hash = before_bytes.as_deref().map(hash_bytes);
        let before_text = before_bytes
            .as_deref()
            .and_then(|b| std::str::from_utf8(b).ok())
            .map(str::to_string);
        let after_text = target_content
            .as_deref()
            .and_then(|b| std::str::from_utf8(b).ok())
            .map(str::to_string);
        plans.push(PlannedStep {
            file,
            root,
            expected_disk_hash,
            target_content,
            before_bytes,
            before_text,
            after_text,
            use_exclusive_create,
        });
    }
    Ok(plans)
}

fn compute_step_target(
    change: &Change,
    current_bytes: Option<&[u8]>,
    is_undo: bool,
) -> Result<(Option<Vec<u8>>, bool), String> {
    if is_undo && let Some(ref rb) = change.rollback {
        let current_hash = current_bytes.map(hash_bytes);
        let desired_hash = rb.before_bytes.as_deref().map(hash_bytes);
        if current_hash == desired_hash {
            return Ok((rb.before_bytes.clone(), false));
        }
        if current_hash.as_deref() != Some(change.after_hash.as_str()) {
            return Err(format!("{} changed on disk since this edit.", change.file));
        }
        return Ok((rb.before_bytes.clone(), false));
    }

    if is_undo && change.created {
        let Some(bytes) = current_bytes else {
            return Err(format!("{} is already missing on disk.", change.file));
        };
        if hash_bytes(bytes) != change.after_hash {
            return Err(format!(
                "{} changed on disk since it was created and cannot be removed by undo.",
                change.file
            ));
        }
        return Ok((None, false));
    }

    if !is_undo && change.created {
        if current_bytes.is_some() {
            return Err(format!(
                "{} already exists on disk and cannot be recreated by redo.",
                change.file
            ));
        }
        return Ok((Some(change.after.as_bytes().to_vec()), true));
    }

    let Some(bytes) = current_bytes else {
        return Err(format!("{} no longer exists on disk.", change.file));
    };
    let disk_text = std::str::from_utf8(bytes)
        .map_err(|_| format!("{} is not valid UTF-8 on disk.", change.file))?;
    let (base, wanted) = if is_undo {
        (change.after.as_str(), change.before.as_str())
    } else {
        (change.before.as_str(), change.after.as_str())
    };
    let merged = merge_region(base, wanted, disk_text).ok_or_else(|| {
        format!(
            "{} was changed in the same area on disk and cannot be {}.",
            change.file,
            if is_undo { "undone" } else { "redone" }
        )
    })?;
    Ok((Some(merged.into_bytes()), false))
}

fn apply_single_plan(
    plan: &PlannedStep,
    applied: &mut Vec<AppliedSnapshot>,
    replayed: &mut Vec<ReplayedFile>,
) -> Result<(), String> {
    if let Some(ref root) = plan.root
        && !is_inside(root, &plan.file)
    {
        return Err(format!(
            "Refused write outside site root: {}",
            plan.file.display()
        ));
    }
    let live_hash = read_disk_bytes(&plan.file)?.map(|b| hash_bytes(&b));
    if live_hash != plan.expected_disk_hash {
        return Err(format!(
            "{} changed on disk while replaying history.",
            plan.file.display()
        ));
    }

    match &plan.target_content {
        None => {
            fs::remove_file(&plan.file)
                .map_err(|err| format!("Could not remove {}: {err}", plan.file.display()))?;
            applied.push(AppliedSnapshot {
                file: plan.file.clone(),
                root: plan.root.clone(),
                written_hash: None,
                before_bytes: plan.before_bytes.clone(),
            });
        }
        Some(bytes) => {
            if let Some(parent) = plan.file.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| format!("Could not create {}: {err}", parent.display()))?;
            }
            if let Some(ref root) = plan.root
                && !is_inside(root, &plan.file)
            {
                return Err(format!(
                    "Path escaped site root after directory creation: {}",
                    plan.file.display()
                ));
            }
            if plan.use_exclusive_create {
                let text = std::str::from_utf8(bytes)
                    .map_err(|_| "Redo payload is not valid UTF-8.".to_string())?;
                create_file_atomic(&plan.file, text).map_err(|err| err.to_string())?;
            } else if let Ok(text) = std::str::from_utf8(bytes) {
                write_file_atomic(&plan.file, text).map_err(|err| err.to_string())?;
            } else {
                write_bytes_atomic(&plan.file, bytes, None).map_err(|err| err.to_string())?;
            }
            applied.push(AppliedSnapshot {
                file: plan.file.clone(),
                root: plan.root.clone(),
                written_hash: Some(hash_bytes(bytes)),
                before_bytes: plan.before_bytes.clone(),
            });
        }
    }

    replayed.push(ReplayedFile {
        file: plan.file.to_string_lossy().into_owned(),
        before: plan.before_text.clone(),
        after: plan.after_text.clone(),
    });
    Ok(())
}

fn rollback_applied(applied: &[AppliedSnapshot]) {
    for snap in applied.iter().rev() {
        if let Some(ref root) = snap.root
            && !is_inside(root, &snap.file)
        {
            continue;
        }
        let Ok(live_bytes) = read_disk_bytes(&snap.file) else {
            continue;
        };
        let live_hash = live_bytes.as_deref().map(hash_bytes);
        if live_hash != snap.written_hash {
            continue;
        }
        match &snap.before_bytes {
            None => {
                let _ = fs::remove_file(&snap.file);
            }
            Some(bytes) => {
                let _ = write_bytes_atomic(&snap.file, bytes, None);
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn undo_and_redo_single_and_grouped_edits_with_region_merge() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("index.astro");
        let v1 = "<h1>Alpha</h1>\n<p>".to_string()
            + &"filler ".repeat(20)
            + "</p>\n<footer>Old</footer>\n";
        let v2 = "<h1>Beta</h1>\n<p>".to_string()
            + &"filler ".repeat(20)
            + "</p>\n<footer>Old</footer>\n";
        let v2_with_unrelated = "<h1>Beta</h1>\n<p>".to_string()
            + &"filler ".repeat(20)
            + "</p>\n<footer>New</footer>\n";
        let expected_undone = "<h1>Alpha</h1>\n<p>".to_string()
            + &"filler ".repeat(20)
            + "</p>\n<footer>New</footer>\n";

        write_file_atomic(&file, &v2_with_unrelated).unwrap();

        let mut history = History::new();
        history.record(NewChange {
            file: file.to_string_lossy().into_owned(),
            before: v1.clone(),
            after: v2.clone(),
            before_hash: hash_of(&v1),
            after_hash: hash_of(&v2),
            label: "Edit heading".to_string(),
            run_id: None,
            created: false,
            root: Some(dir.path().to_string_lossy().into_owned()),
            rollback: None,
        });

        let undone = history.undo();
        assert!(undone.ok, "{:?}", undone.problem);
        assert_eq!(fs::read_to_string(&file).unwrap(), expected_undone);

        let redone = history.redo();
        assert!(redone.ok, "{:?}", redone.problem);
        assert_eq!(fs::read_to_string(&file).unwrap(), v2_with_unrelated);
    }

    #[test]
    fn grouped_undo_rolls_back_first_file_if_second_file_clashes() {
        let dir = tempdir().unwrap();
        let f1 = dir.path().join("a.astro");
        let f2 = dir.path().join("b.astro");
        write_file_atomic(&f1, "a-after").unwrap();
        write_file_atomic(&f2, "b-clashed-externally").unwrap();

        let mut history = History::new();
        history.record_group(vec![
            NewChange {
                file: f1.to_string_lossy().into_owned(),
                before: "a-before".to_string(),
                after: "a-after".to_string(),
                before_hash: hash_of("a-before"),
                after_hash: hash_of("a-after"),
                label: "Group".to_string(),
                run_id: None,
                created: false,
                root: Some(dir.path().to_string_lossy().into_owned()),
                rollback: None,
            },
            NewChange {
                file: f2.to_string_lossy().into_owned(),
                before: "b-before".to_string(),
                after: "b-after".to_string(),
                before_hash: hash_of("b-before"),
                after_hash: hash_of("b-after"),
                label: "Group".to_string(),
                run_id: None,
                created: false,
                root: Some(dir.path().to_string_lossy().into_owned()),
                rollback: None,
            },
        ]);

        let res = history.undo();
        assert!(!res.ok);
        assert_eq!(fs::read_to_string(&f1).unwrap(), "a-after");
        assert!(history.state().can_undo);
    }

    #[test]
    fn merge_region_handles_multibyte_utf8_needle_start_and_duplicates() {
        let filler = "filler ".repeat(20);
        for ch in ['—', '“', 'é', '✨'] {
            let base = format!("{ch}Heading Old\n<p>{filler}</p>\n<footer>Old</footer>\n");
            let wanted = format!("{ch}Heading New\n<p>{filler}</p>\n<footer>Old</footer>\n");
            let disk = format!("{ch}Heading Old\n<p>{filler}</p>\n<footer>New</footer>\n");
            let expected = format!("{ch}Heading New\n<p>{filler}</p>\n<footer>New</footer>\n");

            assert_eq!(merge_region(&base, &wanted, &disk), Some(expected));
        }

        // Non-overlapping duplicate multi-byte needle must return None without panicking.
        let dup_base = "— Café “Studio” A\n";
        let dup_wanted = "— Café “Studio” B\n";
        let dup_disk = format!("{dup_base}{dup_base}");
        assert_eq!(merge_region(dup_base, dup_wanted, &dup_disk), None);

        // Overlapping duplicate multi-byte needles must also return None without panicking.
        assert_eq!(merge_region("———", "——x", "————"), None);
        assert_eq!(merge_region("“““", "““x", "““““"), None);
    }

    #[test]
    fn undo_and_redo_region_merge_with_leading_multibyte_utf8() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("cafe.astro");
        let filler = "filler ".repeat(20);
        let v1 = format!("— Café “Studio” Old\n<p>{filler}</p>\n<footer>Old</footer>\n");
        let v2 = format!("— Café “Studio” New\n<p>{filler}</p>\n<footer>Old</footer>\n");
        let v2_with_unrelated =
            format!("— Café “Studio” New\n<p>{filler}</p>\n<footer>New</footer>\n");
        let expected_undone =
            format!("— Café “Studio” Old\n<p>{filler}</p>\n<footer>New</footer>\n");

        write_file_atomic(&file, &v2_with_unrelated).unwrap();

        let mut history = History::new();
        history.record(NewChange {
            file: file.to_string_lossy().into_owned(),
            before: v1.clone(),
            after: v2.clone(),
            before_hash: hash_of(&v1),
            after_hash: hash_of(&v2),
            label: "Edit UTF-8 heading".to_string(),
            run_id: None,
            created: false,
            root: Some(dir.path().to_string_lossy().into_owned()),
            rollback: None,
        });

        let undone = history.undo();
        assert!(undone.ok, "{:?}", undone.problem);
        assert_eq!(fs::read_to_string(&file).unwrap(), expected_undone);

        let redone = history.redo();
        assert!(redone.ok, "{:?}", redone.problem);
        assert_eq!(fs::read_to_string(&file).unwrap(), v2_with_unrelated);
    }
}
