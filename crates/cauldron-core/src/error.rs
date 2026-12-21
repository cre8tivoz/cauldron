//! Error types for `cauldron-core`.

use std::path::PathBuf;
use thiserror::Error;

/// Errors returned by core filesystem, project, history, and run operations.
#[derive(Debug, Error)]
pub enum CoreError {
    /// Underlying filesystem I/O failure.
    #[error("I/O error on `{path}`: {source}")]
    Io {
        /// Path that triggered the error.
        path: PathBuf,
        /// Underlying OS error.
        #[source]
        source: std::io::Error,
    },

    /// JSON parse or serialization failure.
    #[error("JSON error for `{context}`: {source}")]
    Json {
        /// Human-readable description of the JSON payload.
        context: String,
        /// Underlying `serde_json` error.
        #[source]
        source: serde_json::Error,
    },

    /// Attempted access outside the site root or through a symlink escape.
    #[error("path `{path}` is outside the site root")]
    OutsideRoot {
        /// Offending path.
        path: PathBuf,
    },

    /// Exclusive file creation failed because the file already exists.
    #[error("file already exists: `{path}`")]
    AlreadyExists {
        /// Existing target path.
        path: PathBuf,
    },

    /// Validation or invariant violation surfaced to the user.
    #[error("{0}")]
    Invalid(String),
}
