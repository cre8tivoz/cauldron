//! AST-validated CSS rule editing (backed by Parcel's `lightningcss`) and
//! managed responsive breakpoint stylesheet (`cauldron/responsive.css`).

use std::collections::BTreeMap;

use lightningcss::stylesheet::{ParserOptions, PrinterOptions, StyleSheet};
use serde::{Deserialize, Serialize};

use crate::error::EditError;
use crate::html::{find_closing_tag, frontmatter_end, parse_tag};

/// Managed responsive CSS section start marker.
pub const RESPONSIVE_START: &str = "/* cauldron:responsive:start */";
/// Managed responsive CSS section end marker.
pub const RESPONSIVE_END: &str = "/* cauldron:responsive:end */";

/// Responsive viewport breakpoints managed by Cauldron.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ResponsiveBreakpoint {
    /// Tablet viewport (`max-width: 768px`).
    Tablet,
    /// Phone viewport (`max-width: 375px`).
    Phone,
}

impl ResponsiveBreakpoint {
    /// Max width in CSS pixels for this breakpoint.
    pub const fn max_width_px(self) -> u32 {
        match self {
            Self::Tablet => 768,
            Self::Phone => 375,
        }
    }
}

/// Parsed managed responsive overrides (`breakpoint -> elementId -> property -> value`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResponsiveRuleSet {
    /// Tablet (`<= 768px`) overrides keyed by `data-cauldron-r` ID.
    pub tablet: BTreeMap<String, BTreeMap<String, String>>,
    /// Phone (`<= 375px`) overrides keyed by `data-cauldron-r` ID.
    pub phone: BTreeMap<String, BTreeMap<String, String>>,
}

/// Result of parsing `cauldron/responsive.css` into managed rules + preserved custom CSS.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedResponsiveCss {
    /// Managed responsive rules.
    pub rules: ResponsiveRuleSet,
    /// User-authored CSS preserved verbatim outside managed declarations.
    pub preserved: String,
}

/// Validates a CSS stylesheet string with `lightningcss` (real CSS AST parser).
///
/// # Errors
/// Returns [`EditError::Rejected`] if `css` contains invalid CSS syntax.
pub fn validate_css(css: &str) -> Result<(), EditError> {
    StyleSheet::parse(css, ParserOptions::default())
        .map(|_| ())
        .map_err(|err| EditError::Rejected(format!("Invalid CSS syntax: {err}")))
}

/// Normalizes and prints a CSS snippet through `lightningcss`.
///
/// # Errors
/// Returns [`EditError::Rejected`] if parsing or printing fails.
pub fn format_css_ast(css: &str) -> Result<String, EditError> {
    let sheet = StyleSheet::parse(css, ParserOptions::default())
        .map_err(|err| EditError::Rejected(format!("Invalid CSS syntax: {err}")))?;
    sheet
        .to_css(PrinterOptions::default())
        .map(|res| res.code)
        .map_err(|err| EditError::Rejected(format!("Failed to serialize CSS: {err}")))
}

/// Validates a `data-cauldron-r` element identifier (`^r-[a-z0-9_-]{4,24}$`).
pub fn is_valid_responsive_id(id: &str) -> bool {
    let Some(rest) = id.strip_prefix("r-").or_else(|| id.strip_prefix("R-")) else {
        return false;
    };
    (4..=24).contains(&rest.len())
        && rest
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Normalizes a CSS property name: preserves case for `--*` custom properties
/// (which are case-sensitive in CSS) and lowercases standard properties.
pub fn normalize_css_property(prop: &str) -> String {
    let trimmed = prop.trim();
    if trimmed.starts_with("--") {
        trimmed.to_string()
    } else {
        trimmed.to_ascii_lowercase()
    }
}

/// Validates a standard CSS property name (`^[a-z][a-z0-9-]*$` or `--*` custom prop).
pub fn is_valid_css_property(prop: &str) -> bool {
    if let Some(custom) = prop.strip_prefix("--") {
        return !custom.is_empty()
            && custom
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    }
    let mut bytes = prop.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    first.is_ascii_lowercase()
        && bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn has_unquoted_chars(input: &str, forbidden: &[u8]) -> bool {
    let bytes = input.as_bytes();
    let mut i = 0;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'/' && bytes.get(i + 1) == Some(&b'*') {
            if let Some(end) = input[i + 2..].find("*/") {
                i = i + 2 + end + 2;
                continue;
            }
            return true;
        }
        if b == b'"' || b == b'\'' {
            quote = Some(b);
            i += 1;
            continue;
        }
        if forbidden.contains(&b) {
            return true;
        }
        i += 1;
    }
    false
}

/// Validates a responsive CSS declaration value (forbids braces, semicolons,
/// comments, newlines, and `url(...)`).
pub fn is_safe_responsive_value(value: &str) -> bool {
    if value.contains([';', '{', '}', '\r', '\n']) || value.contains("/*") || value.contains("*/") {
        return false;
    }
    let lower = value.to_ascii_lowercase();
    if let Some(pos) = lower.find("url") {
        let before_ok = pos == 0 || !lower.as_bytes()[pos - 1].is_ascii_alphanumeric();
        let rest = lower[pos + 3..].trim_start();
        if before_ok && rest.starts_with('(') {
            return false;
        }
    }
    true
}

/// Parses `cauldron/responsive.css` into managed breakpoint overrides plus any
/// preserved user-authored CSS outside the managed markers.
pub fn parse_responsive_css(source: &str) -> ParsedResponsiveCss {
    let mut rules = ResponsiveRuleSet::default();
    let Some(start_idx) = source.find(RESPONSIVE_START) else {
        return ParsedResponsiveCss {
            rules,
            preserved: source.trim().to_string(),
        };
    };
    let after_start = start_idx + RESPONSIVE_START.len();
    let Some(end_rel) = source[after_start..].find(RESPONSIVE_END) else {
        return ParsedResponsiveCss {
            rules,
            preserved: source.trim().to_string(),
        };
    };
    let end_idx = after_start + end_rel;

    let before_managed = source[..start_idx].trim();
    let managed = &source[after_start..end_idx];
    let after_managed = source[end_idx + RESPONSIVE_END.len()..].trim();

    let mut preserved_parts = Vec::new();
    if !before_managed.is_empty() {
        preserved_parts.push(before_managed.to_string());
    }
    let extra_inside = parse_managed_media_blocks(managed, &mut rules);
    if !extra_inside.is_empty() {
        preserved_parts.push(extra_inside);
    }
    if !after_managed.is_empty() {
        preserved_parts.push(after_managed.to_string());
    }

    ParsedResponsiveCss {
        rules,
        preserved: preserved_parts.join("\n\n"),
    }
}

fn parse_managed_media_blocks(managed: &str, out: &mut ResponsiveRuleSet) -> String {
    let mut preserved = Vec::new();
    let mut cursor = 0;
    while cursor < managed.len() {
        let rest = &managed[cursor..];
        let trimmed_offset = rest.len() - rest.trim_start().len();
        cursor += trimmed_offset;
        if cursor >= managed.len() {
            break;
        }
        let Some(open_brace) = managed[cursor..].find('{') else {
            preserved.push(managed[cursor..].trim().to_string());
            break;
        };
        let header = managed[cursor..cursor + open_brace].trim();
        let Some(close_brace) = find_matching_brace(managed, cursor + open_brace) else {
            preserved.push(managed[cursor..].trim().to_string());
            break;
        };
        let inner = &managed[cursor + open_brace + 1..close_brace];
        let full_block = managed[cursor..=close_brace].trim();

        let breakpoint = if header == "@media (max-width: 768px)" {
            Some(ResponsiveBreakpoint::Tablet)
        } else if header == "@media (max-width: 375px)" {
            Some(ResponsiveBreakpoint::Phone)
        } else {
            None
        };

        if let Some(bp) = breakpoint {
            let leftover = parse_breakpoint_rules(inner, bp, out);
            if !leftover.is_empty() {
                preserved.push(format!("{header} {{\n{leftover}\n}}"));
            }
        } else {
            preserved.push(full_block.to_string());
        }
        cursor = close_brace + 1;
    }
    preserved.join("\n\n")
}

fn parse_breakpoint_rules(
    inner: &str,
    bp: ResponsiveBreakpoint,
    out: &mut ResponsiveRuleSet,
) -> String {
    let target = match bp {
        ResponsiveBreakpoint::Tablet => &mut out.tablet,
        ResponsiveBreakpoint::Phone => &mut out.phone,
    };
    let mut leftover = Vec::new();
    let mut cursor = 0;
    while cursor < inner.len() {
        let rest = &inner[cursor..];
        cursor += rest.len() - rest.trim_start().len();
        if cursor >= inner.len() {
            break;
        }
        let Some(open_brace) = inner[cursor..].find('{') else {
            leftover.push(inner[cursor..].trim().to_string());
            break;
        };
        let selector = inner[cursor..cursor + open_brace].trim();
        let Some(close_brace) = find_matching_brace(inner, cursor + open_brace) else {
            leftover.push(inner[cursor..].trim().to_string());
            break;
        };
        let body = &inner[cursor + open_brace + 1..close_brace];
        if let Some(id) = exact_responsive_selector_id(selector) {
            let entry = target.entry(id.to_string()).or_default();
            for decl in body.split(';') {
                let d = decl.trim();
                if d.is_empty() {
                    continue;
                }
                if let Some(colon) = d.find(':') {
                    let prop = normalize_css_property(&d[..colon]);
                    let raw_val = d[colon + 1..].trim();
                    let val = raw_val
                        .strip_suffix("!important")
                        .unwrap_or(raw_val)
                        .trim()
                        .to_string();
                    if is_valid_css_property(&prop) && !val.is_empty() {
                        entry.insert(prop, val);
                    }
                }
            }
        } else {
            leftover.push(inner[cursor..=close_brace].trim().to_string());
        }
        cursor = close_brace + 1;
    }
    leftover.join("\n")
}

fn exact_responsive_selector_id(selector: &str) -> Option<&str> {
    let rest = selector.strip_prefix("[data-cauldron-r=\"")?;
    let id = rest.strip_suffix("\"]")?;
    is_valid_responsive_id(id).then_some(id)
}

fn find_matching_brace(text: &str, open_idx: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    if bytes.get(open_idx) != Some(&b'{') {
        return None;
    }
    let mut depth = 0_usize;
    let mut quote: Option<u8> = None;
    let mut i = open_idx;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'/' && bytes.get(i + 1) == Some(&b'*') {
            let end = text[i + 2..].find("*/")?;
            i = i + 2 + end + 2;
            continue;
        }
        match b {
            b'"' | b'\'' => quote = Some(b),
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// Serializes managed responsive overrides (`tablet` 768px before `phone` 375px,
/// sorted by element ID & property with `!important;`) plus preserved custom CSS.
pub fn serialize_responsive_css(rules: &ResponsiveRuleSet, preserved: &str) -> String {
    let mut blocks = Vec::new();
    for (bp, map) in [
        (ResponsiveBreakpoint::Tablet, &rules.tablet),
        (ResponsiveBreakpoint::Phone, &rules.phone),
    ] {
        let mut rule_lines = Vec::new();
        for (id, props) in map {
            if props.is_empty() {
                continue;
            }
            let decls = props
                .iter()
                .map(|(p, v)| format!("    {p}: {v} !important;"))
                .collect::<Vec<_>>()
                .join("\n");
            rule_lines.push(format!("  [data-cauldron-r=\"{id}\"] {{\n{decls}\n  }}"));
        }
        if !rule_lines.is_empty() {
            blocks.push(format!(
                "@media (max-width: {}px) {{\n{}\n}}",
                bp.max_width_px(),
                rule_lines.join("\n")
            ));
        }
    }

    let managed_body = if blocks.is_empty() {
        format!("{RESPONSIVE_START}\n{RESPONSIVE_END}\n")
    } else {
        format!(
            "{RESPONSIVE_START}\n{}\n{RESPONSIVE_END}\n",
            blocks.join("\n\n")
        )
    };

    let trimmed_preserved = preserved.trim();
    if trimmed_preserved.is_empty() {
        managed_body
    } else {
        format!("{trimmed_preserved}\n\n{managed_body}")
    }
}

/// Wires `import '<relative_path>';` for `cauldron/responsive.css` into an Astro
/// layout or page frontmatter (after `tokens.css` import if present).
pub fn wire_responsive_import(astro_source: &str, import_spec: &str) -> String {
    if astro_source.contains(import_spec) {
        return astro_source.to_string();
    }
    let import_line = format!("import '{import_spec}';\n");
    let fm_end = frontmatter_end(astro_source);
    if fm_end > 0 {
        let fm = &astro_source[..fm_end];
        if let Some(tokens_pos) = fm.find("tokens.css")
            && let Some(nl_rel) = fm[tokens_pos..].find('\n')
        {
            let insert_at = tokens_pos + nl_rel + 1;
            let mut out = String::with_capacity(astro_source.len() + import_line.len());
            out.push_str(&astro_source[..insert_at]);
            out.push_str(&import_line);
            out.push_str(&astro_source[insert_at..]);
            return out;
        }
        if let Some(close_pos) = fm.rfind("---") {
            let mut out = String::with_capacity(astro_source.len() + import_line.len());
            out.push_str(&astro_source[..close_pos]);
            out.push_str(&import_line);
            out.push_str(&astro_source[close_pos..]);
            return out;
        }
    }
    format!("---\n{import_line}---\n{astro_source}")
}

/// Edits or appends a CSS declaration for `selector` inside either a `.css`
/// stylesheet or the `<style>` block of an `.astro` file, validating the
/// resulting CSS with `lightningcss`.
///
/// # Errors
/// Returns [`EditError::Rejected`] on unsafe selector/value syntax or invalid CSS.
pub fn edit_css_rule_in_text(
    source: &str,
    is_astro: bool,
    selector: &str,
    property: &str,
    value: &str,
) -> Result<String, EditError> {
    let sel = selector.trim();
    let prop = property.trim();
    let val = value.trim();

    if sel.is_empty()
        || has_unquoted_chars(sel, b"{};")
        || sel.to_ascii_lowercase().contains("</style>")
        || sel.to_ascii_lowercase().contains("@import")
    {
        return Err(EditError::Rejected(format!(
            "Invalid CSS selector `{sel}`."
        )));
    }
    if !is_valid_css_property(prop) {
        return Err(EditError::Rejected(format!(
            "Invalid CSS property `{prop}`."
        )));
    }
    if has_unquoted_chars(val, b"{};") || val.to_ascii_lowercase().contains("</style>") {
        return Err(EditError::Rejected(format!(
            "Invalid CSS value for `{prop}`."
        )));
    }

    if is_astro {
        edit_css_rule_in_astro(source, sel, prop, val)
    } else {
        let updated = update_stylesheet_rule(source, sel, prop, val)?;
        validate_css(&updated)?;
        Ok(updated)
    }
}

fn edit_css_rule_in_astro(
    source: &str,
    selector: &str,
    property: &str,
    value: &str,
) -> Result<String, EditError> {
    let mut last_style: Option<(usize, usize)> = None;
    let fm_end = frontmatter_end(source);
    let mut i = fm_end;
    while i < source.len() {
        let Some(rel) = source[i..].find('<') else {
            break;
        };
        let abs = i + rel;
        if let Some(tag) = parse_tag(source, abs) {
            if tag.name.eq_ignore_ascii_case("style")
                && let Some((close_start, close_end)) = find_closing_tag(source, &tag)
            {
                last_style = Some((tag.tag_end, close_start));
                i = close_end;
                continue;
            }
            i = tag.tag_end;
        } else {
            i = abs + 1;
        }
    }

    if let Some((css_start, css_end)) = last_style {
        let css = &source[css_start..css_end];
        let updated_css = update_stylesheet_rule(css, selector, property, value)?;
        validate_css(&updated_css)?;
        let mut out = String::with_capacity(source.len() + updated_css.len());
        out.push_str(&source[..css_start]);
        out.push_str(&updated_css);
        out.push_str(&source[css_end..]);
        Ok(out)
    } else {
        let snippet = format!("{selector} {{\n  {property}: {value};\n}}");
        validate_css(&snippet)?;
        let sep = if source.ends_with('\n') || source.is_empty() {
            ""
        } else {
            "\n"
        };
        Ok(format!("{source}{sep}\n<style>\n{snippet}\n</style>\n"))
    }
}

fn update_stylesheet_rule(
    css: &str,
    selector: &str,
    property: &str,
    value: &str,
) -> Result<String, EditError> {
    let is_custom = property.starts_with("--");
    let mut cursor = 0;

    while cursor < css.len() {
        let rest = &css[cursor..];
        let Some(open_rel) = rest.find('{') else {
            break;
        };
        let open_abs = cursor + open_rel;
        let header = css[cursor..open_abs].trim();
        let Some(close_abs) = find_matching_brace(css, open_abs) else {
            return Err(EditError::Rejected(
                "Unclosed `{` in CSS stylesheet.".to_string(),
            ));
        };

        if header.starts_with('@') {
            cursor = close_abs + 1;
            continue;
        }

        if header == selector {
            let body = &css[open_abs + 1..close_abs];
            let next_body = update_declaration_block(body, property, value, is_custom);
            let mut out = String::with_capacity(css.len() + next_body.len());
            out.push_str(&css[..=open_abs]);
            out.push_str(&next_body);
            out.push_str(&css[close_abs..]);
            return Ok(out);
        }
        cursor = close_abs + 1;
    }

    if value.is_empty() {
        return Ok(css.to_string());
    }
    let sep = if css.trim().is_empty() {
        ""
    } else if css.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    Ok(format!(
        "{css}{sep}{selector} {{\n  {property}: {value};\n}}\n"
    ))
}

fn update_declaration_block(body: &str, property: &str, value: &str, is_custom: bool) -> String {
    let mut kept = Vec::new();
    let mut replaced = false;

    for raw in body.split(';') {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(colon) = trimmed.find(':') {
            let name = trimmed[..colon].trim();
            let matches = if is_custom {
                name == property
            } else {
                name.eq_ignore_ascii_case(property)
            };
            if matches {
                if !replaced && !value.is_empty() {
                    kept.push(format!("  {property}: {value};"));
                    replaced = true;
                }
                continue;
            }
        }
        kept.push(format!("  {trimmed};"));
    }

    if !replaced && !value.is_empty() {
        kept.push(format!("  {property}: {value};"));
    }

    if kept.is_empty() {
        "\n".to_string()
    } else {
        format!("\n{}\n", kept.join("\n"))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn lightningcss_edits_rule_in_css_and_astro_style_block() {
        let css = ".hero {\n  color: red;\n  padding: 1rem;\n}\n";
        let updated =
            edit_css_rule_in_text(css, false, ".hero", "color", "var(--cauldron-c-ink)").unwrap();
        assert!(updated.contains("color: var(--cauldron-c-ink);"));
        assert!(updated.contains("padding: 1rem;"));

        let astro = "---\n---\n<section class=\"hero\">Hi</section>\n";
        let with_style =
            edit_css_rule_in_text(astro, true, ".hero", "gap", "var(--cauldron-space-4)").unwrap();
        assert!(
            with_style.contains("<style>\n.hero {\n  gap: var(--cauldron-space-4);\n}\n</style>")
        );
    }

    #[test]
    fn responsive_css_roundtrips_and_preserves_custom_rules() {
        let raw = "body .custom { color: blue; }\n\n/* cauldron:responsive:start */\n@media (max-width: 768px) {\n  [data-cauldron-r=\"r-hero1\"] {\n    padding: 1rem !important;\n  }\n}\n/* cauldron:responsive:end */\n";
        let parsed = parse_responsive_css(raw);
        assert_eq!(parsed.preserved, "body .custom { color: blue; }");
        assert_eq!(
            parsed
                .rules
                .tablet
                .get("r-hero1")
                .and_then(|m| m.get("padding"))
                .map(String::as_str),
            Some("1rem")
        );
        let serialized = serialize_responsive_css(&parsed.rules, &parsed.preserved);
        assert!(validate_css(&serialized).is_ok());
        assert!(serialized.contains("body .custom { color: blue; }"));
    }

    #[test]
    fn responsive_css_preserves_uppercase_ids_and_custom_property_casing() {
        let raw = "/* cauldron:responsive:start */\n@media (max-width: 768px) {\n  [data-cauldron-r=\"r-HERO_1\"] {\n    --BrandInk: #111 !important;\n    COLOR: red !important;\n  }\n}\n/* cauldron:responsive:end */\n";
        let parsed = parse_responsive_css(raw);
        let hero_props = parsed
            .rules
            .tablet
            .get("r-HERO_1")
            .expect("uppercase responsive id should parse");
        assert_eq!(
            hero_props.get("--BrandInk").map(String::as_str),
            Some("#111")
        );
        assert_eq!(hero_props.get("color").map(String::as_str), Some("red"));
        assert_eq!(normalize_css_property(" --Brand_Accent "), "--Brand_Accent");
        assert_eq!(
            normalize_css_property(" Background-Color "),
            "background-color"
        );
    }
}
