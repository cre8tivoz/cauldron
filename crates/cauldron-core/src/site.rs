//! Astro site detection, page discovery, and page-route file resolution.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CoreError;
use crate::files::is_inside;

/// Package manager detected for an Astro site.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PackageManager {
    /// `npm`
    Npm,
    /// `pnpm`
    Pnpm,
    /// `yarn`
    Yarn,
}

/// Summary of a detected Astro site on disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    /// Absolute site root path.
    pub root: String,
    /// Package or folder display name.
    pub name: String,
    /// Installed or declared Astro version string.
    pub astro_version: String,
    /// Detected package manager.
    pub package_manager: PackageManager,
    /// Whether `node_modules/astro` exists on disk.
    pub has_dependencies: bool,
    /// Optional missing package list from static health check.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub missing_packages: Option<Vec<String>>,
    /// Optional build error summary.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub build_error: Option<String>,
}

/// A page route discovered under `src/pages/`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageEntry {
    /// Normalized route path (e.g. `/`, `/about`).
    pub page: String,
    /// Site-relative POSIX file path (e.g. `src/pages/index.astro`).
    pub file: String,
}

const ASTRO_CONFIG_NAMES: &[&str] = &[
    "astro.config.mjs",
    "astro.config.js",
    "astro.config.mts",
    "astro.config.ts",
    "astro.config.cjs",
];

fn detect_package_manager(root: &Path, pkg: &Value) -> PackageManager {
    if let Some(pm_field) = pkg.get("packageManager").and_then(Value::as_str) {
        let name = pm_field.split('@').next().unwrap_or("");
        match name {
            "pnpm" => return PackageManager::Pnpm,
            "yarn" => return PackageManager::Yarn,
            "npm" => return PackageManager::Npm,
            _ => {}
        }
    }
    if root.join("pnpm-lock.yaml").exists() {
        PackageManager::Pnpm
    } else if root.join("yarn.lock").exists() {
        PackageManager::Yarn
    } else {
        PackageManager::Npm
    }
}

/// Validates and inspects an Astro site folder.
///
/// Requires an existing directory containing `package.json`, an Astro
/// dependency or `astro.config.*`, and `src/pages/`.
///
/// # Errors
/// Returns [`CoreError::Invalid`] with a plain user-facing explanation when the
/// folder is not a valid Astro site.
pub fn detect_site(root: &Path) -> Result<Site, CoreError> {
    if !root.is_dir() {
        return Err(CoreError::Invalid(format!(
            "Folder does not exist: {}",
            root.display()
        )));
    }
    let pkg_path = root.join("package.json");
    let pkg_text = fs::read_to_string(&pkg_path).map_err(|_| {
        CoreError::Invalid("That folder does not contain a package.json file.".to_string())
    })?;
    let pkg: Value = serde_json::from_str(&pkg_text)
        .map_err(|err| CoreError::Invalid(format!("package.json could not be parsed: {err}")))?;

    let declared_astro = pkg
        .get("dependencies")
        .and_then(|d| d.get("astro"))
        .or_else(|| pkg.get("devDependencies").and_then(|d| d.get("astro")))
        .and_then(Value::as_str)
        .map(str::to_string);

    let has_config = ASTRO_CONFIG_NAMES
        .iter()
        .any(|name| root.join(name).exists());
    if declared_astro.is_none() && !has_config {
        return Err(CoreError::Invalid(
            "That folder does not look like an Astro project (no astro dependency or astro.config found)."
                .to_string(),
        ));
    }

    if !root.join("src/pages").is_dir() {
        return Err(CoreError::Invalid(
            "That Astro site has no src/pages directory.".to_string(),
        ));
    }

    let installed_pkg_path = root.join("node_modules/astro/package.json");
    let installed_version = fs::read_to_string(&installed_pkg_path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .and_then(|v| v.get("version").and_then(Value::as_str).map(str::to_string));

    let astro_version = installed_version
        .or(declared_astro)
        .unwrap_or_else(|| "unknown".to_string());

    let fallback_name = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("site")
        .to_string();
    let name = pkg
        .get("name")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map_or(fallback_name, str::to_string);

    let has_dependencies = root.join("node_modules/astro").exists();
    let package_manager = detect_package_manager(root, &pkg);

    Ok(Site {
        root: root.to_string_lossy().into_owned(),
        name,
        astro_version,
        package_manager,
        has_dependencies,
        missing_packages: None,
        build_error: None,
    })
}

fn collect_pages_recursive(root: &Path, dir: &Path, out: &mut Vec<PageEntry>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_pages_recursive(root, &path, out);
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let is_astro = path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("astro"));
        if !is_astro {
            continue;
        }
        let Ok(rel_to_pages) = path.strip_prefix(root.join("src/pages")) else {
            continue;
        };
        let Ok(rel_to_root) = path.strip_prefix(root) else {
            continue;
        };
        let rel_posix = rel_to_root.to_string_lossy().replace('\\', "/");
        let page_posix = rel_to_pages.to_string_lossy().replace('\\', "/");
        let stripped = page_posix.strip_suffix(".astro").unwrap_or(&page_posix);
        let route = if stripped == "index" {
            "/".to_string()
        } else if let Some(prefix) = stripped.strip_suffix("/index") {
            format!("/{prefix}")
        } else {
            format!("/{stripped}")
        };
        out.push(PageEntry {
            page: route,
            file: rel_posix,
        });
    }
}

/// Lists all `.astro` pages under `<root>/src/pages`, sorted by route.
pub fn list_pages(root: &Path) -> Vec<PageEntry> {
    let pages_dir = root.join("src/pages");
    if !pages_dir.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    collect_pages_recursive(root, &pages_dir, &mut out);
    out.sort_by(|a, b| a.page.cmp(&b.page).then_with(|| a.file.cmp(&b.file)));
    out
}

/// Resolves a route (e.g. `/` or `/about`) to a single `.astro` file inside `src/pages/`.
///
/// # Errors
/// Returns [`CoreError::Invalid`] if no page exists or if both `foo.astro` and
/// `foo/index.astro` match ambiguously.
pub fn resolve_page_file(root: &Path, page: &str) -> Result<PathBuf, CoreError> {
    let clean = page.trim_matches('/');
    let candidates = if clean.is_empty() {
        vec![root.join("src/pages/index.astro")]
    } else {
        vec![
            root.join("src/pages").join(format!("{clean}.astro")),
            root.join("src/pages").join(clean).join("index.astro"),
        ]
    };

    let mut seen = HashSet::new();
    let mut matches = Vec::new();
    for candidate in candidates {
        if !seen.insert(candidate.clone()) {
            continue;
        }
        if is_inside(root, &candidate) && candidate.is_file() {
            matches.push(candidate);
        }
    }

    match matches.len() {
        0 => Err(CoreError::Invalid(format!("No page file for {page}."))),
        1 => Ok(matches.remove(0)),
        _ => {
            let list = matches
                .iter()
                .filter_map(|m| m.strip_prefix(root).ok())
                .map(|r| r.to_string_lossy().replace('\\', "/"))
                .collect::<Vec<_>>()
                .join(" and ");
            Err(CoreError::Invalid(format!(
                "Multiple page files match {page} ({list}). Keep only one."
            )))
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn detects_valid_astro_site_and_lists_pages() {
        let dir = tempdir().unwrap();
        fs::create_dir_all(dir.path().join("src/pages/blog")).unwrap();
        fs::write(
            dir.path().join("package.json"),
            r#"{"name":"demo","packageManager":"pnpm@10.34.2","dependencies":{"astro":"^5.0.0"}}"#,
        )
        .unwrap();
        fs::write(dir.path().join("src/pages/index.astro"), "<main />").unwrap();
        fs::write(dir.path().join("src/pages/about.astro"), "<main />").unwrap();
        fs::write(dir.path().join("src/pages/blog/index.astro"), "<main />").unwrap();

        let site = detect_site(dir.path()).unwrap();
        assert_eq!(site.name, "demo");
        assert_eq!(site.package_manager, PackageManager::Pnpm);
        assert!(!site.has_dependencies);

        let pages = list_pages(dir.path());
        assert_eq!(pages.len(), 3);
        assert_eq!(pages[0].page, "/");
        assert_eq!(pages[1].page, "/about");
        assert_eq!(pages[2].page, "/blog");

        let resolved = resolve_page_file(dir.path(), "/blog").unwrap();
        assert!(resolved.ends_with("src/pages/blog/index.astro"));
    }
}
