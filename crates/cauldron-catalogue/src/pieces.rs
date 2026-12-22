//! Embedded Astro component library loader, assembly, and specimen preview builder.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use serde::{Deserialize, Serialize};

use crate::directions::{DesignDirection, tokens_css};
use crate::error::CatalogueError;

/// Whether a piece originates from the extended catalogue or the 5 early starters.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PieceTier {
    /// Extended section catalogue piece.
    Catalogue,
    /// Original credited starter piece.
    Starter,
}

/// Metadata entry from `catalogue/pieces/index.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceManifestEntry {
    /// Kebab-case unique piece ID.
    pub id: String,
    /// Human-readable display name.
    pub name: String,
    /// Category label (e.g. `Text effects`, `Galleries`).
    pub category: String,
    /// Folder slug for the category.
    pub category_slug: String,
    /// One-sentence description.
    pub description: String,
    /// Catalogue vs. starter tier.
    pub tier: PieceTier,
    /// Source attribution label.
    pub source: String,
    /// Licence string.
    pub licence: String,
    /// Whether the piece ships interactive vanilla JS.
    pub needs_script: bool,
    /// Inline style revision number for backwards-compatible site updates.
    pub style_revision: u32,
    /// Relative `.astro` path under `catalogue/`.
    pub path: String,
}

/// Reference-only inspiration link (no bundled code).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkShelfEntry {
    /// Display name.
    pub name: String,
    /// External reference URL.
    pub url: String,
    /// Note explaining why it is linked rather than bundled.
    pub why: String,
}

/// Root manifest for `catalogue/pieces/index.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PiecesManifest {
    /// Ordered list of all 33 bundled Astro pieces.
    pub pieces: Vec<PieceManifestEntry>,
    /// Reference-only external links shelf.
    pub links_shelf: Vec<LinkShelfEntry>,
}

/// A fully assembled, self-contained library piece ready for export or preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPiece {
    /// Unique piece ID.
    pub id: String,
    /// Display name.
    pub name: String,
    /// Category label.
    pub category: String,
    /// Short description.
    pub description: String,
    /// Tier (`catalogue` or `starter`).
    pub tier: PieceTier,
    /// Licence note.
    pub licence: String,
    /// Source label.
    pub source: String,
    /// Whether the piece includes a `<script>` block.
    pub needs_script: bool,
    /// Inline style revision number.
    pub style_revision: u32,
    /// Complete standalone `.astro` file text ready to copy into a user's site.
    pub astro: String,
    /// Full scoped CSS (`common + own_styles`, single prefix) for preview rendering.
    pub styles: String,
    /// Inner section markup with lookbook data URIs expanded.
    pub markup: String,
    /// Optional trimmed vanilla `<script>` body.
    pub script: Option<String>,
}

const PIECES_INDEX_JSON: &str = include_str!("../../../catalogue/pieces/index.json");
const SHARED_PRIMITIVES_CSS: &str = include_str!("../../../catalogue/shared/primitives.css");

const LOOKBOOK_ASSETS: &[(&str, &[u8])] = &[
    (
        "clear",
        include_bytes!("../../../catalogue/assets/lookbook/clear.webp"),
    ),
    (
        "muneyuki",
        include_bytes!("../../../catalogue/assets/lookbook/muneyuki.webp"),
    ),
    (
        "pavilion",
        include_bytes!("../../../catalogue/assets/lookbook/pavilion.webp"),
    ),
    (
        "rain",
        include_bytes!("../../../catalogue/assets/lookbook/rain.webp"),
    ),
    (
        "sanjo",
        include_bytes!("../../../catalogue/assets/lookbook/sanjo.webp"),
    ),
];

const EMBEDDED_PIECES: &[(&str, &str)] = &[
    // Text effects
    (
        "pieces/text-effects/gradient-headline.astro",
        include_str!("../../../catalogue/pieces/text-effects/gradient-headline.astro"),
    ),
    (
        "pieces/text-effects/shiny-sweep.astro",
        include_str!("../../../catalogue/pieces/text-effects/shiny-sweep.astro"),
    ),
    (
        "pieces/text-effects/marquee-strip.astro",
        include_str!("../../../catalogue/pieces/text-effects/marquee-strip.astro"),
    ),
    (
        "pieces/text-effects/heading-reveal.astro",
        include_str!("../../../catalogue/pieces/text-effects/heading-reveal.astro"),
    ),
    // Backgrounds
    (
        "pieces/backgrounds/aurora-field.astro",
        include_str!("../../../catalogue/pieces/backgrounds/aurora-field.astro"),
    ),
    (
        "pieces/backgrounds/dot-matrix.astro",
        include_str!("../../../catalogue/pieces/backgrounds/dot-matrix.astro"),
    ),
    (
        "pieces/backgrounds/grain-gradient.astro",
        include_str!("../../../catalogue/pieces/backgrounds/grain-gradient.astro"),
    ),
    (
        "pieces/backgrounds/woven-cloth.astro",
        include_str!("../../../catalogue/pieces/backgrounds/woven-cloth.astro"),
    ),
    // Cards
    (
        "pieces/cards/spotlight-card.astro",
        include_str!("../../../catalogue/pieces/cards/spotlight-card.astro"),
    ),
    (
        "pieces/cards/bento-grid.astro",
        include_str!("../../../catalogue/pieces/cards/bento-grid.astro"),
    ),
    (
        "pieces/cards/holo-card.astro",
        include_str!("../../../catalogue/pieces/cards/holo-card.astro"),
    ),
    // Galleries
    (
        "pieces/galleries/masonry-gallery.astro",
        include_str!("../../../catalogue/pieces/galleries/masonry-gallery.astro"),
    ),
    (
        "pieces/galleries/coverflow.astro",
        include_str!("../../../catalogue/pieces/galleries/coverflow.astro"),
    ),
    (
        "pieces/galleries/editorial-diptych.astro",
        include_str!("../../../catalogue/pieces/galleries/editorial-diptych.astro"),
    ),
    // Navigation
    (
        "pieces/navigation/command-palette.astro",
        include_str!("../../../catalogue/pieces/navigation/command-palette.astro"),
    ),
    (
        "pieces/navigation/dock-nav.astro",
        include_str!("../../../catalogue/pieces/navigation/dock-nav.astro"),
    ),
    (
        "pieces/navigation/pill-nav.astro",
        include_str!("../../../catalogue/pieces/navigation/pill-nav.astro"),
    ),
    // Buttons
    (
        "pieces/buttons/specular-button.astro",
        include_str!("../../../catalogue/pieces/buttons/specular-button.astro"),
    ),
    (
        "pieces/buttons/glow-cta.astro",
        include_str!("../../../catalogue/pieces/buttons/glow-cta.astro"),
    ),
    (
        "pieces/buttons/split-cta-button.astro",
        include_str!("../../../catalogue/pieces/buttons/split-cta-button.astro"),
    ),
    (
        "pieces/buttons/glow-action.astro",
        include_str!("../../../catalogue/pieces/buttons/glow-action.astro"),
    ),
    // Sections
    (
        "pieces/sections/stepper.astro",
        include_str!("../../../catalogue/pieces/sections/stepper.astro"),
    ),
    (
        "pieces/sections/stat-band.astro",
        include_str!("../../../catalogue/pieces/sections/stat-band.astro"),
    ),
    (
        "pieces/sections/editorial-hero.astro",
        include_str!("../../../catalogue/pieces/sections/editorial-hero.astro"),
    ),
    (
        "pieces/sections/pricing-ticket.astro",
        include_str!("../../../catalogue/pieces/sections/pricing-ticket.astro"),
    ),
    (
        "pieces/sections/pull-quote.astro",
        include_str!("../../../catalogue/pieces/sections/pull-quote.astro"),
    ),
    (
        "pieces/sections/faq-list.astro",
        include_str!("../../../catalogue/pieces/sections/faq-list.astro"),
    ),
    (
        "pieces/sections/comparison-table.astro",
        include_str!("../../../catalogue/pieces/sections/comparison-table.astro"),
    ),
    (
        "pieces/sections/team-grid.astro",
        include_str!("../../../catalogue/pieces/sections/team-grid.astro"),
    ),
    (
        "pieces/sections/location-hours.astro",
        include_str!("../../../catalogue/pieces/sections/location-hours.astro"),
    ),
    (
        "pieces/sections/post-list.astro",
        include_str!("../../../catalogue/pieces/sections/post-list.astro"),
    ),
    (
        "pieces/sections/editorial-intro.astro",
        include_str!("../../../catalogue/pieces/sections/editorial-intro.astro"),
    ),
    (
        "pieces/sections/newsletter-footer.astro",
        include_str!("../../../catalogue/pieces/sections/newsletter-footer.astro"),
    ),
];

/// Parses the embedded pieces manifest (`catalogue/pieces/index.json`).
///
/// # Errors
/// Returns [`CatalogueError::InvalidJson`] if the manifest cannot be parsed.
pub fn pieces_manifest() -> Result<PiecesManifest, CatalogueError> {
    serde_json::from_str(PIECES_INDEX_JSON).map_err(|source| CatalogueError::InvalidJson {
        item: "pieces/index.json".to_string(),
        source,
    })
}

/// Returns the shared primitives CSS (`.c-btn`, `.c-kicker`) scoped to `.cauldron-{id}`.
pub fn shared_parts(id: &str) -> String {
    let prefix = format!(".cauldron-{id}");
    SHARED_PRIMITIVES_CSS.replace("{{prefix}}", &prefix)
}

fn expand_lookbook_tokens(input: &str) -> String {
    if !input.contains("{{lookbook:") {
        return input.to_string();
    }
    let mut out = input.to_string();
    for (key, bytes) in LOOKBOOK_ASSETS {
        let token = format!("{{{{lookbook:{key}}}}}");
        if out.contains(&token) {
            let encoded = BASE64_STANDARD.encode(bytes);
            let data_uri = format!("data:image/webp;base64,{encoded}");
            out = out.replace(&token, &data_uri);
        }
    }
    out
}

fn common_css(id: &str, tier: PieceTier) -> String {
    let shared = shared_parts(id);
    match tier {
        PieceTier::Catalogue => format!(
            r"
.cauldron-{id} {{
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-3);
  /* Text that reads on the site's own primary: black on a light primary, white on a dark one. */
  /* Exact from the direction's own contrast maths; the formula is only a fallback
     for a site whose tokens predate --cauldron-c-on-primary. */
  --on-primary: var(--cauldron-c-on-primary, oklch(from var(--cauldron-c-primary) clamp(0, (0.56 - l) * 1000, 1) 0 0));
  --off-primary: oklch(from var(--cauldron-c-primary) clamp(0, (l - 0.58) * 1000, 1) 0 0);
}}
.cauldron-{id}, .cauldron-{id} *, .cauldron-{id} *::before, .cauldron-{id} *::after {{
  box-sizing: border-box;
}}
.cauldron-{id} p, .cauldron-{id} label, .cauldron-{id} input, .cauldron-{id} button, .cauldron-{id} a {{
  font-family: var(--cauldron-font-body);
}}
.cauldron-{id} a:focus-visible, .cauldron-{id} button:focus-visible, .cauldron-{id} input:focus-visible {{
  outline: 2px solid var(--cauldron-c-primary);
  outline-offset: 2px;
}}
{shared}"
        ),
        PieceTier::Starter => format!(
            r"
.cauldron-{id} {{ font-family: var(--cauldron-font-body); font-size: var(--cauldron-size-3);
  /* Text that reads on the site's own primary: exact when the tokens provide it. */
  --on-primary: var(--cauldron-c-on-primary, oklch(from var(--cauldron-c-primary) clamp(0, (0.56 - l) * 1000, 1) 0 0));  }}
.cauldron-{id}, .cauldron-{id} * {{ border-radius: var(--cauldron-radius-0); }}
/* Padding and borders sit inside the width, as in the catalogue pieces, so a copy
   fits on a host page that has no box-sizing reset of its own. */
.cauldron-{id}, .cauldron-{id} *, .cauldron-{id} *::before, .cauldron-{id} *::after {{ box-sizing: border-box; }}
.cauldron-{id} p, .cauldron-{id} label, .cauldron-{id} input, .cauldron-{id} button {{ font-family: var(--cauldron-font-body); }}
.cauldron-{id} input:hover {{ border-color: var(--cauldron-c-primary); }}
.cauldron-{id} button:disabled, .cauldron-{id} input:disabled {{ opacity: .45; cursor: not-allowed; }}
{shared}"
        ),
    }
}

struct ParsedAstroSource {
    markup: String,
    own_styles: String,
    script: Option<String>,
}

fn parse_astro_piece(id: &str, source: &str) -> Result<ParsedAstroSource, CatalogueError> {
    let section_open = format!("<section class=\"cauldron-{id}\">\n");
    let section_close = "\n</section>\n";
    let sec_start = source
        .find(&section_open)
        .ok_or_else(|| CatalogueError::MalformedPiece {
            piece_id: id.to_string(),
            detail: format!("missing `{section_open}` wrapper"),
        })?
        + section_open.len();
    let sec_end = source[sec_start..]
        .find(section_close)
        .map(|offset| sec_start + offset)
        .ok_or_else(|| CatalogueError::MalformedPiece {
            piece_id: id.to_string(),
            detail: "missing closing `</section>`".to_string(),
        })?;
    let raw_markup = &source[sec_start..sec_end];
    let markup = raw_markup
        .split('\n')
        .map(|line| line.strip_prefix("  ").unwrap_or(line))
        .collect::<Vec<_>>()
        .join("\n");

    let after_section = &source[sec_end + section_close.len()..];
    let style_open = "<style>\n";
    let style_close = "\n</style>";
    let style_start =
        after_section
            .find(style_open)
            .ok_or_else(|| CatalogueError::MalformedPiece {
                piece_id: id.to_string(),
                detail: "missing `<style>` block".to_string(),
            })?
            + style_open.len();
    let style_end = after_section[style_start..]
        .find(style_close)
        .map(|offset| style_start + offset)
        .ok_or_else(|| CatalogueError::MalformedPiece {
            piece_id: id.to_string(),
            detail: "missing closing `</style>`".to_string(),
        })?;
    let own_styles = after_section[style_start..style_end].to_string();

    let after_style = &after_section[style_end + style_close.len()..];
    let script = if let Some(script_pos) = after_style.find("<script>\n") {
        let script_start = script_pos + "<script>\n".len();
        let script_end = after_style[script_start..]
            .find("\n</script>")
            .map(|offset| script_start + offset)
            .ok_or_else(|| CatalogueError::MalformedPiece {
                piece_id: id.to_string(),
                detail: "missing closing `</script>`".to_string(),
            })?;
        let trimmed = after_style[script_start..script_end].trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    } else {
        None
    };

    Ok(ParsedAstroSource {
        markup: expand_lookbook_tokens(&markup),
        own_styles: expand_lookbook_tokens(&own_styles),
        script,
    })
}

fn assemble_piece(
    entry: &PieceManifestEntry,
    source: &str,
) -> Result<LibraryPiece, CatalogueError> {
    let parsed = parse_astro_piece(&entry.id, source)?;
    let prefix = format!(".cauldron-{}", entry.id);
    let doubled = format!("{prefix}{prefix}");
    let full_styles = format!("{}{}", common_css(&entry.id, entry.tier), parsed.own_styles);
    let strong_styles = full_styles.replace(&prefix, &doubled);

    let indented_markup = parsed
        .markup
        .split('\n')
        .map(|line| {
            if line.trim().is_empty() {
                String::new()
            } else {
                format!("  {line}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n");

    let astro = match entry.tier {
        PieceTier::Catalogue => {
            let mode_note = if parsed.script.is_some() {
                "Plain Astro with a small script for its interaction; it still works without JavaScript."
            } else {
                "Plain Astro, pure HTML/CSS."
            };
            let script_block = parsed
                .script
                .as_ref()
                .map_or_else(String::new, |s| format!("\n<script>\n{s}\n</script>\n"));
            format!(
                "---\n\
// {} — Cauldron catalogue piece.\n\
// {mode_note} Edit freely in your site.\n\
---\n\
\n\
<section class=\"cauldron-{}\">\n\
{indented_markup}\n\
</section>\n\
\n\
<style>\n\
{strong_styles}\n\
</style>\n\
{script_block}",
                entry.name, entry.id
            )
        }
        PieceTier::Starter => {
            let email_line = if entry.id == "newsletter-footer" {
                "const emailId = `cauldron-email-${crypto.randomUUID()}`;"
            } else {
                ""
            };
            format!(
                "---\n\
// {} — Cauldron starter set.\n\
// Look adapted from ThreeUI Community (MIT, Copyright (c) 2026 Meng To).\n\
// Plain Astro, no client-side JavaScript. Edit freely: this file belongs to your site.\n\
{email_line}\n\
---\n\
\n\
<section class=\"cauldron-{}\">\n\
{indented_markup}\n\
</section>\n\
\n\
<style>\n\
{strong_styles}\n\
</style>\n",
                entry.name, entry.id
            )
        }
    };

    Ok(LibraryPiece {
        id: entry.id.clone(),
        name: entry.name.clone(),
        category: entry.category.clone(),
        description: entry.description.clone(),
        tier: entry.tier,
        licence: entry.licence.clone(),
        source: entry.source.clone(),
        needs_script: parsed.script.is_some(),
        style_revision: entry.style_revision,
        astro,
        styles: full_styles,
        markup: parsed.markup,
        script: parsed.script,
    })
}

/// Loads and assembles all 33 embedded Astro library pieces in manifest order.
///
/// # Errors
/// Returns an error if any embedded `.astro` source or manifest is missing or malformed.
pub fn load_pieces() -> Result<Vec<LibraryPiece>, CatalogueError> {
    let manifest = pieces_manifest()?;
    let mut out = Vec::with_capacity(manifest.pieces.len());
    for entry in &manifest.pieces {
        let raw = EMBEDDED_PIECES
            .iter()
            .find_map(|(path, content)| (*path == entry.path).then_some(*content))
            .ok_or_else(|| CatalogueError::MissingAsset {
                path: entry.path.clone(),
            })?;
        out.push(assemble_piece(entry, raw)?);
    }
    Ok(out)
}

/// Finds an assembled library piece by ID.
///
/// # Errors
/// Returns an error if loading the embedded catalogue fails.
pub fn find_piece(id: &str) -> Result<Option<LibraryPiece>, CatalogueError> {
    Ok(load_pieces()?.into_iter().find(|p| p.id == id))
}

/// Loads the curated external links shelf from the embedded pieces manifest.
///
/// # Errors
/// Returns an error if the embedded manifest cannot be parsed.
pub fn load_links_shelf() -> Result<Vec<LinkShelfEntry>, CatalogueError> {
    Ok(pieces_manifest()?.links_shelf)
}

fn neutralize_hrefs(markup: &str) -> String {
    let mut out = String::with_capacity(markup.len());
    let mut rest = markup;
    while let Some(pos) = rest.find("href=\"") {
        out.push_str(&rest[..pos]);
        out.push_str("href=\"#\"");
        let after_open = &rest[pos + "href=\"".len()..];
        if let Some(close) = after_open.find('"') {
            rest = &after_open[close + 1..];
        } else {
            rest = "";
            break;
        }
    }
    out.push_str(rest);
    out
}

fn escape_closing_script(script: &str) -> String {
    let mut out = String::with_capacity(script.len());
    let lower = script.to_ascii_lowercase();
    let mut cursor = 0;
    while let Some(rel) = lower[cursor..].find("</script") {
        let abs = cursor + rel;
        out.push_str(&script[cursor..abs]);
        out.push_str("<\\/script");
        cursor = abs + "</script".len();
    }
    out.push_str(&script[cursor..]);
    out
}

/// Builds the sandboxed specimen preview HTML for a library piece.
pub fn piece_preview(
    piece: &LibraryPiece,
    direction: &DesignDirection,
    interactive: bool,
) -> String {
    let css = tokens_css(direction).replace('<', "\\3c ");
    let markup = neutralize_hrefs(
        &piece
            .markup
            .replace("{emailId}", "\"cauldron-news-email-preview\""),
    );
    let csp = if interactive {
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'"
    } else {
        "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'"
    };
    let preview_link_guard = "document.addEventListener('click', (event) => { const a = event.target instanceof Element ? event.target.closest('a[href]') : null; if (a) event.preventDefault(); });";
    let piece_script = piece
        .script
        .as_deref()
        .map_or_else(String::new, |s| format!("\n{}", escape_closing_script(s)));
    let script_block = if interactive {
        format!("\n<script>\n{preview_link_guard}{piece_script}\n</script>")
    } else {
        String::new()
    };

    format!(
        r#"<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="{csp}" />
<style>{css}</style>
<style>
  *, *::before, *::after {{ box-sizing: border-box; }}
  html, body {{ height: 100%; }}
  body {{ margin: 0; min-height: 100vh; display: flex; flex-direction: column;
    background: var(--cauldron-c-bg); color: var(--cauldron-c-ink);
    font-family: var(--cauldron-font-body); }}
  /* The section fills the whole specimen frame, so a component's own
     background is the canvas (no box-inside-a-box letterboxing), and its
     content centres within it. min-width:0 stops auto-fit grids inflating
     past a narrow phone frame. */
  body > section {{ flex: 1 0 auto; min-width: 0; min-height: 100vh;
    display: flex; flex-direction: column; justify-content: center; }}
  {}
</style></head>
<body><section class="cauldron-{}">{markup}</section>{script_block}</body></html>"#,
        piece.styles, piece.id
    )
}
