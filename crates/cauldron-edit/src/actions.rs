//! Unified site-editing action boundary shared by the Inspector UI, local MCP
//! server, and built-in agent loop.
//!
//! Every write goes through checked path allowlists, `baseHash` concurrency
//! verification, and atomic filesystem primitives.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use cauldron_core::{
    CoreError, PageEntry, create_file_atomic, hash_of, is_inside, is_symlink, list_pages,
    read_file, resolve_page_file, write_file_atomic,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::css::edit_css_rule_in_text;
use crate::error::EditError;
use crate::html::{EditOperation, EditResult, Location, apply_edit};
use crate::sections::{
    delete_section_in_text, duplicate_section_in_text, find_section_blocks, insert_section_in_text,
    reorder_sections_in_text, set_section_anchor_in_text,
};

/// Maximum file size allowed by `readSource` / `writeSource` (512 KiB).
pub const MAX_SOURCE_BYTES: usize = 512 * 1024;

const MARKUP_EXTS: &[&str] = &["astro", "html", "md", "mdx"];
const STYLE_EXTS: &[&str] = &["css", "astro"];

/// Unified set of checked site actions exposed to both the editor UI and agents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum ActionRequest {
    /// List all `.astro` routes under `src/pages/`.
    ListPages,
    /// Read top-level section outline for a page route.
    ReadPageSections {
        /// Page route (e.g. `/` or `/about`).
        page: String,
    },
    /// Edit inner text of a leaf element.
    EditElementText {
        /// Element location.
        target: Location,
        /// Replacement text.
        value: String,
        /// Required SHA-256 of the file before editing.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Set or delete an HTML attribute on an element.
    EditElementAttribute {
        /// Element location.
        target: Location,
        /// Attribute name.
        name: String,
        /// New value, or `None` to remove.
        value: Option<String>,
        /// Required SHA-256 of the file before editing.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Update inline `style` properties on an element.
    EditElementStyle {
        /// Element location.
        target: Location,
        /// CSS property -> value map (empty value deletes property).
        properties: BTreeMap<String, String>,
        /// Required SHA-256 of the file before editing.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Edit or append a CSS rule in a `.css` or `.astro` file.
    EditCssRule {
        /// Site-relative path to `.css` or `.astro`.
        file: String,
        /// CSS selector.
        selector: String,
        /// CSS property name.
        property: String,
        /// CSS property value (empty deletes).
        value: String,
        /// Required SHA-256 of the file before editing.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Exclusively create a new Astro page under `src/pages/`.
    CreatePage {
        /// Route slug (e.g. `/pricing` or `blog/launch`).
        page: String,
        /// Page title.
        title: String,
    },
    /// Read a gated source file (`.astro` under pages/layouts/components or `.css` under styles).
    ReadSource {
        /// Site-relative POSIX path.
        file: String,
    },
    /// Write or exclusively create (`base_hash: None`) a gated source file.
    WriteSource {
        /// Site-relative POSIX path.
        file: String,
        /// Complete file content.
        content: String,
        /// Existing disk hash, or `None` to require exclusive creation.
        #[serde(rename = "baseHash")]
        base_hash: Option<String>,
    },
    /// Reorder two sections on a page.
    ReorderPageSections {
        /// Page route.
        page: String,
        /// Source section index.
        #[serde(rename = "fromIndex")]
        from_index: usize,
        /// Destination section index.
        #[serde(rename = "toIndex")]
        to_index: usize,
        /// Required SHA-256 of the page file.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Delete a section from a page.
    DeletePageSection {
        /// Page route.
        page: String,
        /// Section index.
        #[serde(rename = "sectionIndex")]
        section_index: usize,
        /// Required SHA-256 of the page file.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Set or clear the HTML `id` anchor on a section.
    SetPageSectionAnchor {
        /// Page route.
        page: String,
        /// Section index.
        #[serde(rename = "sectionIndex")]
        section_index: usize,
        /// Anchor ID (`None` removes `id`).
        #[serde(rename = "anchorId")]
        anchor_id: Option<String>,
        /// Required SHA-256 of the page file.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Duplicate a section immediately after itself.
    DuplicatePageSection {
        /// Page route.
        page: String,
        /// Section index.
        #[serde(rename = "sectionIndex")]
        section_index: usize,
        /// Required SHA-256 of the page file.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Insert raw Astro section markup after `after_index`.
    InsertPageSection {
        /// Page route.
        page: String,
        /// Optional section index after which to insert.
        #[serde(rename = "afterIndex")]
        after_index: Option<usize>,
        /// Raw section markup to insert.
        #[serde(rename = "sectionCode")]
        section_code: String,
        /// Required SHA-256 of the page file.
        #[serde(rename = "baseHash")]
        base_hash: String,
    },
    /// Read the heading outline (`h1`–`h6`) and file hash for a page.
    ReadPageOutline {
        /// Page route (e.g. `"/"` or `"/about"`).
        page: String,
    },
}

/// Conflict payload returned when `baseHash` does not match disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionClash {
    /// Relative path to the clashing file.
    pub file: String,
    /// Current disk text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disk_text: Option<String>,
}

/// Recorded file mutation returned alongside a successful mutating action so
/// the caller can push it into [`cauldron_core::History`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionWriteRecord {
    /// Absolute file path written.
    pub file: String,
    /// Text prior to write.
    pub before: String,
    /// Text written.
    pub after: String,
    /// Hash before write.
    pub before_hash: String,
    /// Hash after write.
    pub after_hash: String,
    /// Whether this write created a brand new file.
    pub created: bool,
}

/// Outcome returned by [`run_action`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionResult {
    /// Whether the action succeeded.
    pub ok: bool,
    /// Structured payload when `ok == true`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
    /// Visible error message when `ok == false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// Optional conflict details for stale-hash refusals.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clash: Option<ActionClash>,
    /// Optional file write summary for History/Undo recording.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub write: Option<ActionWriteRecord>,
}

impl ActionResult {
    fn success(data: Value, write: Option<ActionWriteRecord>) -> Self {
        Self {
            ok: true,
            data: Some(data),
            problem: None,
            clash: None,
            write,
        }
    }

    fn problem(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            data: None,
            problem: Some(msg.into()),
            clash: None,
            write: None,
        }
    }

    fn from_edit_error(err: EditError) -> Self {
        match err {
            EditError::Conflict { file, disk_text } => Self {
                ok: false,
                data: None,
                problem: Some(format!(
                    "`{file}` changed on disk since it was read. Reload and try again."
                )),
                clash: Some(ActionClash {
                    file,
                    disk_text: Some(disk_text),
                }),
                write: None,
            },
            other => Self::problem(other.to_string()),
        }
    }
}

/// Returns `true` if `request` does not mutate any files (and therefore should
/// never claim run ownership or write History entries).
pub const fn is_read_only_action(request: &ActionRequest) -> bool {
    matches!(
        request,
        ActionRequest::ListPages
            | ActionRequest::ReadPageSections { .. }
            | ActionRequest::ReadPageOutline { .. }
            | ActionRequest::ReadSource { .. }
    )
}

/// Validates and resolves a gated source path (`src/(pages|layouts|components)/**/*.astro`
/// or `src/styles/**/*.css`), refusing absolute paths, dot segments, symlinks,
/// and root escapes.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `rel` violates the source allowlist.
pub fn source_at(root: &Path, rel: &str) -> Result<PathBuf, EditError> {
    if rel.is_empty() || rel.starts_with('/') || rel.contains('\\') {
        return Err(EditError::Rejected(
            "Source path must be a relative forward-slash path inside src/.".to_string(),
        ));
    }
    let segments: Vec<&str> = rel.split('/').collect();
    if segments
        .iter()
        .any(|seg| seg.is_empty() || *seg == "." || *seg == ".." || seg.starts_with('.'))
    {
        return Err(EditError::Rejected(
            "Source path contains invalid or hidden segments.".to_string(),
        ));
    }
    let allowed = match segments.as_slice() {
        ["src", "pages" | "layouts" | "components", .., file] => Path::new(file)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("astro")),
        ["src", "styles", .., file] => Path::new(file)
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("css")),
        _ => false,
    };
    if !allowed {
        return Err(EditError::Rejected(
            "Only .astro files under src/pages, src/layouts, src/components and .css files under src/styles are allowed."
                .to_string(),
        ));
    }
    let full = root.join(rel);
    if !is_inside(root, &full) || is_symlink(&full) {
        return Err(EditError::Rejected(
            "Source path escapes the site root or is a symlink.".to_string(),
        ));
    }
    Ok(full)
}

/// Validates a new page route slug (`/about`, `blog/post-1`).
///
/// # Errors
/// Returns [`EditError::Rejected`] if any segment is invalid.
pub fn validate_page_slug(page: &str) -> Result<String, EditError> {
    let trimmed = page.trim().trim_matches('/');
    if trimmed.is_empty() {
        return Err(EditError::Rejected(
            "Page route cannot be empty.".to_string(),
        ));
    }
    for seg in trimmed.split('/') {
        let mut bytes = seg.bytes();
        let Some(first) = bytes.next() else {
            return Err(EditError::Rejected(
                "Page route contains an empty segment.".to_string(),
            ));
        };
        let ok = (first.is_ascii_lowercase() || first.is_ascii_digit())
            && bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if !ok {
            return Err(EditError::Rejected(format!(
                "Invalid page route segment `{seg}`. Use lowercase letters, numbers, and hyphens."
            )));
        }
    }
    Ok(trimmed.to_string())
}

/// Executes a checked [`ActionRequest`] against `root`.
pub fn run_action(root: &Path, request: &ActionRequest) -> ActionResult {
    match run_action_inner(root, request) {
        Ok(res) => res,
        Err(err) => ActionResult::from_edit_error(err),
    }
}

fn run_action_inner(root: &Path, request: &ActionRequest) -> Result<ActionResult, EditError> {
    match request {
        ActionRequest::ListPages => {
            let pages: Vec<PageEntry> = list_pages(root);
            Ok(ActionResult::success(json!({ "pages": pages }), None))
        }
        ActionRequest::ReadPageSections { page } => run_read_page_sections(root, page),
        ActionRequest::EditElementText {
            target,
            value,
            base_hash,
        } => run_element_edit(
            root,
            target,
            base_hash,
            &EditOperation::Text {
                value: value.clone(),
            },
        ),
        ActionRequest::EditElementAttribute {
            target,
            name,
            value,
            base_hash,
        } => run_element_edit(
            root,
            target,
            base_hash,
            &EditOperation::Attribute {
                name: name.clone(),
                value: value.clone(),
            },
        ),
        ActionRequest::EditElementStyle {
            target,
            properties,
            base_hash,
        } => run_element_edit(
            root,
            target,
            base_hash,
            &EditOperation::Style {
                properties: properties.clone(),
            },
        ),
        ActionRequest::EditCssRule {
            file,
            selector,
            property,
            value,
            base_hash,
        } => run_edit_css_rule(root, file, selector, property, value, base_hash),
        ActionRequest::CreatePage { page, title } => run_create_page(root, page, title),
        ActionRequest::ReadSource { file } => run_read_source(root, file),
        ActionRequest::WriteSource {
            file,
            content,
            base_hash,
        } => run_write_source(root, file, content, base_hash.as_deref()),
        ActionRequest::ReorderPageSections {
            page,
            from_index,
            to_index,
            base_hash,
        } => run_section_mutation(root, page, base_hash, |src, _| {
            reorder_sections_in_text(src, *from_index, *to_index)
        }),
        ActionRequest::DeletePageSection {
            page,
            section_index,
            base_hash,
        } => run_section_mutation(root, page, base_hash, |src, _| {
            delete_section_in_text(src, *section_index)
        }),
        ActionRequest::SetPageSectionAnchor {
            page,
            section_index,
            anchor_id,
            base_hash,
        } => run_section_mutation(root, page, base_hash, |src, rel| {
            set_section_anchor_in_text(src, rel, *section_index, anchor_id.as_deref())
        }),
        ActionRequest::DuplicatePageSection {
            page,
            section_index,
            base_hash,
        } => run_section_mutation(root, page, base_hash, |src, _| {
            duplicate_section_in_text(src, *section_index)
        }),
        ActionRequest::InsertPageSection {
            page,
            after_index,
            section_code,
            base_hash,
        } => run_section_mutation(root, page, base_hash, |src, _| {
            insert_section_in_text(src, *after_index, section_code)
        }),
        ActionRequest::ReadPageOutline { page } => run_read_page_outline(root, page),
    }
}

fn run_read_page_outline(root: &Path, page: &str) -> Result<ActionResult, EditError> {
    let file = resolve_page_file(root, page)?;
    let snap = read_file(&file)?;
    let rel = rel_posix(root, &file);
    let mut headings = Vec::new();
    let bytes = snap.text.as_bytes();
    let mut i = crate::html::frontmatter_end(&snap.text);
    while i < bytes.len() {
        if bytes[i] == b'<'
            && let Some(tag) = crate::html::parse_tag(&snap.text, i)
        {
            let lower = tag.name.to_ascii_lowercase();
            if lower.len() == 2
                && lower.starts_with('h')
                && let Some(level) = lower.as_bytes()[1].checked_sub(b'0')
                && (1..=6).contains(&level)
            {
                let (line, column) = crate::html::offset_to_line_col(&snap.text, tag.start);
                let text = crate::html::find_closing_tag(&snap.text, &tag)
                    .map(|(close_start, _)| {
                        snap.text[tag.tag_end..close_start]
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                    })
                    .unwrap_or_default();
                headings.push(json!({
                    "level": level,
                    "text": text,
                    "line": line,
                    "column": column,
                }));
            }
            i = tag.tag_end;
            continue;
        }
        i += 1;
    }
    Ok(ActionResult::success(
        json!({ "page": page, "file": rel, "headings": headings, "hash": snap.hash }),
        None,
    ))
}

fn run_read_page_sections(root: &Path, page: &str) -> Result<ActionResult, EditError> {
    let file = resolve_page_file(root, page)?;
    let snap = read_file(&file)?;
    let sections: Vec<_> = find_section_blocks(&snap.text)
        .into_iter()
        .map(|s| s.info)
        .collect();
    let rel = rel_posix(root, &file);
    Ok(ActionResult::success(
        json!({ "file": rel, "hash": snap.hash, "sections": sections }),
        None,
    ))
}

fn rel_posix(root: &Path, full: &Path) -> String {
    full.strip_prefix(root).map_or_else(
        |_| full.to_string_lossy().into_owned(),
        |r| r.to_string_lossy().replace('\\', "/"),
    )
}

fn has_allowed_ext(path: &Path, allowed: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| allowed.iter().any(|ext| e.eq_ignore_ascii_case(ext)))
}

fn run_element_edit(
    root: &Path,
    target: &Location,
    base_hash: &str,
    operation: &EditOperation,
) -> Result<ActionResult, EditError> {
    let full = if Path::new(&target.file).is_absolute() {
        PathBuf::from(&target.file)
    } else {
        root.join(&target.file)
    };
    if !is_inside(root, &full) || !has_allowed_ext(&full, MARKUP_EXTS) {
        return Err(EditError::Rejected(
            "Element edits only apply to .astro, .html, .md, and .mdx files inside the site."
                .to_string(),
        ));
    }
    let snap = read_file(&full)?;
    let rel = rel_posix(root, &full);
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: rel,
            disk_text: snap.text,
        });
    }
    match apply_edit(&snap.text, target, operation) {
        EditResult::Ok {
            text,
            hash,
            snapshot,
        } => {
            write_file_atomic(&full, &text)?;
            let write = ActionWriteRecord {
                file: full.to_string_lossy().into_owned(),
                before: snap.text,
                after: text,
                before_hash: snap.hash,
                after_hash: hash.clone(),
                created: false,
            };
            Ok(ActionResult::success(
                json!({ "file": rel, "hash": hash, "snapshot": snapshot }),
                Some(write),
            ))
        }
        EditResult::Err { reason } => Err(EditError::Rejected(reason)),
    }
}

fn run_edit_css_rule(
    root: &Path,
    file: &str,
    selector: &str,
    property: &str,
    value: &str,
    base_hash: &str,
) -> Result<ActionResult, EditError> {
    let full = root.join(file);
    if !is_inside(root, &full) || !has_allowed_ext(&full, STYLE_EXTS) {
        return Err(EditError::Rejected(
            "CSS rule edits only apply to .css and .astro files inside the site.".to_string(),
        ));
    }
    let snap = read_file(&full)?;
    let rel = rel_posix(root, &full);
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: rel,
            disk_text: snap.text,
        });
    }
    let is_astro = full
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("astro"));
    let next = edit_css_rule_in_text(&snap.text, is_astro, selector, property, value)?;
    write_file_atomic(&full, &next)?;
    let after_hash = hash_of(&next);
    let write = ActionWriteRecord {
        file: full.to_string_lossy().into_owned(),
        before: snap.text,
        after: next,
        before_hash: snap.hash,
        after_hash: after_hash.clone(),
        created: false,
    };
    Ok(ActionResult::success(
        json!({ "file": rel, "hash": after_hash }),
        Some(write),
    ))
}

fn relative_posix(from_dir: &Path, target: &Path) -> String {
    let from_parts: Vec<_> = from_dir.components().collect();
    let to_parts: Vec<_> = target.components().collect();
    let mut common = 0;
    while common < from_parts.len()
        && common < to_parts.len()
        && from_parts[common] == to_parts[common]
    {
        common += 1;
    }
    let mut rel = Vec::new();
    for _ in common..from_parts.len() {
        rel.push("..".to_string());
    }
    for part in &to_parts[common..] {
        rel.push(part.as_os_str().to_string_lossy().to_string());
    }
    let joined = rel.join("/");
    if joined.starts_with('.') {
        joined
    } else {
        format!("./{joined}")
    }
}

fn normalize_created_route(slug: &str) -> String {
    if slug == "index" {
        "/".to_string()
    } else if let Some(prefix) = slug.strip_suffix("/index") {
        format!("/{prefix}")
    } else {
        format!("/{slug}")
    }
}

fn run_create_page(root: &Path, page: &str, title: &str) -> Result<ActionResult, EditError> {
    let slug = validate_page_slug(page)?;
    let route = normalize_created_route(&slug);
    let rel = format!("src/pages/{slug}.astro");
    let full = source_at(root, &rel)?;
    if full.exists() || list_pages(root).iter().any(|p| p.page == route) {
        return Err(EditError::Rejected(format!(
            "A page at `{route}` already exists."
        )));
    }
    let page_parent = full.parent().unwrap_or(root);
    fs::create_dir_all(page_parent).map_err(|source| CoreError::Io {
        path: page_parent.to_path_buf(),
        source,
    })?;
    let full = source_at(root, &rel)?;
    let clean_title = if title.trim().is_empty() {
        "New page"
    } else {
        title.trim()
    };
    let safe_title = serde_json::to_string(clean_title).unwrap_or_else(|_| "\"Page\"".to_string());
    let base_layout = root.join("src/layouts/Base.astro");
    let content = if base_layout.is_file() {
        let rel_layout = relative_posix(page_parent, &base_layout);
        format!(
            "---\nimport Base from '{rel_layout}';\nconst pageTitle = {safe_title};\n---\n\n<Base title={{pageTitle}} description={{pageTitle}}>\n  <main>\n    <section>\n      <h1>{{pageTitle}}</h1>\n    </section>\n  </main>\n</Base>\n"
        )
    } else {
        let tokens = root.join("cauldron/tokens.css");
        let tokens_import = if tokens.is_file() {
            format!("import '{}';\n", relative_posix(page_parent, &tokens))
        } else {
            String::new()
        };
        format!(
            "---\n{tokens_import}const pageTitle = {safe_title};\n---\n<!doctype html>\n<html lang=\"en\">\n  <head>\n    <meta charset=\"utf-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n    <title>{{pageTitle}}</title>\n    <meta name=\"description\" content={{pageTitle}} />\n  </head>\n  <body>\n    <main>\n      <section>\n        <h1>{{pageTitle}}</h1>\n      </section>\n    </main>\n  </body>\n</html>\n"
        )
    };
    create_file_atomic(&full, &content)?;
    let after_hash = hash_of(&content);
    let write = ActionWriteRecord {
        file: full.to_string_lossy().into_owned(),
        before: String::new(),
        after: content,
        before_hash: hash_of(""),
        after_hash: after_hash.clone(),
        created: true,
    };
    Ok(ActionResult::success(
        json!({ "page": route, "file": rel, "hash": after_hash }),
        Some(write),
    ))
}

fn run_read_source(root: &Path, file: &str) -> Result<ActionResult, EditError> {
    let full = source_at(root, file)?;
    if !full.exists() {
        return Ok(ActionResult::success(
            json!({ "file": file, "exists": false, "content": Value::Null, "hash": Value::Null }),
            None,
        ));
    }
    let meta = fs::metadata(&full).map_err(|source| CoreError::Io {
        path: full.clone(),
        source,
    })?;
    if !meta.is_file() {
        return Err(EditError::Rejected(
            "Target is not a regular file.".to_string(),
        ));
    }
    if usize::try_from(meta.len()).unwrap_or(usize::MAX) > MAX_SOURCE_BYTES {
        return Err(EditError::Rejected(
            "Source file exceeds the 512 KiB size limit.".to_string(),
        ));
    }
    let snap = read_file(&full)?;
    Ok(ActionResult::success(
        json!({ "file": file, "exists": true, "content": snap.text, "hash": snap.hash }),
        None,
    ))
}

fn run_write_source(
    root: &Path,
    file: &str,
    content: &str,
    base_hash: Option<&str>,
) -> Result<ActionResult, EditError> {
    if content.len() > MAX_SOURCE_BYTES {
        return Err(EditError::Rejected(
            "Source content exceeds the 512 KiB size limit.".to_string(),
        ));
    }
    let full = source_at(root, file)?;

    if let Some(expected_hash) = base_hash {
        let snap = read_file(&full)?;
        if snap.hash != expected_hash {
            return Err(EditError::Conflict {
                file: file.to_string(),
                disk_text: snap.text,
            });
        }
        write_file_atomic(&full, content)?;
        let after_hash = hash_of(content);
        let write = ActionWriteRecord {
            file: full.to_string_lossy().into_owned(),
            before: snap.text,
            after: content.to_string(),
            before_hash: snap.hash,
            after_hash: after_hash.clone(),
            created: false,
        };
        Ok(ActionResult::success(
            json!({ "file": file, "hash": after_hash, "created": false }),
            Some(write),
        ))
    } else {
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).map_err(|source| CoreError::Io {
                path: parent.to_path_buf(),
                source,
            })?;
        }
        let full = source_at(root, file)?;
        create_file_atomic(&full, content)?;
        let after_hash = hash_of(content);
        let write = ActionWriteRecord {
            file: full.to_string_lossy().into_owned(),
            before: String::new(),
            after: content.to_string(),
            before_hash: hash_of(""),
            after_hash: after_hash.clone(),
            created: true,
        };
        Ok(ActionResult::success(
            json!({ "file": file, "hash": after_hash, "created": true }),
            Some(write),
        ))
    }
}

fn run_section_mutation<F>(
    root: &Path,
    page: &str,
    base_hash: &str,
    mutate: F,
) -> Result<ActionResult, EditError>
where
    F: FnOnce(&str, &str) -> Result<String, EditError>,
{
    let full = resolve_page_file(root, page)?;
    let snap = read_file(&full)?;
    let rel = rel_posix(root, &full);
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: rel,
            disk_text: snap.text,
        });
    }
    let next = mutate(&snap.text, &rel)?;
    write_file_atomic(&full, &next)?;
    let after_hash = hash_of(&next);
    let sections: Vec<_> = find_section_blocks(&next)
        .into_iter()
        .map(|s| s.info)
        .collect();
    let write = ActionWriteRecord {
        file: full.to_string_lossy().into_owned(),
        before: snap.text,
        after: next,
        before_hash: snap.hash,
        after_hash: after_hash.clone(),
        created: false,
    };
    Ok(ActionResult::success(
        json!({ "file": rel, "hash": after_hash, "sections": sections }),
        Some(write),
    ))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn enforces_source_allowlist_and_exclusive_create() {
        let dir = tempdir().unwrap();
        assert!(source_at(dir.path(), "package.json").is_err());
        assert!(source_at(dir.path(), "src/pages/../secret.astro").is_err());
        assert!(source_at(dir.path(), "src/styles/site.css").is_ok());

        let created = run_action(
            dir.path(),
            &ActionRequest::WriteSource {
                file: "src/components/Banner.astro".to_string(),
                content: "<section>Hi</section>\n".to_string(),
                base_hash: None,
            },
        );
        assert!(created.ok, "{:?}", created.problem);
        let duplicate = run_action(
            dir.path(),
            &ActionRequest::WriteSource {
                file: "src/components/Banner.astro".to_string(),
                content: "<section>Overwrite</section>\n".to_string(),
                base_hash: None,
            },
        );
        assert!(!duplicate.ok);
    }

    #[test]
    fn edit_element_and_css_reject_stale_base_hash() {
        let dir = tempdir().unwrap();
        let page = dir.path().join("src/pages/index.astro");
        fs::create_dir_all(page.parent().unwrap()).unwrap();
        write_file_atomic(&page, "<main>\n  <h1>Old</h1>\n</main>\n").unwrap();

        let stale = run_action(
            dir.path(),
            &ActionRequest::EditElementText {
                target: Location {
                    file: "src/pages/index.astro".to_string(),
                    line: 2,
                    column: 3,
                    name: "h1".to_string(),
                },
                value: "New".to_string(),
                base_hash: "wrong-hash".to_string(),
            },
        );
        assert!(!stale.ok);
        assert!(stale.clash.is_some());

        let current_hash = read_file(&page).unwrap().hash;
        let ok = run_action(
            dir.path(),
            &ActionRequest::EditElementText {
                target: Location {
                    file: "src/pages/index.astro".to_string(),
                    line: 2,
                    column: 3,
                    name: "h1".to_string(),
                },
                value: "New".to_string(),
                base_hash: current_hash,
            },
        );
        assert!(ok.ok, "{:?}", ok.problem);
        assert!(fs::read_to_string(&page).unwrap().contains("<h1>New</h1>"));
    }

    #[test]
    fn create_page_resolves_nested_layout_and_escapes_astro_title() {
        let dir = tempdir().unwrap();
        let layout = dir.path().join("src/layouts/Base.astro");
        fs::create_dir_all(layout.parent().unwrap()).unwrap();
        fs::write(&layout, "<html><slot /></html>").unwrap();

        let nested = run_action(
            dir.path(),
            &ActionRequest::CreatePage {
                page: "blog/launch".to_string(),
                title: "Pricing {plans} \"Pro\"".to_string(),
            },
        );
        assert!(nested.ok, "{:?}", nested.problem);
        let content = fs::read_to_string(dir.path().join("src/pages/blog/launch.astro")).unwrap();
        assert!(
            content.contains("from '../../layouts/Base.astro'"),
            "{content}"
        );
        assert!(
            content.contains("const pageTitle = \"Pricing {plans} \\\"Pro\\\"\";"),
            "{content}"
        );
        assert!(content.contains("<h1>{pageTitle}</h1>"), "{content}");

        // Standalone site without Base.astro produces valid HTML without broken layout import.
        let standalone = tempdir().unwrap();
        let res = run_action(
            standalone.path(),
            &ActionRequest::CreatePage {
                page: "about".to_string(),
                title: "About {us}".to_string(),
            },
        );
        assert!(res.ok, "{:?}", res.problem);
        let html = fs::read_to_string(standalone.path().join("src/pages/about.astro")).unwrap();
        assert!(!html.contains("Base.astro"), "{html}");
        assert!(html.contains("<title>{pageTitle}</title>"), "{html}");
        assert!(html.contains("content={pageTitle}"), "{html}");
    }

    #[test]
    fn create_page_normalizes_index_routes_and_rejects_logical_route_collisions() {
        let dir = tempdir().unwrap();

        let blog_index = run_action(
            dir.path(),
            &ActionRequest::CreatePage {
                page: "blog/index".to_string(),
                title: "Blog".to_string(),
            },
        );
        assert!(blog_index.ok, "{:?}", blog_index.problem);
        assert_eq!(
            blog_index
                .data
                .as_ref()
                .and_then(|d| d.get("page"))
                .and_then(Value::as_str),
            Some("/blog")
        );

        let root_index = run_action(
            dir.path(),
            &ActionRequest::CreatePage {
                page: "index".to_string(),
                title: "Home".to_string(),
            },
        );
        assert!(root_index.ok, "{:?}", root_index.problem);
        assert_eq!(
            root_index
                .data
                .as_ref()
                .and_then(|d| d.get("page"))
                .and_then(Value::as_str),
            Some("/")
        );

        // `src/pages/blog/index.astro` already serves `/blog`, so creating `src/pages/blog.astro`
        // must be rejected as a route collision.
        let colliding = run_action(
            dir.path(),
            &ActionRequest::CreatePage {
                page: "blog".to_string(),
                title: "Duplicate Blog".to_string(),
            },
        );
        assert!(!colliding.ok, "expected logical route collision to fail");
        assert!(!dir.path().join("src/pages/blog.astro").exists());
    }
}
