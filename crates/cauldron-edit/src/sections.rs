//! Astro page section discovery, reordering, deletion, anchoring, duplication,
//! and insertion.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::error::EditError;
use crate::html::{
    EditOperation, Location, apply_edit, find_closing_tag, find_expression_block_end,
    frontmatter_end, offset_to_line_col, parse_tag,
};

const CONTAINER_TAGS: &[&str] = &["base", "layout", "html", "body", "main", "slot", "head"];

/// Summary of a top-level visual section on an Astro page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSection {
    /// Zero-based section index on the page.
    pub index: usize,
    /// Tag or Astro component name.
    pub tag: String,
    /// Display name derived from heading, `id`, or tag name.
    pub name: String,
    /// Optional HTML `id` anchor attribute.
    pub anchor_id: Option<String>,
    /// 1-indexed starting line.
    pub line: usize,
    /// 1-indexed starting column.
    pub column: usize,
    /// Short plain-text preview snippet.
    pub preview: String,
    /// True when the section is a `PascalCase` Astro component replaceable via the Library panel.
    pub library_replaceable: bool,
}

/// Byte span of a discovered page section.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SectionSpan {
    /// Public section metadata.
    pub info: PageSection,
    /// Start byte offset in source.
    pub start: usize,
    /// End byte offset in source.
    pub end: usize,
}

/// Scans an Astro page and returns all reorderable top-level sections
/// (`<section>`, `<article>`, and `PascalCase` Astro components).
pub fn find_section_blocks(source: &str) -> Vec<SectionSpan> {
    let mut out = Vec::new();
    let fm_end = frontmatter_end(source);
    scan_range(source, fm_end, source.len(), &mut out);
    let mut tag_counts: HashMap<String, usize> = HashMap::new();
    for item in &out {
        *tag_counts.entry(item.info.tag.clone()).or_insert(0) += 1;
    }
    for (idx, item) in out.iter_mut().enumerate() {
        item.info.index = idx;
        if item.info.library_replaceable && tag_counts.get(&item.info.tag).copied().unwrap_or(0) > 1
        {
            item.info.library_replaceable = false;
        }
    }
    out
}

fn scan_range(source: &str, start: usize, end: usize, out: &mut Vec<SectionSpan>) {
    let bytes = source.as_bytes();
    let mut i = start;
    while i < end {
        if bytes[i] == b'{'
            && let Some(expr_end) = find_expression_block_end(source, i, 0)
        {
            i = expr_end.min(end);
            continue;
        }
        if bytes[i..end].starts_with(b"<!--") {
            if let Some(rel) = source[i + 4..end].find("-->") {
                i = i + 4 + rel + 3;
            } else {
                break;
            }
            continue;
        }
        if bytes[i] == b'<'
            && bytes.get(i + 1) != Some(&b'/')
            && let Some(tag) = parse_tag(source, i)
        {
            let lower = tag.name.to_ascii_lowercase();
            let is_pascal = tag
                .name
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_uppercase());
            let close = find_closing_tag(source, &tag);
            let block_end = close
                .map_or(tag.tag_end, |(_, close_end)| close_end)
                .min(end);

            if lower == "script" || lower == "style" || lower == "header" || lower == "footer" {
                i = block_end;
                continue;
            }

            if CONTAINER_TAGS.contains(&lower.as_str()) {
                if let Some((close_start, _)) = close {
                    scan_range(source, tag.tag_end, close_start.min(end), out);
                }
                i = block_end;
                continue;
            }

            if lower == "section" || lower == "article" || is_pascal {
                let (line, column) = offset_to_line_col(source, tag.start);
                let anchor_id = tag
                    .attributes
                    .iter()
                    .find(|a| a.name.eq_ignore_ascii_case("id") && !a.is_expression)
                    .and_then(|a| a.value.clone());
                let block_src = &source[tag.start..block_end];
                let preview = extract_preview(block_src);
                let name = anchor_id
                    .clone()
                    .or_else(|| (!preview.is_empty()).then(|| preview.clone()))
                    .unwrap_or_else(|| tag.name.clone());
                out.push(SectionSpan {
                    info: PageSection {
                        index: 0,
                        tag: tag.name,
                        name,
                        anchor_id,
                        line,
                        column,
                        preview,
                        library_replaceable: is_pascal,
                    },
                    start: tag.start,
                    end: block_end,
                });
                i = block_end;
                continue;
            }
            i = tag.tag_end;
            continue;
        }
        i += 1;
    }
}

fn extract_preview(block: &str) -> String {
    let mut text = String::new();
    let mut in_tag = false;
    for ch in block.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                text.push(' ');
            }
            c if !in_tag => text.push(c),
            _ => {}
        }
    }
    let normalized = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out = String::new();
    for (idx, ch) in normalized.chars().enumerate() {
        if idx >= 64 {
            out.push('…');
            break;
        }
        out.push(ch);
    }
    out
}

/// Validates an HTML section anchor ID (`^[A-Za-z][A-Za-z0-9_-]*$`).
pub fn is_valid_anchor_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    first.is_ascii_alphabetic() && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Reorders two sections on an Astro page while preserving surrounding whitespace.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `from_index` or `to_index` is out of bounds.
pub fn reorder_sections_in_text(
    source: &str,
    from_index: usize,
    to_index: usize,
) -> Result<String, EditError> {
    let spans = find_section_blocks(source);
    if from_index >= spans.len() || to_index >= spans.len() {
        return Err(EditError::Rejected(
            "Section index is out of range.".to_string(),
        ));
    }
    if from_index == to_index {
        return Ok(source.to_string());
    }
    let mut snippets: Vec<String> = spans
        .iter()
        .map(|s| source[s.start..s.end].to_string())
        .collect();
    let moved = snippets.remove(from_index);
    snippets.insert(to_index, moved);

    let mut out = String::with_capacity(source.len());
    let mut cursor = 0;
    for (span, snippet) in spans.iter().zip(snippets.iter()) {
        out.push_str(&source[cursor..span.start]);
        out.push_str(snippet);
        cursor = span.end;
    }
    out.push_str(&source[cursor..]);
    Ok(out)
}

/// Removes a section by index from an Astro page.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `section_index` is out of range.
pub fn delete_section_in_text(source: &str, section_index: usize) -> Result<String, EditError> {
    let spans = find_section_blocks(source);
    let Some(span) = spans.get(section_index) else {
        return Err(EditError::Rejected(
            "Section index is out of range.".to_string(),
        ));
    };
    let mut cut_start = span.start;
    while cut_start > 0 && matches!(source.as_bytes()[cut_start - 1], b' ' | b'\t') {
        cut_start -= 1;
    }
    let mut cut_end = span.end;
    if source[cut_end..].starts_with("\r\n") {
        cut_end += 2;
    } else if source[cut_end..].starts_with('\n') {
        cut_end += 1;
    }
    let mut out = String::with_capacity(source.len());
    out.push_str(&source[..cut_start]);
    out.push_str(&source[cut_end..]);
    Ok(out)
}

/// Duplicates a section immediately after itself.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `section_index` is out of range.
pub fn duplicate_section_in_text(source: &str, section_index: usize) -> Result<String, EditError> {
    let spans = find_section_blocks(source);
    let Some(span) = spans.get(section_index) else {
        return Err(EditError::Rejected(
            "Section index is out of range.".to_string(),
        ));
    };
    let line_start = source[..span.start].rfind('\n').map_or(0, |i| i + 1);
    let indent = &source[line_start..span.start];
    let snippet = &source[span.start..span.end];
    let mut out = String::with_capacity(source.len() + snippet.len() + indent.len() + 2);
    out.push_str(&source[..span.end]);
    out.push('\n');
    out.push_str(indent);
    out.push_str(snippet);
    out.push_str(&source[span.end..]);
    Ok(out)
}

/// Inserts raw Astro section markup after `after_index` (or at the start of `<main>` when `None`).
///
/// # Errors
/// Returns [`EditError::Rejected`] if the insertion point cannot be resolved.
pub fn insert_section_in_text(
    source: &str,
    after_index: Option<usize>,
    section_code: &str,
) -> Result<String, EditError> {
    let spans = find_section_blocks(source);
    if let Some(idx) = after_index {
        let Some(span) = spans.get(idx) else {
            return Err(EditError::Rejected(
                "Section index is out of range.".to_string(),
            ));
        };
        let mut out = String::with_capacity(source.len() + section_code.len() + 4);
        out.push_str(&source[..span.end]);
        out.push('\n');
        out.push_str(section_code.trim());
        out.push_str(&source[span.end..]);
        return Ok(out);
    }
    if let Some(first) = spans.first() {
        let mut out = String::with_capacity(source.len() + section_code.len() + 4);
        out.push_str(&source[..first.start]);
        out.push_str(section_code.trim());
        out.push('\n');
        out.push_str(&source[first.start..]);
        return Ok(out);
    }
    if let Some(close_main) = source.rfind("</main>") {
        let mut out = String::with_capacity(source.len() + section_code.len() + 4);
        out.push_str(&source[..close_main]);
        out.push_str(section_code.trim());
        out.push('\n');
        out.push_str(&source[close_main..]);
        return Ok(out);
    }
    Ok(format!("{source}\n{}\n", section_code.trim()))
}

/// Sets or removes the HTML `id` anchor on a page section.
///
/// # Errors
/// Returns [`EditError::Rejected`] on invalid anchor syntax or expression-bound `id`.
pub fn set_section_anchor_in_text(
    source: &str,
    file: &str,
    section_index: usize,
    anchor_id: Option<&str>,
) -> Result<String, EditError> {
    if let Some(id) = anchor_id
        && !is_valid_anchor_id(id)
    {
        return Err(EditError::Rejected(format!(
            "Invalid section anchor ID `{id}`."
        )));
    }
    let spans = find_section_blocks(source);
    let Some(span) = spans.get(section_index) else {
        return Err(EditError::Rejected(
            "Section index is out of range.".to_string(),
        ));
    };
    let loc = Location {
        file: file.to_string(),
        line: span.info.line,
        column: span.info.column,
        name: span.info.tag.clone(),
    };
    match apply_edit(
        source,
        &loc,
        &EditOperation::Attribute {
            name: "id".to_string(),
            value: anchor_id.map(str::to_string),
        },
    ) {
        crate::html::EditResult::Ok { text, .. } => Ok(text),
        crate::html::EditResult::Err { reason } => Err(EditError::Rejected(reason)),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn finds_reorders_anchors_and_deletes_sections() {
        let page = "---\n---\n<Base title=\"Home\">\n  <main>\n    <section id=\"hero\"><h1>One</h1></section>\n    <section><h2>Two</h2></section>\n    <PricingTicket />\n  </main>\n</Base>\n";
        let sections = find_section_blocks(page);
        assert_eq!(sections.len(), 3);
        assert_eq!(sections[0].info.anchor_id.as_deref(), Some("hero"));
        assert_eq!(sections[2].info.tag, "PricingTicket");

        let reordered = reorder_sections_in_text(page, 0, 1).unwrap();
        let after = find_section_blocks(&reordered);
        assert_eq!(after[0].info.preview, "Two");
        assert_eq!(after[1].info.anchor_id.as_deref(), Some("hero"));

        let anchored =
            set_section_anchor_in_text(&reordered, "index.astro", 0, Some("features")).unwrap();
        assert!(anchored.contains("<section id=\"features\"><h2>Two</h2></section>"));

        let deleted = delete_section_in_text(&anchored, 2).unwrap();
        assert_eq!(find_section_blocks(&deleted).len(), 2);
    }

    #[test]
    fn scans_sections_with_multibyte_utf8_text() {
        let page = "<main>\n  <section><h2>Café Menu</h2><p>Crème brûlée 🎉</p></section>\n  <section><h2>Hours — “Open”</h2></section>\n</main>\n";
        let sections = find_section_blocks(page);
        assert_eq!(sections.len(), 2);
        assert!(sections[0].info.preview.contains("Café Menu"));
        assert!(sections[1].info.preview.contains("Hours"));
    }

    #[test]
    fn serializes_library_replaceable_only_for_pascal_components() {
        let page = "<main>\n  <section><h2>Plain</h2></section>\n  <article><p>Post</p></article>\n  <HeroBanner />\n</main>\n";
        let sections = find_section_blocks(page);
        assert_eq!(sections.len(), 3);
        let section_json = serde_json::to_value(&sections[0].info).unwrap();
        let article_json = serde_json::to_value(&sections[1].info).unwrap();
        let component_json = serde_json::to_value(&sections[2].info).unwrap();
        assert_eq!(section_json["libraryReplaceable"], serde_json::json!(false));
        assert_eq!(article_json["libraryReplaceable"], serde_json::json!(false));
        assert_eq!(
            component_json["libraryReplaceable"],
            serde_json::json!(true)
        );
    }

    #[test]
    fn marks_duplicate_component_instances_not_library_replaceable() {
        let page =
            "<main>\n  <Hero id=\"top\" />\n  <Hero id=\"bottom\" />\n  <Pricing />\n</main>\n";
        let sections = find_section_blocks(page);
        assert_eq!(sections.len(), 3);
        assert!(!sections[0].info.library_replaceable);
        assert!(!sections[1].info.library_replaceable);
        assert!(sections[2].info.library_replaceable);
    }
}
