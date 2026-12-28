//! Cauldron's embedded catalogue of design directions, showcase palettes, and
//! portable Astro component pieces.
//!
//! Every asset lives as a real `.astro`, `.css`, `.json`, or `.webp` file under
//! `catalogue/` and is compiled directly into the Rust binary.

pub mod contrast;
pub mod directions;
pub mod error;
pub mod pieces;
pub mod showcase;
pub mod starters;

pub use contrast::{
    BUTTON_CONTRAST, FOCUS_CONTRAST, LARGE_TEXT_CONTRAST, Rgba, TEXT_CONTRAST, contrast_ratio,
    mix_hex, on_primary, parse_colour, round1, solid_primary,
};
pub use directions::{
    DEFAULT_SHAPE, DesignDirection, DirectionFonts, DirectionManifestEntry, DirectionMotion,
    DirectionShape, DirectionStructure, DirectionsManifest, FontChoice, GENERATED_SITE_STANDARDS,
    design_document, direction_hero_image, directions_manifest, find_direction, load_directions,
    tokens_css,
};
pub use error::CatalogueError;
pub use pieces::{
    LibraryPiece, LinkShelfEntry, PieceManifestEntry, PieceTier, PiecesManifest, find_piece,
    load_links_shelf, load_pieces, piece_preview, pieces_manifest, shared_parts,
};
pub use showcase::{
    ShowcaseConfig, ShowcasePalette, demo_direction_for, load_showcase_config,
    showcase_direction_by_id,
};
pub use starters::{
    ASTRO_VERSION_TESTED, StarterTemplate, find_starter_template, resolve_starter_direction,
    starter_files, starter_preview_html, starter_templates,
};

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use std::collections::HashSet;

    #[test]
    fn loads_all_ten_directions_including_settled_set() {
        let dirs = load_directions().expect("all 10 directions load");
        assert_eq!(dirs.len(), 10);

        let ids: HashSet<&str> = dirs.iter().map(|d| d.id.as_str()).collect();
        for required in [
            "long-lunch",
            "clear-ground",
            "solid-ground",
            "silver-screen",
            "the-edit",
            "after-hours",
            "open-house",
            "componine",
            "niki-studio",
            "henry-from-online",
        ] {
            assert!(ids.contains(required), "missing direction `{required}`");
            let hero = direction_hero_image(required)
                .expect("hero lookup ok")
                .expect("hero bytes exist");
            assert!(hero.len() > 1024, "hero image for `{required}` too small");
            assert_eq!(&hero[..4], b"RIFF", "hero `{required}` must be valid WebP");
        }
    }

    #[test]
    fn loads_all_33_pieces_with_expanded_lookbook_media() {
        let pieces = load_pieces().expect("all 33 pieces load");
        assert_eq!(pieces.len(), 33);

        let mut seen = HashSet::new();
        for piece in &pieces {
            assert!(seen.insert(piece.id.as_str()), "duplicate id {}", piece.id);
            assert!(
                !piece.astro.contains("{{lookbook:"),
                "unexpanded lookbook token in {}",
                piece.id
            );
            assert!(
                piece
                    .astro
                    .contains(&format!("<section class=\"cauldron-{}\">", piece.id)),
                "missing section wrapper in {}",
                piece.id
            );
            assert!(
                piece.astro.contains("<style>"),
                "missing style in {}",
                piece.id
            );
            let demo = demo_direction_for(&piece.id).expect("demo direction");
            let html = piece_preview(piece, &demo, true);
            assert!(html.contains("<!doctype html>"));
            assert!(html.contains(&format!("class=\"cauldron-{}\"", piece.id)));
        }

        let masonry = pieces
            .iter()
            .find(|p| p.id == "masonry-gallery")
            .expect("masonry-gallery present");
        assert!(
            masonry.markup.contains("data:image/webp;base64,"),
            "lookbook images should expand into self-contained data URIs"
        );
    }

    #[test]
    fn loads_all_eight_showcase_palettes() {
        let cfg = load_showcase_config().expect("showcase config loads");
        assert_eq!(cfg.palettes.len(), 8);
        for palette in &cfg.palettes {
            let dir = showcase_direction_by_id(&palette.id)
                .expect("showcase lookup")
                .expect("palette builds direction");
            assert_eq!(dir.id, format!("demo-{}", palette.id));
            assert_ne!(tokens_css(&dir), "");
        }
    }

    #[test]
    fn forbids_solid_side_stripes_in_all_catalogue_pieces() {
        let pieces = load_pieces().expect("all pieces load");
        for piece in &pieces {
            for line in piece.styles.lines() {
                let lower = line.to_ascii_lowercase();
                let is_side_border = lower.contains("border-left:")
                    || lower.contains("border-right:")
                    || lower.contains("border-inline-start:")
                    || lower.contains("border-inline-end:");
                if is_side_border && lower.contains("solid") {
                    let has_banned_width = lower.contains("2px")
                        || lower.contains("3px")
                        || lower.contains("4px")
                        || lower.contains("5px")
                        || lower.contains("6px");
                    assert!(
                        !has_banned_width,
                        "banned solid side-stripe detected in `{}`: {}",
                        piece.id,
                        line.trim()
                    );
                }
            }
        }
    }

    #[test]
    fn rebuilt_starters_support_all_ten_directions_and_enforce_visual_bans() {
        let templates = starter_templates();
        assert_eq!(templates.len(), 5);
        assert_eq!(templates[0].id, "penta", "Penta artist starter comes first");
        assert_eq!(
            templates[1].id, "sunday-table",
            "Sunday Table cafe starter comes second"
        );

        let all_dirs = load_directions().expect("10 directions");
        assert_eq!(all_dirs.len(), 10);

        for tpl in &templates {
            // Every starter can pair with every one of the 10 directions.
            for dir in &all_dirs {
                let resolved =
                    resolve_starter_direction(&tpl.id, Some(&dir.id)).expect("direction resolves");
                assert_eq!(resolved.id, dir.id);
                let preview = starter_preview_html(tpl, &resolved);
                assert!(preview.contains("<!doctype html>"));
            }

            let files = starter_files(&tpl.id, "Studio Demo");
            let base = files
                .get("src/layouts/Base.astro")
                .expect("Base.astro present");
            assert!(base.contains("import '../../cauldron/tokens.css'"));
            assert!(!base.contains("fonts.googleapis.com"));
            assert!(base.contains("prefers-reduced-motion: reduce"));
            assert!(base.contains(":focus-visible"));

            if tpl.id != "minimal" {
                assert!(base.contains("details class=\"mobile-nav\""));
                assert!(base.contains("aria-label=\"Menu\""));
                assert!(base.contains("min-height: 44px"));
                assert!(base.contains("Escape"));
                assert!(base.contains(":disabled"));
            }

            for (rel, body) in &files {
                assert!(
                    !body.contains(" style=\""),
                    "{}:{rel} must not contain inline style attributes",
                    tpl.id
                );
                for line in body.lines() {
                    let lower = line.to_ascii_lowercase();
                    let is_side = lower.contains("border-left:")
                        || lower.contains("border-right:")
                        || lower.contains("border-inline-start:")
                        || lower.contains("border-inline-end:");
                    if is_side && lower.contains("solid") {
                        let banned = lower.contains("2px")
                            || lower.contains("3px")
                            || lower.contains("4px")
                            || lower.contains("5px")
                            || lower.contains("6px");
                        assert!(
                            !banned,
                            "banned solid side-stripe in {}:{rel}: {}",
                            tpl.id,
                            line.trim()
                        );
                    }
                }
            }
        }
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GoldenSnapshot {
        directions: Vec<GoldenDirection>,
        pieces: Vec<GoldenPiece>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GoldenDirection {
        id: String,
        on_primary: String,
        solid_primary: String,
        tokens_css: String,
        design_document: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct GoldenPiece {
        id: String,
        astro: String,
        markup: String,
        styles: String,
        script: Option<String>,
        preview_static: String,
        preview_interactive: String,
    }

    #[test]
    fn matches_typescript_golden_snapshot_byte_for_byte_when_provided() {
        let Ok(path) = std::env::var("CAULDRON_TS_PARITY_GOLDEN") else {
            return;
        };
        let raw = std::fs::read_to_string(&path).expect("read golden snapshot");
        let golden: GoldenSnapshot = serde_json::from_str(&raw).expect("parse golden snapshot");

        let dirs = load_directions().expect("load directions");
        assert_eq!(dirs.len(), golden.directions.len());
        for (dir, exp) in dirs.iter().zip(&golden.directions) {
            assert_eq!(dir.id, exp.id);
            let primary = dir.colours.get("primary").expect("primary colour");
            assert_eq!(on_primary(primary), exp.on_primary, "on_primary {}", dir.id);
            assert_eq!(
                solid_primary(primary),
                exp.solid_primary,
                "solid_primary {}",
                dir.id
            );
            assert_eq!(tokens_css(dir), exp.tokens_css, "tokens_css {}", dir.id);
            assert_eq!(
                design_document(dir),
                exp.design_document,
                "design_document {}",
                dir.id
            );
        }

        let pieces = load_pieces().expect("load pieces");
        assert_eq!(pieces.len(), golden.pieces.len());
        for (piece, exp) in pieces.iter().zip(&golden.pieces) {
            assert_eq!(piece.id, exp.id);
            assert_eq!(piece.markup, exp.markup, "markup {}", piece.id);
            assert_eq!(piece.styles, exp.styles, "styles {}", piece.id);
            assert_eq!(piece.script, exp.script, "script {}", piece.id);
            assert_eq!(piece.astro, exp.astro, "astro {}", piece.id);

            let demo = demo_direction_for(&piece.id).expect("demo dir");
            assert_eq!(
                piece_preview(piece, &demo, false),
                exp.preview_static,
                "preview_static {}",
                piece.id
            );
            assert_eq!(
                piece_preview(piece, &demo, true),
                exp.preview_interactive,
                "preview_interactive {}",
                piece.id
            );
        }
    }

    #[test]
    fn starter_base_css_enforces_hidden_attribute() {
        let files = starter_files("sunday-table", "Test");
        let base = files
            .get("src/layouts/Base.astro")
            .expect("Base.astro should exist");
        assert!(base.contains("[hidden]"));
        assert!(base.contains("display: none !important"));
    }

    #[test]
    fn starter_layout_props_never_double_escape_entities_or_site_names() {
        let st_files = starter_files("sunday-table", "Sunday Table");
        let st_index = st_files.get("src/pages/index.astro").expect("index");
        let st_visit = st_files.get("src/pages/visit.astro").expect("visit");
        assert!(st_index.contains("<Base title=\"Sunday Table — Cafe & Bakery\""));
        assert!(st_visit.contains("<Base title=\"Visit & Hours — Sunday Table\""));

        let gt_files = starter_files("good-trade", "Good Trade");
        assert!(
            gt_files
                .get("src/pages/index.astro")
                .expect("index")
                .contains("Craft Trades & Joinery")
        );

        let td_files = starter_files("the-desk", "The Desk");
        assert!(
            td_files
                .get("src/pages/index.astro")
                .expect("index")
                .contains("Essays & Field Notes")
        );

        let tricky = "Bread & \"Butter\" <Co> {1}";
        for tpl in starter_templates() {
            let files = starter_files(&tpl.id, tricky);
            for (rel, content) in &files {
                if !rel.starts_with("src/pages/") {
                    continue;
                }
                for line in content.lines() {
                    if line.trim_start().starts_with("<Base ") {
                        assert!(
                            !line.contains("&amp;") && !line.contains("&quot;"),
                            "{}:{rel} must not HTML-escape Astro prop line: {line}",
                            tpl.id
                        );
                    }
                }
            }
            if tpl.id == "minimal" {
                let min_index = files.get("src/pages/index.astro").expect("minimal index");
                assert!(
                    min_index.contains(
                        "<h1>Bread &amp; &quot;Butter&quot; &lt;Co&gt; &#123;1&#125;</h1>"
                    ),
                    "HTML body text should escape braces and HTML specials: {min_index}"
                );
            }
        }
    }

    #[test]
    fn penta_metadata_contrast_and_sunday_table_weekend_hours_match_direction() {
        let penta = starter_templates()
            .into_iter()
            .find(|t| t.id == "penta")
            .expect("penta starter");
        let the_edit = find_direction("the-edit")
            .expect("load direction")
            .expect("the-edit exists");
        assert_eq!(penta.direction_id, the_edit.id);
        assert!(penta.fonts.contains(&the_edit.fonts.display.family));
        assert!(penta.fonts.contains(&the_edit.fonts.body.family));
        assert_eq!(
            penta.swatches[3].to_ascii_lowercase(),
            the_edit
                .colours
                .get("primary")
                .expect("primary colour")
                .to_ascii_lowercase()
        );

        let penta_files = starter_files("penta", "Penta Studio");
        let penta_index = penta_files.get("src/pages/index.astro").expect("index");
        assert!(
            penta_index.contains(
                ".work-trigger.is-active .work-title {\n    color: var(--cauldron-c-ink);"
            ),
            "active work title must use high-contrast ink token"
        );

        let st_files = starter_files("sunday-table", "Sunday Table");
        let st_index = st_files.get("src/pages/index.astro").expect("index");
        assert!(st_index.contains("480"));
        assert!(st_index.contains("930"));
        assert!(st_index.contains("15:30"));
    }
}
