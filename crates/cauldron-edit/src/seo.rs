//! Page & content SEO metadata reading, validation, and atomic updates.

use std::path::Path;

use cauldron_core::{hash_of, is_inside, list_pages, read_file, write_file_atomic};
use serde::{Deserialize, Serialize};

use crate::error::EditError;
use crate::html::{Tag, frontmatter_end, parse_tag};

/// Recommended maximum SEO title length in characters.
pub const SEO_TITLE_MAX: usize = 60;
/// Recommended maximum SEO meta description length in characters.
pub const SEO_DESCRIPTION_MAX: usize = 160;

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

/// Reads SEO summary entries for all non-dynamic Astro pages under `src/pages/`.
pub fn list_seo_pages(root: &Path) -> Vec<SeoEntrySummary> {
    let mut out = Vec::new();
    for page in list_pages(root) {
        if page.page.contains('[') {
            continue;
        }
        let full = root.join(&page.file);
        let Ok(snap) = read_file(&full) else {
            continue;
        };
        let storage = detect_astro_seo_storage(&snap.text);
        let values = extract_astro_seo_values(&snap.text, storage);
        let issues = evaluate_seo_issues(&values);
        let label = if page.page == "/" {
            "Home".to_string()
        } else {
            page.page.clone()
        };
        out.push(SeoEntrySummary {
            id: format!("page:{}", page.page),
            kind: "page".to_string(),
            label,
            route: Some(page.page),
            file: page.file,
            values,
            issues,
            hash: snap.hash,
            storage,
        });
    }
    out
}

fn detect_astro_seo_storage(text: &str) -> SeoStorage {
    let lower = text.to_ascii_lowercase();
    if lower.contains("<head") || lower.contains("<!doctype html") {
        SeoStorage::PageHead
    } else {
        SeoStorage::LayoutProps
    }
}

fn extract_astro_seo_values(text: &str, storage: SeoStorage) -> SeoValues {
    match storage {
        SeoStorage::PageHead => extract_page_head_seo(text),
        SeoStorage::LayoutProps => extract_layout_prop_seo(text),
        SeoStorage::Frontmatter => extract_frontmatter_seo(text),
    }
}

fn extract_tag_inner<'a>(text: &'a str, tag: &str) -> Option<&'a str> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = text.find(&open)? + open.len();
    let end = text[start..].find(&close)? + start;
    Some(text[start..end].trim())
}

fn extract_meta_content(text: &str, attr_key: &str, attr_val: &str) -> Option<String> {
    let lower = text.to_ascii_lowercase();
    let needle = format!("{attr_key}=\"{attr_val}\"");
    let mut cursor = 0;
    while let Some(rel) = lower[cursor..].find("<meta") {
        let start = cursor + rel;
        let Some(gt_rel) = text[start..].find('>') else {
            break;
        };
        let tag = &text[start..=start + gt_rel];
        let tag_lower = &lower[start..=start + gt_rel];
        if tag_lower.contains(&needle)
            && let Some(content) = extract_quoted_attr(tag, "content")
        {
            return Some(content);
        }
        cursor = start + gt_rel + 1;
    }
    None
}

fn extract_quoted_attr(tag: &str, name: &str) -> Option<String> {
    for quote in ['"', '\''] {
        let needle = format!("{name}={quote}");
        if let Some(pos) = tag.find(&needle) {
            let val_start = pos + needle.len();
            if let Some(end_rel) = tag[val_start..].find(quote) {
                return Some(tag[val_start..val_start + end_rel].to_string());
            }
        }
    }
    None
}

fn extract_page_head_seo(text: &str) -> SeoValues {
    let title = extract_tag_inner(text, "title")
        .filter(|s| !s.contains('{'))
        .unwrap_or("")
        .to_string();
    let description = extract_meta_content(text, "name", "description").unwrap_or_default();
    let image = extract_meta_content(text, "property", "og:image").unwrap_or_default();
    let image_alt = extract_meta_content(text, "property", "og:image:alt").unwrap_or_default();
    let noindex = extract_meta_content(text, "name", "robots")
        .is_some_and(|v| v.to_ascii_lowercase().contains("noindex"));
    SeoValues {
        title,
        description,
        image,
        image_alt,
        noindex,
    }
}

fn find_layout_wrapper_tag(text: &str) -> Option<Tag> {
    let mut cursor = frontmatter_end(text);
    let mut fallback: Option<Tag> = None;
    while cursor < text.len() {
        let rel_lt = text[cursor..].find('<')?;
        let lt = cursor + rel_lt;
        if text[lt..].starts_with("<!--") {
            let end_rel = text[lt + 4..].find("-->")?;
            cursor = lt + 4 + end_rel + 3;
            continue;
        }
        if text.as_bytes().get(lt + 1) == Some(&b'/') {
            cursor = text[lt..].find('>').map_or(text.len(), |i| lt + i + 1);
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

fn extract_layout_prop_seo(text: &str) -> SeoValues {
    let Some(tag) = find_layout_wrapper_tag(text) else {
        return SeoValues::default();
    };
    let get_attr = |name: &str| {
        tag.attributes
            .iter()
            .find(|a| a.name == name && !a.is_expression)
            .and_then(|a| a.value.clone())
            .unwrap_or_default()
    };
    let noindex = tag.attributes.iter().any(|a| {
        if a.name != "noindex" {
            return false;
        }
        if a.is_expression {
            text.get(a.value_start..a.value_end)
                .map(str::trim)
                .is_some_and(|v| v.eq_ignore_ascii_case("true"))
        } else {
            match a.value.as_deref().map(str::trim) {
                None => true,
                Some(v) => v.eq_ignore_ascii_case("true"),
            }
        }
    });
    SeoValues {
        title: get_attr("title"),
        description: get_attr("description"),
        image: get_attr("image"),
        image_alt: get_attr("imageAlt"),
        noindex,
    }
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
        let val = v.trim().trim_matches(['"', '\'']).to_string();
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

/// Saves sanitized SEO values into an Astro page according to its detected
/// storage mode (`page-head` or `layout-props`) with strict `base_hash` checking.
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
    let full = root.join(rel_file);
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
            file: rel_file.to_string(),
            disk_text: snap.text,
        });
    }

    let storage = detect_astro_seo_storage(&snap.text);
    let next = match storage {
        SeoStorage::PageHead => {
            let lower = snap.text.to_ascii_lowercase();
            if !lower.contains("<title") && !lower.contains("</head>") {
                return Err(EditError::Rejected(
                    "Could not find a <head> section or <title> tag to store SEO metadata."
                        .to_string(),
                ));
            }
            apply_head_seo_values(&snap.text, values)
        }
        SeoStorage::LayoutProps => apply_layout_prop_seo_values(&snap.text, values)?,
        SeoStorage::Frontmatter => {
            return Err(EditError::Rejected(
                "Frontmatter SEO writes are handled through the Content editor.".to_string(),
            ));
        }
    };

    write_file_atomic(&full, &next)?;
    Ok(hash_of(&next))
}

fn apply_head_seo_values(source: &str, values: &SeoValues) -> String {
    let title = sanitize_single_line(&values.title);
    let desc = sanitize_single_line(&values.description);
    let image = sanitize_single_line(&values.image);
    let image_alt = sanitize_single_line(&values.image_alt);

    let mut next = upsert_head_title(source, &title);
    next = upsert_head_meta(&next, "name", "description", &desc);
    next = upsert_head_meta(&next, "property", "og:image", &image);
    next = upsert_head_meta(&next, "property", "og:image:alt", &image_alt);
    upsert_head_meta(
        &next,
        "name",
        "robots",
        if values.noindex { "noindex" } else { "" },
    )
}

fn apply_layout_prop_seo_values(source: &str, values: &SeoValues) -> Result<String, EditError> {
    if find_layout_wrapper_tag(source).is_none() {
        return Err(EditError::Rejected(
            "Could not find a layout wrapper tag to store SEO metadata.".to_string(),
        ));
    }

    let title = sanitize_single_line(&values.title);
    let desc = sanitize_single_line(&values.description);
    let image = sanitize_single_line(&values.image);
    let image_alt = sanitize_single_line(&values.image_alt);

    let updates: Vec<(&str, Option<String>)> = vec![
        ("title", (!title.is_empty()).then_some(title)),
        ("description", (!desc.is_empty()).then_some(desc)),
        ("image", (!image.is_empty()).then_some(image)),
        ("imageAlt", (!image_alt.is_empty()).then_some(image_alt)),
        ("noindex", values.noindex.then(|| "true".to_string())),
    ];

    let mut next = source.to_string();
    for (name, val_opt) in updates {
        let Some(current_tag) = find_layout_wrapper_tag(&next) else {
            return Err(EditError::Rejected(
                "Could not find a layout wrapper tag to store SEO metadata.".to_string(),
            ));
        };
        let is_bool_expr = name == "noindex";
        if let Some(attr) = current_tag.attributes.iter().find(|a| a.name == name) {
            // Preserve dynamic Astro expression props (e.g. `title={pageTitle}` or
            // `noindex={isDraft}`) so saving unrelated fields never deletes or rewrites them.
            if !is_bool_expr && attr.is_expression {
                continue;
            }
            if is_bool_expr && attr.is_expression {
                let expr_val = next.get(attr.value_start..attr.value_end).map(str::trim);
                if expr_val != Some("true") && expr_val != Some("false") {
                    continue;
                }
                if expr_val == Some("false") && val_opt.is_none() {
                    continue;
                }
            }
            if let Some(val) = val_opt {
                let replacement = if is_bool_expr {
                    format!("{name}={{{val}}}")
                } else {
                    format!("{name}=\"{}\"", val.replace('"', "&quot;"))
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
                format!(" {name}={{{val}}}")
            } else {
                format!(" {name}=\"{}\"", val.replace('"', "&quot;"))
            };
            let mut pad_start = insert_at;
            while pad_start > current_tag.start
                && matches!(next.as_bytes()[pad_start - 1], b' ' | b'\t' | b'\n' | b'\r')
            {
                pad_start -= 1;
            }
            let suffix = &next[pad_start..insert_at];
            if current_tag.self_closing {
                next.replace_range(
                    pad_start..current_tag.tag_end,
                    &format!("{insertion}{suffix}/>"),
                );
            } else {
                next.replace_range(
                    pad_start..current_tag.tag_end,
                    &format!("{insertion}{suffix}>"),
                );
            }
        }
    }
    Ok(next)
}

/// Saves sanitized SEO values into a standalone `<head>` Astro page with strict
/// `base_hash` concurrency protection.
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
    let full = root.join(rel_file);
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
            file: rel_file.to_string(),
            disk_text: snap.text,
        });
    }

    let next = apply_head_seo_values(&snap.text, values);
    write_file_atomic(&full, &next)?;
    Ok(hash_of(&next))
}

fn upsert_head_title(html: &str, title: &str) -> String {
    if let Some(open) = html.find("<title>")
        && let Some(close_rel) = html[open + 7..].find("</title>")
    {
        let close = open + 7 + close_rel;
        let mut out = String::with_capacity(html.len() + title.len());
        out.push_str(&html[..open + 7]);
        out.push_str(title);
        out.push_str(&html[close..]);
        return out;
    }
    if let Some(head_close) = html.to_ascii_lowercase().find("</head>") {
        let mut out = String::with_capacity(html.len() + title.len() + 24);
        out.push_str(&html[..head_close]);
        out.push_str("  <title>");
        out.push_str(title);
        out.push_str("</title>\n");
        out.push_str(&html[head_close..]);
        return out;
    }
    html.to_string()
}

fn upsert_head_meta(html: &str, attr_key: &str, attr_val: &str, content: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let needle = format!("{attr_key}=\"{attr_val}\"");
    let mut cursor = 0;
    while let Some(rel) = lower[cursor..].find("<meta") {
        let start = cursor + rel;
        let Some(gt_rel) = html[start..].find('>') else {
            break;
        };
        let end = start + gt_rel + 1;
        if lower[start..end].contains(&needle) {
            if content.is_empty() {
                let mut cut_start = start;
                while cut_start > 0 && matches!(html.as_bytes()[cut_start - 1], b' ' | b'\t') {
                    cut_start -= 1;
                }
                let mut cut_end = end;
                if html[cut_end..].starts_with('\n') {
                    cut_end += 1;
                }
                let mut out = String::with_capacity(html.len());
                out.push_str(&html[..cut_start]);
                out.push_str(&html[cut_end..]);
                return out;
            }
            let escaped = content.replace('"', "&quot;");
            let replacement = format!("<meta {attr_key}=\"{attr_val}\" content=\"{escaped}\" />");
            let mut out = String::with_capacity(html.len() + replacement.len());
            out.push_str(&html[..start]);
            out.push_str(&replacement);
            out.push_str(&html[end..]);
            return out;
        }
        cursor = end;
    }

    if content.is_empty() {
        return html.to_string();
    }
    if let Some(head_close) = lower.find("</head>") {
        let escaped = content.replace('"', "&quot;");
        let line = format!("  <meta {attr_key}=\"{attr_val}\" content=\"{escaped}\" />\n");
        let mut out = String::with_capacity(html.len() + line.len());
        out.push_str(&html[..head_close]);
        out.push_str(&line);
        out.push_str(&html[head_close..]);
        return out;
    }
    html.to_string()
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
}
