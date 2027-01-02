//! Span-accurate Astro/HTML tag parsing, element inspection, and targeted
//! text/attribute/inline-style editing.

use std::collections::BTreeMap;

use cauldron_core::hash_of;
use serde::{Deserialize, Serialize};

use crate::css::{is_valid_css_property, normalize_css_property};

const MAX_SCAN_DEPTH: usize = 64;

const VOID_ELEMENTS: &[&str] = &[
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr",
];

/// Source location of an element in a site file (1-indexed line & column).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    /// Site-relative or absolute file path.
    pub file: String,
    /// 1-indexed line number.
    pub line: usize,
    /// 1-indexed column number.
    pub column: usize,
    /// Element tag name.
    pub name: String,
}

/// A parsed HTML/Astro tag attribute with exact byte spans.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attribute {
    /// Attribute name.
    pub name: String,
    /// Unquoted attribute value (`None` for boolean attributes or `{...}` expressions).
    pub value: Option<String>,
    /// Surrounding quote character (`"`, `'`, `{`, or empty).
    pub quote: String,
    /// Whether the attribute value is a dynamic `{...}` expression.
    pub is_expression: bool,
    /// Start byte offset of value content inside quotes.
    pub value_start: usize,
    /// End byte offset of value content inside quotes.
    pub value_end: usize,
    /// Start byte offset of the attribute in source.
    pub start: usize,
    /// End byte offset of the attribute in source.
    pub end: usize,
}

/// A parsed opening HTML/Astro tag with exact byte spans.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tag {
    /// Tag name.
    pub name: String,
    /// Byte offset of `<`.
    pub start: usize,
    /// Byte offset immediately after `>`.
    pub tag_end: usize,
    /// Whether the tag is self-closing (`/>`).
    pub self_closing: bool,
    /// Parsed attributes in source order.
    pub attributes: Vec<Attribute>,
}

/// Editable inspector snapshot of an element.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElementSnapshot {
    /// Raw outer source text of the element.
    pub source_text: String,
    /// Inner text (empty if not directly text-editable).
    pub text: String,
    /// Whether direct inline text editing is safe.
    pub text_editable: bool,
    /// Explanation when `text_editable == false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_edit_reason: Option<String>,
    /// Parsed inline `style` declarations.
    pub style: BTreeMap<String, String>,
    /// Plain editable attributes (excluding `data-astro-*`, spreads, and booleans).
    pub attributes: Vec<NamedAttr>,
}

/// A plain name/value attribute exposed to the Inspector.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedAttr {
    /// Attribute name.
    pub name: String,
    /// Attribute string value.
    pub value: String,
}

/// An element-level edit operation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum EditOperation {
    /// Replace inner text of a leaf element.
    Text {
        /// New text value.
        value: String,
    },
    /// Set or remove (`None`) a plain HTML attribute.
    Attribute {
        /// Attribute name.
        name: String,
        /// New value, or `None` to remove.
        value: Option<String>,
    },
    /// Merge or delete (empty string) inline `style` declarations.
    Style {
        /// Property -> value map.
        properties: BTreeMap<String, String>,
    },
}

/// Result of applying an [`EditOperation`] to source text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EditResult {
    /// Edit succeeded cleanly.
    Ok {
        /// Updated file text.
        text: String,
        /// SHA-256 of updated file text.
        hash: String,
        /// Fresh element snapshot after the edit.
        snapshot: ElementSnapshot,
    },
    /// Edit was refused with a visible reason.
    Err {
        /// Human-readable refusal reason.
        reason: String,
    },
}

/// Returns `true` if `name` is a valid HTML/Astro tag name.
pub fn is_valid_tag_name(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphabetic()
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '.' | '_' | '-'))
}

/// Returns `true` if `name` is a valid HTML/Astro attribute name.
pub fn is_valid_attr_name(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    (first.is_ascii_alphabetic() || first == '_' || first == ':')
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | ':' | '.' | '-'))
}

/// Returns the byte offset immediately after Astro's leading `---...---`
/// frontmatter block, or `0` if none is present.
pub fn frontmatter_end(text: &str) -> usize {
    let after_bom = if text.starts_with('\u{feff}') {
        '\u{feff}'.len_utf8()
    } else {
        0
    };
    let rest = &text[after_bom..];
    let first_len = if rest.starts_with("---\r\n") {
        5
    } else if rest.starts_with("---\n") {
        4
    } else {
        return 0;
    };
    let body = &rest[first_len..];
    let mut pos = 0;
    for line in body.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == "---" {
            return after_bom + first_len + pos + line.len();
        }
        pos += line.len();
    }
    0
}

/// Converts 1-indexed `(line, column)` to a UTF-8 byte offset in `text`.
pub fn line_col_to_offset(text: &str, line: usize, column: usize) -> Option<usize> {
    if line == 0 {
        return None;
    }
    let mut current_line = 1;
    let mut offset = 0;
    for segment in text.split_inclusive('\n') {
        if current_line == line {
            let col_chars = column.saturating_sub(1);
            let mut byte_in_line = 0;
            for (idx, ch) in segment.chars().enumerate() {
                if idx == col_chars {
                    break;
                }
                byte_in_line += ch.len_utf8();
            }
            return Some((offset + byte_in_line).min(text.len()));
        }
        offset += segment.len();
        current_line += 1;
    }
    if current_line == line {
        Some(text.len())
    } else {
        None
    }
}

/// Converts a UTF-8 byte offset into 1-indexed `(line, column)`.
pub fn offset_to_line_col(text: &str, offset: usize) -> (usize, usize) {
    let clamped = offset.min(text.len());
    let prefix = &text[..clamped];
    let line = prefix.bytes().filter(|&b| b == b'\n').count() + 1;
    let last_nl = prefix.rfind('\n').map_or(0, |i| i + 1);
    let column = prefix[last_nl..].chars().count() + 1;
    (line, column)
}

/// Finds the byte offset immediately after a balanced `{ ... }` Astro expression
/// starting at `brace_start`, handling strings, template literals, and comments.
pub fn find_expression_block_end(text: &str, brace_start: usize, depth: usize) -> Option<usize> {
    if depth >= MAX_SCAN_DEPTH || text.as_bytes().get(brace_start) != Some(&b'{') {
        return None;
    }
    let bytes = text.as_bytes();
    let mut i = brace_start + 1;
    let mut level = 1_usize;

    while i < bytes.len() {
        let b = bytes[i];
        match b {
            b'\'' | b'"' => {
                i = skip_quoted(bytes, i, b)?;
            }
            b'`' => {
                i = skip_template_literal(text, i, depth + 1)?;
            }
            b'/' if bytes.get(i + 1) == Some(&b'/') => {
                i += 2;
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1;
                }
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                let end = text[i + 2..].find("*/")?;
                i = i + 2 + end + 2;
            }
            b'{' => {
                level += 1;
                i += 1;
            }
            b'}' => {
                level -= 1;
                i += 1;
                if level == 0 {
                    return Some(i);
                }
            }
            _ => i += 1,
        }
    }
    None
}

fn skip_quoted(bytes: &[u8], start: usize, quote: u8) -> Option<usize> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == quote {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn skip_template_literal(text: &str, start: usize, depth: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == b'$' && bytes.get(i + 1) == Some(&b'{') {
            i = find_expression_block_end(text, i + 1, depth + 1)?;
            continue;
        }
        if bytes[i] == b'`' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

/// Parses an opening HTML/Astro tag starting at byte offset `start`.
pub fn parse_tag(text: &str, start: usize) -> Option<Tag> {
    let bytes = text.as_bytes();
    if bytes.get(start) != Some(&b'<') {
        return None;
    }
    let name_start = start + 1;
    let first = *bytes.get(name_start)?;
    if !first.is_ascii_alphabetic() {
        return None;
    }
    let mut i = name_start + 1;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_alphanumeric() || matches!(b, b':' | b'.' | b'_' | b'-') {
            i += 1;
        } else {
            break;
        }
    }
    let name = text[name_start..i].to_string();
    if !is_valid_tag_name(&name) {
        return None;
    }

    let mut attributes = Vec::new();
    let mut self_closing = false;

    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            return None;
        }
        if bytes[i] == b'>' {
            return Some(Tag {
                name,
                start,
                tag_end: i + 1,
                self_closing,
                attributes,
            });
        }
        if bytes[i] == b'/' && bytes.get(i + 1) == Some(&b'>') {
            self_closing = true;
            return Some(Tag {
                name,
                start,
                tag_end: i + 2,
                self_closing,
                attributes,
            });
        }
        if bytes[i] == b'{' {
            let expr_end = find_expression_block_end(text, i, 0)?;
            attributes.push(Attribute {
                name: text[i..expr_end].to_string(),
                value: None,
                quote: "{".to_string(),
                is_expression: true,
                value_start: i + 1,
                value_end: expr_end - 1,
                start: i,
                end: expr_end,
            });
            i = expr_end;
            continue;
        }
        let attr = parse_attribute(text, i)?;
        i = attr.end;
        attributes.push(attr);
    }
    None
}

fn parse_attribute(text: &str, attr_start: usize) -> Option<Attribute> {
    let bytes = text.as_bytes();
    let mut i = attr_start;
    while i < bytes.len() {
        let b = bytes[i];
        if b.is_ascii_whitespace() || matches!(b, b'=' | b'>' | b'/') {
            break;
        }
        i += 1;
    }
    if i == attr_start {
        return None;
    }
    let name = text[attr_start..i].to_string();

    let mut eq_scan = i;
    while eq_scan < bytes.len() && bytes[eq_scan].is_ascii_whitespace() {
        eq_scan += 1;
    }
    if bytes.get(eq_scan) != Some(&b'=') {
        return Some(Attribute {
            name,
            value: None,
            quote: String::new(),
            is_expression: false,
            value_start: i,
            value_end: i,
            start: attr_start,
            end: i,
        });
    }

    let mut val_scan = eq_scan + 1;
    while val_scan < bytes.len() && bytes[val_scan].is_ascii_whitespace() {
        val_scan += 1;
    }
    let lead = *bytes.get(val_scan)?;
    if lead == b'"' || lead == b'\'' {
        let content_start = val_scan + 1;
        let close = text[content_start..].find(char::from(lead))?;
        let content_end = content_start + close;
        return Some(Attribute {
            name,
            value: Some(text[content_start..content_end].to_string()),
            quote: char::from(lead).to_string(),
            is_expression: false,
            value_start: content_start,
            value_end: content_end,
            start: attr_start,
            end: content_end + 1,
        });
    }
    if lead == b'{' {
        let expr_end = find_expression_block_end(text, val_scan, 0)?;
        return Some(Attribute {
            name,
            value: None,
            quote: "{".to_string(),
            is_expression: true,
            value_start: val_scan + 1,
            value_end: expr_end - 1,
            start: attr_start,
            end: expr_end,
        });
    }

    let content_start = val_scan;
    while val_scan < bytes.len()
        && !bytes[val_scan].is_ascii_whitespace()
        && bytes[val_scan] != b'>'
    {
        val_scan += 1;
    }
    Some(Attribute {
        name,
        value: Some(text[content_start..val_scan].to_string()),
        quote: String::new(),
        is_expression: false,
        value_start: content_start,
        value_end: val_scan,
        start: attr_start,
        end: val_scan,
    })
}

/// Finds the matching closing tag span `(close_start, close_end)` for `opening`.
pub fn find_closing_tag(text: &str, opening: &Tag) -> Option<(usize, usize)> {
    let is_pascal = opening
        .name
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_uppercase());
    let lower_name = opening.name.to_ascii_lowercase();
    if opening.self_closing || (!is_pascal && VOID_ELEMENTS.contains(&lower_name.as_str())) {
        return None;
    }

    // Raw text tags (`<script>`, `<style>`) skip straight to their closing tag.
    if !is_pascal && (lower_name == "script" || lower_name == "style") {
        let needle = format!("</{lower_name}");
        let lower_rest = text[opening.tag_end..].to_ascii_lowercase();
        let rel = lower_rest.find(&needle)?;
        let close_start = opening.tag_end + rel;
        let close_gt = text[close_start..].find('>')?;
        return Some((close_start, close_start + close_gt + 1));
    }

    let bytes = text.as_bytes();
    let mut i = opening.tag_end;
    let mut depth = 1_usize;

    while i < bytes.len() {
        if bytes[i] == b'{'
            && let Some(expr_end) = find_expression_block_end(text, i, 0)
        {
            i = expr_end;
            continue;
        }
        if bytes[i..].starts_with(b"<!--") {
            let end = text[i + 4..].find("-->")?;
            i = i + 4 + end + 3;
            continue;
        }
        if bytes[i] == b'<' {
            if bytes.get(i + 1) == Some(&b'/') {
                let close_gt = text[i..].find('>')?;
                let close_name = text[i + 2..i + close_gt].trim();
                if close_name.eq_ignore_ascii_case(&opening.name) {
                    depth -= 1;
                    if depth == 0 {
                        return Some((i, i + close_gt + 1));
                    }
                }
                i += close_gt + 1;
                continue;
            }
            if let Some(child) = parse_tag(text, i) {
                let child_lower = child.name.to_ascii_lowercase();
                let child_pascal = child
                    .name
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_ascii_uppercase());
                if !child.self_closing
                    && (child_pascal || !VOID_ELEMENTS.contains(&child_lower.as_str()))
                {
                    if child.name.eq_ignore_ascii_case(&opening.name) {
                        depth += 1;
                    } else if !child_pascal
                        && (child_lower == "script" || child_lower == "style")
                        && let Some((_, end)) = find_closing_tag(text, &child)
                    {
                        i = end;
                        continue;
                    }
                }
                i = child.tag_end;
                continue;
            }
        }
        i += 1;
    }
    None
}

/// Locates an element tag near `(location.line, location.column)` matching `location.name`.
pub fn find_tag(text: &str, location: &Location) -> Option<Tag> {
    if !is_valid_tag_name(&location.name) {
        return None;
    }
    let anchor = line_col_to_offset(text, location.line, location.column)?;
    let fm_end = frontmatter_end(text);
    if anchor < fm_end {
        return None;
    }
    let mut window_start = anchor.saturating_sub(600).max(fm_end);
    while window_start > 0 && !text.is_char_boundary(window_start) {
        window_start -= 1;
    }
    let mut window_end = (anchor + 40).min(text.len());
    while window_end < text.len() && !text.is_char_boundary(window_end) {
        window_end += 1;
    }
    if window_start >= window_end {
        return None;
    }

    // Prefer exact match at or nearest to `anchor`.
    let mut best: Option<(usize, Tag)> = None;
    let slice = &text[window_start..window_end];
    for (rel, _) in slice.match_indices('<') {
        let abs = window_start + rel;
        if let Some(tag) = parse_tag(text, abs)
            && tag.name.eq_ignore_ascii_case(&location.name)
        {
            let dist = abs.abs_diff(anchor);
            if best.as_ref().is_none_or(|(d, _)| dist < *d) {
                best = Some((dist, tag));
            }
        }
    }
    best.map(|(_, tag)| tag)
}

/// Splits an inline CSS `style` attribute value into `(property, value)` pairs,
/// respecting quotes and nested parentheses (`url(...)`, `rgb(...)`).
pub fn split_style_declarations(style: &str) -> BTreeMap<String, String> {
    let mut out = BTreeMap::new();
    let mut start = 0;
    let mut paren_depth = 0_usize;
    let mut quote: Option<u8> = None;
    let bytes = style.as_bytes();

    let mut push_decl = |segment: &str| {
        if let Some(colon) = segment.find(':') {
            let prop = normalize_css_property(&segment[..colon]);
            let val = segment[colon + 1..].trim().to_string();
            if !prop.is_empty() && !val.is_empty() {
                out.insert(prop, val);
            }
        }
    };

    for (i, &b) in bytes.iter().enumerate() {
        if let Some(q) = quote {
            if b == q {
                quote = None;
            }
            continue;
        }
        match b {
            b'"' | b'\'' => quote = Some(b),
            b'(' => paren_depth += 1,
            b')' => paren_depth = paren_depth.saturating_sub(1),
            b';' if paren_depth == 0 => {
                push_decl(&style[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    if start < style.len() {
        push_decl(&style[start..]);
    }
    out
}

fn non_editable_text_reason(text: &str, tag: &Tag) -> Option<String> {
    let Some((close_start, _)) = find_closing_tag(text, tag) else {
        return Some("Element has no closing tag.".to_string());
    };
    let inner = &text[tag.tag_end..close_start];
    if inner.contains('{') || inner.contains('}') {
        return Some("Element text contains an Astro expression.".to_string());
    }
    let bytes = inner.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'<' && bytes.get(idx + 1).is_some_and(u8::is_ascii_alphabetic) {
            return Some("Element contains nested child elements.".to_string());
        }
    }
    None
}

/// Builds an [`ElementSnapshot`] for `location` in `text`.
pub fn snapshot_element(text: &str, location: &Location) -> Option<ElementSnapshot> {
    let tag = find_tag(text, location)?;
    let close = find_closing_tag(text, &tag);
    let end = close.map_or(tag.tag_end, |(_, close_end)| close_end);
    let source_text = text[tag.start..end].to_string();

    let reason = non_editable_text_reason(text, &tag);
    let inner_text = if reason.is_none()
        && let Some((close_start, _)) = close
    {
        decode_basic_entities(&text[tag.tag_end..close_start])
    } else {
        String::new()
    };

    let mut style = BTreeMap::new();
    let mut attributes = Vec::new();
    for attr in &tag.attributes {
        if attr.is_expression || attr.name.starts_with("data-astro-") {
            continue;
        }
        let Some(ref val) = attr.value else {
            continue;
        };
        if attr.name.eq_ignore_ascii_case("style") {
            style = split_style_declarations(&decode_basic_entities(val));
        } else {
            attributes.push(NamedAttr {
                name: attr.name.clone(),
                value: val.clone(),
            });
        }
    }

    Some(ElementSnapshot {
        source_text,
        text: inner_text,
        text_editable: reason.is_none(),
        text_edit_reason: reason,
        style,
        attributes,
    })
}

fn decode_basic_entities(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn escape_html_text(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn escape_attr_value(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;")
}

/// Applies an [`EditOperation`] to the element at `location` inside `text`.
pub fn apply_edit(text: &str, location: &Location, operation: &EditOperation) -> EditResult {
    let Some(tag) = find_tag(text, location) else {
        return EditResult::Err {
            reason: format!(
                "Could not find <{}> near {}:{}.",
                location.name, location.line, location.column
            ),
        };
    };

    let updated = match operation {
        EditOperation::Text { value } => apply_text_op(text, &tag, value),
        EditOperation::Attribute { name, value } => {
            apply_attribute_op(text, &tag, name, value.as_deref())
        }
        EditOperation::Style { properties } => apply_style_op(text, &tag, properties),
    };

    let next_text = match updated {
        Ok(s) => s,
        Err(reason) => return EditResult::Err { reason },
    };

    let Some(snapshot) = snapshot_element(&next_text, location) else {
        return EditResult::Err {
            reason: "Element could not be re-read cleanly after applying the edit.".to_string(),
        };
    };

    let hash = hash_of(&next_text);
    EditResult::Ok {
        text: next_text,
        hash,
        snapshot,
    }
}

fn apply_text_op(text: &str, tag: &Tag, value: &str) -> Result<String, String> {
    if let Some(reason) = non_editable_text_reason(text, tag) {
        return Err(reason);
    }
    if value.contains('{') || value.contains('}') {
        return Err("Plain text edits cannot contain `{` or `}` Astro braces.".to_string());
    }
    let Some((close_start, _)) = find_closing_tag(text, tag) else {
        return Err("Element has no closing tag.".to_string());
    };
    let escaped = escape_html_text(value);
    let mut out = String::with_capacity(text.len() + escaped.len());
    out.push_str(&text[..tag.tag_end]);
    out.push_str(&escaped);
    out.push_str(&text[close_start..]);
    Ok(out)
}

fn apply_attribute_op(
    text: &str,
    tag: &Tag,
    name: &str,
    value: Option<&str>,
) -> Result<String, String> {
    if !is_valid_attr_name(name) {
        return Err(format!("Invalid attribute name `{name}`."));
    }
    let existing = tag
        .attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case(name));

    if let Some(attr) = existing {
        if attr.is_expression {
            return Err(format!(
                "Attribute `{name}` is set by an Astro expression and cannot be overwritten directly."
            ));
        }
        if let Some(new_val) = value {
            let escaped = escape_attr_value(new_val);
            let replacement = format!("{name}=\"{escaped}\"");
            let mut out = String::with_capacity(text.len() + replacement.len());
            out.push_str(&text[..attr.start]);
            out.push_str(&replacement);
            out.push_str(&text[attr.end..]);
            Ok(out)
        } else {
            let mut cut_start = attr.start;
            while cut_start > tag.start && matches!(text.as_bytes()[cut_start - 1], b' ' | b'\t') {
                cut_start -= 1;
            }
            let mut out = String::with_capacity(text.len());
            out.push_str(&text[..cut_start]);
            out.push_str(&text[attr.end..]);
            Ok(out)
        }
    } else if let Some(new_val) = value {
        let insert_at = if tag.self_closing {
            tag.tag_end - 2
        } else {
            tag.tag_end - 1
        };
        let escaped = escape_attr_value(new_val);
        let insertion = format!(" {name}=\"{escaped}\"");
        let mut out = String::with_capacity(text.len() + insertion.len());
        out.push_str(&text[..insert_at]);
        out.push_str(&insertion);
        out.push_str(&text[insert_at..]);
        Ok(out)
    } else {
        Ok(text.to_string())
    }
}

fn apply_style_op(
    text: &str,
    tag: &Tag,
    properties: &BTreeMap<String, String>,
) -> Result<String, String> {
    let existing = tag
        .attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("style"));
    if let Some(attr) = existing
        && attr.is_expression
    {
        return Err("Inline style is set by an Astro expression.".to_string());
    }
    let mut merged = existing
        .and_then(|a| a.value.as_deref())
        .map(|raw| split_style_declarations(&decode_basic_entities(raw)))
        .unwrap_or_default();

    for (prop, val) in properties {
        let key = normalize_css_property(prop);
        if !is_valid_css_property(&key) {
            return Err(format!("Invalid CSS property `{prop}`."));
        }
        let trimmed = val.trim();
        if trimmed.contains([';', '{', '}']) {
            return Err(format!("Invalid inline style value for `{prop}`."));
        }
        if trimmed.is_empty() {
            merged.remove(&key);
        } else {
            merged.insert(key, trimmed.to_string());
        }
    }

    if merged.is_empty() {
        return apply_attribute_op(text, tag, "style", None);
    }
    let serialized = merged
        .iter()
        .map(|(k, v)| format!("{k}: {v}"))
        .collect::<Vec<_>>()
        .join("; ");
    apply_attribute_op(text, tag, "style", Some(&serialized))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    #[test]
    fn edits_text_attribute_and_style_cleanly() {
        let src =
            "---\nconst title = 'Demo';\n---\n<main>\n  <h1 class=\"hero\">Hello</h1>\n</main>\n";
        let loc = Location {
            file: "src/pages/index.astro".to_string(),
            line: 5,
            column: 3,
            name: "h1".to_string(),
        };

        let EditResult::Ok { text, snapshot, .. } = apply_edit(
            src,
            &loc,
            &EditOperation::Text {
                value: "Welcome & Enjoy".to_string(),
            },
        ) else {
            panic!("text edit failed");
        };
        assert!(text.contains("<h1 class=\"hero\">Welcome &amp; Enjoy</h1>"));
        assert_eq!(snapshot.text, "Welcome & Enjoy");

        let mut props = BTreeMap::new();
        props.insert("color".to_string(), "var(--cauldron-c-ink)".to_string());
        let EditResult::Ok { text: styled, .. } =
            apply_edit(&text, &loc, &EditOperation::Style { properties: props })
        else {
            panic!("style edit failed");
        };
        assert!(styled.contains("style=\"color: var(--cauldron-c-ink)\""));
    }

    #[test]
    fn refuses_editing_expression_bound_text_or_attr() {
        let src = "<h1 class={cls}>{projectName}</h1>";
        let loc = Location {
            file: "src/pages/index.astro".to_string(),
            line: 1,
            column: 1,
            name: "h1".to_string(),
        };
        assert!(matches!(
            apply_edit(
                src,
                &loc,
                &EditOperation::Text {
                    value: "Hi".to_string()
                }
            ),
            EditResult::Err { .. }
        ));
        assert!(matches!(
            apply_edit(
                src,
                &loc,
                &EditOperation::Attribute {
                    name: "class".to_string(),
                    value: Some("a".to_string())
                }
            ),
            EditResult::Err { .. }
        ));
    }

    #[test]
    fn handles_multibyte_utf8_without_panicking() {
        let src = "<main>\n  <h1>Café — “hello” 🎉</h1>\n  <p>Crème brûlée</p>\n</main>\n";
        let loc = Location {
            file: "src/pages/index.astro".to_string(),
            line: 2,
            column: 3,
            name: "h1".to_string(),
        };
        let snap = snapshot_element(src, &loc).expect("snapshot");
        assert_eq!(snap.text, "Café — “hello” 🎉");
        let edited = match apply_edit(
            src,
            &loc,
            &EditOperation::Text {
                value: "Boulangerie — ouvert".to_string(),
            },
        ) {
            EditResult::Ok { text, .. } => text,
            EditResult::Err { reason } => panic!("unexpected err: {reason}"),
        };
        assert!(edited.contains("<h1>Boulangerie — ouvert</h1>"));
        assert!(edited.contains("<p>Crème brûlée</p>"));
    }

    #[test]
    fn skips_full_three_byte_utf8_bom_in_frontmatter_end() {
        let bom_doc = "\u{feff}---\ntitle: 'Hi'\n---\n<h1>Hello</h1>\n";
        let end = frontmatter_end(bom_doc);
        assert_eq!(&bom_doc[end..], "<h1>Hello</h1>\n");
    }

    #[test]
    fn find_tag_returns_none_for_frontmatter_offset() {
        let doc = "---\nconst a = '<p>hi</p>';\n---\n<h1>Hello</h1>\n";
        let loc = Location {
            file: "src/pages/index.astro".to_string(),
            line: 2,
            column: 14,
            name: "p".to_string(),
        };
        assert!(find_tag(doc, &loc).is_none());
    }

    #[test]
    fn preserves_custom_property_case_underscores_and_quoted_inline_styles() {
        let src = "<p style='font-family: \"Open Sans\"; --Brand_Ink: #111; color: red'>Hi</p>\n";
        let loc = Location {
            file: "src/pages/index.astro".to_string(),
            line: 1,
            column: 1,
            name: "p".to_string(),
        };

        // First edit: add a mixed-case custom property with an underscore.
        let mut first_props = BTreeMap::new();
        first_props.insert("--Accent_Bg".to_string(), "#fafafa".to_string());
        let EditResult::Ok {
            text: after_first,
            snapshot: snap_first,
            ..
        } = apply_edit(
            src,
            &loc,
            &EditOperation::Style {
                properties: first_props,
            },
        )
        else {
            panic!("first style edit failed");
        };
        assert_eq!(
            snap_first.style.get("font-family").map(String::as_str),
            Some("\"Open Sans\"")
        );
        assert_eq!(
            snap_first.style.get("--Brand_Ink").map(String::as_str),
            Some("#111")
        );
        assert_eq!(
            snap_first.style.get("--Accent_Bg").map(String::as_str),
            Some("#fafafa")
        );
        assert_eq!(
            snap_first.style.get("color").map(String::as_str),
            Some("red")
        );

        // Second edit must decode &quot; before splitting so font-family and color stay intact.
        let mut second_props = BTreeMap::new();
        second_props.insert("color".to_string(), "blue".to_string());
        let EditResult::Ok {
            text: after_second,
            snapshot: snap_second,
            ..
        } = apply_edit(
            &after_first,
            &loc,
            &EditOperation::Style {
                properties: second_props,
            },
        )
        else {
            panic!("second style edit failed");
        };
        assert_eq!(
            snap_second.style.get("font-family").map(String::as_str),
            Some("\"Open Sans\"")
        );
        assert_eq!(
            snap_second.style.get("--Brand_Ink").map(String::as_str),
            Some("#111")
        );
        assert_eq!(
            snap_second.style.get("--Accent_Bg").map(String::as_str),
            Some("#fafafa")
        );
        assert_eq!(
            snap_second.style.get("color").map(String::as_str),
            Some("blue")
        );
        assert!(after_second.contains("--Brand_Ink: #111"), "{after_second}");
        assert!(
            after_second.contains("--Accent_Bg: #fafafa"),
            "{after_second}"
        );
    }
}
