//! Font family helpers for app UI and design direction Google Fonts URLs.

use std::collections::{BTreeMap, BTreeSet};

use cauldron_catalogue::load_directions;
use serde::{Deserialize, Serialize};
use url::Url;

/// Curated list of application UI font families.
pub const APP_FONTS: &[&str] = &[
    "Geist",
    "Plus Jakarta Sans",
    "Inter",
    "DM Sans",
    "Space Grotesk",
    "Syne",
    "Instrument Serif",
    "Fraunces",
    "Newsreader",
    "Playfair Display",
    "Cormorant Garamond",
    "Libre Baskerville",
    "Lora",
    "Merriweather",
    "Source Serif 4",
    "Bricolage Grotesque",
    "Sora",
    "Outfit",
    "Manrope",
    "Work Sans",
    "IBM Plex Sans",
    "IBM Plex Mono",
    "JetBrains Mono",
    "Space Mono",
    "Fira Code",
];

/// A font family and its deduplicated sorted weights.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FontUse {
    /// Font family name.
    pub family: String,
    /// Sorted numeric weights (e.g. `[400, 600, 700]`).
    pub weights: Vec<u32>,
}

/// Unions display, body, and optional detail fonts across all 10 design directions.
pub fn direction_font_uses() -> Vec<FontUse> {
    let mut map: BTreeMap<String, BTreeSet<u32>> = BTreeMap::new();
    let directions = load_directions().unwrap_or_default();
    for dir in &directions {
        let display_entry = map.entry(dir.fonts.display.family.clone()).or_default();
        for w in &dir.fonts.display.weights {
            display_entry.insert(u32::from(*w));
        }
        let body_entry = map.entry(dir.fonts.body.family.clone()).or_default();
        for w in &dir.fonts.body.weights {
            body_entry.insert(u32::from(*w));
        }
        if let Some(ref detail) = dir.fonts.detail {
            let detail_entry = map.entry(detail.family.clone()).or_default();
            for w in &detail.weights {
                detail_entry.insert(u32::from(*w));
            }
        }
    }

    map.into_iter()
        .map(|(family, weights)| FontUse {
            family,
            weights: weights.into_iter().collect(),
        })
        .collect()
}

fn families_in_href(href: &str) -> BTreeSet<String> {
    let Ok(parsed) = Url::parse(href) else {
        return BTreeSet::new();
    };
    let mut present = BTreeSet::new();
    for (key, value) in parsed.query_pairs() {
        if key == "family" {
            let name = value.split(':').next().unwrap_or(&value).trim();
            if !name.is_empty() {
                present.insert(name.to_ascii_lowercase());
            }
        }
    }
    present
}

/// Appends any missing design-direction `family=` parameters to a Google Fonts CSS URL.
pub fn direction_fonts_href(base: &str) -> String {
    use std::fmt::Write as _;

    let present = families_in_href(base);
    let mut out = base.to_string();
    for font in direction_font_uses() {
        if present.contains(&font.family.to_ascii_lowercase()) {
            continue;
        }
        let sep = if out.contains('?') { '&' } else { '?' };
        let encoded_family = font.family.replace(' ', "+");
        if font.weights.is_empty() {
            let _ = write!(out, "{sep}family={encoded_family}");
        } else {
            let weights: Vec<String> = font.weights.iter().map(ToString::to_string).collect();
            let _ = write!(
                out,
                "{sep}family={encoded_family}:wght@{}",
                weights.join(";")
            );
        }
    }
    out
}

/// Returns design-direction font families absent from `href`.
pub fn missing_direction_families(href: &str) -> Vec<String> {
    let present = families_in_href(href);
    direction_font_uses()
        .into_iter()
        .filter(|font| !present.contains(&font.family.to_ascii_lowercase()))
        .map(|font| font.family)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn direction_fonts_href_covers_all_direction_families() {
        let base = "https://fonts.googleapis.com/css2?display=swap";
        let full = direction_fonts_href(base);
        assert_eq!(missing_direction_families(&full), Vec::<String>::new());
        assert_ne!(direction_font_uses(), Vec::<FontUse>::new());
    }
}
