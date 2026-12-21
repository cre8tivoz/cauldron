//! Showcase demo palettes used by the component library browser stage.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use crate::directions::{DesignDirection, load_directions};
use crate::error::CatalogueError;

/// A single showcase palette entry in `catalogue/showcase/palettes.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowcasePalette {
    /// Kebab-case palette ID (e.g. `obsidian-violet`).
    pub id: String,
    /// Human-readable label.
    pub label: String,
    /// Base direction ID whose typography, spacing, and motion are inherited.
    pub base: String,
    /// Colour overrides for the showcase stage.
    pub colours: IndexMap<String, String>,
}

/// Root file structure for `catalogue/showcase/palettes.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowcaseConfig {
    /// Ordered showcase palettes.
    pub palettes: Vec<ShowcasePalette>,
    /// Default showcase palette ID assigned to each library piece ID.
    pub piece_palettes: HashMap<String, String>,
}

const SHOWCASE_PALETTES_JSON: &str = include_str!("../../../catalogue/showcase/palettes.json");

/// Loads the embedded showcase palette configuration.
///
/// # Errors
/// Returns [`CatalogueError::InvalidJson`] if `catalogue/showcase/palettes.json` is invalid.
pub fn load_showcase_config() -> Result<ShowcaseConfig, CatalogueError> {
    serde_json::from_str(SHOWCASE_PALETTES_JSON).map_err(|source| CatalogueError::InvalidJson {
        item: "showcase/palettes.json".to_string(),
        source,
    })
}

/// Builds a synthetic [`DesignDirection`] for a showcase palette ID.
///
/// # Errors
/// Returns an error if embedded directions or showcase JSON fail to parse.
pub fn showcase_direction_by_id(
    palette_id: &str,
) -> Result<Option<DesignDirection>, CatalogueError> {
    let config = load_showcase_config()?;
    let Some(palette) = config.palettes.into_iter().find(|p| p.id == palette_id) else {
        return Ok(None);
    };
    let directions = load_directions()?;
    let Some(base) = directions
        .iter()
        .find(|d| d.id == palette.base)
        .or_else(|| directions.first())
        .cloned()
    else {
        return Ok(None);
    };
    Ok(Some(DesignDirection {
        id: format!("demo-{}", palette.id),
        name: palette.label,
        colours: palette.colours,
        ..base
    }))
}

/// Returns the default showcase [`DesignDirection`] for a library piece ID.
///
/// # Errors
/// Returns an error if embedded catalogue files fail to parse.
pub fn demo_direction_for(piece_id: &str) -> Result<DesignDirection, CatalogueError> {
    let config = load_showcase_config()?;
    let key = config
        .piece_palettes
        .get(piece_id)
        .map_or("obsidian-violet", String::as_str);
    if let Some(dir) = showcase_direction_by_id(key)? {
        return Ok(dir);
    }
    load_directions()?
        .into_iter()
        .next()
        .ok_or_else(|| CatalogueError::MissingAsset {
            path: "directions/index.json".to_string(),
        })
}
