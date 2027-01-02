//! Astro content collection listing, frontmatter reading, and hash-checked
//! structured saving.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use cauldron_core::{hash_of, is_inside, read_file, write_file_atomic};
use serde::{Deserialize, Serialize};

use crate::error::EditError;
use crate::html::frontmatter_end;

const CONTENT_EXTENSIONS: &[&str] = &["md", "mdx", "json", "yaml", "yml"];
const SCHEMA_CANDIDATES: &[&str] = &[
    "src/content.config.ts",
    "src/content/config.ts",
    "src/content.config.js",
];

/// Field data type inferred for a content collection schema.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ContentFieldType {
    /// Plain single-line text.
    Text,
    /// Numeric value.
    Number,
    /// Boolean (`true` / `false`).
    Boolean,
    /// ISO date (`YYYY-MM-DD`).
    Date,
    /// List or enum options.
    List,
    /// Unrecognized / complex schema type (refused for structured writes).
    Unknown,
}

/// A single frontmatter field descriptor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentField {
    /// Field key name.
    pub name: String,
    /// Inferred type.
    #[serde(rename = "type")]
    pub field_type: ContentFieldType,
    /// Allowed enum options when constrained.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    /// Whether the field is optional.
    pub optional: bool,
}

/// Lightweight entry reference inside a collection listing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentEntryRef {
    /// Entry ID (relative filename stem).
    pub id: String,
    /// Site-relative POSIX file path.
    pub file: String,
    /// Current disk SHA-256 hash.
    pub hash: String,
}

/// Summary of an Astro content collection under `src/content/<name>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentCollection {
    /// Collection directory name.
    pub name: String,
    /// Joined SHA-256 hashes of existing schema config files.
    pub schema_hash: String,
    /// Inferred frontmatter fields.
    pub fields: Vec<ContentField>,
    /// Entries found in this collection.
    pub entries: Vec<ContentEntryRef>,
}

/// Loaded content entry with parsed frontmatter values and raw source text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentEntry {
    /// Site-relative POSIX path.
    pub file: String,
    /// Current disk SHA-256 hash.
    pub hash: String,
    /// Key -> single-line string value map parsed from frontmatter.
    pub values: BTreeMap<String, String>,
    /// Full file text.
    pub text: String,
    /// Whether the file has YAML frontmatter.
    pub frontmatter: bool,
    /// Current collection schema hash.
    pub schema_hash: String,
}

/// Computes the combined schema hash of existing Astro content config files.
pub fn compute_schema_hash(root: &Path) -> String {
    SCHEMA_CANDIDATES
        .iter()
        .filter_map(|rel| read_file(&root.join(rel)).ok().map(|s| s.hash))
        .collect::<Vec<_>>()
        .join(":")
}

/// Lists all content collections under `<root>/src/content/`.
pub fn list_collections(root: &Path) -> Vec<ContentCollection> {
    let content_dir = root.join("src/content");
    let Ok(dir_entries) = fs::read_dir(&content_dir) else {
        return Vec::new();
    };
    let schema_hash = compute_schema_hash(root);
    let mut collections = Vec::new();

    for entry in dir_entries.flatten() {
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_dir() || ft.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let mut entries = Vec::new();
        collect_entries(root, &path, &path, &mut entries);
        entries.sort_by(|a, b| a.id.cmp(&b.id));

        let fields = entries
            .first()
            .and_then(|first| read_file(&root.join(&first.file)).ok())
            .map(|snap| infer_fields_from_frontmatter(&snap.text))
            .unwrap_or_default();

        collections.push(ContentCollection {
            name,
            schema_hash: schema_hash.clone(),
            fields,
            entries,
        });
    }
    collections.sort_by(|a, b| a.name.cmp(&b.name));
    collections
}

fn collect_entries(root: &Path, base: &Path, dir: &Path, out: &mut Vec<ContentEntryRef>) {
    let Ok(items) = fs::read_dir(dir) else {
        return;
    };
    for entry in items.flatten() {
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            collect_entries(root, base, &path, out);
            continue;
        }
        if !ft.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase);
        if !ext
            .as_deref()
            .is_some_and(|e| CONTENT_EXTENSIONS.contains(&e))
        {
            continue;
        }
        let Ok(snap) = read_file(&path) else {
            continue;
        };
        let Ok(rel_root) = path.strip_prefix(root) else {
            continue;
        };
        let Ok(rel_base) = path.strip_prefix(base) else {
            continue;
        };
        let id = rel_base
            .with_extension("")
            .to_string_lossy()
            .replace('\\', "/");
        out.push(ContentEntryRef {
            id,
            file: rel_root.to_string_lossy().replace('\\', "/"),
            hash: snap.hash,
        });
    }
}

fn infer_fields_from_frontmatter(text: &str) -> Vec<ContentField> {
    let fm_end = frontmatter_end(text);
    if fm_end == 0 {
        return Vec::new();
    }
    let mut fields = Vec::new();
    for line in text[..fm_end].lines() {
        let trimmed = line.trim();
        if trimmed == "---" || trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if line.starts_with([' ', '\t', '-']) {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let name = k.trim();
            let raw_val = v.trim();
            if name.is_empty() || raw_val.starts_with(['[', '{', '>', '|']) {
                continue;
            }
            let is_quoted = (raw_val.starts_with('"') && raw_val.ends_with('"'))
                || (raw_val.starts_with('\'') && raw_val.ends_with('\''));
            let field_type = if is_quoted {
                ContentFieldType::Text
            } else if raw_val.eq_ignore_ascii_case("true") || raw_val.eq_ignore_ascii_case("false")
            {
                ContentFieldType::Boolean
            } else if is_iso_date(raw_val) {
                ContentFieldType::Date
            } else if raw_val.parse::<f64>().is_ok_and(f64::is_finite) {
                ContentFieldType::Number
            } else {
                ContentFieldType::Text
            };
            fields.push(ContentField {
                name: name.to_string(),
                field_type,
                options: None,
                optional: false,
            });
        }
    }
    fields
}

/// Validates an ISO date prefix (`YYYY-MM-DD...`).
pub fn is_iso_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() >= 10
        && bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit)
}

pub(crate) fn decode_yaml_scalar(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Some(inner) = trimmed.strip_prefix('"') {
        let body = inner.strip_suffix('"')?;
        let mut out = String::with_capacity(body.len());
        let mut chars = body.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                match chars.next()? {
                    '\\' => out.push('\\'),
                    '"' => out.push('"'),
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    _ => return None,
                }
            } else if ch == '"' {
                return None;
            } else {
                out.push(ch);
            }
        }
        return Some(out);
    }
    if let Some(inner) = trimmed.strip_prefix('\'') {
        let body = inner.strip_suffix('\'')?;
        let mut out = String::with_capacity(body.len());
        let mut chars = body.chars().peekable();
        while let Some(ch) = chars.next() {
            if ch == '\'' {
                if chars.peek() == Some(&'\'') {
                    let _ = chars.next();
                    out.push('\'');
                } else {
                    return None;
                }
            } else {
                out.push(ch);
            }
        }
        return Some(out);
    }
    Some(trimmed.to_string())
}

fn parse_simple_frontmatter(text: &str) -> BTreeMap<String, String> {
    let mut values = BTreeMap::new();
    let fm_end = frontmatter_end(text);
    if fm_end == 0 {
        return values;
    }
    let fm = &text[..fm_end];
    for line in fm.lines() {
        let trimmed = line.trim();
        if trimmed == "---" || trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if line.starts_with([' ', '\t', '-']) {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let key = k.trim();
            let raw_val = v.trim();
            if !key.is_empty()
                && !raw_val.starts_with(['[', '{', '>', '|'])
                && let Some(decoded) = decode_yaml_scalar(raw_val)
            {
                values.insert(key.to_string(), decoded);
            }
        }
    }
    values
}

/// Reads a single content entry from disk.
///
/// # Errors
/// Returns [`EditError::Rejected`] if `rel_file` escapes `root`.
pub fn read_entry(root: &Path, rel_file: &str) -> Result<ContentEntry, EditError> {
    let full = root.join(rel_file);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Content entry is outside the site.".to_string(),
        ));
    }
    let snap = read_file(&full)?;
    let has_fm = frontmatter_end(&snap.text) > 0;
    let values = parse_simple_frontmatter(&snap.text);
    Ok(ContentEntry {
        file: rel_file.to_string(),
        hash: snap.hash,
        values,
        text: snap.text,
        frontmatter: has_fm,
        schema_hash: compute_schema_hash(root),
    })
}

fn collection_field_types(
    root: &Path,
    rel_file: &str,
) -> std::collections::HashMap<String, ContentFieldType> {
    let collection_name = rel_file
        .replace('\\', "/")
        .strip_prefix("src/content/")
        .and_then(|rest| rest.split('/').next())
        .map(str::to_string);
    collection_name
        .and_then(|col| list_collections(root).into_iter().find(|c| c.name == col))
        .map(|col| {
            col.fields
                .into_iter()
                .map(|f| (f.name, f.field_type))
                .collect()
        })
        .unwrap_or_default()
}

fn reject_duplicate_keys(
    raw_lines: &[&str],
    updates: &BTreeMap<String, String>,
) -> Result<(), EditError> {
    let mut seen_keys = std::collections::HashSet::new();
    for line in raw_lines {
        if !line.starts_with([' ', '\t', '-'])
            && let Some((k, _)) = line.split_once(':')
        {
            let key = k.trim();
            if updates.contains_key(key) && !seen_keys.insert(key.to_string()) {
                return Err(EditError::Rejected(format!(
                    "Duplicate frontmatter key `{key}` cannot be edited safely."
                )));
            }
        }
    }
    Ok(())
}

/// Saves structured frontmatter field updates back into a content entry,
/// enforcing `is_inside`, `base_hash`, `schema_hash`, line-ending preservation,
/// and refusal of duplicate or multiline block YAML keys.
///
/// # Errors
/// Returns [`EditError::Conflict`] on hash mismatch or [`EditError::Rejected`] on invalid input.
pub fn save_entry_fields(
    root: &Path,
    rel_file: &str,
    base_hash: &str,
    expected_schema_hash: &str,
    updates: &BTreeMap<String, String>,
) -> Result<String, EditError> {
    let full = root.join(rel_file);
    if !is_inside(root, &full) {
        return Err(EditError::Rejected(
            "Content entry is outside the site.".to_string(),
        ));
    }
    let live_schema = compute_schema_hash(root);
    if live_schema != expected_schema_hash {
        return Err(EditError::Rejected(
            "The content schema changed on disk. Reload before saving.".to_string(),
        ));
    }
    let snap = read_file(&full)?;
    if snap.hash != base_hash {
        return Err(EditError::Conflict {
            file: rel_file.to_string(),
            disk_text: snap.text,
        });
    }

    let fm_end = frontmatter_end(&snap.text);
    if fm_end == 0 {
        return Err(EditError::Rejected(
            "Entry has no YAML frontmatter block.".to_string(),
        ));
    }
    let eol = if snap.text.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };

    let fm_slice = &snap.text[..fm_end];
    let body_slice = &snap.text[fm_end..];
    let raw_lines: Vec<&str> = fm_slice.lines().collect();

    // Detect duplicate keys before editing.
    reject_duplicate_keys(&raw_lines, updates)?;

    let field_types = collection_field_types(root, rel_file);

    let mut out_lines: Vec<String> = Vec::with_capacity(raw_lines.len());
    let mut touched = std::collections::HashSet::new();

    for (idx, line) in raw_lines.iter().enumerate() {
        if !line.starts_with([' ', '\t', '-'])
            && let Some((k, v)) = line.split_once(':')
        {
            let key = k.trim();
            if let Some(new_val) = updates.get(key) {
                let raw_v = v.trim();
                let next_indented = raw_lines
                    .get(idx + 1)
                    .is_some_and(|next| next.starts_with([' ', '\t']) || next.starts_with("- "));
                if raw_v.starts_with(['[', '{', '>', '|']) || next_indented {
                    return Err(EditError::Rejected(format!(
                        "Multiline or complex YAML field `{key}` cannot be overwritten by a single-line edit."
                    )));
                }
                if decode_yaml_scalar(raw_v).is_none() {
                    return Err(EditError::Rejected(format!(
                        "YAML field `{key}` uses an escape sequence that cannot be edited safely."
                    )));
                }
                if new_val.contains(['\r', '\n']) {
                    return Err(EditError::Rejected(format!(
                        "Value for `{key}` must be single-line."
                    )));
                }
                let formatted = format_yaml_scalar(key, new_val, field_types.get(key).copied())?;
                out_lines.push(format!("{key}: {formatted}"));
                touched.insert(key.to_string());
                continue;
            }
        }
        out_lines.push((*line).to_string());
    }

    // Insert any new keys just before closing `---`.
    let close_pos = out_lines
        .iter()
        .rposition(|l| l.trim() == "---")
        .unwrap_or(out_lines.len());
    let mut insert_at = close_pos;
    for (key, new_val) in updates {
        if !touched.contains(key) {
            if new_val.contains(['\r', '\n']) {
                return Err(EditError::Rejected(format!(
                    "Value for `{key}` must be single-line."
                )));
            }
            let formatted = format_yaml_scalar(key, new_val, field_types.get(key).copied())?;
            out_lines.insert(insert_at, format!("{key}: {formatted}"));
            insert_at += 1;
        }
    }

    let next_text = format!("{}{eol}{body_slice}", out_lines.join(eol));
    write_file_atomic(&full, &next_text)?;
    Ok(hash_of(&next_text))
}

fn format_yaml_scalar(
    key: &str,
    val: &str,
    field_type: Option<ContentFieldType>,
) -> Result<String, EditError> {
    let trimmed = val.trim();
    match field_type {
        Some(ContentFieldType::Boolean) => {
            if trimmed.eq_ignore_ascii_case("true") {
                Ok("true".to_string())
            } else if trimmed.eq_ignore_ascii_case("false") {
                Ok("false".to_string())
            } else {
                Err(EditError::Rejected(format!(
                    "Field `{key}` expects true or false."
                )))
            }
        }
        Some(ContentFieldType::Number) => {
            if trimmed.parse::<f64>().is_ok_and(f64::is_finite) {
                Ok(trimmed.to_string())
            } else {
                Err(EditError::Rejected(format!(
                    "Field `{key}` expects a finite number."
                )))
            }
        }
        Some(ContentFieldType::Date) if is_iso_date(trimmed) => Ok(trimmed.to_string()),
        _ => {
            let escaped = val.replace('\\', "\\\\").replace('"', "\\\"");
            Ok(format!("\"{escaped}\""))
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn lists_reads_and_saves_content_entries_safely() {
        let dir = tempdir().unwrap();
        let post = dir.path().join("src/content/essays/craft.md");
        fs::create_dir_all(post.parent().unwrap()).unwrap();
        write_file_atomic(
            &post,
            "---\ntitle: \"On Craft\"\npublished: 2026-11-01\ndraft: false\n---\nHello world.\n",
        )
        .unwrap();

        let collections = list_collections(dir.path());
        assert_eq!(collections.len(), 1);
        assert_eq!(collections[0].name, "essays");

        let entry = read_entry(dir.path(), "src/content/essays/craft.md").unwrap();
        assert_eq!(
            entry.values.get("title").map(String::as_str),
            Some("On Craft")
        );

        let mut updates = BTreeMap::new();
        updates.insert("title".to_string(), "On Slow Craft".to_string());
        updates.insert("draft".to_string(), "true".to_string());
        let next_hash = save_entry_fields(
            dir.path(),
            &entry.file,
            &entry.hash,
            &entry.schema_hash,
            &updates,
        )
        .unwrap();
        assert_ne!(next_hash, entry.hash);

        let reread = read_entry(dir.path(), "src/content/essays/craft.md").unwrap();
        assert_eq!(
            reread.values.get("title").map(String::as_str),
            Some("On Slow Craft")
        );
        assert_eq!(reread.values.get("draft").map(String::as_str), Some("true"));
    }

    #[test]
    fn preserves_yaml_field_types_when_text_looks_like_number_or_bool() {
        let dir = tempdir().unwrap();
        let post = dir.path().join("src/content/posts/first.md");
        fs::create_dir_all(post.parent().unwrap()).unwrap();
        write_file_atomic(
            &post,
            "---\ntitle: \"Hello\"\norder: 1\ndraft: false\n---\nBody.\n",
        )
        .unwrap();

        let entry = read_entry(dir.path(), "src/content/posts/first.md").unwrap();
        let mut updates = BTreeMap::new();
        updates.insert("title".to_string(), "123".to_string());
        updates.insert("order".to_string(), "42".to_string());
        updates.insert("draft".to_string(), "true".to_string());
        save_entry_fields(
            dir.path(),
            &entry.file,
            &entry.hash,
            &entry.schema_hash,
            &updates,
        )
        .unwrap();

        let raw = fs::read_to_string(&post).unwrap();
        assert!(raw.contains("title: \"123\""), "got:\n{raw}");
        assert!(raw.contains("order: 42"), "got:\n{raw}");
        assert!(raw.contains("draft: true"), "got:\n{raw}");
    }

    #[test]
    fn decodes_single_and_double_quoted_yaml_scalars_on_round_trip() {
        let dir = tempdir().unwrap();
        let post = dir.path().join("src/content/posts/quoted.md");
        fs::create_dir_all(post.parent().unwrap()).unwrap();
        write_file_atomic(
            &post,
            "---\ntitle: 'It''s fine'\nsubtitle: \"Say \\\"hi\\\"\"\n---\nBody.\n",
        )
        .unwrap();

        let entry = read_entry(dir.path(), "src/content/posts/quoted.md").unwrap();
        assert_eq!(
            entry.values.get("title").map(String::as_str),
            Some("It's fine")
        );
        assert_eq!(
            entry.values.get("subtitle").map(String::as_str),
            Some("Say \"hi\"")
        );

        let mut updates = BTreeMap::new();
        updates.insert("title".to_string(), "It's fine!".to_string());
        save_entry_fields(
            dir.path(),
            &entry.file,
            &entry.hash,
            &entry.schema_hash,
            &updates,
        )
        .unwrap();
        let reread = read_entry(dir.path(), "src/content/posts/quoted.md").unwrap();
        assert_eq!(
            reread.values.get("title").map(String::as_str),
            Some("It's fine!")
        );
    }
}
