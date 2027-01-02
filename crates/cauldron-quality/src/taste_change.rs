//! Static CSS/Astro taste auditing for agent changes (`changedStyleText`, `checkTasteOfCss`,
//! `changedSelectors`, `changedPages`).

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::OnceLock;

use cauldron_catalogue::{DesignDirection, parse_colour};
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::tastes::{Finding, FindingKind, FindingScope, FindingStatus};

const GENERIC_SAAS_ACCENTS: &[&str] = &["#2563eb", "#3b82f6", "#7c3aed", "#6366f1", "#4f46e5"];
const IGNORED_KEYWORDS: &[&str] = &[
    "0",
    "0px",
    "0rem",
    "auto",
    "inherit",
    "initial",
    "unset",
    "transparent",
    "currentcolor",
    "none",
];

/// A changed file's before/after source text for change-scoped taste auditing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChangedText {
    /// Relative or absolute file path.
    pub file: String,
    /// Previous file content (`None` if newly created).
    pub before: Option<String>,
    /// New file content (`None` if deleted).
    pub after: Option<String>,
}

/// Extracted changed pages and whether shared non-page assets also changed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangedPages {
    /// Specific routes derived from `src/pages/*`.
    pub pages: Vec<String>,
    /// True if layouts, components, styles, or dynamic `[slug]` routes changed.
    pub shared: bool,
}

/// Extracts CSS content from `.css`/`.pcss` files and `<style>` blocks in `.astro`/markup files.
pub fn changed_style_text(changed: &[ChangedText]) -> Vec<(String, String)> {
    static STYLE_RE: OnceLock<Regex> = OnceLock::new();
    let style_re = STYLE_RE.get_or_init(|| {
        Regex::new(r"(?is)<style\b[^>]*>(.*?)</style>").unwrap_or_else(|_| unreachable!())
    });

    let mut out = Vec::new();
    for item in changed {
        let Some(ref after) = item.after else {
            continue;
        };
        let ext = Path::new(&item.file)
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();

        if matches!(ext.as_str(), "css" | "pcss") {
            out.push((item.file.clone(), after.clone()));
        } else if matches!(
            ext.as_str(),
            "astro" | "html" | "htm" | "md" | "mdx" | "tsx" | "jsx" | "vue" | "svelte"
        ) {
            let mut css = String::new();
            for cap in style_re.captures_iter(after) {
                if let Some(m) = cap.get(1) {
                    css.push_str(m.as_str());
                    css.push('\n');
                }
            }
            if !css.trim().is_empty() {
                out.push((item.file.clone(), css));
            }
        }
    }
    out
}

/// Extracts newly introduced or modified `.class` and `#id` selectors (up to 120).
pub fn changed_selectors(changed: &[ChangedText]) -> Vec<String> {
    static CLASS_RE: OnceLock<Regex> = OnceLock::new();
    static ID_RE: OnceLock<Regex> = OnceLock::new();
    let class_re = CLASS_RE.get_or_init(|| {
        Regex::new(r#"\bclass\s*=\s*["']([^"']+)["']"#).unwrap_or_else(|_| unreachable!())
    });
    let id_re = ID_RE.get_or_init(|| {
        Regex::new(r#"\bid\s*=\s*["']([A-Za-z0-9_-]+)["']"#).unwrap_or_else(|_| unreachable!())
    });

    let mut selectors = BTreeSet::new();
    for item in changed {
        let Some(ref after) = item.after else {
            continue;
        };
        let before = item.before.as_deref().unwrap_or("");
        for cap in class_re.captures_iter(after) {
            if let Some(m) = cap.get(1) {
                for cls in m.as_str().split_whitespace() {
                    if !before.contains(cls)
                        && cls
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                    {
                        selectors.insert(format!(".{cls}"));
                    }
                }
            }
        }
        for cap in id_re.captures_iter(after) {
            if let Some(m) = cap.get(1) {
                let id = m.as_str();
                if !before.contains(id) {
                    selectors.insert(format!("#{id}"));
                }
            }
        }
        if selectors.len() >= 120 {
            break;
        }
    }
    selectors.into_iter().take(120).collect()
}

/// Maps changed files to built Astro page routes and flags shared changes.
pub fn changed_pages(changed: &[ChangedText]) -> ChangedPages {
    let mut pages = BTreeSet::new();
    let mut shared = false;

    for item in changed {
        let normalized = item.file.replace('\\', "/");
        if let Some(rest) = normalized
            .strip_prefix("src/pages/")
            .or_else(|| normalized.split("src/pages/").nth(1))
        {
            if rest.contains('[') {
                shared = true;
                continue;
            }
            let without_ext = rest
                .strip_suffix(".astro")
                .or_else(|| rest.strip_suffix(".md"))
                .or_else(|| rest.strip_suffix(".mdx"))
                .or_else(|| rest.strip_suffix(".html"))
                .unwrap_or(rest);
            let route = if without_ext == "index" {
                "/".to_string()
            } else if let Some(prefix) = without_ext.strip_suffix("/index") {
                format!("/{prefix}/")
            } else {
                format!("/{without_ext}")
            };
            pages.insert(route);
        } else {
            shared = true;
        }
    }

    ChangedPages {
        pages: pages.into_iter().collect(),
        shared,
    }
}

fn is_svg_text_selector_part(part: &str) -> bool {
    let trimmed = part.trim();
    if trimmed.is_empty() {
        return false;
    }
    let last_compound = trimmed
        .rsplit(|c: char| c.is_ascii_whitespace() || matches!(c, '>' | '+' | '~'))
        .next()
        .unwrap_or("")
        .trim();
    let tag: String = last_compound
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    tag.eq_ignore_ascii_case("text")
}

fn is_svg_text_selector(selector: &str) -> bool {
    let parts: Vec<&str> = selector
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    !parts.is_empty() && parts.iter().all(|part| is_svg_text_selector_part(part))
}

fn collect_css_rules<'a>(css: &'a str, out: &mut Vec<(&'a str, &'a str)>) {
    let bytes = css.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;
    let mut seg_start = 0usize;

    while i < len {
        match bytes[i] {
            b'\\' => {
                i += 1;
                if let Some(ch) = css[i..].chars().next() {
                    i += ch.len_utf8();
                }
            }
            b'"' | b'\'' => {
                let quote = bytes[i];
                i += 1;
                while i < len {
                    if bytes[i] == b'\\' {
                        i += 1;
                        if let Some(ch) = css[i..].chars().next() {
                            i += ch.len_utf8();
                        }
                    } else if bytes[i] == quote {
                        i += 1;
                        break;
                    } else {
                        i += 1;
                    }
                }
            }
            b';' => {
                // Skip top-level at-rule statements like `@import ...;` before the next selector.
                seg_start = i + 1;
                i += 1;
            }
            b'{' => {
                let prelude = css[seg_start..i].trim();
                let body_start = i + 1;
                let mut depth = 1usize;
                i += 1;
                while i < len && depth > 0 {
                    match bytes[i] {
                        b'\\' => {
                            i += 1;
                            if let Some(ch) = css[i..].chars().next() {
                                i += ch.len_utf8();
                            }
                        }
                        b'"' | b'\'' => {
                            let quote = bytes[i];
                            i += 1;
                            while i < len {
                                if bytes[i] == b'\\' {
                                    i += 1;
                                    if let Some(ch) = css[i..].chars().next() {
                                        i += ch.len_utf8();
                                    }
                                } else if bytes[i] == quote {
                                    i += 1;
                                    break;
                                } else {
                                    i += 1;
                                }
                            }
                        }
                        b'{' => {
                            depth += 1;
                            i += 1;
                        }
                        b'}' => {
                            depth -= 1;
                            if depth == 0 {
                                break;
                            }
                            i += 1;
                        }
                        _ => i += 1,
                    }
                }
                let body = &css[body_start..i];
                if i < len && bytes[i] == b'}' {
                    i += 1;
                }
                seg_start = i;

                let lower = prelude.to_ascii_lowercase();
                if lower.starts_with('@') {
                    if !(lower.starts_with("@keyframes")
                        || lower.starts_with("@-webkit-keyframes")
                        || lower.starts_with("@font-face")
                        || lower.starts_with("@property")
                        || lower.starts_with("@page"))
                    {
                        collect_css_rules(body, out);
                    }
                } else {
                    out.push((prelude, body));
                }
            }
            _ => i += 1,
        }
    }
}

fn direction_palette_hexes(direction: &DesignDirection) -> BTreeSet<String> {
    direction
        .colours
        .values()
        .map(|c| c.trim().to_ascii_lowercase())
        .collect()
}

fn parse_px_lengths(value: &str) -> Vec<f64> {
    let mut out = Vec::new();
    for raw in value.split([' ', ',', '/']) {
        let tok = raw.trim().to_ascii_lowercase();
        if tok.is_empty()
            || tok.starts_with("var(")
            || tok.starts_with("calc(")
            || tok.starts_with("clamp(")
            || tok.starts_with("min(")
            || tok.starts_with("max(")
            || tok.ends_with('%')
            || tok.ends_with("vw")
            || tok.ends_with("vh")
            || tok.ends_with("vmin")
            || tok.ends_with("vmax")
            || tok.ends_with("ch")
            || tok.ends_with("ex")
        {
            continue;
        }
        if let Some(n) = tok.strip_suffix("px").and_then(|s| s.parse::<f64>().ok()) {
            out.push(n.abs());
        } else if let Some(n) = tok
            .strip_suffix("rem")
            .or_else(|| tok.strip_suffix("em"))
            .and_then(|s| s.parse::<f64>().ok())
        {
            out.push((n * 16.0).abs());
        }
    }
    out
}

fn matches_scale(px: f64, scale: &[f64]) -> bool {
    if px <= 1.0 {
        return true;
    }
    scale.iter().any(|s| (s - px).abs() <= 0.6)
}

/// Audits CSS declarations against a [`DesignDirection`] and permanent bans (side stripes,
/// generic `SaaS` accents, off-scale spacing/type/radii, and >5% hardcoded token ratio).
#[allow(clippy::too_many_lines)]
pub fn check_taste_of_css(
    css: &str,
    direction: &DesignDirection,
    scope: FindingScope,
    file_label: &str,
) -> Vec<Finding> {
    static COMMENT_RE: OnceLock<Regex> = OnceLock::new();
    static SIDE_BORDER_RE: OnceLock<Regex> = OnceLock::new();
    static DECL_RE: OnceLock<Regex> = OnceLock::new();

    let comment_re =
        COMMENT_RE.get_or_init(|| Regex::new(r"(?s)/\*.*?\*/").unwrap_or_else(|_| unreachable!()));
    let side_border_re = SIDE_BORDER_RE.get_or_init(|| {
        Regex::new(r"(?i)\bborder-(?:left|right|inline-start|inline-end)\s*:\s*([2-9]|\d{2,})(?:\.\d+)?px\s+solid\b")
            .unwrap_or_else(|_| unreachable!())
    });
    let decl_re = DECL_RE.get_or_init(|| {
        Regex::new(r"(?m)([a-zA-Z-]+)\s*:\s*([^;{}]+)").unwrap_or_else(|_| unreachable!())
    });

    let stripped = comment_re.replace_all(css, "");
    let palette = direction_palette_hexes(direction);
    let prefix = match scope {
        FindingScope::Site => "taste",
        FindingScope::Change => "taste-changed",
    };
    let label_prefix = match scope {
        FindingScope::Site => "",
        FindingScope::Change => "Agent changes: ",
    };

    let mut findings = Vec::new();

    // 1. Permanent side-stripe ban.
    if side_border_re.is_match(&stripped) {
        findings.push(Finding {
            id: format!("{prefix}-side-stripes-{file_label}"),
            label: format!("{label_prefix}No side stripes on cards"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!("Found a banned 2px+ solid side accent border in {file_label}."),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    // 2. Generic SaaS accents not named in direction palette.
    let lower_css = stripped.to_ascii_lowercase();
    let bad_accents: Vec<&str> = GENERIC_SAAS_ACCENTS
        .iter()
        .copied()
        .filter(|hex| !palette.contains(*hex) && lower_css.contains(*hex))
        .collect();
    if !bad_accents.is_empty() {
        findings.push(Finding {
            id: format!("{prefix}-accents-{file_label}"),
            label: format!("{label_prefix}No generic SaaS accents"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!(
                "Found unchosen SaaS accent colour(s) in {file_label}: {}",
                bad_accents.join(", ")
            ),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    // 3. Declaration-level token, spacing, type, and radius checks.
    let mut total_tokenizable = 0usize;
    let mut hardcoded_count = 0usize;
    let mut off_spacing = Vec::new();
    let mut off_type = Vec::new();
    let mut off_radii = Vec::new();

    let mut rules = Vec::new();
    collect_css_rules(&stripped, &mut rules);
    if rules.is_empty() && !stripped.contains('{') {
        rules.push(("", stripped.as_ref()));
    }

    for (current_selector, body) in rules {
        let svg_text_rule = is_svg_text_selector(current_selector);
        for cap in decl_re.captures_iter(body) {
            let prop = cap
                .get(1)
                .map_or("", |m| m.as_str())
                .trim()
                .to_ascii_lowercase();
            let val = cap.get(2).map_or("", |m| m.as_str()).trim();
            let val_lower = val.to_ascii_lowercase();
            if prop.starts_with("--") || IGNORED_KEYWORDS.contains(&val_lower.as_str()) {
                continue;
            }
            if prop == "font-size" && svg_text_rule {
                continue;
            }

            let is_tokenizable = matches!(
                prop.as_str(),
                "color"
                    | "background"
                    | "background-color"
                    | "border-color"
                    | "margin"
                    | "margin-top"
                    | "margin-right"
                    | "margin-bottom"
                    | "margin-left"
                    | "padding"
                    | "padding-top"
                    | "padding-right"
                    | "padding-bottom"
                    | "padding-left"
                    | "gap"
                    | "row-gap"
                    | "column-gap"
                    | "font-size"
            );
            if is_tokenizable {
                total_tokenizable += 1;
                let uses_token = val_lower.contains("var(--cauldron-");
                if !uses_token && (parse_colour(val).is_some() || !parse_px_lengths(val).is_empty())
                {
                    hardcoded_count += 1;
                }
            }

            if matches!(
                prop.as_str(),
                "margin"
                    | "margin-top"
                    | "margin-right"
                    | "margin-bottom"
                    | "margin-left"
                    | "padding"
                    | "padding-top"
                    | "padding-right"
                    | "padding-bottom"
                    | "padding-left"
                    | "gap"
                    | "row-gap"
                    | "column-gap"
            ) {
                for px in parse_px_lengths(val) {
                    if !matches_scale(px, &direction.spacing) && off_spacing.len() < 4 {
                        off_spacing.push(format!("{prop}: {px}px"));
                    }
                }
            } else if prop == "font-size" {
                for px in parse_px_lengths(val) {
                    if !matches_scale(px, &direction.type_scale) && off_type.len() < 4 {
                        off_type.push(format!("{px}px"));
                    }
                }
            } else if prop.starts_with("border-") && prop.ends_with("radius") {
                let radii_f64: Vec<f64> = direction.radii.iter().map(|r| f64::from(*r)).collect();
                for px in parse_px_lengths(val) {
                    if px < 900.0 && !matches_scale(px, &radii_f64) && off_radii.len() < 4 {
                        off_radii.push(format!("{px}px"));
                    }
                }
            }
        }
    }

    if !off_spacing.is_empty() {
        findings.push(Finding {
            id: format!("{prefix}-spacing-{file_label}"),
            label: format!("{label_prefix}Spacing follows direction"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!(
                "Off-scale spacing in {file_label}: {}",
                off_spacing.join(", ")
            ),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    if !off_type.is_empty() {
        findings.push(Finding {
            id: format!("{prefix}-type-{file_label}"),
            label: format!("{label_prefix}Type sizes use direction"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!(
                "Off-scale font-size in {file_label}: {}",
                off_type.join(", ")
            ),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    if !off_radii.is_empty() {
        findings.push(Finding {
            id: format!("{prefix}-radius-{file_label}"),
            label: format!("{label_prefix}Radii follow direction"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!(
                "Off-scale border-radius in {file_label}: {}",
                off_radii.join(", ")
            ),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    if total_tokenizable > 0 && (hardcoded_count * 100) > (total_tokenizable * 5) {
        findings.push(Finding {
            id: format!("{prefix}-tokens-{file_label}"),
            label: format!("{label_prefix}Tokens rather than hard-coded values"),
            status: FindingStatus::Fail,
            kind: FindingKind::Measured,
            detail: format!(
                "{hardcoded_count} of {total_tokenizable} declarations in {file_label} hard-code values instead of var(--cauldron-*)."
            ),
            page: Some(file_label.to_string()),
            width: None,
            scope: Some(scope),
        });
    }

    findings
}

#[cfg(test)]
mod tests {
    use super::*;
    use cauldron_catalogue::load_directions;

    #[test]
    fn flags_side_stripes_and_saas_accents_in_css() {
        let Ok(dirs) = load_directions() else {
            return;
        };
        let Some(dir) = dirs.first() else {
            return;
        };
        let bad_css = ".card { border-left: 4px solid #2563eb; padding: 13px; }";
        let findings =
            check_taste_of_css(bad_css, dir, FindingScope::Change, "src/pages/index.astro");
        assert!(findings.iter().any(|f| f.id.contains("side-stripes")));
        assert!(findings.iter().any(|f| f.id.contains("accents")));
    }

    #[test]
    fn maps_changed_astro_pages_and_shared_flags() {
        let res = changed_pages(&[
            ChangedText {
                file: "src/pages/index.astro".to_string(),
                before: None,
                after: Some("<section class=\"hero-new\"></section>".to_string()),
            },
            ChangedText {
                file: "src/pages/about.astro".to_string(),
                before: None,
                after: Some("<main></main>".to_string()),
            },
        ]);
        assert_eq!(res.pages, vec!["/".to_string(), "/about".to_string()]);
        assert!(!res.shared);
    }

    #[test]
    fn exempts_svg_text_selectors_from_type_scale_but_checks_normal_text() {
        let Ok(dirs) = load_directions() else {
            return;
        };
        let Some(dir) = dirs.first() else {
            return;
        };

        let svg_only = "svg text { font-size: 440px; } @media (min-width: 768px) { svg > text.wordmark { font-size: 512px; } }";
        let svg_findings =
            check_taste_of_css(svg_only, dir, FindingScope::Change, "src/pages/index.astro");
        assert!(
            !svg_findings
                .iter()
                .any(|f| f.id.contains("-type-") || f.id.contains("-tokens-")),
            "expected no type/token findings for svg text, got: {svg_findings:?}"
        );

        let mixed = "svg text, .hero p { font-size: 27px; }";
        let mixed_findings =
            check_taste_of_css(mixed, dir, FindingScope::Change, "src/pages/index.astro");
        assert!(mixed_findings.iter().any(|f| f.id.contains("-type-")));

        let class_named_text = ".text { font-size: 27px; }";
        let class_findings = check_taste_of_css(
            class_named_text,
            dir,
            FindingScope::Change,
            "src/pages/index.astro",
        );
        assert!(class_findings.iter().any(|f| f.id.contains("-type-")));

        // Escaped quotes in Tailwind-style selectors must not swallow subsequent rules.
        let escaped_selector =
            r".before\:content-\[\'hello\'\]::before { content: 'hello'; } p { font-size: 27px; padding: 13px; }";
        let escaped_findings = check_taste_of_css(
            escaped_selector,
            dir,
            FindingScope::Change,
            "src/pages/index.astro",
        );
        assert!(escaped_findings.iter().any(|f| f.id.contains("-type-")));
        assert!(escaped_findings.iter().any(|f| f.id.contains("-spacing-")));
    }
}
