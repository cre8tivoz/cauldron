//! Error types for `cauldron-edit`.

use cauldron_core::CoreError;
use thiserror::Error;

/// Errors returned by AST/span editing, CSS manipulation, SEO, content, and actions.
#[derive(Debug, Error)]
pub enum EditError {
    /// Underlying core filesystem or site error.
    #[error(transparent)]
    Core(#[from] CoreError),

    /// Optimistic concurrency clash (`baseHash` did not match disk).
    #[error("file `{file}` changed on disk since it was read")]
    Conflict {
        /// Site-relative or absolute file path.
        file: String,
        /// Current disk contents for caller recovery.
        disk_text: String,
    },

    /// Validation, security boundary, or syntax refusal.
    #[error("{0}")]
    Rejected(String),
}
