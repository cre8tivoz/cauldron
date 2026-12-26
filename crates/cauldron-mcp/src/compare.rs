//! Before/after agent-run DOM highlight diffing, CSS rule diffs, and changed-page detection
//! (1:1 port of `src/main/compare.ts`).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

/// Element snapshot captured from the preview DOM before or after an agent run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageElement {
    /// Source file path.
    pub file: String,
    /// `line:column` source location.
    pub loc: String,
    /// Lowercase tag name.
    pub tag: String,
    /// Rendered text content.
    pub text: String,
    /// Serialized non-class/non-style attributes.
    pub attributes: String,
    /// Class list string.
    pub class: String,
    /// Inline style string.
    pub style: String,
}

/// Removed element record from a DOM comparison.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RemovedElement {
    /// Source file path.
    pub file: String,
    /// Original `line:column`.
    pub loc: String,
    /// Lowercase tag name.
    pub tag: String,
    /// Display label (`"Removed: <tag> at <file>:<loc>"`).
    pub label: String,
}

/// Full before/after DOM comparison result.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SnapshotComparison {
    /// Added or modified elements in owned files.
    pub changed: Vec<PageElement>,
    /// Removed elements in owned files.
    pub removed: Vec<RemovedElement>,
    /// Count of elements ignored because their files were outside the run's ownership.
    pub excluded: usize,
}

/// Highlight overlay entry displayed on the live preview and Run card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HighlightedPart {
    /// Source file path.
    pub file: String,
    /// `line:column`.
    pub loc: String,
    /// Text snippet (empty for removals).
    pub text: String,
    /// Human-readable label.
    pub label: String,
    /// True when the element was removed.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub removed: bool,
}

/// Diff status for a CSS rule.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CssChangeStatus {
    /// Rule selector did not exist before.
    Added,
    /// Rule selector existed before with different declarations.
    Changed,
    /// Rule selector was removed.
    Removed,
}

/// Single CSS rule diff entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CssRuleChange {
    /// Short source file label (e.g. `"src/styles/site.css"`).
    pub file: String,
    /// Normalized selector path.
    pub selector: String,
    /// Added, changed, or removed.
    pub status: CssChangeStatus,
    /// Human-readable label (`"Added rule: ... in ..."`).
    pub label: String,
}

/// A non-deleted changed page route other than the currently previewed route.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OtherChangedPage {
    /// Relative source file path.
    pub file: String,
    /// Canonical route (e.g. `"/about"`).
    pub page: String,
}

fn clean_path(path: &str) -> String {
    let norm = path.replace('\\', "/");
    norm.trim_start_matches("./")
        .trim_start_matches('/')
        .to_string()
}

/// Shortens an absolute path to its `src/...` suffix when present.
pub fn source_label(file: &str) -> String {
    let norm = file.replace('\\', "/");
    if let Some(pos) = norm.rfind("/src/") {
        return norm[pos + 1..].to_string();
    }
    clean_path(&norm)
}

fn owned_by(file: &str, owned_files: &[String]) -> bool {
    let cleaned = clean_path(file);
    owned_files.iter().any(|candidate| {
        let other = clean_path(candidate);
        cleaned == other
            || cleaned.ends_with(&format!("/{other}"))
            || other.ends_with(&format!("/{cleaned}"))
    })
}

fn signature_of(el: &PageElement) -> String {
    format!(
        "{}\0{}\0{}\0{}\0{}",
        el.tag, el.text, el.attributes, el.class, el.style
    )
}

fn differs(a: &PageElement, b: &PageElement) -> bool {
    a.text != b.text || a.attributes != b.attributes || a.class != b.class || a.style != b.style
}

fn lcs_pairs<T, F>(before: &[T], after: &[T], key: F) -> Vec<(usize, usize)>
where
    F: Fn(&T) -> String,
{
    let n = before.len();
    let m = after.len();
    let b_keys: Vec<String> = before.iter().map(&key).collect();
    let a_keys: Vec<String> = after.iter().map(&key).collect();

    let mut dp = vec![vec![0usize; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if b_keys[i] == a_keys[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }

    let mut pairs = Vec::new();
    let mut i = 0;
    let mut j = 0;
    while i < n && j < m {
        if b_keys[i] == a_keys[j] {
            pairs.push((i, j));
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            i += 1;
        } else {
            j += 1;
        }
    }
    pairs
}

/// Compares before/after DOM snapshots restricted strictly to `owned_files`.
pub fn compare_snapshots(
    before: &[PageElement],
    after: &[PageElement],
    owned_files: &[String],
) -> SnapshotComparison {
    let mut by_file_before: BTreeMap<String, Vec<&PageElement>> = BTreeMap::new();
    let mut by_file_after: BTreeMap<String, Vec<&PageElement>> = BTreeMap::new();
    let mut all_files = BTreeSet::new();

    for el in before {
        let key = clean_path(&el.file);
        all_files.insert(key.clone());
        by_file_before.entry(key).or_default().push(el);
    }
    for el in after {
        let key = clean_path(&el.file);
        all_files.insert(key.clone());
        by_file_after.entry(key).or_default().push(el);
    }

    let mut out = SnapshotComparison::default();

    for file in all_files {
        let prev = by_file_before.get(&file).map_or(&[][..], Vec::as_slice);
        let curr = by_file_after.get(&file).map_or(&[][..], Vec::as_slice);

        if !owned_by(&file, owned_files) {
            out.excluded += prev.len().max(curr.len());
            continue;
        }

        let exact_pairs = lcs_pairs(prev, curr, |el| signature_of(el));
        let mut bi = 0usize;
        let mut ai = 0usize;

        let mut settle_gap = |b_slice: &[&PageElement], a_slice: &[&PageElement]| {
            let tag_pairs = lcs_pairs(b_slice, a_slice, |el| el.tag.clone());
            let mut gbi = 0usize;
            let mut gai = 0usize;
            for (tb, ta) in tag_pairs {
                for rem in &b_slice[gbi..tb] {
                    out.removed.push(RemovedElement {
                        file: rem.file.clone(),
                        loc: rem.loc.clone(),
                        tag: rem.tag.clone(),
                        label: format!(
                            "Removed: {} at {}:{}",
                            rem.tag,
                            source_label(&rem.file),
                            rem.loc
                        ),
                    });
                }
                for add in &a_slice[gai..ta] {
                    out.changed.push((*add).clone());
                }
                if differs(b_slice[tb], a_slice[ta]) {
                    out.changed.push(a_slice[ta].clone());
                }
                gbi = tb + 1;
                gai = ta + 1;
            }
            for rem in &b_slice[gbi..] {
                out.removed.push(RemovedElement {
                    file: rem.file.clone(),
                    loc: rem.loc.clone(),
                    tag: rem.tag.clone(),
                    label: format!(
                        "Removed: {} at {}:{}",
                        rem.tag,
                        source_label(&rem.file),
                        rem.loc
                    ),
                });
            }
            for add in &a_slice[gai..] {
                out.changed.push((*add).clone());
            }
        };

        for (eb, ea) in exact_pairs {
            settle_gap(&prev[bi..eb], &curr[ai..ea]);
            bi = eb + 1;
            ai = ea + 1;
        }
        settle_gap(&prev[bi..], &curr[ai..]);
    }

    out
}

/// Maps a [`SnapshotComparison`] into preview highlight entries.
pub fn highlights_for(comparison: &SnapshotComparison) -> Vec<HighlightedPart> {
    let mut out = Vec::with_capacity(comparison.changed.len() + comparison.removed.len());
    for el in &comparison.changed {
        out.push(HighlightedPart {
            file: el.file.clone(),
            loc: el.loc.clone(),
            text: el.text.clone(),
            label: format!(
                "Changed: {} at {}:{}",
                el.tag,
                source_label(&el.file),
                el.loc
            ),
            removed: false,
        });
    }
    for rem in &comparison.removed {
        out.push(HighlightedPart {
            file: rem.file.clone(),
            loc: rem.loc.clone(),
            text: String::new(),
            label: rem.label.clone(),
            removed: true,
        });
    }
    out
}

/// Extracts CSS from `.css`/`.pcss`/`.scss` files or `<style>` blocks inside `.astro` files.
pub fn extract_css_from_source(file: &str, source: &str) -> String {
    static STYLE_RE: OnceLock<Regex> = OnceLock::new();
    let ext = std::path::Path::new(file)
        .extension()
        .and_then(|e| e.to_str());
    if ext.is_some_and(|e| {
        e.eq_ignore_ascii_case("css")
            || e.eq_ignore_ascii_case("pcss")
            || e.eq_ignore_ascii_case("scss")
    }) {
        return source.to_string();
    }
    if ext.is_some_and(|e| e.eq_ignore_ascii_case("astro")) {
        let style_re = STYLE_RE.get_or_init(|| {
            Regex::new(r"(?is)<style\b[^>]*>(.*?)</style>").unwrap_or_else(|_| unreachable!())
        });
        let body = strip_astro_frontmatter(source);
        return style_re
            .captures_iter(body)
            .filter_map(|c| c.get(1).map(|m| m.as_str()))
            .collect::<Vec<_>>()
            .join("\n");
    }
    String::new()
}

fn strip_astro_frontmatter(source: &str) -> &str {
    let trimmed = source.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---")
        && let Some(end) = rest.find("\n---")
    {
        return &rest[end + 4..];
    }
    source
}

fn strip_css_comments(css: &str) -> String {
    let bytes = css.as_bytes();
    let mut out = String::with_capacity(css.len());
    let mut i = 0;
    let mut quote: Option<u8> = None;
    while i < bytes.len() {
        let b = bytes[i];
        if let Some(q) = quote {
            out.push(char::from(b));
            if b == b'\\' && i + 1 < bytes.len() {
                i += 1;
                out.push(char::from(bytes[i]));
            } else if b == q {
                quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'\'' || b == b'"' {
            quote = Some(b);
            out.push(char::from(b));
            i += 1;
            continue;
        }
        if b == b'/' && i + 1 < bytes.len() && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            out.push(' ');
            continue;
        }
        if let Some(ch) = css[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn normalize_ws(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Parses CSS text into an ordered map of `selector -> Vec<normalized_body>`.
/// Handles nested rules and treats `@keyframes` bodies atomically.
pub fn extract_css_rule_map(css: &str) -> BTreeMap<String, Vec<String>> {
    let cleaned = strip_css_comments(css);
    let mut map: BTreeMap<String, Vec<String>> = BTreeMap::new();
    parse_css_block(&cleaned, "", &mut map);
    map
}

fn parse_css_block(block: &str, prefix: &str, out: &mut BTreeMap<String, Vec<String>>) {
    let bytes = block.as_bytes();
    let mut i = 0;
    let mut header_start = 0;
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
        if b == b'\'' || b == b'"' {
            quote = Some(b);
            i += 1;
            continue;
        }
        if b == b';' {
            header_start = i + 1;
            i += 1;
            continue;
        }
        if b == b'{' {
            let selector = normalize_ws(&block[header_start..i]);
            let body_start = i + 1;
            let Some(body_end) = find_matching_brace(block, i) else {
                break;
            };
            let inner = &block[body_start..body_end];
            let full_selector = if prefix.is_empty() {
                selector.clone()
            } else {
                format!("{prefix} > {selector}")
            };

            let lower_sel = selector.to_ascii_lowercase();
            let is_keyframes =
                lower_sel.starts_with("@keyframes") || lower_sel.starts_with("@-webkit-keyframes");

            if is_keyframes {
                out.entry(full_selector)
                    .or_default()
                    .push(normalize_ws(inner));
            } else if inner.contains('{') {
                let direct_decls = extract_direct_declarations(inner);
                if !direct_decls.is_empty() && !selector.starts_with('@') {
                    out.entry(full_selector.clone())
                        .or_default()
                        .push(direct_decls);
                }
                parse_css_block(inner, &full_selector, out);
            } else if !selector.is_empty() {
                let norm_body = normalize_ws(inner);
                if !norm_body.is_empty() {
                    out.entry(full_selector).or_default().push(norm_body);
                }
            }

            i = body_end + 1;
            header_start = i;
            continue;
        }
        i += 1;
    }
}

fn find_matching_brace(text: &str, open_idx: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut depth = 0usize;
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
        match b {
            b'\'' | b'"' => quote = Some(b),
            b'{' => depth += 1,
            b'}' => {
                depth = depth.saturating_sub(1);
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

fn extract_direct_declarations(inner: &str) -> String {
    let bytes = inner.as_bytes();
    let mut out = String::new();
    let mut depth = 0usize;
    let mut seg_start = 0;
    for (i, &b) in bytes.iter().enumerate() {
        match b {
            b'{' => depth += 1,
            b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    seg_start = i + 1;
                }
            }
            b';' if depth == 0 => {
                let part = normalize_ws(&inner[seg_start..=i]);
                if part.contains(':') && !part.starts_with('@') {
                    if !out.is_empty() {
                        out.push(' ');
                    }
                    out.push_str(&part);
                }
                seg_start = i + 1;
            }
            _ => {}
        }
    }
    out
}

/// Computes added, changed, and removed CSS rules between `before_source` and `after_source`.
pub fn compare_css_rules(
    file: &str,
    before_source: &str,
    after_source: &str,
) -> Vec<CssRuleChange> {
    let before_map = extract_css_rule_map(&extract_css_from_source(file, before_source));
    let after_map = extract_css_rule_map(&extract_css_from_source(file, after_source));
    let label_file = source_label(file);

    let mut selectors = BTreeSet::new();
    for k in before_map.keys() {
        selectors.insert(k.clone());
    }
    for k in after_map.keys() {
        selectors.insert(k.clone());
    }

    let mut changes = Vec::new();
    for selector in selectors {
        match (before_map.get(&selector), after_map.get(&selector)) {
            (None, Some(_)) => changes.push(CssRuleChange {
                file: label_file.clone(),
                label: format!("Added rule: {selector} in {label_file}"),
                selector,
                status: CssChangeStatus::Added,
            }),
            (Some(_), None) => changes.push(CssRuleChange {
                file: label_file.clone(),
                label: format!("Removed rule: {selector} in {label_file}"),
                selector,
                status: CssChangeStatus::Removed,
            }),
            (Some(prev), Some(next)) if prev != next => changes.push(CssRuleChange {
                file: label_file.clone(),
                label: format!("Changed rule: {selector} in {label_file}"),
                selector,
                status: CssChangeStatus::Changed,
            }),
            _ => {}
        }
    }
    changes
}

fn page_route_from_file(file: &str) -> Option<String> {
    let norm = clean_path(file);
    let rest = norm.strip_prefix("src/pages/")?;
    if rest.contains('[') {
        return None;
    }
    let stem = rest
        .strip_suffix(".astro")
        .or_else(|| rest.strip_suffix(".mdx"))
        .or_else(|| rest.strip_suffix(".md"))
        .or_else(|| rest.strip_suffix(".html"))?;
    if stem == "index" {
        Some("/".to_string())
    } else if let Some(prefix) = stem.strip_suffix("/index") {
        Some(format!("/{prefix}"))
    } else {
        Some(format!("/{stem}"))
    }
}

fn normalize_page_route(raw: &str) -> String {
    let path_only = if let Some(after_scheme) = raw.split("://").nth(1) {
        after_scheme
            .find('/')
            .map_or("/", |idx| &after_scheme[idx..])
    } else {
        raw
    };
    let no_query = path_only.split(['?', '#']).next().unwrap_or("/");
    let trimmed = no_query
        .strip_suffix("/index.html")
        .unwrap_or(no_query)
        .trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    }
}

/// Returns non-deleted changed pages other than `current_preview_url`, sorted by route.
pub fn other_changed_pages(
    changed_files: &[(String, bool)],
    current_preview_url: &str,
) -> Vec<OtherChangedPage> {
    let current_route = normalize_page_route(current_preview_url);
    let mut by_route: BTreeMap<String, String> = BTreeMap::new();
    for (file, is_removed) in changed_files {
        if *is_removed {
            continue;
        }
        if let Some(route) = page_route_from_file(file)
            && route != current_route
        {
            by_route.entry(route).or_insert_with(|| clean_path(file));
        }
    }
    by_route
        .into_iter()
        .map(|(page, file)| OtherChangedPage { file, page })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_dom_snapshots_by_ownership_and_lcs() {
        let before = vec![
            PageElement {
                file: "/site/src/pages/index.astro".to_string(),
                loc: "5:4".to_string(),
                tag: "h1".to_string(),
                text: "Old Title".to_string(),
                attributes: String::new(),
                class: "hero".to_string(),
                style: String::new(),
            },
            PageElement {
                file: "/site/src/pages/other.astro".to_string(),
                loc: "2:2".to_string(),
                tag: "p".to_string(),
                text: "Manual user edit".to_string(),
                attributes: String::new(),
                class: String::new(),
                style: String::new(),
            },
        ];
        let after = vec![PageElement {
            file: "/site/src/pages/index.astro".to_string(),
            loc: "5:4".to_string(),
            tag: "h1".to_string(),
            text: "New Title".to_string(),
            attributes: String::new(),
            class: "hero".to_string(),
            style: String::new(),
        }];

        let cmp = compare_snapshots(&before, &after, &["src/pages/index.astro".to_string()]);
        assert_eq!(cmp.changed.len(), 1);
        assert_eq!(cmp.changed[0].text, "New Title");
        assert_eq!(cmp.excluded, 1);

        let hl = highlights_for(&cmp);
        assert_eq!(hl.len(), 1);
        assert!(
            hl[0]
                .label
                .contains("Changed: h1 at src/pages/index.astro:5:4")
        );
    }

    #[test]
    fn diffs_css_rules_and_keeps_keyframes_atomic() {
        let before =
            ".hero { color: red; }\n@keyframes fade { from { opacity: 0; } to { opacity: 1; } }";
        let after = ".hero { color: blue; }\n.cta { padding: 8px; }\n@keyframes fade { from { opacity: 0; } to { opacity: 1; } }";
        let diffs = compare_css_rules("src/styles/site.css", before, after);
        assert_eq!(diffs.len(), 2);
        assert!(
            diffs
                .iter()
                .any(|d| d.selector == ".hero" && d.status == CssChangeStatus::Changed)
        );
        assert!(
            diffs
                .iter()
                .any(|d| d.selector == ".cta" && d.status == CssChangeStatus::Added)
        );
    }

    #[test]
    fn lists_other_changed_pages_excluding_current_and_dynamic() {
        let files = vec![
            ("src/pages/index.astro".to_string(), false),
            ("src/pages/about.astro".to_string(), false),
            ("src/pages/blog/[slug].astro".to_string(), false),
            ("src/pages/gone.astro".to_string(), true),
        ];
        let others = other_changed_pages(&files, "http://127.0.0.1:4321/");
        assert_eq!(
            others,
            vec![OtherChangedPage {
                file: "src/pages/about.astro".to_string(),
                page: "/about".to_string(),
            }]
        );
    }
}
