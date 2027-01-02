//! Page & content SEO metadata reading, validation, and atomic updates.

use std::fs;
use std::path::{Component, Path, PathBuf};

use cauldron_core::{hash_of, is_inside, list_pages, read_file, write_file_atomic};
use serde::{Deserialize, Serialize};

use crate::error::EditError;
use crate::html::{
    Tag, find_closing_tag, find_expression_block_end, frontmatter_end, offset_to_line_col,
    parse_tag,
};

/// Recommended maximum SEO title length in characters.
pub const SEO_TITLE_MAX: usize = 60;
/// Recommended maximum SEO meta description length in characters.
pub const SEO_DESCRIPTION_MAX: usize = 160;

const PUBLIC_IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp", "avif", "gif", "svg"];

/// Storage mechanism used for a page's SEO metadata.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SeoStorage {
    /// Props forwarded to an Astro `<Base>` / `<Layout>` wrapper.
    LayoutProps,
    /// Inline `<head>` tags in a standalone Astro page.
    PageHead,
    /// YAML frontmatter in a Markdown/MDX entry.
    Frontmatter,
}

/// Core SEO field values for a page or content entry.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoValues {
    /// `<title>` / `title`.
    pub title: String,
    /// `<meta name="description">` / `description`.
    pub description: String,
    /// Open Graph image URL or site-relative path.
    pub image: String,
    /// Open Graph image alt text.
    pub image_alt: String,
    /// Whether `noindex` robots directive is set.
    pub noindex: bool,
}

/// Partial SEO field updates applied during incremental saves.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoChanges {
    /// Optional updated page title.
    pub title: Option<String>,
    /// Optional updated meta description.
    pub description: Option<String>,
    /// Optional updated share image path or URL.
    pub image: Option<String>,
    /// Optional updated share image alt text.
    pub image_alt: Option<String>,
    /// Optional updated `noindex` flag.
    pub noindex: Option<bool>,
}

impl SeoChanges {
    fn from_values(values: &SeoValues) -> Self {
        Self {
            title: Some(values.title.clone()),
            description: Some(values.description.clone()),
            image: Some(values.image.clone()),
            image_alt: Some(values.image_alt.clone()),
            noindex: Some(values.noindex),
        }
    }

    fn is_empty(&self) -> bool {
        self.title.is_none()
            && self.description.is_none()
            && self.image.is_none()
            && self.image_alt.is_none()
            && self.noindex.is_none()
    }
}

/// Field-level state for a string SEO property.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoStringFieldState {
    /// Effective value written directly on this page/entry.
    pub value: String,
    /// Literal fallback inherited from a shared layout `<head>`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inherited: Option<String>,
    /// Explanation when the field is controlled by code and cannot be edited here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
}

/// Field-level state for the boolean `noindex` SEO property.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoBooleanFieldState {
    /// Effective boolean value written directly on this page/entry.
    pub value: bool,
    /// Literal fallback inherited from a shared layout `<head>`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inherited: Option<bool>,
    /// Explanation when the field is controlled by code and cannot be edited here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locked: Option<String>,
}

/// Per-field metadata returned by [`read_page_seo`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoFieldsDetail {
    /// `<title>` / `title`.
    pub title: SeoStringFieldState,
    /// `<meta name="description">` / `description`.
    pub description: SeoStringFieldState,
    /// Open Graph image URL or site-relative path.
    pub image: SeoStringFieldState,
    /// Open Graph image alt text.
    pub image_alt: SeoStringFieldState,
    /// Whether `noindex` robots directive is set.
    pub noindex: SeoBooleanFieldState,
}

/// Detailed SEO record for one page or content entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoEntryDetail {
    /// Entry identifier (e.g. `page:/about`).
    pub id: String,
    /// `"page"` or `"content"`.
    pub kind: String,
    /// Human-readable label.
    pub label: String,
    /// Route path if applicable.
    pub route: Option<String>,
    /// Site-relative POSIX file path.
    pub file: String,
    /// Detected storage mode.
    pub storage: SeoStorage,
    /// Site-relative POSIX path of the resolved shared layout file, if any.
    pub layout_file: Option<String>,
    /// SHA-256 of the file on disk.
    pub hash: String,
    /// Field-level values, inherited fallbacks, and lock states.
    pub fields: SeoFieldsDetail,
}

/// Summary row shown in the SEO overview panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeoEntrySummary {
    /// Entry identifier (e.g. `page:/about`).
    pub id: String,
    /// `"page"` or `"content"`.
    pub kind: String,
    /// Human-readable label.
    pub label: String,
    /// Route path if applicable.
    pub route: Option<String>,
    /// Site-relative file path.
    pub file: String,
    /// Current SEO values.
    #[serde(flatten)]
    pub values: SeoValues,
    /// Measured SEO warnings/issues.
    pub issues: Vec<String>,
    /// SHA-256 of the file on disk.
    pub hash: String,
    /// Detected storage mode.
    pub storage: SeoStorage,
}

#[derive(Debug, Clone)]
struct HeadTagMatch {
    is_dynamic: bool,
    value: String,
    expr_text: Option<String>,
    line: usize,
    start: usize,
    end: usize,
    inner_start: usize,
    inner_end: usize,
}

#[derive(Debug, Default)]
struct HeadInspection {
    title: Option<HeadTagMatch>,
    description: Option<HeadTagMatch>,
    image: Option<HeadTagMatch>,
    image_alt: Option<HeadTagMatch>,
    noindex: Option<HeadTagMatch>,
}

#[derive(Debug)]
struct LayoutUsage {
    tag_name: String,
    layout_rel: String,
    layout_text: String,
    tag: Tag,
}

#[derive(Debug)]
struct TagPropReading {
    value: String,
    bool_value: bool,
    locked: Option<String>,
}

/// Validates an SEO image reference: empty, `/path` (never `//`), or
/// `http://`/`https://` URL, with no CR/LF/NUL bytes.
pub fn is_safe_image_ref(value: &str) -> bool {
    if value.is_empty() {
        return true;
    }
    if value.contains(['\r', '\n', '\0']) {
        return false;
    }
    if value.starts_with('/') {
        return !value.starts_with("//");
    }
    let lower = value.to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

/// Sanitizes single-line SEO text by collapsing newlines into spaces and trimming.
pub fn sanitize_single_line(value: &str) -> String {
    value
        .replace("\r\n", " ")
        .replace(['\r', '\n'], " ")
        .trim()
        .to_string()
}

/// Evaluates standard SEO issues (missing/long title, missing/long description,
/// missing alt text for image).
pub fn evaluate_seo_issues(values: &SeoValues) -> Vec<String> {
    let mut issues = Vec::new();
    let title_len = values.title.chars().count();
    let desc_len = values.description.chars().count();
    if title_len == 0 {
        issues.push("Missing page title.".to_string());
    } else if title_len > SEO_TITLE_MAX {
        issues.push(format!(
            "Title is {title_len} characters (aim for {SEO_TITLE_MAX} or fewer)."
        ));
    }
    if desc_len == 0 {
        issues.push("Missing meta description.".to_string());
    } else if desc_len > SEO_DESCRIPTION_MAX {
        issues.push(format!(
            "Description is {desc_len} characters (aim for {SEO_DESCRIPTION_MAX} or fewer)."
        ));
    }
    if !values.image.is_empty() && values.image_alt.trim().is_empty() {
        issues.push("Social image is set without alt text.".to_string());
    }
    issues
}

fn escape_head_title(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('{', "&#123;")
        .replace('}', "&#125;")
}

fn escape_head_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn decode_seo_text(s: &str) -> String {
    // Decode `&amp;` last so double-escaped text like `&amp;lt;` decodes to `&lt;`, never `<`.
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&#X27;", "'")
        .replace("&#123;", "{")
        .replace("&#x7b;", "{")
        .replace("&#x7B;", "{")
        .replace("&#125;", "}")
        .replace("&#x7d;", "}")
        .replace("&#x7D;", "}")
        .replace("&amp;", "&")
}

fn format_layout_prop_attr(name: &str, val: &str) -> String {
    // Astro passes quoted component props verbatim without decoding HTML entities
    // (matching pre-migration `src/main/seo.ts`), so writing `&amp;` or `&quot;`
    // into `<Base title="...">` would render literal entities inside `<title>{title}</title>`.
    // When a prop contains double quotes or angle brackets, emit a JSON string expression.
    if val.contains(['"', '<', '>']) {
        let json = serde_json::to_string(val).unwrap_or_else(|_| "\"\"".to_string());
        format!("{name}={{{json}}}")
    } else {
        format!("{name}=\"{val}\"")
    }
}

fn parse_string_literal_expr(inner: &str) -> Option<String> {
    let trimmed = inner.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
        return serde_json::from_str::<String>(trimmed).ok();
    }
    if trimmed.len() >= 2 && trimmed.starts_with('\'') && trimmed.ends_with('\'') {
        let body = &trimmed[1..trimmed.len() - 1];
        let mut out = String::with_capacity(body.len());
        let mut chars = body.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                let next = chars.next()?;
                match next {
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    other => out.push(other),
                }
            } else if ch == '\'' {
                return None;
            } else {
                out.push(ch);
            }
        }
        return Some(out);
    }
    None
}

fn skip_js_string(bytes: &[u8], start: usize, quote: u8) -> Option<usize> {
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i = i.checked_add(2)?;
            continue;
        }
        if bytes[i] == quote {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn skip_js_template(text: &str, start: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut i = start + 1;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i = i.checked_add(2)?;
            continue;
        }
        if bytes[i] == b'$' && bytes.get(i + 1) == Some(&b'{') {
            i = find_expression_block_end(text, i + 1, 0)?;
            continue;
        }
        if bytes[i] == b'`' {
            return Some(i + 1);
        }
        i += 1;
    }
    None
}

fn skip_html_comment(text: &str, start: usize) -> Option<usize> {
    if !text.get(start..)?.starts_with("<!--") {
        return None;
    }
    let end_rel = text.get(start + 4..)?.find("-->")?;
    Some(start + 4 + end_rel + 3)
}

fn starts_with_tag_ci(text: &str, pos: usize, tag_name: &str) -> bool {
    let Some(rest) = text.get(pos..) else {
        return false;
    };
    let bytes = rest.as_bytes();
    let name_len = tag_name.len();
    if bytes.first() != Some(&b'<') || bytes.len() < 1 + name_len {
        return false;
    }
    if !bytes[1..=name_len].eq_ignore_ascii_case(tag_name.as_bytes()) {
        return false;
    }
    match bytes.get(1 + name_len) {
        None | Some(b'>' | b'/') => true,
        Some(next) => next.is_ascii_whitespace(),
    }
}

fn parse_close_tag_ci(text: &str, pos: usize, end: usize, tag_name: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if pos + 2 >= end || bytes[pos] != b'<' || bytes[pos + 1] != b'/' {
        return None;
    }
    let mut i = pos + 2;
    let name_len = tag_name.len();
    if i + name_len > end || !bytes[i..i + name_len].eq_ignore_ascii_case(tag_name.as_bytes()) {
        return None;
    }
    i += name_len;
    while i < end && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    if i < end && bytes[i] == b'>' {
        Some(i + 1)
    } else {
        None
    }
}

fn find_close_tag_ci(
    text: &str,
    start: usize,
    end: usize,
    tag_name: &str,
) -> Option<(usize, usize)> {
    let mut cursor = start;
    while cursor < end {
        let rel = text.get(cursor..end)?.find('<')?;
        let lt = cursor + rel;
        if text.get(lt..).is_some_and(|s| s.starts_with("<!--")) {
            let after = skip_html_comment(text, lt)?;
            cursor = after;
            continue;
        }
        if let Some(close_end) = parse_close_tag_ci(text, lt, end, tag_name) {
            return Some((lt, close_end));
        }
        cursor = lt + 1;
    }
    None
}

fn find_head_bounds(text: &str) -> Option<(usize, usize)> {
    let mut cursor = frontmatter_end(text);
    while cursor < text.len() {
        let rel = text.get(cursor..)?.find('<')?;
        let lt = cursor + rel;
        if text.get(lt..).is_some_and(|s| s.starts_with("<!--")) {
            cursor = skip_html_comment(text, lt)?;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text.get(lt..)?.find('>').map_or(text.len(), |i| lt + i + 1);
            continue;
        }
        if let Some(tag) = parse_tag(text, lt) {
            if tag.name.eq_ignore_ascii_case("head") && !tag.self_closing {
                let mut scan = tag.tag_end;
                while scan < text.len() {
                    let next_rel = text.get(scan..)?.find('<')?;
                    let inner_lt = scan + next_rel;
                    if text.get(inner_lt..).is_some_and(|s| s.starts_with("<!--")) {
                        scan = skip_html_comment(text, inner_lt)?;
                        continue;
                    }
                    if parse_close_tag_ci(text, inner_lt, text.len(), "head").is_some() {
                        return Some((tag.tag_end, inner_lt));
                    }
                    if let Some(child) = parse_tag(text, inner_lt) {
                        let lower = child.name.to_ascii_lowercase();
                        if (lower == "script" || lower == "style") && !child.self_closing {
                            scan = find_closing_tag(text, &child)
                                .map_or(child.tag_end, |(_, close_end)| close_end);
                            continue;
                        }
                        scan = child.tag_end;
                        continue;
                    }
                    scan = inner_lt + 1;
                }
                return None;
            }
            cursor = tag.tag_end;
            continue;
        }
        cursor = lt + 1;
    }
    None
}

fn record_head_title(
    inspection: &mut HeadInspection,
    text: &str,
    tag: &Tag,
    scan_end: usize,
    brace_prefix: Option<&str>,
) -> Option<usize> {
    let (close_start, close_end) = find_close_tag_ci(text, tag.tag_end, scan_end, "title")?;
    let raw_inner = text.get(tag.tag_end..close_start)?.trim();
    let has_inner_expr = raw_inner.contains('{') || raw_inner.contains('}');
    let is_dynamic = has_inner_expr || brace_prefix.is_some();
    let value = if is_dynamic {
        raw_inner.to_string()
    } else {
        decode_seo_text(raw_inner)
    };
    let expr_text = if is_dynamic {
        let prefix = brace_prefix.unwrap_or("").trim();
        let inner_expr = if has_inner_expr { raw_inner } else { "" };
        let combined = format!("{prefix} {inner_expr}").trim().to_string();
        (!combined.is_empty()).then_some(combined)
    } else {
        None
    };
    inspection.title = Some(HeadTagMatch {
        is_dynamic,
        value,
        expr_text,
        line: offset_to_line_col(text, tag.start).0,
        start: tag.start,
        end: close_end,
        inner_start: tag.tag_end,
        inner_end: close_start,
    });
    Some(close_end)
}

fn record_head_meta(
    inspection: &mut HeadInspection,
    text: &str,
    tag: &Tag,
    brace_prefix: Option<&str>,
) {
    let name_attr = tag
        .attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("name"));
    let prop_attr = tag
        .attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("property"));
    let Some(content_attr) = tag
        .attributes
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("content"))
    else {
        return;
    };

    let key = name_attr
        .and_then(|a| a.value.as_deref())
        .or_else(|| prop_attr.and_then(|a| a.value.as_deref()))
        .unwrap_or("")
        .to_ascii_lowercase();

    let (is_dynamic, value, expr_text) = if content_attr.is_expression {
        let expr = text
            .get(content_attr.value_start..content_attr.value_end)
            .unwrap_or("")
            .trim();
        let wrapped = format!("{{{expr}}}");
        let prefix = brace_prefix.unwrap_or("").trim();
        let combined = format!("{prefix} {wrapped}").trim().to_string();
        (true, wrapped, (!combined.is_empty()).then_some(combined))
    } else {
        let raw = content_attr.value.as_deref().unwrap_or("");
        if let Some(prefix) = brace_prefix {
            // Keep only the enclosing brace expression in `expr_text` so a static attribute
            // like `content="noindex, nofollow"` inside `{isDraft && <meta ... />}` does not
            // falsely report that the layout consumes a `noindex` prop.
            let trimmed_prefix = prefix.trim().to_string();
            (
                true,
                raw.to_string(),
                (!trimmed_prefix.is_empty()).then_some(trimmed_prefix),
            )
        } else {
            (false, decode_seo_text(raw), None)
        }
    };

    let record = HeadTagMatch {
        is_dynamic,
        value,
        expr_text,
        line: offset_to_line_col(text, tag.start).0,
        start: tag.start,
        end: tag.tag_end,
        inner_start: tag.start,
        inner_end: tag.tag_end,
    };

    match key.as_str() {
        "description" => inspection.description = Some(record),
        "og:image" => inspection.image = Some(record),
        "og:image:alt" => inspection.image_alt = Some(record),
        "robots" => inspection.noindex = Some(record),
        _ => {}
    }
}

fn step_head_outside_braces(
    inspection: &mut HeadInspection,
    text: &str,
    i: usize,
    scan_end: usize,
    brace_stack: &mut Vec<usize>,
) -> Option<usize> {
    let bytes = text.as_bytes();
    match bytes[i] {
        b'<' => {
            if text.get(i..).is_some_and(|s| s.starts_with("<!--")) {
                return skip_html_comment(text, i).map(|after| after.min(scan_end));
            }
            if bytes.get(i + 1) == Some(&b'/') {
                return Some(
                    text.get(i..scan_end)
                        .and_then(|s| s.find('>'))
                        .map_or(scan_end, |rel| i + rel + 1),
                );
            }
            if let Some(tag) = parse_tag(text, i)
                && tag.tag_end <= scan_end
            {
                let lower = tag.name.to_ascii_lowercase();
                if (lower == "script" || lower == "style") && !tag.self_closing {
                    return Some(
                        find_closing_tag(text, &tag)
                            .map_or(tag.tag_end, |(_, end)| end.min(scan_end)),
                    );
                }
                if lower == "title" && !tag.self_closing {
                    return Some(
                        record_head_title(inspection, text, &tag, scan_end, None)
                            .unwrap_or(tag.tag_end),
                    );
                }
                if lower == "meta" {
                    record_head_meta(inspection, text, &tag, None);
                }
                return Some(tag.tag_end);
            }
            Some(i + 1)
        }
        b'{' => {
            brace_stack.push(i);
            Some(i + 1)
        }
        _ => Some(i + 1),
    }
}

fn step_head_inside_braces(
    inspection: &mut HeadInspection,
    text: &str,
    i: usize,
    scan_end: usize,
    brace_stack: &mut Vec<usize>,
) -> usize {
    let bytes = text.as_bytes();
    match bytes[i] {
        b'/' if bytes.get(i + 1) == Some(&b'/') => {
            let mut next = i + 2;
            while next < scan_end && bytes[next] != b'\n' {
                next += 1;
            }
            next
        }
        b'/' if bytes.get(i + 1) == Some(&b'*') => text
            .get(i + 2..scan_end)
            .and_then(|s| s.find("*/"))
            .map_or(scan_end, |rel| i + 2 + rel + 2),
        b'\'' | b'"' => skip_js_string(bytes, i, bytes[i]).map_or(scan_end, |n| n.min(scan_end)),
        b'`' => skip_js_template(text, i).map_or(scan_end, |n| n.min(scan_end)),
        b'{' => {
            brace_stack.push(i);
            i + 1
        }
        b'}' => {
            brace_stack.pop();
            i + 1
        }
        b'<' if starts_with_tag_ci(text, i, "title") => {
            if let Some(tag) = parse_tag(text, i)
                && tag.tag_end <= scan_end
                && !tag.self_closing
            {
                let prefix = brace_stack
                    .last()
                    .and_then(|&open| text.get(open + 1..tag.start));
                record_head_title(inspection, text, &tag, scan_end, prefix).unwrap_or(tag.tag_end)
            } else {
                i + 1
            }
        }
        b'<' if starts_with_tag_ci(text, i, "meta") => {
            if let Some(tag) = parse_tag(text, i)
                && tag.tag_end <= scan_end
            {
                let prefix = brace_stack
                    .last()
                    .and_then(|&open| text.get(open + 1..tag.start));
                record_head_meta(inspection, text, &tag, prefix);
                tag.tag_end
            } else {
                i + 1
            }
        }
        _ => i + 1,
    }
}

fn inspect_head(text: &str) -> HeadInspection {
    let mut inspection = HeadInspection::default();
    let (scan_start, scan_end) = if let Some(bounds) = find_head_bounds(text) {
        bounds
    } else if detect_astro_seo_storage(text) == SeoStorage::PageHead {
        (frontmatter_end(text), text.len())
    } else {
        return inspection;
    };

    let bytes = text.as_bytes();
    let mut brace_stack: Vec<usize> = Vec::new();
    let mut i = scan_start;

    while i < scan_end {
        // Skip multi-byte UTF-8 bytes safely; ASCII bytes (< 0x80) are always valid char boundaries.
        if bytes[i] >= 0x80 {
            i += 1;
            continue;
        }
        if brace_stack.is_empty() {
            let Some(next) =
                step_head_outside_braces(&mut inspection, text, i, scan_end, &mut brace_stack)
            else {
                break;
            };
            i = next;
        } else {
            i = step_head_inside_braces(&mut inspection, text, i, scan_end, &mut brace_stack);
        }
    }

    inspection
}

fn contains_noindex(value: &str) -> bool {
    let bytes = value.as_bytes();
    let needle = b"noindex";
    let mut i = 0;
    while i + needle.len() <= bytes.len() {
        if bytes[i..i + needle.len()].eq_ignore_ascii_case(needle) {
            let before_ok = i == 0 || !is_word_byte(bytes[i - 1]);
            let after_ok =
                i + needle.len() == bytes.len() || !is_word_byte(bytes[i + needle.len()]);
            if before_ok && after_ok {
                return true;
            }
        }
        i += 1;
    }
    false
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn is_js_ident_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$')
}

fn contains_standalone_ident(haystack: &str, ident: &str) -> bool {
    if ident.is_empty() {
        return false;
    }
    let bytes = haystack.as_bytes();
    let first_char_len = ident.chars().next().map_or(1, char::len_utf8);
    let mut cursor = 0;
    while let Some(rel) = haystack.get(cursor..).and_then(|s| s.find(ident)) {
        let start = cursor + rel;
        let end = start + ident.len();
        let before_ident_ok = start == 0 || !is_js_ident_byte(bytes[start - 1]);
        let after_ident_ok = end == bytes.len() || !is_js_ident_byte(bytes[end]);
        let mut prev_non_ws = start;
        while prev_non_ws > 0 && bytes[prev_non_ws - 1].is_ascii_whitespace() {
            prev_non_ws -= 1;
        }
        let not_property_access = prev_non_ws == 0 || bytes[prev_non_ws - 1] != b'.';
        if before_ident_ok && after_ident_ok && not_property_access {
            return true;
        }
        cursor = start + first_char_len;
    }
    false
}

fn skip_ascii_ws(bytes: &[u8], mut i: usize) -> usize {
    while i < bytes.len() && bytes[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

fn consume_member_dot(bytes: &[u8], i: usize) -> Option<usize> {
    if bytes.get(i) == Some(&b'.') {
        Some(i + 1)
    } else if bytes.get(i) == Some(&b'?') && bytes.get(i + 1) == Some(&b'.') {
        Some(i + 2)
    } else {
        None
    }
}

fn matches_direct_astro_prop_at(expr: &str, astro_start: usize, prop: &str) -> bool {
    let bytes = expr.as_bytes();
    if astro_start > 0 && is_js_ident_byte(bytes[astro_start - 1]) {
        return false;
    }
    let mut prev_non_ws = astro_start;
    while prev_non_ws > 0 && bytes[prev_non_ws - 1].is_ascii_whitespace() {
        prev_non_ws -= 1;
    }
    if prev_non_ws > 0 && bytes[prev_non_ws - 1] == b'.' {
        return false;
    }

    let after_astro = astro_start + "Astro".len();
    if after_astro < bytes.len() && is_js_ident_byte(bytes[after_astro]) {
        return false;
    }
    let Some(mut i) = consume_member_dot(bytes, skip_ascii_ws(bytes, after_astro)) else {
        return false;
    };
    i = skip_ascii_ws(bytes, i);
    if !expr.get(i..).is_some_and(|s| s.starts_with("props")) {
        return false;
    }
    i += "props".len();
    if i < bytes.len() && is_js_ident_byte(bytes[i]) {
        return false;
    }
    let after_props = skip_ascii_ws(bytes, i);

    if let Some(after_dot) = consume_member_dot(bytes, after_props) {
        let member_start = skip_ascii_ws(bytes, after_dot);
        if expr
            .get(member_start..)
            .is_some_and(|s| s.starts_with(prop))
        {
            let member_end = member_start + prop.len();
            if member_end == bytes.len() || !is_js_ident_byte(bytes[member_end]) {
                return true;
            }
        }
    }

    let bracket_start =
        if bytes.get(after_props) == Some(&b'?') && bytes.get(after_props + 1) == Some(&b'.') {
            skip_ascii_ws(bytes, after_props + 2)
        } else {
            after_props
        };
    if bytes.get(bracket_start) != Some(&b'[') {
        return false;
    }
    let quote_pos = skip_ascii_ws(bytes, bracket_start + 1);
    let Some(&quote) = bytes.get(quote_pos) else {
        return false;
    };
    if quote != b'\'' && quote != b'"' {
        return false;
    }
    let key_start = quote_pos + 1;
    if !expr.get(key_start..).is_some_and(|s| s.starts_with(prop)) {
        return false;
    }
    let close_quote_pos = key_start + prop.len();
    if bytes.get(close_quote_pos) != Some(&quote) {
        return false;
    }
    let close_bracket = skip_ascii_ws(bytes, close_quote_pos + 1);
    bytes.get(close_bracket) == Some(&b']')
}

fn contains_direct_astro_prop_access(expr: &str, prop: &str) -> bool {
    if prop.is_empty() {
        return false;
    }
    let mut cursor = 0;
    while let Some(rel) = expr.get(cursor..).and_then(|s| s.find("Astro")) {
        let start = cursor + rel;
        if matches_direct_astro_prop_at(expr, start, prop) {
            return true;
        }
        cursor = start + "Astro".len();
    }
    false
}

fn consumed_layout_prop_name<'a>(
    layout_text: &str,
    head_tag: Option<&HeadTagMatch>,
    prop_names: &[&'a str],
) -> Option<&'a str> {
    let tag = head_tag?;
    if !tag.is_dynamic {
        return None;
    }
    let expr = tag.expr_text.as_deref().unwrap_or(&tag.value);
    if let Some(&prop) = prop_names
        .iter()
        .find(|prop| contains_direct_astro_prop_access(expr, prop))
    {
        return Some(prop);
    }
    let fm_end = frontmatter_end(layout_text);
    if fm_end == 0 {
        return None;
    }
    let fm = &layout_text[..fm_end];
    prop_names
        .iter()
        .copied()
        .find(|prop| contains_standalone_ident(expr, prop) && contains_standalone_ident(fm, prop))
}

fn layout_tag_consumes_prop(
    layout_text: &str,
    head_tag: &HeadTagMatch,
    prop_names: &[&str],
) -> bool {
    consumed_layout_prop_name(layout_text, Some(head_tag), prop_names).is_some()
}

fn source_defaults_noindex_true(src: &str) -> bool {
    let bytes = src.as_bytes();
    let mut cursor = 0;
    while let Some(rel) = src.get(cursor..).and_then(|s| s.find("noindex")) {
        let start = cursor + rel;
        let end = start + "noindex".len();
        let before_ok = start == 0 || !is_js_ident_byte(bytes[start - 1]);
        let after_ok = end == bytes.len() || !is_js_ident_byte(bytes[end]);
        if before_ok && after_ok {
            let mut i = skip_ascii_ws(bytes, end);
            if bytes.get(i) == Some(&b':') {
                i = skip_ascii_ws(bytes, i + 1);
                while i < bytes.len() && is_js_ident_byte(bytes[i]) {
                    i += 1;
                }
                i = skip_ascii_ws(bytes, i);
            }
            let operator_end = if bytes.get(i) == Some(&b'=')
                && bytes.get(i + 1) != Some(&b'=')
                && bytes.get(i + 1) != Some(&b'>')
            {
                Some(i + 1)
            } else if bytes.get(i) == Some(&b'?') && bytes.get(i + 1) == Some(&b'?') {
                Some(i + 2)
            } else {
                None
            };
            if let Some(op_end) = operator_end {
                let val_start = skip_ascii_ws(bytes, op_end);
                if src.get(val_start..).is_some_and(|s| s.starts_with("true")) {
                    let val_end = val_start + "true".len();
                    if val_end == bytes.len() || !is_js_ident_byte(bytes[val_end]) {
                        return true;
                    }
                }
            }
        }
        cursor = end;
    }
    false
}

fn layout_defaults_noindex_true(layout_text: &str, head_tag: Option<&HeadTagMatch>) -> bool {
    let fm_end = frontmatter_end(layout_text);
    if fm_end > 0 && source_defaults_noindex_true(&strip_js_comments(&layout_text[..fm_end])) {
        return true;
    }
    head_tag
        .and_then(|tag| tag.expr_text.as_deref())
        .is_some_and(source_defaults_noindex_true)
}

fn strip_js_comments(source: &str) -> String {
    let bytes = source.as_bytes();
    let mut out = String::with_capacity(source.len());
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b >= 0x80 {
            if let Some(ch) = source.get(i..).and_then(|s| s.chars().next()) {
                out.push(ch);
                i += ch.len_utf8();
                continue;
            }
            break;
        }
        match b {
            b'\'' | b'"' => {
                let end = skip_js_string(bytes, i, b).unwrap_or(bytes.len());
                out.push_str(&source[i..end]);
                i = end;
            }
            b'/' if bytes.get(i + 1) == Some(&b'/') => {
                i += 2;
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1;
                }
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                i = source
                    .get(i + 2..)
                    .and_then(|s| s.find("*/"))
                    .map_or(bytes.len(), |rel| i + 2 + rel + 2);
                out.push(' ');
            }
            _ => {
                out.push(char::from(b));
                i += 1;
            }
        }
    }
    out
}

fn parse_astro_default_imports(frontmatter: &str) -> Vec<(String, String)> {
    let cleaned = strip_js_comments(frontmatter);
    let mut imports = Vec::new();
    let mut cursor = 0;
    while let Some(rel) = cleaned.get(cursor..).and_then(|s| s.find("import")) {
        let start = cursor + rel;
        let bytes = cleaned.as_bytes();
        let before_ok = start == 0 || !is_js_ident_byte(bytes[start - 1]);
        let after_idx = start + "import".len();
        let after_ok = bytes.get(after_idx).is_some_and(u8::is_ascii_whitespace);
        if !before_ok || !after_ok {
            cursor = after_idx;
            continue;
        }
        let mut i = after_idx;
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let ident_start = i;
        if !bytes.get(i).is_some_and(u8::is_ascii_uppercase) {
            cursor = i;
            continue;
        }
        while i < bytes.len() && is_js_ident_byte(bytes[i]) {
            i += 1;
        }
        let ident = &cleaned[ident_start..i];
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if !cleaned.get(i..).is_some_and(|s| s.starts_with("from")) {
            cursor = i;
            continue;
        }
        i += "from".len();
        if !bytes
            .get(i)
            .is_some_and(|b| b.is_ascii_whitespace() || *b == b'\'' || *b == b'"')
        {
            cursor = i;
            continue;
        }
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let Some(&quote) = bytes.get(i) else {
            break;
        };
        if quote != b'\'' && quote != b'"' {
            cursor = i + 1;
            continue;
        }
        let spec_start = i + 1;
        let Some(end_idx) = skip_js_string(bytes, i, quote) else {
            break;
        };
        let spec = &cleaned[spec_start..end_idx - 1];
        if (spec.starts_with("./") || spec.starts_with("../"))
            && Path::new(spec)
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("astro"))
        {
            imports.push((ident.to_string(), spec.to_string()));
        }
        cursor = end_idx;
    }
    imports
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn relative_posix_path(root: &Path, target: &Path) -> String {
    let canon_root = fs::canonicalize(root).unwrap_or_else(|_| lexical_normalize(root));
    let canon_target = fs::canonicalize(target).unwrap_or_else(|_| lexical_normalize(target));
    canon_target
        .strip_prefix(&canon_root)
        .unwrap_or(&canon_target)
        .to_string_lossy()
        .replace('\\', "/")
}

fn find_named_tag_in_body(text: &str, target_name: &str) -> Option<Tag> {
    let mut cursor = frontmatter_end(text);
    while cursor < text.len() {
        let rel = text.get(cursor..)?.find('<')?;
        let lt = cursor + rel;
        if text.get(lt..).is_some_and(|s| s.starts_with("<!--")) {
            cursor = skip_html_comment(text, lt)?;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text.get(lt..)?.find('>').map_or(text.len(), |i| lt + i + 1);
            continue;
        }
        if let Some(tag) = parse_tag(text, lt) {
            if tag.name == target_name {
                return Some(tag);
            }
            cursor = tag.tag_end;
            continue;
        }
        cursor = lt + 1;
    }
    None
}

fn find_layout_usage(root: &Path, page_abs: &Path, page_text: &str) -> Option<LayoutUsage> {
    let fm_end = frontmatter_end(page_text);
    if fm_end == 0 {
        return None;
    }
    let parent = page_abs.parent()?;
    for (ident, spec) in parse_astro_default_imports(&page_text[..fm_end]) {
        let resolved = parent.join(spec);
        if !is_inside(root, &resolved) {
            continue;
        }
        let Ok(layout_snap) = read_file(&resolved) else {
            continue;
        };
        let lower = layout_snap.text.to_ascii_lowercase();
        if !has_html_tag_ci(&layout_snap.text, "head") && !lower.contains("<!doctype html") {
            continue;
        }
        let Some(tag) = find_named_tag_in_body(page_text, &ident) else {
            continue;
        };
        return Some(LayoutUsage {
            tag_name: ident,
            layout_rel: relative_posix_path(root, &resolved),
            layout_text: layout_snap.text,
            tag,
        });
    }
    None
}

fn read_tag_prop(
    page_text: &str,
    page_rel: &str,
    tag: &Tag,
    prop_names: &[&str],
) -> TagPropReading {
    let Some(attr) = tag
        .attributes
        .iter()
        .find(|a| prop_names.contains(&a.name.as_str()))
    else {
        return TagPropReading {
            value: String::new(),
            bool_value: false,
            locked: None,
        };
    };

    if !attr.is_expression {
        return match attr.value.as_deref() {
            None => TagPropReading {
                value: "true".to_string(),
                bool_value: true,
                locked: None,
            },
            Some(v) => TagPropReading {
                value: v.to_string(),
                bool_value: v.trim().eq_ignore_ascii_case("true"),
                locked: None,
            },
        };
    }

    let inner = page_text
        .get(attr.value_start..attr.value_end)
        .unwrap_or("")
        .trim();
    if inner == "true" || inner == "false" {
        return TagPropReading {
            value: inner.to_string(),
            bool_value: inner == "true",
            locked: None,
        };
    }
    if let Some(decoded) = parse_string_literal_expr(inner) {
        let bool_value = decoded.trim().eq_ignore_ascii_case("true");
        return TagPropReading {
            value: decoded,
            bool_value,
            locked: None,
        };
    }
    let line = offset_to_line_col(page_text, attr.start).0;
    TagPropReading {
        value: String::new(),
        bool_value: false,
        locked: Some(format!("set by code in {page_rel}:{line}")),
    }
}

fn resolve_layout_string_field(
    page_text: &str,
    page_rel: &str,
    layout: &LayoutUsage,
    prop_names: &[&str],
    head_tag: Option<&HeadTagMatch>,
) -> SeoStringFieldState {
    let prop = read_tag_prop(page_text, page_rel, &layout.tag, prop_names);
    let Some(tag) = head_tag else {
        return SeoStringFieldState {
            value: prop.value,
            inherited: None,
            locked: Some(format!("not emitted by {}", layout.layout_rel)),
        };
    };
    if !tag.is_dynamic {
        return SeoStringFieldState {
            value: prop.value,
            inherited: Some(tag.value.clone()),
            locked: Some(format!("set by code in {}:{}", layout.layout_rel, tag.line)),
        };
    }
    if !layout_tag_consumes_prop(&layout.layout_text, tag, prop_names) {
        return SeoStringFieldState {
            value: prop.value,
            inherited: None,
            locked: Some(format!("set by code in {}:{}", layout.layout_rel, tag.line)),
        };
    }
    SeoStringFieldState {
        value: prop.value,
        inherited: None,
        locked: prop.locked,
    }
}

fn resolve_layout_bool_field(
    page_text: &str,
    page_rel: &str,
    layout: &LayoutUsage,
    head_tag: Option<&HeadTagMatch>,
) -> SeoBooleanFieldState {
    let prop = read_tag_prop(page_text, page_rel, &layout.tag, &["noindex"]);
    let Some(tag) = head_tag else {
        return SeoBooleanFieldState {
            value: prop.bool_value,
            inherited: None,
            locked: Some(format!("not emitted by {}", layout.layout_rel)),
        };
    };
    if !tag.is_dynamic {
        return SeoBooleanFieldState {
            value: prop.bool_value,
            inherited: Some(contains_noindex(&tag.value)),
            locked: Some(format!("set by code in {}:{}", layout.layout_rel, tag.line)),
        };
    }
    if !layout_tag_consumes_prop(&layout.layout_text, tag, &["noindex"]) {
        return SeoBooleanFieldState {
            value: prop.bool_value,
            inherited: None,
            locked: Some(format!("set by code in {}:{}", layout.layout_rel, tag.line)),
        };
    }
    let has_prop = layout.tag.attributes.iter().any(|a| a.name == "noindex");
    let inherited =
        (!has_prop && layout_defaults_noindex_true(&layout.layout_text, Some(tag))).then_some(true);
    SeoBooleanFieldState {
        value: prop.bool_value,
        inherited,
        locked: prop.locked,
    }
}

fn from_head_string_tag(page_rel: &str, tag: Option<&HeadTagMatch>) -> SeoStringFieldState {
    let Some(tag) = tag else {
        return SeoStringFieldState::default();
    };
    if tag.is_dynamic {
        SeoStringFieldState {
            value: String::new(),
            inherited: None,
            locked: Some(format!("set by code in {page_rel}:{}", tag.line)),
        }
    } else {
        SeoStringFieldState {
            value: tag.value.clone(),
            inherited: None,
            locked: None,
        }
    }
}

fn from_head_bool_tag(page_rel: &str, tag: Option<&HeadTagMatch>) -> SeoBooleanFieldState {
    let Some(tag) = tag else {
        return SeoBooleanFieldState::default();
    };
    if tag.is_dynamic {
        SeoBooleanFieldState {
            value: false,
            inherited: None,
            locked: Some(format!("set by code in {page_rel}:{}", tag.line)),
        }
    } else {
        SeoBooleanFieldState {
            value: contains_noindex(&tag.value),
            inherited: None,
            locked: None,
        }
    }
}

fn has_html_tag_ci(text: &str, name: &str) -> bool {
    let mut cursor = frontmatter_end(text);
    while cursor < text.len() {
        let Some(rel) = text.get(cursor..).and_then(|s| s.find('<')) else {
            break;
        };
        let lt = cursor + rel;
        if text.get(lt..).is_some_and(|s| s.starts_with("<!--")) {
            let Some(after) = skip_html_comment(text, lt) else {
                break;
            };
            cursor = after;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text
                .get(lt..)
                .and_then(|s| s.find('>'))
                .map_or(text.len(), |i| lt + i + 1);
            continue;
        }
        if let Some(tag) = parse_tag(text, lt) {
            if tag.name.eq_ignore_ascii_case(name) {
                return true;
            }
            cursor = tag.tag_end;
            continue;
        }
        cursor = lt + 1;
    }
    false
}

fn detect_astro_seo_storage(text: &str) -> SeoStorage {
    let lower = text.to_ascii_lowercase();
    if has_html_tag_ci(text, "head") || lower.contains("<!doctype html") {
        SeoStorage::PageHead
    } else {
        SeoStorage::LayoutProps
    }
}

fn find_layout_wrapper_tag(text: &str) -> Option<Tag> {
    let mut cursor = frontmatter_end(text);
    let mut fallback: Option<Tag> = None;
    while cursor < text.len() {
        let Some(rel_lt) = text.get(cursor..).and_then(|s| s.find('<')) else {
            break;
        };
        let lt = cursor + rel_lt;
        if text.get(lt..).is_some_and(|s| s.starts_with("<!--")) {
            let Some(after) = skip_html_comment(text, lt) else {
                break;
            };
            cursor = after;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text
                .get(lt..)
                .and_then(|s| s.find('>'))
                .map_or(text.len(), |i| lt + i + 1);
            continue;
        }
        let Some(tag) = parse_tag(text, lt) else {
            cursor = lt + 1;
            continue;
        };
        let is_pascal = tag
            .name
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_uppercase);
        if is_pascal {
            if tag.name == "Base" || tag.name == "Layout" || tag.name.ends_with("Layout") {
                return Some(tag);
            }
            if fallback.is_none() {
                fallback = Some(tag.clone());
            }
        }
        cursor = tag.tag_end;
    }
    fallback
}

fn extract_frontmatter_seo(text: &str) -> SeoValues {
    let fm_end = frontmatter_end(text);
    if fm_end == 0 {
        return SeoValues::default();
    }
    let fm = &text[..fm_end];
    let mut vals = SeoValues::default();
    for line in fm.lines() {
        let trimmed = line.trim();
        let Some((k, v)) = trimmed.split_once(':') else {
            continue;
        };
        let key = k.trim();
        let val = crate::content::decode_yaml_scalar(v).unwrap_or_else(|| v.trim().to_string());
        match key {
            "title" => vals.title = val,
            "description" => vals.description = val,
            "image" | "ogImage" => vals.image = val,
            "imageAlt" | "ogImageAlt" => vals.image_alt = val,
            "noindex" => vals.noindex = val.eq_ignore_ascii_case("true"),
            _ => {}
        }
    }
    vals
}

fn resolve_seo_entry_identity(
    root: &Path,
    normalized_rel: &str,
) -> (String, String, String, Option<String>) {
    if let Some(page) = list_pages(root)
        .into_iter()
        .find(|p| p.file == normalized_rel)
    {
        let label = if page.page == "/" {
            "Home".to_string()
        } else {
            page.page.clone()
        };
        return (
            format!("page:{}", page.page),
            "page".to_string(),
            label,
            Some(page.page),
        );
    }
    let kind = if normalized_rel.starts_with("src/content/") {
        "content"
    } else {
        "page"
    };
    (
        normalized_rel.to_string(),
        kind.to_string(),
        normalized_rel.to_string(),
        None,
    )
}

fn build_frontmatter_fields(text: &str) -> SeoFieldsDetail {
    let fm = extract_frontmatter_seo(text);
    SeoFieldsDetail {
        title: SeoStringFieldState {
            value: fm.title,
            ..SeoStringFieldState::default()
        },
        description: SeoStringFieldState {
            value: fm.description,
            ..SeoStringFieldState::default()
        },
        image: SeoStringFieldState {
            value: fm.image,
            ..SeoStringFieldState::default()
        },
        image_alt: SeoStringFieldState {
            value: fm.image_alt,
            ..SeoStringFieldState::default()
        },
        noindex: SeoBooleanFieldState {
            value: fm.noindex,
            ..SeoBooleanFieldState::default()
        },
    }
}

fn build_layout_fields_with_file(
    text: &str,
    normalized_rel: &str,
    layout: &LayoutUsage,
) -> SeoFieldsDetail {
    let layout_head = inspect_head(&layout.layout_text);
    SeoFieldsDetail {
        title: resolve_layout_string_field(
            text,
            normalized_rel,
            layout,
            &["title"],
            layout_head.title.as_ref(),
        ),
        description: resolve_layout_string_field(
            text,
            normalized_rel,
            layout,
            &["description"],
            layout_head.description.as_ref(),
        ),
        image: resolve_layout_string_field(
            text,
            normalized_rel,
            layout,
            &["image", "ogImage"],
            layout_head.image.as_ref(),
        ),
        image_alt: resolve_layout_string_field(
            text,
            normalized_rel,
            layout,
            &["imageAlt", "ogImageAlt"],
            layout_head.image_alt.as_ref(),
        ),
        noindex: resolve_layout_bool_field(
            text,
            normalized_rel,
            layout,
            layout_head.noindex.as_ref(),
        ),
    }
}

fn build_layout_fields_without_file(text: &str, normalized_rel: &str) -> SeoFieldsDetail {
    let Some(tag) = find_layout_wrapper_tag(text) else {
        return SeoFieldsDetail::default();
    };
    let prop_to_str = |names: &[&str]| {
        let p = read_tag_prop(text, normalized_rel, &tag, names);
        SeoStringFieldState {
            value: p.value,
            inherited: None,
            locked: p.locked,
        }
    };
    let noindex_p = read_tag_prop(text, normalized_rel, &tag, &["noindex"]);
    SeoFieldsDetail {
        title: prop_to_str(&["title"]),
        description: prop_to_str(&["description"]),
        image: prop_to_str(&["image", "ogImage"]),
        image_alt: prop_to_str(&["imageAlt", "ogImageAlt"]),
        noindex: SeoBooleanFieldState {
            value: noindex_p.bool_value,
            inherited: None,
            locked: noindex_p.locked,
        },
    }
}

fn build_seo_detail(root: &Path, rel_file: &str, text: &str, hash: &str) -> SeoEntryDetail {
    let normalized_rel = rel_file
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let full = root.join(&normalized_rel);
    let is_markdown = Path::new(&normalized_rel)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("mdx"));
    let (id, kind, label, route) = resolve_seo_entry_identity(root, &normalized_rel);

    let (storage, layout_file, fields) = if is_markdown {
        (
            SeoStorage::Frontmatter,
            None,
            build_frontmatter_fields(text),
        )
    } else if let Some(layout) = find_layout_usage(root, &full, text) {
        let fields = build_layout_fields_with_file(text, &normalized_rel, &layout);
        (SeoStorage::LayoutProps, Some(layout.layout_rel), fields)
    } else if detect_astro_seo_storage(text) == SeoStorage::LayoutProps {
        (
            SeoStorage::LayoutProps,
            None,
            build_layout_fields_without_file(text, &normalized_rel),
        )
    } else {
        let head = inspect_head(text);
        let fields = SeoFieldsDetail {
            title: from_head_string_tag(&normalized_rel, head.title.as_ref()),
            description: from_head_string_tag(&normalized_rel, head.description.as_ref()),
            image: from_head_string_tag(&normalized_rel, head.image.as_ref()),
            image_alt: from_head_string_tag(&normalized_rel, head.image_alt.as_ref()),
            noindex: from_head_bool_tag(&normalized_rel, head.noindex.as_ref()),
        };
        (SeoStorage::PageHead, None, fields)
    };

    SeoEntryDetail {
        id,
        kind,
        label,
        route,
        file: normalized_rel,
        storage,
        layout_file,
        hash: hash.to_string(),
        fields,
    }
}

/// Reads detailed SEO metadata, resolved `layoutFile`, inherited fallbacks,
/// and lock flags for a single page or content file.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `rel_file` escapes `root`, or an I/O error
/// if the file cannot be read.
pub fn read_page_seo(root: &Path, rel_file: &str) -> Result<SeoEntryDetail, EditError> {
    let normalized = rel_file
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let full = root.join(&normalized);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Target file is outside the site.".to_string(),
        ));
    }
    let snap = read_file(&full)?;
    Ok(build_seo_detail(root, &normalized, &snap.text, &snap.hash))
}

fn effective_values_from_detail(detail: &SeoEntryDetail) -> SeoValues {
    let pick = |field: &SeoStringFieldState| {
        if field.value.is_empty() {
            field.inherited.clone().unwrap_or_default()
        } else {
            field.value.clone()
        }
    };
    SeoValues {
        title: pick(&detail.fields.title),
        description: pick(&detail.fields.description),
        image: pick(&detail.fields.image),
        image_alt: pick(&detail.fields.image_alt),
        noindex: detail.fields.noindex.value || detail.fields.noindex.inherited.unwrap_or(false),
    }
}

/// Reads SEO summary entries for all non-dynamic Astro pages under `src/pages/`.
pub fn list_seo_pages(root: &Path) -> Vec<SeoEntrySummary> {
    let mut out = Vec::new();
    for page in list_pages(root) {
        if page.page.contains('[') {
            continue;
        }
        let Ok(detail) = read_page_seo(root, &page.file) else {
            continue;
        };
        let values = effective_values_from_detail(&detail);
        let issues = evaluate_seo_issues(&values);
        out.push(SeoEntrySummary {
            id: detail.id,
            kind: detail.kind,
            label: detail.label,
            route: detail.route,
            file: detail.file,
            values,
            issues,
            hash: detail.hash,
            storage: detail.storage,
        });
    }
    out
}

fn collect_public_images(root: &Path, public_dir: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with('.') {
            continue;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = entry.path();
        if !is_inside(root, &path) {
            continue;
        }
        if file_type.is_dir() {
            collect_public_images(root, public_dir, &path, out);
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let is_image = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|ext| {
                PUBLIC_IMAGE_EXTENSIONS
                    .iter()
                    .any(|allowed| ext.eq_ignore_ascii_case(allowed))
            });
        if !is_image {
            continue;
        }
        if let Ok(rel) = path.strip_prefix(public_dir) {
            out.push(format!("/{}", rel.to_string_lossy().replace('\\', "/")));
        }
    }
}

/// Lists sorted site-relative image paths under `public/` (e.g. `"/images/og.webp"`),
/// skipping dotfiles, dotdirs, symlinks, and non-image files.
pub fn list_public_images(root: &Path) -> Vec<String> {
    let public_dir = root.join("public");
    if !is_inside(root, &public_dir) || !public_dir.is_dir() {
        return Vec::new();
    }
    let mut found = Vec::new();
    collect_public_images(root, &public_dir, &public_dir, &mut found);
    found.sort();
    found
}

fn first_locked_change(detail: &SeoEntryDetail, changes: &SeoChanges) -> Option<String> {
    let checks = [
        (
            "title",
            changes.title.is_some(),
            &detail.fields.title.locked,
        ),
        (
            "description",
            changes.description.is_some(),
            &detail.fields.description.locked,
        ),
        (
            "image",
            changes.image.is_some(),
            &detail.fields.image.locked,
        ),
        (
            "imageAlt",
            changes.image_alt.is_some(),
            &detail.fields.image_alt.locked,
        ),
        (
            "noindex",
            changes.noindex.is_some(),
            &detail.fields.noindex.locked,
        ),
    ];
    for (field, touched, locked) in checks {
        if touched && let Some(reason) = locked {
            return Some(format!("Cannot edit {field}: {reason}."));
        }
    }
    None
}

/// Saves a partial set of SEO changes into an Astro page with strict `base_hash`
/// concurrency protection and lock checks.
///
/// # Errors
/// Returns [`EditError::Conflict`] on hash mismatch or [`EditError::Rejected`]
/// when the target path escapes `root`, the image reference is unsafe, any
/// touched field is locked by code, or no writable SEO target exists.
pub fn write_page_seo_changes(
    root: &Path,
    rel_file: &str,
    base_hash: &str,
    changes: &SeoChanges,
) -> Result<String, EditError> {
    let normalized = rel_file
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let full = root.join(&normalized);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Target file is outside the site.".to_string(),
        ));
    }
    if let Some(ref image) = changes.image
        && !is_safe_image_ref(image)
    {
        return Err(EditError::Rejected(
            "SEO image must be an https://, http://, or site-relative /path reference.".to_string(),
        ));
    }

    let snap = read_file(&full)?;
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: normalized,
            disk_text: snap.text,
        });
    }
    if changes.is_empty() {
        return Ok(snap.hash);
    }

    let detail = build_seo_detail(root, &normalized, &snap.text, &snap.hash);
    if let Some(reason) = first_locked_change(&detail, changes) {
        return Err(EditError::Rejected(reason));
    }

    let next = match detail.storage {
        SeoStorage::PageHead => {
            let lower = snap.text.to_ascii_lowercase();
            if !has_html_tag_ci(&snap.text, "title")
                && !has_html_tag_ci(&snap.text, "head")
                && !lower.contains("</head>")
            {
                return Err(EditError::Rejected(
                    "Could not find a <head> section or <title> tag to store SEO metadata."
                        .to_string(),
                ));
            }
            apply_head_seo_changes(&snap.text, changes)?
        }
        SeoStorage::LayoutProps => {
            let layout_usage = find_layout_usage(root, &full, &snap.text);
            apply_layout_prop_seo_changes(&snap.text, changes, layout_usage.as_ref())?
        }
        SeoStorage::Frontmatter => {
            return Err(EditError::Rejected(
                "Frontmatter SEO writes are handled through the Content editor.".to_string(),
            ));
        }
    };

    write_file_atomic(&full, &next)?;
    Ok(hash_of(&next))
}

/// Saves sanitized SEO values into an Astro page according to its detected
/// storage mode (`page-head` or `layout-props`) with strict `base_hash` checking.
/// Expression-backed `<head>` tags and layout props are preserved untouched.
///
/// # Errors
/// Returns [`EditError::Conflict`] on hash mismatch or [`EditError::Rejected`]
/// when the image reference is unsafe or no writable SEO target exists.
pub fn write_page_seo(
    root: &Path,
    rel_file: &str,
    base_hash: &str,
    values: &SeoValues,
) -> Result<String, EditError> {
    let normalized = rel_file
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let full = root.join(&normalized);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Target file is outside the site.".to_string(),
        ));
    }
    if !is_safe_image_ref(&values.image) {
        return Err(EditError::Rejected(
            "SEO image must be an https://, http://, or site-relative /path reference.".to_string(),
        ));
    }

    let snap = read_file(&full)?;
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: normalized,
            disk_text: snap.text,
        });
    }

    let changes = SeoChanges::from_values(values);
    let is_markdown = Path::new(&normalized)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("mdx"));
    let layout_usage = if is_markdown {
        None
    } else {
        find_layout_usage(root, &full, &snap.text)
    };
    let storage = if is_markdown {
        SeoStorage::Frontmatter
    } else if layout_usage.is_some() {
        SeoStorage::LayoutProps
    } else {
        detect_astro_seo_storage(&snap.text)
    };
    let next = match storage {
        SeoStorage::PageHead => {
            let lower = snap.text.to_ascii_lowercase();
            if !has_html_tag_ci(&snap.text, "title")
                && !has_html_tag_ci(&snap.text, "head")
                && !lower.contains("</head>")
            {
                return Err(EditError::Rejected(
                    "Could not find a <head> section or <title> tag to store SEO metadata."
                        .to_string(),
                ));
            }
            apply_head_seo_changes(&snap.text, &changes)?
        }
        SeoStorage::LayoutProps => {
            apply_layout_prop_seo_changes(&snap.text, &changes, layout_usage.as_ref())?
        }
        SeoStorage::Frontmatter => {
            return Err(EditError::Rejected(
                "Frontmatter SEO writes are handled through the Content editor.".to_string(),
            ));
        }
    };

    write_file_atomic(&full, &next)?;
    Ok(hash_of(&next))
}

/// Saves sanitized SEO values into a standalone `<head>` Astro page with strict
/// `base_hash` concurrency protection while preserving expression-backed tags.
///
/// # Errors
/// Returns [`EditError::Conflict`] on hash mismatch or [`EditError::Rejected`]
/// on unsafe image references or invalid path.
pub fn write_page_head_seo(
    root: &Path,
    rel_file: &str,
    base_hash: &str,
    values: &SeoValues,
) -> Result<String, EditError> {
    let normalized = rel_file
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let full = root.join(&normalized);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Target file is outside the site.".to_string(),
        ));
    }
    if !is_safe_image_ref(&values.image) {
        return Err(EditError::Rejected(
            "SEO image must be an https://, http://, or site-relative /path reference.".to_string(),
        ));
    }

    let snap = read_file(&full)?;
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: normalized,
            disk_text: snap.text,
        });
    }

    let next = apply_head_seo_changes(&snap.text, &SeoChanges::from_values(values))?;
    write_file_atomic(&full, &next)?;
    Ok(hash_of(&next))
}

fn apply_head_seo_changes(source: &str, changes: &SeoChanges) -> Result<String, EditError> {
    let mut next = source.to_string();
    if let Some(ref title) = changes.title {
        let clean = sanitize_single_line(title);
        next = upsert_head_title(&next, &clean)?;
    }
    if let Some(ref desc) = changes.description {
        let clean = sanitize_single_line(desc);
        next = upsert_head_meta(&next, "name", "description", &clean)?;
    }
    if let Some(ref image) = changes.image {
        let clean = sanitize_single_line(image);
        next = upsert_head_meta(&next, "property", "og:image", &clean)?;
    }
    if let Some(ref image_alt) = changes.image_alt {
        let clean = sanitize_single_line(image_alt);
        next = upsert_head_meta(&next, "property", "og:image:alt", &clean)?;
    }
    if let Some(noindex) = changes.noindex {
        next = upsert_head_meta(
            &next,
            "name",
            "robots",
            if noindex { "noindex, nofollow" } else { "" },
        )?;
    }
    Ok(next)
}

fn upsert_head_title(html: &str, title: &str) -> Result<String, EditError> {
    let escaped = escape_head_title(title);
    let head = inspect_head(html);
    if let Some(existing) = head.title {
        if existing.is_dynamic {
            return Ok(html.to_string());
        }
        let mut out = String::with_capacity(html.len() + escaped.len());
        out.push_str(&html[..existing.inner_start]);
        out.push_str(&escaped);
        out.push_str(&html[existing.inner_end..]);
        return Ok(out);
    }
    if escaped.is_empty() {
        return Ok(html.to_string());
    }
    let Some((_, head_close)) = find_head_bounds(html) else {
        return Err(EditError::Rejected(
            "Could not find a </head> closing tag to insert SEO metadata.".to_string(),
        ));
    };
    let mut out = String::with_capacity(html.len() + escaped.len() + 24);
    out.push_str(&html[..head_close]);
    out.push_str("  <title>");
    out.push_str(&escaped);
    out.push_str("</title>\n");
    out.push_str(&html[head_close..]);
    Ok(out)
}

fn upsert_head_meta(
    html: &str,
    attr_key: &str,
    attr_val: &str,
    content: &str,
) -> Result<String, EditError> {
    let head = inspect_head(html);
    let existing = match attr_val {
        "description" => head.description,
        "og:image" => head.image,
        "og:image:alt" => head.image_alt,
        "robots" => head.noindex,
        _ => None,
    };

    if let Some(tag) = existing {
        if tag.is_dynamic {
            return Ok(html.to_string());
        }
        if content.is_empty() {
            let mut cut_start = tag.start;
            while cut_start > 0 && matches!(html.as_bytes()[cut_start - 1], b' ' | b'\t') {
                cut_start -= 1;
            }
            let mut cut_end = tag.end;
            if html.get(cut_end..).is_some_and(|s| s.starts_with("\r\n")) {
                cut_end += 2;
            } else if html.get(cut_end..).is_some_and(|s| s.starts_with('\n')) {
                cut_end += 1;
            }
            let mut out = String::with_capacity(html.len());
            out.push_str(&html[..cut_start]);
            out.push_str(&html[cut_end..]);
            return Ok(out);
        }
        let escaped = escape_head_attr(content);
        let replacement = format!("<meta {attr_key}=\"{attr_val}\" content=\"{escaped}\" />");
        let mut out = String::with_capacity(html.len() + replacement.len());
        out.push_str(&html[..tag.start]);
        out.push_str(&replacement);
        out.push_str(&html[tag.end..]);
        return Ok(out);
    }

    if content.is_empty() {
        return Ok(html.to_string());
    }
    let Some((_, head_close)) = find_head_bounds(html) else {
        return Err(EditError::Rejected(
            "Could not find a </head> closing tag to insert SEO metadata.".to_string(),
        ));
    };
    let escaped = escape_head_attr(content);
    let line = format!("  <meta {attr_key}=\"{attr_val}\" content=\"{escaped}\" />\n");
    let mut out = String::with_capacity(html.len() + line.len());
    out.push_str(&html[..head_close]);
    out.push_str(&line);
    out.push_str(&html[head_close..]);
    Ok(out)
}

fn locate_layout_tag(source: &str, preferred_tag_name: Option<&str>) -> Option<Tag> {
    preferred_tag_name
        .and_then(|name| find_named_tag_in_body(source, name))
        .or_else(|| find_layout_wrapper_tag(source))
}

fn collect_layout_prop_updates(
    changes: &SeoChanges,
    layout_usage: Option<&LayoutUsage>,
) -> Vec<(&'static [&'static str], &'static str, Option<String>)> {
    let layout_head = layout_usage.map(|u| inspect_head(&u.layout_text));
    let image_primary = layout_usage
        .and_then(|u| {
            consumed_layout_prop_name(
                &u.layout_text,
                layout_head.as_ref().and_then(|h| h.image.as_ref()),
                &["image", "ogImage"],
            )
        })
        .unwrap_or("image");
    let image_alt_primary = layout_usage
        .and_then(|u| {
            consumed_layout_prop_name(
                &u.layout_text,
                layout_head.as_ref().and_then(|h| h.image_alt.as_ref()),
                &["imageAlt", "ogImageAlt"],
            )
        })
        .unwrap_or("imageAlt");
    let explicit_false_noindex = layout_usage.is_some_and(|u| {
        layout_defaults_noindex_true(
            &u.layout_text,
            layout_head.as_ref().and_then(|h| h.noindex.as_ref()),
        )
    });

    let mut updates = Vec::new();
    if let Some(ref title) = changes.title {
        let clean = sanitize_single_line(title);
        updates.push((
            ["title"].as_slice(),
            "title",
            (!clean.is_empty()).then_some(clean),
        ));
    }
    if let Some(ref desc) = changes.description {
        let clean = sanitize_single_line(desc);
        updates.push((
            ["description"].as_slice(),
            "description",
            (!clean.is_empty()).then_some(clean),
        ));
    }
    if let Some(ref image) = changes.image {
        let clean = sanitize_single_line(image);
        updates.push((
            ["image", "ogImage"].as_slice(),
            image_primary,
            (!clean.is_empty()).then_some(clean),
        ));
    }
    if let Some(ref image_alt) = changes.image_alt {
        let clean = sanitize_single_line(image_alt);
        updates.push((
            ["imageAlt", "ogImageAlt"].as_slice(),
            image_alt_primary,
            (!clean.is_empty()).then_some(clean),
        ));
    }
    if let Some(noindex) = changes.noindex {
        let val = if noindex {
            Some("true".to_string())
        } else if explicit_false_noindex {
            Some("false".to_string())
        } else {
            None
        };
        updates.push((["noindex"].as_slice(), "noindex", val));
    }
    updates
}

fn apply_single_layout_prop_update(
    next: &mut String,
    current_tag: &Tag,
    aliases: &[&str],
    primary: &str,
    val_opt: Option<String>,
) {
    let is_bool_expr = primary == "noindex";
    if let Some(attr) = current_tag
        .attributes
        .iter()
        .find(|a| aliases.contains(&a.name.as_str()))
    {
        let prop_name = attr.name.clone();
        if !is_bool_expr && attr.is_expression {
            // Allow replacing or clearing static string literal expressions such as
            // `title={"Say \"Hi\""}` while preserving truly dynamic expressions.
            let inner = next.get(attr.value_start..attr.value_end).unwrap_or("");
            if parse_string_literal_expr(inner).is_none() {
                return;
            }
        }
        if is_bool_expr && attr.is_expression {
            let expr_val = next.get(attr.value_start..attr.value_end).map(str::trim);
            if expr_val != Some("true") && expr_val != Some("false") {
                return;
            }
            if expr_val == Some("false") && val_opt.is_none() {
                return;
            }
        }
        if let Some(val) = val_opt {
            let replacement = if is_bool_expr {
                format!("{prop_name}={{{val}}}")
            } else {
                format_layout_prop_attr(&prop_name, &val)
            };
            next.replace_range(attr.start..attr.end, &replacement);
        } else {
            let mut cut_start = attr.start;
            while cut_start > current_tag.start
                && matches!(next.as_bytes()[cut_start - 1], b' ' | b'\t')
            {
                cut_start -= 1;
            }
            next.replace_range(cut_start..attr.end, "");
        }
    } else if let Some(val) = val_opt {
        let insert_at = if current_tag.self_closing {
            current_tag.tag_end.saturating_sub(2)
        } else {
            current_tag.tag_end.saturating_sub(1)
        };
        let insertion = if is_bool_expr {
            format!(" {primary}={{{val}}}")
        } else {
            format!(" {}", format_layout_prop_attr(primary, &val))
        };
        let mut pad_start = insert_at;
        while pad_start > current_tag.start
            && matches!(next.as_bytes()[pad_start - 1], b' ' | b'\t' | b'\n' | b'\r')
        {
            pad_start -= 1;
        }
        let suffix = &next[pad_start..insert_at];
        let close = if current_tag.self_closing { "/>" } else { ">" };
        next.replace_range(
            pad_start..current_tag.tag_end,
            &format!("{insertion}{suffix}{close}"),
        );
    }
}

fn apply_layout_prop_seo_changes(
    source: &str,
    changes: &SeoChanges,
    layout_usage: Option<&LayoutUsage>,
) -> Result<String, EditError> {
    let preferred_tag_name = layout_usage.map(|u| u.tag_name.as_str());
    if locate_layout_tag(source, preferred_tag_name).is_none() {
        return Err(EditError::Rejected(
            "Could not find a layout wrapper tag to store SEO metadata.".to_string(),
        ));
    }

    let mut next = source.to_string();
    for (aliases, primary, val_opt) in collect_layout_prop_updates(changes, layout_usage) {
        let Some(current_tag) = locate_layout_tag(&next, preferred_tag_name) else {
            return Err(EditError::Rejected(
                "Could not find a layout wrapper tag to store SEO metadata.".to_string(),
            ));
        };
        apply_single_layout_prop_update(&mut next, &current_tag, aliases, primary, val_opt);
    }
    Ok(next)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn validates_image_refs_and_updates_head_seo_safely() {
        assert!(is_safe_image_ref(""));
        assert!(is_safe_image_ref("/images/og.webp"));
        assert!(is_safe_image_ref("https://example.com/og.png"));
        assert!(!is_safe_image_ref("//evil.example/og.png"));
        assert!(!is_safe_image_ref("javascript:alert(1)"));

        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let raw =
            "<!doctype html>\n<html><head>\n  <title>Old</title>\n</head><body></body></html>\n";
        write_file_atomic(&page, raw).unwrap();

        let entries = list_seo_pages(dir.path());
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].values.title, "Old");

        let new_hash = write_page_head_seo(
            dir.path(),
            "src/pages/index.astro",
            &entries[0].hash,
            &SeoValues {
                title: "Sunday Table".to_string(),
                description: "Wood-fired sourdough and long lunches.".to_string(),
                image: "/og.webp".to_string(),
                image_alt: "Fresh bread on timber table".to_string(),
                noindex: false,
            },
        )
        .unwrap();
        assert_ne!(new_hash, entries[0].hash);

        let updated = list_seo_pages(dir.path());
        assert_eq!(updated[0].values.title, "Sunday Table");
        assert_eq!(updated[0].issues.len(), 0);
    }

    #[test]
    fn updates_layout_props_seo_and_rejects_unwritable_pages() {
        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/about.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let raw = "---\nimport Base from '../layouts/Base.astro';\n---\n<Base title=\"Old Title\" description=\"Old desc\">\n  <main><h1>About</h1></main>\n</Base>\n";
        write_file_atomic(&page, raw).unwrap();

        let entries = list_seo_pages(dir.path());
        assert_eq!(entries[0].storage, SeoStorage::LayoutProps);
        assert_eq!(entries[0].values.title, "Old Title");

        let new_hash = write_page_seo(
            dir.path(),
            "src/pages/about.astro",
            &entries[0].hash,
            &SeoValues {
                title: "About Us".to_string(),
                description: "Fresh coffee and sourdough.".to_string(),
                image: "/images/about.webp".to_string(),
                image_alt: "Inside the bakery".to_string(),
                noindex: true,
            },
        )
        .unwrap();
        assert_ne!(new_hash, entries[0].hash);

        let after = list_seo_pages(dir.path());
        assert_eq!(after[0].values.title, "About Us");
        assert_eq!(after[0].values.description, "Fresh coffee and sourdough.");
        assert_eq!(after[0].values.image, "/images/about.webp");
        assert_eq!(after[0].values.image_alt, "Inside the bakery");
        assert!(after[0].values.noindex);

        // Removing noindex clears the attribute cleanly.
        let cleared_hash = write_page_seo(
            dir.path(),
            "src/pages/about.astro",
            &after[0].hash,
            &SeoValues {
                title: "About Us".to_string(),
                description: "Fresh coffee and sourdough.".to_string(),
                image: "/images/about.webp".to_string(),
                image_alt: "Inside the bakery".to_string(),
                noindex: false,
            },
        )
        .unwrap();
        assert_ne!(cleared_hash, after[0].hash);
        let cleared = list_seo_pages(dir.path());
        assert!(!cleared[0].values.noindex);

        // Bare fragment with neither <head> nor layout wrapper is refused.
        let bare = dir.path().join("src/pages/bare.astro");
        let bare_src = "<main><h1>No wrapper</h1></main>\n";
        write_file_atomic(&bare, bare_src).unwrap();
        let err = write_page_seo(
            dir.path(),
            "src/pages/bare.astro",
            &hash_of(bare_src),
            &SeoValues {
                title: "Nope".to_string(),
                ..SeoValues::default()
            },
        );
        assert!(err.is_err());
    }

    #[test]
    fn preserves_expression_backed_layout_props_when_updating_other_fields() {
        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/dynamic.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let raw = "---\nimport Base from '../layouts/Base.astro';\nconst pageTitle = 'Dyn';\n---\n<Base title={pageTitle} description=\"Old\" noindex={false}>\n  <main><h1>Dyn</h1></main>\n</Base>\n";
        write_file_atomic(&page, raw).unwrap();

        let entries = list_seo_pages(dir.path());
        assert!(!entries[0].values.noindex);

        let merged = SeoValues {
            title: entries[0].values.title.clone(),
            description: "Updated".to_string(),
            image: entries[0].values.image.clone(),
            image_alt: entries[0].values.image_alt.clone(),
            noindex: entries[0].values.noindex,
        };
        write_page_seo(
            dir.path(),
            "src/pages/dynamic.astro",
            &entries[0].hash,
            &merged,
        )
        .unwrap();

        let after = std::fs::read_to_string(&page).unwrap();
        assert!(after.contains("title={pageTitle}"), "{after}");
        assert!(after.contains("description=\"Updated\""), "{after}");
        assert!(after.contains("noindex={false}"), "{after}");
    }

    fn assert_dynamic_head_preserved(html: &str, expected_image: &str) {
        assert!(html.contains("<title>{pageTitle}</title>"), "{html}");
        assert!(
            html.contains("<meta name=\"description\" content={metaDesc} />"),
            "{html}"
        );
        assert!(
            html.contains("{isDraft && <meta name=\"robots\" content=\"noindex, nofollow\" />}"),
            "{html}"
        );
        assert!(
            html.contains(&format!(
                "<meta property=\"og:image\" content=\"{expected_image}\" />"
            )),
            "{html}"
        );
    }

    #[test]
    fn preserves_expression_backed_head_metadata_on_partial_and_full_saves() {
        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let raw = r#"---
const pageTitle = 'Dynamic Home';
const metaDesc = 'From script';
const isDraft = true;
---
<!doctype html>
<html>
<head>
  <title>{pageTitle}</title>
  <meta name="description" content={metaDesc} />
  <meta property='og:image' content='/old.png' />
  {isDraft && <meta name="robots" content="noindex, nofollow" />}
</head>
<body><h1>Hello</h1></body>
</html>
"#;
        write_file_atomic(&page, raw).unwrap();

        let detail = read_page_seo(dir.path(), "src/pages/index.astro").unwrap();
        assert_eq!(detail.storage, SeoStorage::PageHead);
        assert!(detail.fields.title.locked.is_some());
        assert!(detail.fields.description.locked.is_some());
        assert!(detail.fields.noindex.locked.is_some());
        assert_eq!(detail.fields.image.value, "/old.png");
        assert!(detail.fields.image.locked.is_none());

        // Explicitly attempting to save a locked field via partial changes is rejected.
        let locked_err = write_page_seo_changes(
            dir.path(),
            "src/pages/index.astro",
            &detail.hash,
            &SeoChanges {
                title: Some("Overwrite attempt".to_string()),
                ..SeoChanges::default()
            },
        );
        assert!(matches!(locked_err, Err(EditError::Rejected(_))));

        let hash_after_partial = write_page_seo_changes(
            dir.path(),
            "src/pages/index.astro",
            &detail.hash,
            &SeoChanges {
                image: Some("/images/new.webp".to_string()),
                image_alt: Some("New share image".to_string()),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let after_partial = std::fs::read_to_string(&page).unwrap();
        assert_dynamic_head_preserved(&after_partial, "/images/new.webp");
        assert!(
            after_partial
                .contains("<meta property=\"og:image:alt\" content=\"New share image\" />"),
            "{after_partial}"
        );

        let hash_after_full = write_page_seo(
            dir.path(),
            "src/pages/index.astro",
            &hash_after_partial,
            &SeoValues {
                image: "/images/newer.webp".to_string(),
                image_alt: "Newer share image".to_string(),
                ..SeoValues::default()
            },
        )
        .unwrap();
        assert_dynamic_head_preserved(
            &std::fs::read_to_string(&page).unwrap(),
            "/images/newer.webp",
        );

        write_page_head_seo(
            dir.path(),
            "src/pages/index.astro",
            &hash_after_full,
            &SeoValues {
                image: "/images/final.webp".to_string(),
                image_alt: "Final".to_string(),
                ..SeoValues::default()
            },
        )
        .unwrap();
        assert_dynamic_head_preserved(
            &std::fs::read_to_string(&page).unwrap(),
            "/images/final.webp",
        );
    }

    #[test]
    fn escapes_and_roundtrips_head_title_meta_and_layout_props() {
        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/index.astro");
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();
        let raw = "<!doctype html>\n<html><head>\n  <TITLE data-x=\"1\">Old</TITLE>\n</head><body><svg><title>Icon</title></svg></body></html>\n";
        write_file_atomic(&page, raw).unwrap();

        let initial = read_page_seo(dir.path(), "src/pages/index.astro").unwrap();
        let new_hash = write_page_seo_changes(
            dir.path(),
            "src/pages/index.astro",
            &initial.hash,
            &SeoChanges {
                title: Some("Bread & <Butter> {Fresh}".to_string()),
                description: Some("Warm \"loaves\" & <buns>".to_string()),
                noindex: Some(true),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let written = std::fs::read_to_string(&page).unwrap();
        assert!(
            written.contains(
                "<TITLE data-x=\"1\">Bread &amp; &lt;Butter&gt; &#123;Fresh&#125;</TITLE>"
            ),
            "{written}"
        );
        assert!(
            written.contains("<svg><title>Icon</title></svg>"),
            "{written}"
        );
        assert!(
            written.contains("<meta name=\"description\" content=\"Warm &quot;loaves&quot; &amp; &lt;buns&gt;\" />"),
            "{written}"
        );
        assert!(
            written.contains("<meta name=\"robots\" content=\"noindex, nofollow\" />"),
            "{written}"
        );

        let reread = read_page_seo(dir.path(), "src/pages/index.astro").unwrap();
        assert_eq!(reread.fields.title.value, "Bread & <Butter> {Fresh}");
        assert!(reread.fields.title.locked.is_none());
        assert_eq!(reread.fields.description.value, "Warm \"loaves\" & <buns>");
        assert!(reread.fields.noindex.value);

        // Literal `&amp;lt;` decodes to `&lt;`, never `<`.
        write_page_seo_changes(
            dir.path(),
            "src/pages/index.astro",
            &new_hash,
            &SeoChanges {
                title: Some("Literal &lt;tag&gt;".to_string()),
                noindex: Some(false),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let literal_disk = std::fs::read_to_string(&page).unwrap();
        assert!(
            literal_disk.contains("Literal &amp;lt;tag&amp;gt;"),
            "{literal_disk}"
        );
        assert!(!literal_disk.contains("name=\"robots\""), "{literal_disk}");
        let literal_read = read_page_seo(dir.path(), "src/pages/index.astro").unwrap();
        assert_eq!(literal_read.fields.title.value, "Literal &lt;tag&gt;");

        // Layout props preserve `&` verbatim and emit JSON string expressions for quotes/angles.
        let layout_page = dir.path().join("src/pages/bakery.astro");
        let layout_raw = "---\nimport Base from '../layouts/Base.astro';\n---\n<Base title=\"Old\" description=\"Old\">\n  <main>Hi</main>\n</Base>\n";
        write_file_atomic(&layout_page, layout_raw).unwrap();
        let layout_initial = read_page_seo(dir.path(), "src/pages/bakery.astro").unwrap();
        write_page_seo_changes(
            dir.path(),
            "src/pages/bakery.astro",
            &layout_initial.hash,
            &SeoChanges {
                title: Some("Rye & Spelt".to_string()),
                description: Some("Say \"Hi\" & <enjoy>".to_string()),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let layout_after = std::fs::read_to_string(&layout_page).unwrap();
        assert!(
            layout_after.contains("title=\"Rye & Spelt\""),
            "{layout_after}"
        );
        assert!(
            layout_after.contains(r#"description={"Say \"Hi\" & <enjoy>"}"#),
            "{layout_after}"
        );
        let layout_reread = read_page_seo(dir.path(), "src/pages/bakery.astro").unwrap();
        assert_eq!(layout_reread.fields.title.value, "Rye & Spelt");
        assert_eq!(
            layout_reread.fields.description.value,
            "Say \"Hi\" & <enjoy>"
        );
        assert!(layout_reread.fields.description.locked.is_none());
    }

    #[test]
    fn read_page_seo_populates_layout_file_inherited_and_locked_flags() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        let page = dir.path().join("src/pages/info.astro");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();

        let layout_src = r#"---
interface Props {
  title?: string;
}
const { title = 'Fallback' } = Astro.props;
const site = { ogImage: '/global.png' };
const isDraft = true;
---
<!doctype html>
<html>
<head>
  <!-- <title>Commented Out</title> -->
  <script>const brace = '{ignored}';</script>
  <title>{title}</title>
  <meta name="description" content="Fixed Site Desc" />
  <meta property="og:image" content={site.ogImage} />
  {isDraft && <meta name="robots" content="noindex, nofollow" />}
</head>
<body><slot /></body>
</html>
"#;
        let page_src = r"---
import Base from '../layouts/Base.astro';
const pageTitle = 'Dynamic Page';
---
<Base title={pageTitle}>
  <main><h1>Info</h1></main>
</Base>
";
        write_file_atomic(&layout, layout_src).unwrap();
        write_file_atomic(&page, page_src).unwrap();

        let detail = read_page_seo(dir.path(), "src/pages/info.astro").unwrap();
        assert_eq!(detail.storage, SeoStorage::LayoutProps);
        assert_eq!(
            detail.layout_file.as_deref(),
            Some("src/layouts/Base.astro")
        );

        // `title` is consumed by layout `{title}`, but the page passes an expression prop `title={pageTitle}`.
        assert!(
            detail
                .fields
                .title
                .locked
                .as_deref()
                .is_some_and(|s| s.starts_with("set by code in src/pages/info.astro:5")),
            "{:?}",
            detail.fields.title
        );
        // `description` is a literal in the shared layout -> inherited + locked to layout line.
        assert_eq!(
            detail.fields.description.inherited.as_deref(),
            Some("Fixed Site Desc")
        );
        assert!(
            detail
                .fields
                .description
                .locked
                .as_deref()
                .is_some_and(|s| s.starts_with("set by code in src/layouts/Base.astro:15")),
            "{:?}",
            detail.fields.description
        );
        // `image` uses `{site.ogImage}`, which does not consume the page prop -> locked, no inherited.
        assert!(detail.fields.image.inherited.is_none());
        assert!(
            detail
                .fields
                .image
                .locked
                .as_deref()
                .is_some_and(|s| s.starts_with("set by code in src/layouts/Base.astro:16")),
            "{:?}",
            detail.fields.image
        );
        // `noindex` is gated by `{isDraft && ...}` rather than `noindex` -> locked, no inherited.
        assert!(detail.fields.noindex.inherited.is_none());
        assert!(
            detail
                .fields
                .noindex
                .locked
                .as_deref()
                .is_some_and(|s| s.starts_with("set by code in src/layouts/Base.astro:17")),
            "{:?}",
            detail.fields.noindex
        );

        // `list_seo_pages` surfaces effective inherited values.
        let summaries = list_seo_pages(dir.path());
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].values.description, "Fixed Site Desc");
    }

    #[test]
    fn list_public_images_scans_public_recursively_and_skips_hidden_and_non_images() {
        let dir = tempdir().unwrap();
        let pub_dir = dir.path().join("public");
        std::fs::create_dir_all(pub_dir.join("images/nested")).unwrap();
        std::fs::create_dir_all(pub_dir.join(".hidden")).unwrap();

        std::fs::write(pub_dir.join("og.webp"), b"webp").unwrap();
        std::fs::write(pub_dir.join("images/hero.JPG"), b"jpg").unwrap();
        std::fs::write(pub_dir.join("images/nested/badge.svg"), b"<svg/>").unwrap();
        std::fs::write(pub_dir.join("robots.txt"), b"User-agent: *").unwrap();
        std::fs::write(pub_dir.join(".DS_Store"), b"junk").unwrap();
        std::fs::write(pub_dir.join(".hidden/secret.png"), b"png").unwrap();

        let images = list_public_images(dir.path());
        assert_eq!(
            images,
            vec![
                "/images/hero.JPG".to_string(),
                "/images/nested/badge.svg".to_string(),
                "/og.webp".to_string(),
            ]
        );
    }

    #[test]
    fn ignores_unicode_non_astro_imports_without_panicking() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        let page = dir.path().join("src/pages/unicode.astro");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();

        let layout_src = r"---
const { title } = Astro.props;
---
<!doctype html><html><head><title>{title}</title></head><body><slot /></body></html>
";
        let page_src = r"---
import Logo from '../assets/ロゴ.svg';
import Cafe from './éé.js';
import Base from '../layouts/Base.astro';
---
<Base title='Unicode Safe'>
  <img src={Logo} alt={Cafe} />
</Base>
";
        write_file_atomic(&layout, layout_src).unwrap();
        write_file_atomic(&page, page_src).unwrap();

        let detail = read_page_seo(dir.path(), "src/pages/unicode.astro").unwrap();
        assert_eq!(detail.storage, SeoStorage::LayoutProps);
        assert_eq!(
            detail.layout_file.as_deref(),
            Some("src/layouts/Base.astro")
        );
        assert_eq!(detail.fields.title.value, "Unicode Safe");

        let summaries = list_seo_pages(dir.path());
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].values.title, "Unicode Safe");
    }

    #[test]
    fn recognizes_direct_astro_props_access_in_shared_layout() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        let page = dir.path().join("src/pages/direct.astro");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();

        let layout_src = r#"<!doctype html>
<html>
<head>
  <title>{Astro.props.title}</title>
  <meta name="description" content={Astro.props?.description} />
  <meta property="og:image" content={site.ogImage} />
  {Astro.props['noindex'] && <meta name="robots" content="noindex, nofollow" />}
</head>
<body><slot /></body>
</html>
"#;
        let page_src = r#"---
import Base from '../layouts/Base.astro';
---
<Base title="Old Title" description="Old Desc">
  <main><h1>Direct Props</h1></main>
</Base>
"#;
        write_file_atomic(&layout, layout_src).unwrap();
        write_file_atomic(&page, page_src).unwrap();

        let detail = read_page_seo(dir.path(), "src/pages/direct.astro").unwrap();
        assert_eq!(detail.storage, SeoStorage::LayoutProps);
        assert_eq!(
            detail.layout_file.as_deref(),
            Some("src/layouts/Base.astro")
        );
        assert!(
            detail.fields.title.locked.is_none(),
            "{:?}",
            detail.fields.title
        );
        assert!(
            detail.fields.description.locked.is_none(),
            "{:?}",
            detail.fields.description
        );
        assert!(
            detail.fields.noindex.locked.is_none(),
            "{:?}",
            detail.fields.noindex
        );
        assert!(
            detail.fields.image.locked.is_some(),
            "{:?}",
            detail.fields.image
        );

        write_page_seo_changes(
            dir.path(),
            "src/pages/direct.astro",
            &detail.hash,
            &SeoChanges {
                title: Some("New Title".to_string()),
                description: Some("New Desc".to_string()),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let after = std::fs::read_to_string(&page).unwrap();
        assert!(after.contains("title=\"New Title\""), "{after}");
        assert!(after.contains("description=\"New Desc\""), "{after}");

        let after_detail = read_page_seo(dir.path(), "src/pages/direct.astro").unwrap();
        let image_err = write_page_seo_changes(
            dir.path(),
            "src/pages/direct.astro",
            &after_detail.hash,
            &SeoChanges {
                image: Some("/images/new.webp".to_string()),
                ..SeoChanges::default()
            },
        );
        assert!(matches!(image_err, Err(EditError::Rejected(_))));
    }

    #[test]
    fn locks_seo_fields_not_emitted_by_resolved_layout() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        let page = dir.path().join("src/pages/minimal.astro");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();

        let layout_src = r"---
const { title } = Astro.props;
---
<!doctype html>
<html>
<head>
  <title>{title}</title>
</head>
<body><slot /></body>
</html>
";
        let page_src = r#"---
import Base from '../layouts/Base.astro';
---
<Base title="Minimal">
  <main><h1>Minimal</h1></main>
</Base>
"#;
        write_file_atomic(&layout, layout_src).unwrap();
        write_file_atomic(&page, page_src).unwrap();

        let detail = read_page_seo(dir.path(), "src/pages/minimal.astro").unwrap();
        assert!(detail.fields.title.locked.is_none());
        assert!(
            detail
                .fields
                .image
                .locked
                .as_deref()
                .is_some_and(|s| s.contains("not emitted by src/layouts/Base.astro")),
            "{:?}",
            detail.fields.image
        );
        assert!(
            detail
                .fields
                .noindex
                .locked
                .as_deref()
                .is_some_and(|s| s.contains("not emitted by src/layouts/Base.astro")),
            "{:?}",
            detail.fields.noindex
        );
    }

    #[test]
    fn handles_fallback_wrapper_yaml_quotes_header_tag_and_missing_head_close() {
        // #67: Custom wrapper component with trailing whitespace still resolves via fallback.
        let wrapper_src = "<Shell title=\"Studio\">\n  <main>Hi</main>\n</Shell>\n  \n";
        let wrapper = find_layout_wrapper_tag(wrapper_src).expect("fallback wrapper tag");
        assert_eq!(wrapper.name, "Shell");

        // #68: Frontmatter YAML decoding keeps literal inner apostrophes.
        let md = "---\ntitle: \"'Tis the season\"\ndescription: 'It''s warm'\n---\nHello\n";
        let fm = extract_frontmatter_seo(md);
        assert_eq!(fm.title, "'Tis the season");
        assert_eq!(fm.description, "It's warm");

        // #69: `<header>` is not misclassified as `<head>`.
        let page_with_header = "---\nimport Base from '../layouts/Base.astro';\n---\n<Base title=\"Home\"><header>Nav</header></Base>\n";
        assert_eq!(
            detect_astro_seo_storage(page_with_header),
            SeoStorage::LayoutProps
        );

        // #70: Inserting a new meta tag without `</head>` returns an explicit rejection.
        let dir = tempdir().unwrap();
        let no_head = dir.path().join("src/pages/fragment.astro");
        std::fs::create_dir_all(no_head.parent().unwrap()).unwrap();
        let fragment_src = "<!doctype html>\n<title>Old</title><main>Hello</main>\n";
        write_file_atomic(&no_head, fragment_src).unwrap();
        let err = write_page_seo_changes(
            dir.path(),
            "src/pages/fragment.astro",
            &hash_of(fragment_src),
            &SeoChanges {
                description: Some("Needs a head tag".to_string()),
                ..SeoChanges::default()
            },
        );
        assert!(matches!(err, Err(EditError::Rejected(_))), "{err:?}");
    }

    #[test]
    fn writes_layout_consumed_image_aliases_and_explicit_false_noindex_default() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        let page = dir.path().join("src/pages/launch.astro");
        std::fs::create_dir_all(layout.parent().unwrap()).unwrap();
        std::fs::create_dir_all(page.parent().unwrap()).unwrap();

        let layout_src = r#"---
const { title, ogImage, ogImageAlt, noindex = true } = Astro.props;
---
<!doctype html>
<html>
<head>
  <title>{title}</title>
  <meta property="og:image" content={ogImage} />
  <meta property="og:image:alt" content={ogImageAlt} />
  {noindex && <meta name="robots" content="noindex, nofollow" />}
</head>
<body><slot /></body>
</html>
"#;
        let page_src = r#"---
import Base from '../layouts/Base.astro';
---
<Base title="Launch">
  <header>Top</header>
  <main><h1>Launch</h1></main>
</Base>
"#;
        write_file_atomic(&layout, layout_src).unwrap();
        write_file_atomic(&page, page_src).unwrap();

        let initial = read_page_seo(dir.path(), "src/pages/launch.astro").unwrap();
        assert_eq!(initial.fields.noindex.inherited, Some(true));

        let next_hash = write_page_seo_changes(
            dir.path(),
            "src/pages/launch.astro",
            &initial.hash,
            &SeoChanges {
                image: Some("/images/launch.webp".to_string()),
                image_alt: Some("Launch hero".to_string()),
                noindex: Some(false),
                ..SeoChanges::default()
            },
        )
        .unwrap();
        let written = std::fs::read_to_string(&page).unwrap();
        assert!(
            written.contains("ogImage=\"/images/launch.webp\""),
            "{written}"
        );
        assert!(written.contains("ogImageAlt=\"Launch hero\""), "{written}");
        assert!(written.contains("noindex={false}"), "{written}");

        let reread = read_page_seo(dir.path(), "src/pages/launch.astro").unwrap();
        assert_eq!(reread.hash, next_hash);
        assert_eq!(reread.fields.image.value, "/images/launch.webp");
        assert_eq!(reread.fields.image_alt.value, "Launch hero");
        assert!(!reread.fields.noindex.value);
        assert_eq!(reread.fields.noindex.inherited, None);
    }
}
