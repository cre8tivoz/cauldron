//! Agent run tracking, site file snapshots, content-addressed pre-run blob
//! backups, ownership classification, and whole-run atomic undo.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::error::CoreError;
use crate::files::{
    create_bytes_atomic, hash_bytes, hash_of, is_inside, write_bytes_atomic, write_file_atomic,
};
use crate::history::WrittenEntry;

/// Maximum number of non-undone runs whose backup blobs are retained on disk.
pub const MAX_UNDOABLE_RUNS: usize = 30;

const SKIP_ANY_DEPTH: &[&str] = &["node_modules", ".git", ".pnpm-store"];
const SKIP_ROOT_DIRS: &[&str] = &[
    "dist",
    ".astro",
    ".vercel",
    ".netlify",
    ".output",
    ".nuxt",
    ".next",
    ".svelte-kit",
    ".cache",
    "build",
    "out",
    ".turbo",
    "coverage",
    ".tmp",
];

static RUN_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Lifecycle status of an agent run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunStatus {
    /// Currently executing.
    Running,
    /// Completed cleanly.
    Finished,
    /// Failed, timed out, or cancelled.
    Failed,
}

/// How a file changed during an agent run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileStatus {
    /// Newly added during the run.
    Added,
    /// Modified during the run.
    Changed,
    /// Removed during the run.
    Removed,
}

/// Ownership classification of a file modified during a run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileOwnership {
    /// Changed by the agent run.
    Run,
    /// Changed by the person in Cauldron while the run was active.
    Outside,
    /// Could not be unambiguously attributed (disables automatic undo).
    Uncertain,
}

/// Per-file diff record inside a [`Run`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunFile {
    /// Site-relative POSIX path.
    pub file: String,
    /// Added, changed, or removed.
    pub status: FileStatus,
    /// Attribution (`run`, `outside`, or `uncertain`).
    pub ownership: FileOwnership,
    /// SHA-256 before the run (`None` if added).
    pub before_hash: Option<String>,
    /// SHA-256 after the run (`None` if removed).
    pub after_hash: Option<String>,
}

/// Highlight overlay entry displayed on the live preview and Run card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HighlightedPart {
    /// Source file path.
    pub file: String,
    /// `line:column`.
    pub loc: String,
    /// Text snippet (empty for removals).
    pub text: String,
    /// Human-readable label.
    pub label: String,
    /// True when the element was removed.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub removed: bool,
}

/// Diff status for a CSS rule.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CssChangeStatus {
    /// Rule selector did not exist before.
    Added,
    /// Rule selector existed before with different declarations.
    Changed,
    /// Rule selector was removed.
    Removed,
}

/// Single CSS rule diff entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CssRuleChange {
    /// Short source file label (e.g. `"src/styles/site.css"`).
    pub file: String,
    /// Normalized selector path.
    pub selector: String,
    /// Added, changed, or removed.
    pub status: CssChangeStatus,
    /// Human-readable label (`"Added rule: ... in ..."`).
    pub label: String,
}

/// A non-deleted changed page route other than the currently previewed route.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OtherChangedPage {
    /// Relative source file path.
    pub file: String,
    /// Canonical route (e.g. `"/about"`).
    pub page: String,
}

/// Persisted and UI-visible record of one agent run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// Unique run identifier (`run-<ms>-<counter>`).
    pub id: String,
    /// Agent tool identifier (`antigravity`, `codex`, `hermes`, `open-router`, `claude`).
    pub tool: String,
    /// Prompt text sent to the agent.
    pub prompt: String,
    /// Start timestamp in Unix epoch milliseconds.
    pub started_at: i64,
    /// Finish timestamp in Unix epoch milliseconds (`None` while running).
    pub finished_at: Option<i64>,
    /// Current status.
    pub status: RunStatus,
    /// Files owned by the run.
    pub files: Vec<RunFile>,
    /// Files changed outside the run during its window.
    pub outside: Vec<RunFile>,
    /// Problems reported during or after the run.
    pub problems: Vec<String>,
    /// Summary note (includes `" Undone."` once undone).
    pub note: String,
    /// True once this run has been undone cleanly.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub undone: bool,
    /// Files written directly on disk outside Cauldron's checked actions.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub direct_edits: Vec<String>,
    /// Files that could not be read during snapshot.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unreadable: Vec<String>,
    /// DOM element highlights produced by comparing before/after preview snapshots.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub highlighted: Vec<HighlightedPart>,
    /// CSS rule diffs extracted from changed stylesheet and `.astro` files.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub css_changes: Vec<CssRuleChange>,
    /// Changed page routes other than the currently previewed route.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub other_pages: Vec<OtherChangedPage>,
}

impl Run {
    /// Returns `true` if this run has been undone (supporting legacy notes ending in `"Undone."`).
    pub fn is_undone(&self) -> bool {
        self.undone || self.note == "Undone." || self.note.ends_with(" Undone.")
    }
}

/// Snapshot of all tracked site files and their streaming SHA-256 hashes.
#[derive(Debug, Clone, Default)]
pub struct Snapshot {
    /// Map of site-relative POSIX path -> SHA-256 hex hash.
    pub files: BTreeMap<String, String>,
    /// Paths that could not be hashed cleanly.
    pub problems: Vec<String>,
}

/// Outcome of attempting to undo an entire agent run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoResult {
    /// Whether the entire run was cleanly restored.
    pub ok: bool,
    /// Explanation if `ok == false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// Files whose live disk hash no longer matched the run's post-state.
    #[serde(default)]
    pub clashes: Vec<String>,
    /// Files with uncertain ownership or unreadable snapshots.
    #[serde(default)]
    pub uncertain: Vec<String>,
}

fn hash_file_streaming(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0_u8; 64 * 1024];
    loop {
        let read = file.read(&mut buf)?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn walk_snapshot(root: &Path, dir: &Path, depth: usize, snap: &mut Snapshot) {
    let Ok(entries) = fs::read_dir(dir) else {
        snap.problems.push(dir.to_string_lossy().into_owned());
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            if SKIP_ANY_DEPTH.contains(&name_str.as_ref()) {
                continue;
            }
            if depth == 0 && SKIP_ROOT_DIRS.contains(&name_str.as_ref()) {
                continue;
            }
            walk_snapshot(root, &path, depth + 1, snap);
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        let Ok(rel) = path.strip_prefix(root) else {
            continue;
        };
        let rel_posix = rel.to_string_lossy().replace('\\', "/");
        match hash_file_streaming(&path) {
            Ok(digest) => {
                snap.files.insert(rel_posix, digest);
            }
            Err(_) => snap.problems.push(rel_posix),
        }
    }
}

/// Captures a SHA-256 snapshot of all ordinary files in a site root.
pub fn snapshot(root: &Path) -> Snapshot {
    let mut snap = Snapshot::default();
    walk_snapshot(root, root, 0, &mut snap);
    snap
}

/// Options provided when finalizing an active run.
#[derive(Debug, Clone, Default)]
pub struct FinishOptions {
    /// Files claimed by the agent or MCP server during the run (relative paths).
    pub claimed: Option<HashSet<String>>,
    /// Files modified via Cauldron's checked actions during the run (relative paths).
    pub checked_files: Option<HashSet<String>>,
    /// User writes recorded in [`crate::history::History::written_since`] during the run.
    pub outside_writes: Vec<WrittenEntry>,
    /// Final run status (`Finished` or `Failed`).
    pub status: Option<RunStatus>,
    /// Human-readable summary note.
    pub note: String,
    /// Problems encountered during the run.
    pub problems: Vec<String>,
}

/// Manages run history, content-addressed pre-run blob backups, and whole-run undo.
#[derive(Debug)]
pub struct Runs {
    root: PathBuf,
    storage_dir: Option<PathBuf>,
    records: Vec<Run>,
    active_snapshots: HashMap<String, Snapshot>,
    volatile_blobs: HashMap<String, Vec<u8>>,
    incomplete_history: bool,
}

impl Runs {
    /// Creates a new run store for `site_root`, optionally persisting under `user_data`.
    pub fn new(site_root: PathBuf, user_data: Option<&Path>) -> Self {
        let storage_dir = user_data.map(|ud| {
            let site_key = hash_of(&site_root.to_string_lossy());
            ud.join("runs").join(&site_key[..12])
        });
        Self {
            root: site_root,
            storage_dir,
            records: Vec::new(),
            active_snapshots: HashMap::new(),
            volatile_blobs: HashMap::new(),
            incomplete_history: false,
        }
    }

    fn blobs_dir(&self) -> Option<PathBuf> {
        self.storage_dir.as_ref().map(|d| d.join("blobs"))
    }

    /// Loads persisted runs from disk, marking any interrupted `'running'` run as failed.
    pub fn load(&mut self) -> Vec<String> {
        let mut problems = Vec::new();
        let Some(dir) = self.storage_dir.clone() else {
            return problems;
        };
        let Ok(entries) = fs::read_dir(&dir) else {
            return problems;
        };

        let mut loaded = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Some(mut run) = fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<Run>(&raw).ok())
            {
                if run.status == RunStatus::Running {
                    run.status = RunStatus::Failed;
                    run.finished_at = Some(Utc::now().timestamp_millis());
                    run.note = "Interrupted before finishing.".to_string();
                    let _ = self.persist_run(&run);
                }
                loaded.push(run);
            } else {
                self.incomplete_history = true;
                problems.push(format!(
                    "Could not read saved run record `{}`.",
                    path.display()
                ));
            }
        }
        loaded.sort_by_key(|r| r.started_at);
        self.records = loaded;
        problems
    }

    /// Starts a new run, capturing a pre-run snapshot and content-addressed backups.
    ///
    /// # Errors
    /// Returns [`CoreError`] if persisting the run record fails.
    pub fn start(&mut self, tool: &str, prompt: &str) -> Result<Run, CoreError> {
        let seq = RUN_COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
        let started_at = Utc::now().timestamp_millis();
        let id = format!("run-{started_at}-{seq}");

        let before = snapshot(&self.root);
        for (rel, digest) in &before.files {
            self.backup_file(rel, digest);
        }

        let run = Run {
            id: id.clone(),
            tool: tool.to_string(),
            prompt: prompt.to_string(),
            started_at,
            finished_at: None,
            status: RunStatus::Running,
            files: Vec::new(),
            outside: Vec::new(),
            problems: Vec::new(),
            note: String::new(),
            undone: false,
            direct_edits: Vec::new(),
            unreadable: before.problems.clone(),
            highlighted: Vec::new(),
            css_changes: Vec::new(),
            other_pages: Vec::new(),
        };

        self.active_snapshots.insert(id, before);
        self.records.push(run.clone());
        self.persist_run(&run)?;
        Ok(run)
    }

    /// Finalizes an active run by diffing disk against its pre-run snapshot.
    ///
    /// # Errors
    /// Returns [`CoreError::Invalid`] if `run_id` is unknown or not active.
    pub fn finish(&mut self, run_id: &str, opts: FinishOptions) -> Result<Run, CoreError> {
        let Some(before) = self.active_snapshots.remove(run_id) else {
            return Err(CoreError::Invalid(format!("No active run `{run_id}`.")));
        };
        let after = snapshot(&self.root);

        let mut all_paths: Vec<String> = before
            .files
            .keys()
            .chain(after.files.keys())
            .cloned()
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        all_paths.sort();

        let outside_map = index_outside_writes(&self.root, &opts.outside_writes);
        let mut run_files = Vec::new();
        let mut outside_files = Vec::new();
        let mut direct_edits = Vec::new();
        let mut unreadable: Vec<String> = before
            .problems
            .into_iter()
            .chain(after.problems)
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        unreadable.sort();
        let unreadable_set: HashSet<&str> = unreadable.iter().map(String::as_str).collect();

        for rel in all_paths {
            let b = before.files.get(&rel).cloned();
            let a = after.files.get(&rel).cloned();
            if b == a {
                continue;
            }
            let status = match (&b, &a) {
                (None, Some(_)) => FileStatus::Added,
                (Some(_), None) => FileStatus::Removed,
                _ => FileStatus::Changed,
            };

            let ownership = classify_ownership(
                &rel,
                b.as_deref(),
                a.as_deref(),
                &unreadable_set,
                &outside_map,
                opts.claimed.as_ref(),
            );

            let entry = RunFile {
                file: rel.clone(),
                status,
                ownership,
                before_hash: b,
                after_hash: a,
            };

            if ownership == FileOwnership::Outside {
                outside_files.push(entry);
            } else {
                if ownership == FileOwnership::Run
                    && let Some(ref checked) = opts.checked_files
                    && !checked.contains(&rel)
                {
                    direct_edits.push(rel);
                }
                run_files.push(entry);
            }
        }

        let Some(run) = self.records.iter_mut().find(|r| r.id == run_id) else {
            return Err(CoreError::Invalid(format!("Run `{run_id}` disappeared.")));
        };
        run.finished_at = Some(Utc::now().timestamp_millis());
        run.status = opts.status.unwrap_or(RunStatus::Finished);
        run.files = run_files;
        run.outside = outside_files;
        run.problems = opts.problems;
        run.note = opts.note;
        run.direct_edits = direct_edits;
        run.unreadable = unreadable;

        let finished = run.clone();
        self.persist_run(&finished)?;
        self.prune_blobs();
        Ok(finished)
    }

    /// Marks an active run as failed with a visible reason.
    ///
    /// # Errors
    /// Returns [`CoreError`] if the run is not active or persistence fails.
    pub fn fail(&mut self, run_id: &str, problem: &str) -> Result<Run, CoreError> {
        self.finish(
            run_id,
            FinishOptions {
                status: Some(RunStatus::Failed),
                note: problem.to_string(),
                problems: vec![problem.to_string()],
                ..FinishOptions::default()
            },
        )
    }

    /// Returns all runs newest-first.
    pub fn list(&self) -> Vec<Run> {
        self.records.iter().rev().cloned().collect()
    }

    /// Finds a run by ID.
    pub fn get(&self, run_id: &str) -> Option<&Run> {
        self.records.iter().find(|r| r.id == run_id)
    }

    /// Persists DOM highlights, CSS rule diffs, and changed sibling pages for a run.
    ///
    /// # Errors
    /// Returns [`CoreError::Invalid`] if `run_id` is unknown, or I/O/JSON errors if persisting fails.
    pub fn set_comparison(
        &mut self,
        run_id: &str,
        highlighted: Vec<HighlightedPart>,
        css_changes: Vec<CssRuleChange>,
        other_pages: Vec<OtherChangedPage>,
    ) -> Result<Run, CoreError> {
        let Some(run) = self.records.iter_mut().find(|r| r.id == run_id) else {
            return Err(CoreError::Invalid(format!("No run `{run_id}`.")));
        };
        run.highlighted = highlighted;
        run.css_changes = css_changes;
        run.other_pages = other_pages;
        let updated = run.clone();
        self.persist_run(&updated)?;
        Ok(updated)
    }

    /// Reads the pre-run backup text and hash-verified post-run disk text for a [`RunFile`].
    pub fn read_change_text(&self, rf: &RunFile) -> (Option<String>, Option<String>) {
        let before = rf.before_hash.as_deref().and_then(|digest| {
            let bytes = self.read_blob(digest)?;
            (hash_bytes(&bytes) == digest)
                .then(|| String::from_utf8(bytes).ok())
                .flatten()
        });
        let after = rf.after_hash.as_deref().and_then(|expected| {
            let full = self.root.join(&rf.file);
            if !is_inside(&self.root, &full) {
                return None;
            }
            let bytes = fs::read(&full).ok()?;
            (hash_bytes(&bytes) == expected)
                .then(|| String::from_utf8(bytes).ok())
                .flatten()
        });
        (before, after)
    }

    /// Returns `true` if every pre-run backup needed to undo `run_id` is available.
    pub fn can_undo(&self, run_id: &str) -> bool {
        let Some(run) = self.get(run_id) else {
            return false;
        };
        if run.status == RunStatus::Running || run.files.is_empty() || run.is_undone() {
            return false;
        }
        if !run.unreadable.is_empty()
            || run
                .files
                .iter()
                .any(|f| f.ownership == FileOwnership::Uncertain)
        {
            return false;
        }
        run.files.iter().all(|f| match &f.before_hash {
            None => true,
            Some(digest) => self.has_blob(digest),
        })
    }

    /// Restores every file owned by `run_id` back to its pre-run bytes with full
    /// hash revalidation and rollback on mid-undo failure.
    pub fn undo(&mut self, run_id: &str) -> UndoResult {
        let Some(run) = self.get(run_id).cloned() else {
            return UndoResult {
                ok: false,
                problem: Some(format!("Run `{run_id}` was not found.")),
                clashes: Vec::new(),
                uncertain: Vec::new(),
            };
        };

        let (blobs_to_restore, post_run_stage) = match self.validate_undo_plan(&run) {
            Ok(plan) => plan,
            Err(early) => return early,
        };

        if let Err(problem) = self.apply_undo_plan(&run, &blobs_to_restore, &post_run_stage) {
            return UndoResult {
                ok: false,
                problem: Some(problem),
                clashes: Vec::new(),
                uncertain: Vec::new(),
            };
        }

        if let Some(stored) = self.records.iter_mut().find(|r| r.id == run_id) {
            stored.undone = true;
            if stored.note.is_empty() {
                stored.note = "Undone.".to_string();
            } else {
                stored.note.push_str(" Undone.");
            }
            let clone = stored.clone();
            let _ = self.persist_run(&clone);
        }

        UndoResult {
            ok: true,
            problem: None,
            clashes: Vec::new(),
            uncertain: Vec::new(),
        }
    }

    #[allow(clippy::type_complexity)]
    fn validate_undo_plan(
        &self,
        run: &Run,
    ) -> Result<
        (
            HashMap<String, Option<Vec<u8>>>,
            Vec<(PathBuf, Option<Vec<u8>>)>,
        ),
        UndoResult,
    > {
        let uncertain: Vec<String> = run
            .files
            .iter()
            .filter(|f| f.ownership == FileOwnership::Uncertain)
            .map(|f| f.file.clone())
            .chain(run.unreadable.iter().cloned())
            .collect();
        if !uncertain.is_empty() {
            return Err(UndoResult {
                ok: false,
                problem: Some(
                    "Some files in this run could not be attributed safely and cannot be undone automatically."
                        .to_string(),
                ),
                clashes: Vec::new(),
                uncertain,
            });
        }

        let mut clashes = Vec::new();
        let mut blobs_to_restore: HashMap<String, Option<Vec<u8>>> = HashMap::new();
        let mut post_run_stage: Vec<(PathBuf, Option<Vec<u8>>)> = Vec::new();

        for rf in &run.files {
            let full = self.root.join(&rf.file);
            if !is_inside(&self.root, &full) {
                clashes.push(rf.file.clone());
                continue;
            }
            let live_bytes = fs::read(&full).ok();
            let live_hash = live_bytes.as_deref().map(hash_bytes);
            if live_hash != rf.after_hash {
                clashes.push(rf.file.clone());
                continue;
            }
            if let Some(ref before_hash) = rf.before_hash {
                match self.read_blob(before_hash) {
                    Some(bytes) if hash_bytes(&bytes) == *before_hash => {
                        blobs_to_restore.insert(rf.file.clone(), Some(bytes));
                    }
                    _ => {
                        return Err(UndoResult {
                            ok: false,
                            problem: Some(format!(
                                "Pre-run backup is missing or damaged for `{}`.",
                                rf.file
                            )),
                            clashes: Vec::new(),
                            uncertain: Vec::new(),
                        });
                    }
                }
            } else {
                blobs_to_restore.insert(rf.file.clone(), None);
            }
            post_run_stage.push((full, live_bytes));
        }

        if !clashes.is_empty() {
            return Err(UndoResult {
                ok: false,
                problem: Some(
                    "Some files changed after this run finished and were not overwritten."
                        .to_string(),
                ),
                clashes,
                uncertain: Vec::new(),
            });
        }
        Ok((blobs_to_restore, post_run_stage))
    }

    fn apply_undo_plan(
        &self,
        run: &Run,
        blobs_to_restore: &HashMap<String, Option<Vec<u8>>>,
        post_run_stage: &[(PathBuf, Option<Vec<u8>>)],
    ) -> Result<(), String> {
        let mut applied_count = 0;
        for (idx, rf) in run.files.iter().enumerate() {
            let full = self.root.join(&rf.file);
            let target = blobs_to_restore.get(&rf.file).and_then(Clone::clone);
            let write_res: Result<(), String> = match target {
                None => fs::remove_file(&full).map_err(|e| e.to_string()),
                Some(bytes) => {
                    if let Some(parent) = full.parent()
                        && let Err(e) = fs::create_dir_all(parent)
                    {
                        Err(e.to_string())
                    } else if !is_inside(&self.root, &full) {
                        Err("Path escaped site root.".to_string())
                    } else if rf.after_hash.is_none() {
                        create_bytes_atomic(&full, &bytes).map_err(|e| e.to_string())
                    } else {
                        write_bytes_atomic(&full, &bytes, None).map_err(|e| e.to_string())
                    }
                }
            };
            if let Err(err) = write_res {
                for (rb_path, rb_bytes) in post_run_stage[..applied_count].iter().rev() {
                    if !is_inside(&self.root, rb_path) {
                        continue;
                    }
                    match rb_bytes {
                        None => {
                            let _ = fs::remove_file(rb_path);
                        }
                        Some(b) => {
                            let _ = write_bytes_atomic(rb_path, b, None);
                        }
                    }
                }
                return Err(format!("Could not restore `{}`: {err}", rf.file));
            }
            applied_count = idx + 1;
        }
        Ok(())
    }

    fn backup_file(&mut self, rel: &str, digest: &str) {
        let full = self.root.join(rel);
        let Ok(bytes) = fs::read(&full) else {
            return;
        };
        if let Some(blobs) = self.blobs_dir() {
            let dest = blobs.join(digest);
            if dest.exists() {
                return;
            }
            if fs::create_dir_all(&blobs).is_ok() {
                let _ = write_bytes_atomic(&dest, &bytes, None);
            }
        } else {
            self.volatile_blobs
                .entry(digest.to_string())
                .or_insert(bytes);
        }
    }

    fn has_blob(&self, digest: &str) -> bool {
        if let Some(blobs) = self.blobs_dir() {
            blobs.join(digest).is_file()
        } else {
            self.volatile_blobs.contains_key(digest)
        }
    }

    fn read_blob(&self, digest: &str) -> Option<Vec<u8>> {
        if let Some(blobs) = self.blobs_dir() {
            fs::read(blobs.join(digest)).ok()
        } else {
            self.volatile_blobs.get(digest).cloned()
        }
    }

    fn persist_run(&self, run: &Run) -> Result<(), CoreError> {
        let Some(ref dir) = self.storage_dir else {
            return Ok(());
        };
        fs::create_dir_all(dir).map_err(|source| CoreError::Io {
            path: dir.clone(),
            source,
        })?;
        let target = dir.join(format!("{}.json", run.id));
        let json = serde_json::to_string_pretty(run).map_err(|source| CoreError::Json {
            context: run.id.clone(),
            source,
        })?;
        write_file_atomic(&target, &json)
    }

    fn prune_blobs(&self) {
        if self.incomplete_history {
            return;
        }
        let Some(blobs) = self.blobs_dir() else {
            return;
        };
        let mut keep: HashSet<String> = HashSet::new();
        for snap in self.active_snapshots.values() {
            for digest in snap.files.values() {
                keep.insert(digest.clone());
            }
        }
        let mut kept_runs = 0_usize;
        for run in self.records.iter().rev() {
            if run.is_undone() {
                continue;
            }
            if kept_runs >= MAX_UNDOABLE_RUNS {
                break;
            }
            kept_runs += 1;
            for rf in &run.files {
                if let Some(ref b) = rf.before_hash {
                    keep.insert(b.clone());
                }
            }
        }
        let Ok(entries) = fs::read_dir(&blobs) else {
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if !keep.contains(name_str.as_ref()) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

struct OutsideSpan {
    first_before: Option<String>,
    last_after: Option<String>,
}

fn index_outside_writes(root: &Path, writes: &[WrittenEntry]) -> HashMap<String, OutsideSpan> {
    let mut map: HashMap<String, OutsideSpan> = HashMap::new();
    for entry in writes {
        let rel = Path::new(&entry.file).strip_prefix(root).map_or_else(
            |_| entry.file.replace('\\', "/"),
            |r| r.to_string_lossy().replace('\\', "/"),
        );
        map.entry(rel)
            .and_modify(|span| {
                span.last_after.clone_from(&entry.after_hash);
            })
            .or_insert(OutsideSpan {
                first_before: entry.before_hash.clone(),
                last_after: entry.after_hash.clone(),
            });
    }
    map
}

fn classify_ownership(
    rel: &str,
    before: Option<&str>,
    after: Option<&str>,
    unreadable: &HashSet<&str>,
    outside: &HashMap<String, OutsideSpan>,
    claimed: Option<&HashSet<String>>,
) -> FileOwnership {
    if unreadable.contains(rel) {
        return FileOwnership::Uncertain;
    }
    if let Some(span) = outside.get(rel) {
        let empty_hash = hash_of("");
        let before_matches = span.first_before.as_deref() == before
            || (before.is_none() && matches!(span.first_before.as_deref(), None | Some("")))
            || (before.is_none() && span.first_before.as_deref() == Some(empty_hash.as_str()));
        if before_matches && span.last_after.as_deref() == after {
            return FileOwnership::Outside;
        }
        return FileOwnership::Uncertain;
    }
    if let Some(claimed_set) = claimed
        && !claimed_set.contains(rel)
    {
        return FileOwnership::Uncertain;
    }
    FileOwnership::Run
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn start_finish_and_undo_run_restores_disk_files() {
        let site = tempdir().unwrap();
        let ud = tempdir().unwrap();
        let page = site.path().join("src/pages/index.astro");
        fs::create_dir_all(page.parent().unwrap()).unwrap();
        write_file_atomic(&page, "<h1>Before</h1>").unwrap();

        let mut runs = Runs::new(site.path().to_path_buf(), Some(ud.path()));
        let active = runs.start("antigravity", "Update heading").unwrap();

        write_file_atomic(&page, "<h1>After</h1>").unwrap();
        let extra = site.path().join("src/pages/new.astro");
        write_file_atomic(&extra, "<h1>New</h1>").unwrap();

        let finished = runs
            .finish(
                &active.id,
                FinishOptions {
                    checked_files: Some(HashSet::from(["src/pages/index.astro".to_string()])),
                    note: "Updated heading".to_string(),
                    ..FinishOptions::default()
                },
            )
            .unwrap();

        assert_eq!(finished.files.len(), 2);
        assert_eq!(finished.direct_edits, vec!["src/pages/new.astro"]);
        assert!(runs.can_undo(&finished.id));

        let undone = runs.undo(&finished.id);
        assert!(undone.ok, "{:?}", undone.problem);
        assert_eq!(fs::read_to_string(&page).unwrap(), "<h1>Before</h1>");
        assert!(!extra.exists());
    }

    #[test]
    fn set_comparison_persists_and_reloads_and_legacy_json_defaults() {
        let site = tempdir().unwrap();
        let ud = tempdir().unwrap();
        let mut runs = Runs::new(site.path().to_path_buf(), Some(ud.path()));
        let active = runs.start("codex", "Polish hero").unwrap();
        runs.finish(&active.id, FinishOptions::default()).unwrap();

        let highlighted = vec![HighlightedPart {
            file: "src/pages/index.astro".to_string(),
            loc: "4:2".to_string(),
            text: "Hello".to_string(),
            label: "Changed: h1 at src/pages/index.astro:4:2".to_string(),
            removed: false,
        }];
        let css_changes = vec![CssRuleChange {
            file: "src/styles/site.css".to_string(),
            selector: ".hero".to_string(),
            status: CssChangeStatus::Changed,
            label: "Changed rule: .hero in src/styles/site.css".to_string(),
        }];
        let other_pages = vec![OtherChangedPage {
            file: "src/pages/about.astro".to_string(),
            page: "/about".to_string(),
        }];

        let updated = runs
            .set_comparison(
                &active.id,
                highlighted.clone(),
                css_changes.clone(),
                other_pages.clone(),
            )
            .unwrap();
        assert_eq!(updated.highlighted, highlighted);
        assert_eq!(updated.css_changes, css_changes);
        assert_eq!(updated.other_pages, other_pages);

        let mut reloaded = Runs::new(site.path().to_path_buf(), Some(ud.path()));
        assert_eq!(reloaded.load(), Vec::<String>::new());
        let saved = reloaded.get(&active.id).unwrap();
        assert_eq!(saved.highlighted, highlighted);
        assert_eq!(saved.css_changes, css_changes);
        assert_eq!(saved.other_pages, other_pages);

        // Legacy JSON without comparison fields deserializes cleanly.
        let legacy_json = r#"{
            "id": "run-legacy-1",
            "tool": "antigravity",
            "prompt": "Old run",
            "startedAt": 1,
            "finishedAt": 2,
            "status": "finished",
            "files": [],
            "outside": [],
            "problems": [],
            "note": "Done."
        }"#;
        let legacy: Run = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(legacy.highlighted, Vec::new());
        assert_eq!(legacy.css_changes, Vec::new());
        assert_eq!(legacy.other_pages, Vec::new());
    }

    #[test]
    fn read_change_text_handles_added_changed_removed_and_rejects_escape_or_mismatch() {
        let site = tempdir().unwrap();
        let ud = tempdir().unwrap();
        let css_path = site.path().join("src/styles/site.css");
        let gone_path = site.path().join("src/styles/gone.css");
        fs::create_dir_all(css_path.parent().unwrap()).unwrap();
        write_file_atomic(&css_path, ".hero { color: red; }").unwrap();
        write_file_atomic(&gone_path, ".old { display: block; }").unwrap();

        let mut runs = Runs::new(site.path().to_path_buf(), Some(ud.path()));
        let active = runs.start("codex", "Edit styles").unwrap();

        write_file_atomic(&css_path, ".hero { color: blue; }").unwrap();
        let added_path = site.path().join("src/styles/new.css");
        write_file_atomic(&added_path, ".new { padding: 4px; }").unwrap();
        fs::remove_file(&gone_path).unwrap();

        let finished = runs.finish(&active.id, FinishOptions::default()).unwrap();
        let find = |name: &str| finished.files.iter().find(|f| f.file == name).unwrap();

        assert_eq!(
            runs.read_change_text(find("src/styles/site.css")),
            (
                Some(".hero { color: red; }".to_string()),
                Some(".hero { color: blue; }".to_string())
            )
        );
        assert_eq!(
            runs.read_change_text(find("src/styles/new.css")),
            (None, Some(".new { padding: 4px; }".to_string()))
        );
        assert_eq!(
            runs.read_change_text(find("src/styles/gone.css")),
            (Some(".old { display: block; }".to_string()), None)
        );

        // Hash mismatch on disk returns None for `after`.
        write_file_atomic(&css_path, ".hero { color: green; }").unwrap();
        assert_eq!(
            runs.read_change_text(find("src/styles/site.css")),
            (Some(".hero { color: red; }".to_string()), None)
        );

        // Traversal path returns None for `after`.
        let secret = tempdir().unwrap();
        let secret_file = secret.path().join("secret.css");
        let secret_body = "body { color: pink; }";
        write_file_atomic(&secret_file, secret_body).unwrap();
        let escape_rf = RunFile {
            file: format!(
                "../{}/secret.css",
                secret.path().file_name().unwrap().to_string_lossy()
            ),
            status: FileStatus::Changed,
            ownership: FileOwnership::Run,
            before_hash: None,
            after_hash: Some(hash_of(secret_body)),
        };
        assert_eq!(runs.read_change_text(&escape_rf), (None, None));
    }

    #[test]
    fn explicit_undone_flag_ignores_note_substring_and_marks_undone_runs() {
        let site = tempdir().unwrap();
        let ud = tempdir().unwrap();
        let page = site.path().join("src/pages/index.astro");
        fs::create_dir_all(page.parent().unwrap()).unwrap();
        write_file_atomic(&page, "<h1>Before</h1>").unwrap();

        let mut runs = Runs::new(site.path().to_path_buf(), Some(ud.path()));
        let active = runs.start("codex", "Edit Undone.md").unwrap();
        write_file_atomic(&page, "<h1>After</h1>").unwrap();
        runs.finish(
            &active.id,
            FinishOptions {
                note: "Edited Undone.md successfully.".to_string(),
                ..FinishOptions::default()
            },
        )
        .unwrap();

        assert!(runs.can_undo(&active.id));
        assert!(!runs.get(&active.id).unwrap().is_undone());

        assert!(runs.undo(&active.id).ok);
        assert!(runs.get(&active.id).unwrap().undone);
        assert!(runs.get(&active.id).unwrap().is_undone());
        assert!(!runs.can_undo(&active.id));
    }
}
