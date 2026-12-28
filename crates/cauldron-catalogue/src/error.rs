//! Error types for loading and assembling Cauldron catalogue assets.

use thiserror::Error;

/// Errors surfaced when reading, parsing, or assembling embedded catalogue files.
#[derive(Debug, Error)]
pub enum CatalogueError {
    /// An embedded JSON manifest or direction definition failed to parse.
    #[error("failed to parse catalogue JSON for `{item}`: {source}")]
    InvalidJson {
        /// Identifier or path of the catalogue item.
        item: String,
        /// Underlying `serde_json` error.
        #[source]
        source: serde_json::Error,
    },

    /// A piece `.astro` file is missing its expected `<section>` or `<style>` block.
    #[error("malformed Astro piece `{piece_id}`: {detail}")]
    MalformedPiece {
        /// Piece identifier.
        piece_id: String,
        /// Human-readable description of the structural issue.
        detail: String,
    },

    /// A manifest entry references an unknown embedded asset path.
    #[error("missing embedded catalogue asset `{path}`")]
    MissingAsset {
        /// Relative path inside `catalogue/`.
        path: String,
    },
}
