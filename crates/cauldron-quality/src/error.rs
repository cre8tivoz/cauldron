//! Errors returned by `cauldron-quality` operations.

use thiserror::Error;

/// Structured errors from runtime resolution, builds, quality checks, assets, and publishing.
#[derive(Debug, Error)]
pub enum QualityError {
    /// Underlying filesystem or process I/O failure.
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    /// Core layer error (containment, atomic writes, drafts).
    #[error("Core error: {0}")]
    Core(#[from] cauldron_core::CoreError),
    /// JSON serialization or parsing error.
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
    /// Invalid or rejected input/URL/path/package name.
    #[error("{0}")]
    InvalidInput(String),
    /// Security violation (SSRF, symlink escape, protected directory, unsafe ref).
    #[error("Security error: {0}")]
    Security(String),
    /// External process failed or timed out.
    #[error("Process error: {0}")]
    Process(String),
}

/// Convenience result alias for `cauldron-quality`.
pub type Result<T> = std::result::Result<T, QualityError>;
