//! Recent projects list, project name/slug validation, and Astro version checks.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CoreError;
use crate::files::write_file_atomic;

/// Pinned pnpm package manager specifier for newly scaffolded Astro sites.
pub const CAULDRON_PACKAGE_MANAGER: &str = "pnpm@10.34.2";

/// A recent project entry stored in `<userData>/recents.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    /// Canonical path to the project folder.
    pub path: String,
    /// Display name of the project.
    pub name: String,
    /// ISO-8601 timestamp when first added.
    pub added_at: String,
    /// ISO-8601 timestamp when last opened.
    pub last_opened_at: String,
}

/// Result of reading the recent projects file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentLibrary {
    /// Validated recent projects, newest opened first.
    pub projects: Vec<RecentProject>,
    /// Visible problem message if `recents.json` was damaged or unreadable.
    pub problem: Option<String>,
}

/// Canonicalizes a project path for deduplication, resolving symlinks on the
/// deepest existing ancestor if the leaf does not yet exist.
pub fn canonical_project_path(path: &Path) -> PathBuf {
    if let Ok(canon) = fs::canonicalize(path) {
        return canon;
    }
    let mut tail = Vec::new();
    let mut cur = path.to_path_buf();
    while !cur.exists() {
        let Some(name) = cur.file_name() else {
            break;
        };
        tail.push(name.to_os_string());
        if !cur.pop() {
            break;
        }
    }
    let mut base = fs::canonicalize(&cur).unwrap_or(cur);
    for seg in tail.into_iter().rev() {
        base.push(seg);
    }
    base
}

/// Validates a user-chosen project folder name.
///
/// # Errors
/// Returns [`CoreError::Invalid`] if the name violates filesystem or safety rules.
pub fn validate_project_name(name: &str) -> Result<(), CoreError> {
    if name.is_empty() || name.trim().is_empty() {
        return Err(CoreError::Invalid(
            "Project name cannot be empty.".to_string(),
        ));
    }
    if name != name.trim() {
        return Err(CoreError::Invalid(
            "Project name cannot start or end with spaces.".to_string(),
        ));
    }
    if name.len() > 100 {
        return Err(CoreError::Invalid(
            "Project name must be 100 characters or fewer.".to_string(),
        ));
    }
    if name == "." || name == ".." || name.starts_with('.') {
        return Err(CoreError::Invalid(
            "Project name cannot start with a dot.".to_string(),
        ));
    }
    if name
        .chars()
        .any(|c| c == '/' || c == '\\' || c == ':' || c <= '\u{001f}')
    {
        return Err(CoreError::Invalid(
            "Project name contains characters that are not allowed in folder names.".to_string(),
        ));
    }
    Ok(())
}

/// Converts a display name into a clean npm `package.json` slug.
pub fn package_slug(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    let mut mapped = String::with_capacity(lower.len());
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-' {
            mapped.push(ch);
        } else {
            mapped.push('-');
        }
    }
    let trimmed = mapped.trim_matches(|c| c == '-' || c == '.' || c == '_');
    let mut collapsed = String::with_capacity(trimmed.len());
    let mut prev_sep = false;
    for ch in trimmed.chars() {
        let is_sep = ch == '-' || ch == '.' || ch == '_';
        if is_sep {
            if !prev_sep {
                collapsed.push('-');
            }
            prev_sep = true;
        } else {
            collapsed.push(ch);
            prev_sep = false;
        }
    }
    if collapsed.is_empty() {
        "new-astro-site".to_string()
    } else {
        collapsed
    }
}

/// Validates a semantic version string (`X.Y.Z` with optional pre-release/build).
pub fn validate_astro_version(version: &str) -> bool {
    let (core, rest) = match version.find(['-', '+']) {
        Some(idx) => (&version[..idx], Some(&version[idx + 1..])),
        None => (version, None),
    };
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3
        || !parts
            .iter()
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    if let Some(suffix) = rest
        && (suffix.is_empty()
            || !suffix
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'+' | b'.')))
    {
        return false;
    }
    true
}

fn recents_file(user_data: &Path) -> PathBuf {
    user_data.join("recents.json")
}

/// Loads and strictly validates `<userData>/recents.json` without ever
/// silently overwriting a damaged file.
pub fn load_recents(user_data: &Path) -> RecentLibrary {
    let file = recents_file(user_data);
    let text = match fs::read_to_string(&file) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return RecentLibrary {
                projects: Vec::new(),
                problem: None,
            };
        }
        Err(err) => {
            return RecentLibrary {
                projects: Vec::new(),
                problem: Some(format!("Recent projects could not be read: {err}")),
            };
        }
    };

    let parsed: Value = match serde_json::from_str(&text) {
        Ok(val) => val,
        Err(err) => {
            return RecentLibrary {
                projects: Vec::new(),
                problem: Some(format!("Recent projects file is damaged: {err}")),
            };
        }
    };

    let Some(items) = parsed.as_array() else {
        return RecentLibrary {
            projects: Vec::new(),
            problem: Some("Recent projects file is not a list.".to_string()),
        };
    };

    let mut projects = Vec::with_capacity(items.len());
    for item in items {
        let Ok(entry) = serde_json::from_value::<RecentProject>(item.clone()) else {
            return RecentLibrary {
                projects: Vec::new(),
                problem: Some("Recent projects file contains an invalid entry.".to_string()),
            };
        };
        if entry.path.trim().is_empty() || entry.name.trim().is_empty() {
            return RecentLibrary {
                projects: Vec::new(),
                problem: Some("Recent projects file contains an incomplete entry.".to_string()),
            };
        }
        projects.push(entry);
    }

    RecentLibrary {
        projects,
        problem: None,
    }
}

/// Adds or updates a project in `<userData>/recents.json`, preserving `addedAt`.
///
/// # Errors
/// Returns [`CoreError::Invalid`] if the existing `recents.json` is damaged
/// (refusing to overwrite), or [`CoreError::Io`] / [`CoreError::Json`] on write error.
pub fn add_recent(
    user_data: &Path,
    project_path: &Path,
    name: &str,
) -> Result<Vec<RecentProject>, CoreError> {
    let loaded = load_recents(user_data);
    if let Some(problem) = loaded.problem {
        return Err(CoreError::Invalid(problem));
    }

    let canon = canonical_project_path(project_path);
    let canon_str = canon.to_string_lossy().into_owned();
    let now = Utc::now().to_rfc3339();

    let mut existing_added = None;
    let mut kept = Vec::new();
    for entry in loaded.projects {
        if canonical_project_path(Path::new(&entry.path)) == canon {
            existing_added = Some(entry.added_at);
        } else {
            kept.push(entry);
        }
    }

    let mut updated = Vec::with_capacity(kept.len() + 1);
    updated.push(RecentProject {
        path: canon_str,
        name: name.to_string(),
        added_at: existing_added.unwrap_or_else(|| now.clone()),
        last_opened_at: now,
    });
    updated.extend(kept);

    save_recents(user_data, &updated)?;
    Ok(updated)
}

/// Removes a project path from `<userData>/recents.json`.
///
/// # Errors
/// Returns an error if `recents.json` is damaged or cannot be written.
pub fn remove_recent(
    user_data: &Path,
    project_path: &Path,
) -> Result<Vec<RecentProject>, CoreError> {
    let loaded = load_recents(user_data);
    if let Some(problem) = loaded.problem {
        return Err(CoreError::Invalid(problem));
    }
    let canon = canonical_project_path(project_path);
    let updated: Vec<RecentProject> = loaded
        .projects
        .into_iter()
        .filter(|entry| canonical_project_path(Path::new(&entry.path)) != canon)
        .collect();
    save_recents(user_data, &updated)?;
    Ok(updated)
}

fn save_recents(user_data: &Path, projects: &[RecentProject]) -> Result<(), CoreError> {
    fs::create_dir_all(user_data).map_err(|source| CoreError::Io {
        path: user_data.to_path_buf(),
        source,
    })?;
    let json = serde_json::to_string_pretty(projects).map_err(|source| CoreError::Json {
        context: "recents.json".to_string(),
        source,
    })?;
    write_file_atomic(&recents_file(user_data), &json)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn validates_names_slugs_and_versions() {
        assert!(validate_project_name("Sunday Table").is_ok());
        assert!(validate_project_name(".hidden").is_err());
        assert!(validate_project_name("bad/name").is_err());
        assert_eq!(package_slug("PeNtA Studio!!"), "penta-studio");
        assert_eq!(package_slug("..."), "new-astro-site");
        assert!(validate_astro_version("5.8.0"));
        assert!(validate_astro_version("7.0.0-beta.1"));
        assert!(!validate_astro_version("latest"));
    }

    #[test]
    fn recents_dedupes_and_refuses_corrupt_overwrite() {
        let dir = tempdir().unwrap();
        let site = dir.path().join("my-site");
        fs::create_dir(&site).unwrap();

        let list = add_recent(dir.path(), &site, "My Site").unwrap();
        assert_eq!(list.len(), 1);
        let list2 = add_recent(dir.path(), &site, "My Site Renamed").unwrap();
        assert_eq!(list2.len(), 1);
        assert_eq!(list2[0].name, "My Site Renamed");

        fs::write(recents_file(dir.path()), "{not valid json").unwrap();
        assert!(load_recents(dir.path()).problem.is_some());
        assert!(add_recent(dir.path(), &site, "Again").is_err());
    }
}
