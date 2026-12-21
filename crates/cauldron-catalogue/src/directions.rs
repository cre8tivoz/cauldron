//! Embedded design directions, CSS token generation (`tokens.css`), and agent
//! design-system documentation (`DESIGN.md`).

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fmt::Write as _;

use crate::contrast::{
    BUTTON_CONTRAST, LARGE_TEXT_CONTRAST, TEXT_CONTRAST, contrast_ratio, on_primary, round1,
    solid_primary,
};
use crate::error::CatalogueError;

/// Default shape radii indices (small controls, medium cards).
pub const DEFAULT_SHAPE: DirectionShape = DirectionShape {
    control: 1,
    card: 2,
};

/// Generated-site standards carried into both `DESIGN.md` and agent prompts.
pub const GENERATED_SITE_STANDARDS: &str = "\
## Generated-site standards

- No unintended overlaps. Text, SVG wordmarks, headings and images must not collide at any
width. If an SVG wordmark or heading relies on a loaded webfont, verify the layout with that
font actually loaded (`document.fonts.ready`, not the fallback) and size its viewBox or
flow to the real glyph box. Glyphs must never escape a short viewBox over other content.
- When the main navigation collapses on mobile, it becomes a usable disclosure menu: a small
native `details`/`summary` is enough. It needs a visible toggle, an accessible
\"Menu\" label, a 44px touch target, visible keyboard focus, Escape to close, and no focusable
links while closed. Keep inline links on desktop. This is a default, not a template: do not
force every site into the same layout.
- Decorative faded imagery behind a text section is a contextual option, not a requirement
across directions. Use it only when it suits the direction or the person asks. Keep it
low-opacity, non-interactive and behind the text, and only when body text still measures
4.5:1 (large text 3:1) against the actual composite background.
- Interaction states are visible and distinct on every control: a hover change, a pressed
or selected state that stays readable when hovered (a selected filter button must not
turn into light text on a light background), and a clearly different disabled style.
Typographic arrows (→, ↗) in labels are punctuation, not emoji icons.";

/// A font family choice within a design direction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FontChoice {
    /// CSS font family name (e.g. `Fraunces`).
    pub family: String,
    /// Fontsource package name or reference note.
    pub package: String,
    /// Font weights bundled/requested for this family.
    pub weights: Vec<u16>,
    /// Generic CSS fallback family (`serif`, `sans-serif`, or `monospace`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generic: Option<String>,
}

/// Display, body, and optional detail fonts for a design direction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionFonts {
    /// Display/heading font.
    pub display: FontChoice,
    /// Body copy font.
    pub body: FontChoice,
    /// Optional mono/detail font.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<FontChoice>,
}

/// Indices into `radii` for controls and cards.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionShape {
    /// Radius step index for buttons and inputs.
    pub control: usize,
    /// Radius step index for cards, panels, and media.
    pub card: usize,
}

/// Motion timings and easing curve.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionMotion {
    /// Quick interaction duration (e.g. `140ms`).
    pub quick: String,
    /// Settle/panel transition duration (e.g. `240ms`).
    pub settle: String,
    /// CSS easing curve.
    pub easing: String,
}

/// Structural layout, typography, surface, state, and mobile rules.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionStructure {
    /// Grid, measure, and density guidance.
    pub density: String,
    /// Display heading hierarchy guidance.
    pub display_type: String,
    /// Surface, border, and depth guidance.
    pub surfaces: String,
    /// Hover, focus, active, and disabled state guidance.
    pub states: String,
    /// Mobile collapse and reduced-motion guidance.
    pub mobile: String,
}

/// Full design direction specification.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesignDirection {
    /// Unique kebab-case direction ID.
    pub id: String,
    /// Display name.
    pub name: String,
    /// Target site category/audience.
    pub for_whom: String,
    /// Reference site studied when authoring the direction.
    pub learned_from: String,
    /// Ordered token map (`bg`, `surface`, `ink`, `muted`, `primary`, etc.).
    pub colours: IndexMap<String, String>,
    /// Typography stack.
    pub fonts: DirectionFonts,
    /// Type size scale in pixels.
    pub type_scale: Vec<f64>,
    /// Spacing scale in pixels.
    pub spacing: Vec<f64>,
    /// Border radius scale in pixels.
    pub radii: Vec<u32>,
    /// Control and card radius step indices.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shape: Option<DirectionShape>,
    /// Motion tokens.
    pub motion: DirectionMotion,
    /// Short editorial character description.
    pub character: String,
    /// Guardrails to watch out for.
    pub watch: String,
    /// Structural rules.
    pub structure: DirectionStructure,
}

/// Manifest entry in `catalogue/directions/index.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionManifestEntry {
    /// Direction ID.
    pub id: String,
    /// Direction name.
    pub name: String,
    /// Target audience.
    pub for_whom: String,
    /// Relative JSON path under `catalogue/`.
    pub path: String,
    /// Relative WebP hero image path under `catalogue/`.
    pub hero_image: String,
}

/// Root manifest for `catalogue/directions/index.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionsManifest {
    /// Default fallback structure for URL-measured reference directions.
    pub reference_structure: DirectionStructure,
    /// Ordered list of the 10 built-in design directions.
    pub directions: Vec<DirectionManifestEntry>,
}

const DIRECTIONS_INDEX_JSON: &str = include_str!("../../../catalogue/directions/index.json");

const EMBEDDED_DIRECTION_JSON: &[(&str, &str)] = &[
    (
        "directions/long-lunch.json",
        include_str!("../../../catalogue/directions/long-lunch.json"),
    ),
    (
        "directions/clear-ground.json",
        include_str!("../../../catalogue/directions/clear-ground.json"),
    ),
    (
        "directions/solid-ground.json",
        include_str!("../../../catalogue/directions/solid-ground.json"),
    ),
    (
        "directions/silver-screen.json",
        include_str!("../../../catalogue/directions/silver-screen.json"),
    ),
    (
        "directions/the-edit.json",
        include_str!("../../../catalogue/directions/the-edit.json"),
    ),
    (
        "directions/after-hours.json",
        include_str!("../../../catalogue/directions/after-hours.json"),
    ),
    (
        "directions/open-house.json",
        include_str!("../../../catalogue/directions/open-house.json"),
    ),
    (
        "directions/componine.json",
        include_str!("../../../catalogue/directions/componine.json"),
    ),
    (
        "directions/niki-studio.json",
        include_str!("../../../catalogue/directions/niki-studio.json"),
    ),
    (
        "directions/henry-from-online.json",
        include_str!("../../../catalogue/directions/henry-from-online.json"),
    ),
];

const EMBEDDED_DIRECTION_HERO_IMAGES: &[(&str, &[u8])] = &[
    (
        "assets/directions/long-lunch.webp",
        include_bytes!("../../../catalogue/assets/directions/long-lunch.webp"),
    ),
    (
        "assets/directions/good-measure.webp",
        include_bytes!("../../../catalogue/assets/directions/good-measure.webp"),
    ),
    (
        "assets/directions/solid-ground.webp",
        include_bytes!("../../../catalogue/assets/directions/solid-ground.webp"),
    ),
    (
        "assets/directions/big-idea.webp",
        include_bytes!("../../../catalogue/assets/directions/big-idea.webp"),
    ),
    (
        "assets/directions/the-edit.webp",
        include_bytes!("../../../catalogue/assets/directions/the-edit.webp"),
    ),
    (
        "assets/directions/after-hours.webp",
        include_bytes!("../../../catalogue/assets/directions/after-hours.webp"),
    ),
    (
        "assets/directions/little-neighbours.webp",
        include_bytes!("../../../catalogue/assets/directions/little-neighbours.webp"),
    ),
    (
        "assets/directions/open-house.webp",
        include_bytes!("../../../catalogue/assets/directions/open-house.webp"),
    ),
    (
        "assets/directions/soft-ritual.webp",
        include_bytes!("../../../catalogue/assets/directions/soft-ritual.webp"),
    ),
    (
        "assets/directions/quiet-frame.webp",
        include_bytes!("../../../catalogue/assets/directions/quiet-frame.webp"),
    ),
];

/// Parses the embedded directions manifest (`catalogue/directions/index.json`).
///
/// # Errors
/// Returns [`CatalogueError::InvalidJson`] if the embedded manifest cannot be parsed.
pub fn directions_manifest() -> Result<DirectionsManifest, CatalogueError> {
    serde_json::from_str(DIRECTIONS_INDEX_JSON).map_err(|source| CatalogueError::InvalidJson {
        item: "directions/index.json".to_string(),
        source,
    })
}

/// Loads all 10 embedded design directions in manifest order.
///
/// # Errors
/// Returns an error if any embedded JSON file is missing or malformed.
pub fn load_directions() -> Result<Vec<DesignDirection>, CatalogueError> {
    let manifest = directions_manifest()?;
    let mut out = Vec::with_capacity(manifest.directions.len());
    for entry in &manifest.directions {
        let raw = EMBEDDED_DIRECTION_JSON
            .iter()
            .find_map(|(path, content)| (*path == entry.path).then_some(*content))
            .ok_or_else(|| CatalogueError::MissingAsset {
                path: entry.path.clone(),
            })?;
        let dir: DesignDirection =
            serde_json::from_str(raw).map_err(|source| CatalogueError::InvalidJson {
                item: entry.path.clone(),
                source,
            })?;
        out.push(dir);
    }
    Ok(out)
}

/// Finds an embedded direction by ID.
///
/// # Errors
/// Returns an error if the embedded catalogue fails to parse.
pub fn find_direction(id: &str) -> Result<Option<DesignDirection>, CatalogueError> {
    Ok(load_directions()?.into_iter().find(|d| d.id == id))
}

/// Returns the raw WebP bytes for a direction's hero photograph, if present.
///
/// # Errors
/// Returns an error if the embedded manifest fails to parse or the asset is missing.
pub fn direction_hero_image(id: &str) -> Result<Option<&'static [u8]>, CatalogueError> {
    let manifest = directions_manifest()?;
    let Some(entry) = manifest.directions.iter().find(|d| d.id == id) else {
        return Ok(None);
    };
    let bytes = EMBEDDED_DIRECTION_HERO_IMAGES
        .iter()
        .find_map(|(path, data)| (*path == entry.hero_image).then_some(*data))
        .ok_or_else(|| CatalogueError::MissingAsset {
            path: entry.hero_image.clone(),
        })?;
    Ok(Some(bytes))
}

fn font_fallback<'a>(font: &FontChoice, fallback: &'a str) -> &'a str {
    match font.generic.as_deref() {
        Some("sans-serif") => "ui-sans-serif, sans-serif",
        Some("monospace") => "ui-monospace, monospace",
        _ => fallback,
    }
}

fn encode_google_font_family(family: &str) -> String {
    let mut out = String::with_capacity(family.len());
    for byte in family.as_bytes() {
        match *byte {
            b'A'..=b'Z'
            | b'a'..=b'z'
            | b'0'..=b'9'
            | b'-'
            | b'_'
            | b'.'
            | b'!'
            | b'~'
            | b'*'
            | b'\''
            | b'('
            | b')' => out.push(char::from(*byte)),
            b' ' => out.push('+'),
            other => {
                let _ = write!(out, "%{other:02X}");
            }
        }
    }
    out
}

fn google_fonts_import(direction: &DesignDirection) -> String {
    let mut seen_families = HashSet::new();
    let mut families = Vec::new();
    for font in [
        Some(&direction.fonts.display),
        Some(&direction.fonts.body),
        direction.fonts.detail.as_ref(),
    ]
    .into_iter()
    .flatten()
    {
        if font.package.starts_with("@fontsource/") {
            let weights = font
                .weights
                .iter()
                .map(u16::to_string)
                .collect::<Vec<_>>()
                .join(";");
            let entry = format!(
                "family={}:wght@{weights}",
                encode_google_font_family(&font.family)
            );
            if seen_families.insert(entry.clone()) {
                families.push(entry);
            }
        }
    }
    if families.is_empty() {
        String::new()
    } else {
        format!(
            "@import url('https://fonts.googleapis.com/css2?{}&display=swap');\n",
            families.join("&")
        )
    }
}

fn radii_tokens_block(direction: &DesignDirection) -> String {
    let shape = direction.shape.unwrap_or(DEFAULT_SHAPE);
    let radius_at = |step: usize| -> u32 {
        if direction.radii.is_empty() {
            0
        } else {
            direction.radii[step.min(direction.radii.len() - 1)]
        }
    };
    let mut lines: Vec<String> = direction
        .radii
        .iter()
        .enumerate()
        .map(|(idx, radius)| format!("  --cauldron-radius-{idx}: {radius}px;"))
        .collect();
    lines.push(format!(
        "  --cauldron-radius-control: {}px;",
        radius_at(shape.control)
    ));
    lines.push(format!(
        "  --cauldron-radius-card: {}px;",
        radius_at(shape.card)
    ));
    lines.join("\n")
}

/// Generates `cauldron/tokens.css` for a design direction.
pub fn tokens_css(direction: &DesignDirection) -> String {
    let primary = direction
        .colours
        .get("primary")
        .map_or("#000000", String::as_str);

    let mut colours_lines: Vec<String> = direction
        .colours
        .iter()
        .map(|(name, value)| format!("  --cauldron-c-{name}: {value};"))
        .collect();
    colours_lines.push(format!(
        "  --cauldron-c-on-primary: {};",
        on_primary(primary)
    ));
    colours_lines.push(format!(
        "  --cauldron-c-primary-solid: {};",
        solid_primary(primary)
    ));
    let colours = colours_lines.join("\n");

    let sizes = direction
        .type_scale
        .iter()
        .enumerate()
        .map(|(idx, size)| format!("  --cauldron-size-{}: {}rem;", idx + 1, size / 16.0))
        .collect::<Vec<_>>()
        .join("\n");
    let spacing = direction
        .spacing
        .iter()
        .enumerate()
        .map(|(idx, step)| format!("  --cauldron-space-{idx}: {}rem;", step / 16.0))
        .collect::<Vec<_>>()
        .join("\n");
    let radii = radii_tokens_block(direction);
    let font_import = google_fonts_import(direction);
    let detail_font = direction
        .fonts
        .detail
        .as_ref()
        .map_or_else(String::new, |f| {
            format!(
                "  --cauldron-font-detail: '{}', ui-monospace, monospace;\n",
                f.family
            )
        });

    format!(
        r"{font_import}/* {} — chosen in Cauldron. The site owns this file. */
:root {{
{colours}
{sizes}
{spacing}
{radii}
  --cauldron-font-display: '{}', {};
  --cauldron-font-body: '{}', {};
{detail_font}  --cauldron-motion-quick: {};
  --cauldron-motion-settle: {};
  --cauldron-motion-easing: {};
}}

@media (prefers-reduced-motion: reduce) {{
  *,
  *::before,
  *::after {{
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }}
}}
",
        direction.name,
        direction.fonts.display.family,
        font_fallback(&direction.fonts.display, "Georgia, serif"),
        direction.fonts.body.family,
        font_fallback(&direction.fonts.body, "ui-sans-serif, sans-serif"),
        direction.motion.quick,
        direction.motion.settle,
        direction.motion.easing,
    )
}

fn font_note(font: &FontChoice) -> String {
    if font.package.starts_with("@fontsource/") {
        String::new()
    } else {
        format!(" ({})", font.package)
    }
}

fn join_weights(weights: &[u16]) -> String {
    weights
        .iter()
        .map(u16::to_string)
        .collect::<Vec<_>>()
        .join(", ")
}

fn format_text_and_buttons_section(direction: &DesignDirection) -> String {
    let mut text_pair_lines = Vec::new();
    for name in ["ink", "muted", "primary", "primary-text", "danger"] {
        let Some(fg) = direction.colours.get(name) else {
            continue;
        };
        for background in ["bg", "surface"] {
            let Some(bg) = direction.colours.get(background) else {
                continue;
            };
            let raw = contrast_ratio(fg, bg);
            let use_note = if raw >= TEXT_CONTRAST {
                "small text and above"
            } else if raw >= LARGE_TEXT_CONTRAST {
                "large text (24px+, or 18.66px+ bold) only"
            } else {
                "decorative fills only, no text"
            };
            text_pair_lines.push(format!(
                "| {name} on {background} | {}:1 | {use_note} |",
                round1(raw)
            ));
        }
    }
    let mut button_pair_lines = Vec::new();
    if let Some(primary) = direction.colours.get("primary") {
        for name in ["surface", "bg"] {
            let Some(fg) = direction.colours.get(name) else {
                continue;
            };
            let raw = contrast_ratio(fg, primary);
            let use_note = if raw >= BUTTON_CONTRAST {
                "button labels allowed"
            } else {
                "not for button labels"
            };
            button_pair_lines.push(format!(
                "| {name} on primary fill | {}:1 | {use_note} |",
                round1(raw)
            ));
        }
    }
    let text_pairs = text_pair_lines.join("\n");
    let button_pairs = button_pair_lines.join("\n");
    let primary_text_sentence = if direction.colours.contains_key("primary-text") {
        " For small text in the primary colour (eyebrows, links, labels), use `primary-text` and keep `primary` for fills, buttons and large type."
    } else {
        ""
    };

    format!(
        "## Text and buttons\n\
\n\
Measured from this direction's own colours:\n\
\n\
| Pair | Ratio | Use |\n\
|---|---|---|\n\
{text_pairs}\n\
{button_pairs}\n\
\n\
Small text (under 24px) must use a pair at 4.5:1 or better. Large text (24px+,\n\
or 18.66px+ bold) may use a pair at 3:1 or better, and only at 3:1 or better.\n\
Button labels must be 4.5:1 or better against the colour behind them. A colour\n\
marked \"decorative fills only, no text\" measures under 3:1, so it is for\n\
backgrounds, borders and rules only: never use it for text at any size. Use\n\
`ink` for small labels and links, with an underline for links.{primary_text_sentence} If a button fill\n\
cannot carry button text at 4.5:1, use `ink` as the fill or an `ink` border on\n\
`bg` instead."
    )
}

fn format_type_section(direction: &DesignDirection) -> String {
    let display_weights = join_weights(&direction.fonts.display.weights);
    let body_weights = join_weights(&direction.fonts.body.weights);
    let detail_line = direction
        .fonts
        .detail
        .as_ref()
        .map_or_else(String::new, |f| {
            format!(
                "- Detail mono: {}{}, weights {}. Use it for prices, codes and small metadata, never for essential body copy.",
                f.family,
                font_note(f),
                join_weights(&f.weights)
            )
        });
    let detail_var_note = if direction.fonts.detail.is_some() {
        " (and `var(--cauldron-font-detail)`)"
    } else {
        ""
    };
    let type_rems = direction
        .type_scale
        .iter()
        .map(|s| format!("{}", s / 16.0))
        .collect::<Vec<_>>()
        .join(", ");

    format!(
        "## Type\n\
\n\
- Display: {}{}, weights {display_weights}\n\
- Body: {}{}, weights {body_weights}\n\
{detail_line}\n\
\n\
The fonts are loaded directly by `cauldron/tokens.css` using Google Fonts stylesheet links, and the CSS variables `var(--cauldron-font-display)` and `var(--cauldron-font-body)`{detail_var_note} are already defined there. Pages and layouts should import `cauldron/tokens.css` (for example `@import '../../cauldron/tokens.css';` in `src/styles/global.css`) and use those CSS variables directly. Never add `import '@fontsource/...'` or other npm package imports unless the package is already installed in `package.json`.\n\
\n\
Sizes, in rem: {type_rems}.\n\
No other sizes.",
        direction.fonts.display.family,
        font_note(&direction.fonts.display),
        direction.fonts.body.family,
        font_note(&direction.fonts.body),
    )
}

fn format_spacing_and_footer_sections(direction: &DesignDirection) -> String {
    let space_rems = direction
        .spacing
        .iter()
        .map(|s| format!("{}", s / 16.0))
        .collect::<Vec<_>>()
        .join(", ");
    let radii_px = direction
        .radii
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(", ");

    format!(
        "## Spacing\n\
\n\
Steps, in rem: {space_rems}.\n\
\n\
Sizes and spacing are rem values measured against a 16px root. Leave `html` at\n\
the browser's default size and apply size tokens to `body`, headings and text\n\
elements. Never set `html {{ font-size: <a rem token> }}`: that multiplies every\n\
size and spacing token and takes all of them off this scale.\n\
\n\
## Corners\n\
\n\
Radii in px: {radii_px}.\n\
\n\
## Motion\n\
\n\
{} for small changes, {} for larger ones, easing `{}`.\n\
Everything stops under `prefers-reduced-motion: reduce`.\n\
\n\
## Watch out\n\
\n\
{}\n\
\n\
{GENERATED_SITE_STANDARDS}\n\
\n\
## Token names\n\
\n\
Every token is prefixed `cauldron-` so it cannot collide with a variable your site already\n\
defines (many sites use short names like `--c-bg`).\n\
\n\
## How to use this\n\
\n\
Read `cauldron/tokens.css` and use `var(--cauldron-c-…)`, `var(--cauldron-size-…)`, `var(--cauldron-space-…)` and\n\
`var(--cauldron-radius-…)` everywhere. Buttons and form fields take `var(--cauldron-radius-control)` and cards,\n\
panels and images take `var(--cauldron-radius-card)`: those carry this direction's shape. Do not hard-code a colour,\n\
size or spacing value.\n\
Import `cauldron/tokens.css` in your global styles to get fonts and tokens; do not add uninstalled npm font packages.\n",
        direction.motion.quick, direction.motion.settle, direction.motion.easing, direction.watch,
    )
}

/// Generates `cauldron/DESIGN.md` with measured contrast pairs for a direction.
pub fn design_document(direction: &DesignDirection) -> String {
    let colours = direction
        .colours
        .iter()
        .map(|(name, value)| format!("| {name} | `{value}` |"))
        .collect::<Vec<_>>()
        .join("\n");
    let text_and_buttons = format_text_and_buttons_section(direction);
    let type_section = format_type_section(direction);
    let footer_sections = format_spacing_and_footer_sections(direction);

    format!(
        "# {}\n\
\n\
Chosen in Cauldron for: **{}**. Learned from {}.\n\
\n\
{}\n\
\n\
## Colours\n\
\n\
| Token | Value |\n\
|---|---|\n\
{colours}\n\
\n\
Every colour on the page comes from this table. Nothing else.\n\
\n\
## Layout and structure\n\
\n\
These are Cauldron's own translations of the published design notes for\n\
{}, written against this direction's spacing and type\n\
scales. Where the source used a value that is not on the scale, it has been\n\
snapped to the nearest allowed token.\n\
\n\
- **Density and grid:** {}\n\
- **Display type:** {}\n\
- **Surfaces and depth:** {}\n\
- **States:** {}\n\
- **Mobile:** {}\n\
\n\
{text_and_buttons}\n\
\n\
{type_section}\n\
\n\
{footer_sections}",
        direction.name,
        direction.for_whom,
        direction.learned_from,
        direction.character,
        direction.learned_from,
        direction.structure.density,
        direction.structure.display_type,
        direction.structure.surfaces,
        direction.structure.states,
        direction.structure.mobile,
    )
}
