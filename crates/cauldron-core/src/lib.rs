//! Core engine for Cauldron: atomic filesystem primitives, strict path/SSRF
//! containment, Astro site detection, recent projects, crash-safe drafts,
//! multi-file transactional undo history, and agent run ledger/undo.

pub mod error;
pub mod files;
pub mod history;
pub mod projects;
pub mod recovery;
pub mod runs;
pub mod site;

pub use error::CoreError;
pub use files::{
    DirectionRead, FileSnapshot, create_bytes_atomic, create_file_atomic, hash_bytes, hash_of,
    is_blocked_remote_hostname, is_inside, is_private_or_local_ip, is_symlink, read_direction,
    read_file, write_bytes_atomic, write_direction, write_file_atomic,
};
pub use history::{
    Change, History, HistoryState, NewChange, ReplayResult, ReplayedFile, RollbackPayload,
    WrittenEntry, merge_region,
};
pub use projects::{
    CAULDRON_PACKAGE_MANAGER, RecentLibrary, RecentProject, add_recent, canonical_project_path,
    load_recents, package_slug, remove_recent, validate_astro_version, validate_project_name,
};
pub use recovery::{Draft, DraftsRead, clear_drafts, load_drafts, save_drafts};
pub use runs::{
    CssChangeStatus, CssRuleChange, FileOwnership, FileStatus, FinishOptions, HighlightedPart,
    MAX_UNDOABLE_RUNS, OtherChangedPage, Run, RunFile, RunStatus, Runs, Snapshot, UndoResult,
    snapshot,
};
pub use site::{PackageManager, PageEntry, Site, detect_site, list_pages, resolve_page_file};
