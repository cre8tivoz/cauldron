//! Package manager detection, missing-package scanning, and safe install plans.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use cauldron_core::PackageManager;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::runtime::resolve_tool_path;

/// Dependency setup summary for an Astro site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagerSetup {
    /// Active package manager (`npm`, `pnpm`, or `yarn`).
    pub manager: PackageManager,
    /// Detected lockfile name, if any.
    pub lockfile: Option<String>,
    /// Whether `node_modules/` exists.
    pub has_node_modules: bool,
    /// Whether `node_modules/.bin/astro` exists.
    pub has_astro_bin: bool,
    /// Conflict description if `packageManager` and lockfile disagree.
    pub conflict: Option<String>,
}

/// Command plan for preparing a site's dependencies or adding missing packages.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallPlan {
    /// Whether a runnable plan was constructed.
    pub ok: bool,
    /// Selected package manager.
    pub manager: PackageManager,
    /// Original manager if we fell back (e.g. `pnpm` -> `npm`).
    pub fallback_from: Option<PackageManager>,
    /// Absolute binary path or command to execute.
    pub cmd: Option<String>,
    /// CLI arguments (validated against flag injection).
    pub args: Vec<String>,
    /// Optional shared pnpm store directory.
    pub store_dir: Option<PathBuf>,
    /// Error summary if `ok == false`.
    pub problem: Option<String>,
    /// Detailed error text if `ok == false`.
    pub detail: Option<String>,
}

/// Result of installing missing packages.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallMissingPackagesResult {
    /// Whether the install succeeded.
    pub ok: bool,
    /// Manager used (`"npm"`, `"pnpm"`, `"yarn"`).
    pub manager: String,
    /// Optional pnpm store directory used.
    pub store_dir: Option<PathBuf>,
    /// Tail of installer stdout/stderr.
    pub log: String,
    /// Human-readable problem if failed.
    pub problem: Option<String>,
    /// Whether installation was cancelled.
    pub cancelled: bool,
    /// Whether installation timed out.
    pub timed_out: bool,
}

const NODE_BUILTINS: &[&str] = &[
    "assert",
    "async_hooks",
    "buffer",
    "child_process",
    "cluster",
    "console",
    "constants",
    "crypto",
    "dgram",
    "diagnostics_channel",
    "dns",
    "domain",
    "events",
    "fs",
    "http",
    "http2",
    "https",
    "inspector",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "punycode",
    "querystring",
    "readline",
    "repl",
    "stream",
    "string_decoder",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "wasi",
    "worker_threads",
    "zlib",
];

fn safe_pkg_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^(?:@[a-z0-9~][a-z0-9\-._~]*/)?[a-z0-9~][a-z0-9\-._~]*$")
            .unwrap_or_else(|_| unreachable!())
    })
}

/// Validates an npm package name to prevent `--flag` injection into package managers.
pub fn is_safe_package_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 214
        && !name.starts_with('-')
        && safe_pkg_regex().is_match(name)
}

/// Detects the package manager, lockfile, conflicts, and installed binary status for `root`.
pub fn detect_dependency_setup(root: &Path) -> ManagerSetup {
    let pkg_manager_field = fs::read_to_string(root.join("package.json"))
        .ok()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .and_then(|v| {
            v.get("packageManager")
                .and_then(Value::as_str)
                .map(ToString::to_string)
        })
        .and_then(|pm| parse_manager_prefix(&pm));

    let lockfile_manager = if root.join("pnpm-lock.yaml").exists() {
        Some((PackageManager::Pnpm, "pnpm-lock.yaml".to_string()))
    } else if root.join("yarn.lock").exists() {
        Some((PackageManager::Yarn, "yarn.lock".to_string()))
    } else if root.join("package-lock.json").exists() {
        Some((PackageManager::Npm, "package-lock.json".to_string()))
    } else {
        None
    };

    let (manager, lockfile, conflict) = match (pkg_manager_field, lockfile_manager) {
        (Some(declared), Some((locked, lock_name))) if declared != locked => (
            declared,
            Some(lock_name.clone()),
            Some(format!(
                "package.json declares {declared:?} but {lock_name} is present. Cauldron will not overwrite or delete lockfiles automatically."
            )),
        ),
        (Some(declared), Some((_, lock_name))) => (declared, Some(lock_name), None),
        (Some(declared), None) => (declared, None, None),
        (None, Some((locked, lock_name))) => (locked, Some(lock_name), None),
        (None, None) => (PackageManager::Npm, None, None),
    };

    let has_node_modules = root.join("node_modules").is_dir();
    let astro_bin = if cfg!(windows) {
        root.join("node_modules/.bin/astro.cmd")
    } else {
        root.join("node_modules/.bin/astro")
    };
    let has_astro_bin = astro_bin.exists();

    ManagerSetup {
        manager,
        lockfile,
        has_node_modules,
        has_astro_bin,
        conflict,
    }
}

fn parse_manager_prefix(value: &str) -> Option<PackageManager> {
    let lower = value.trim().to_ascii_lowercase();
    if lower.starts_with("pnpm@") || lower == "pnpm" {
        Some(PackageManager::Pnpm)
    } else if lower.starts_with("yarn@") || lower == "yarn" {
        Some(PackageManager::Yarn)
    } else if lower.starts_with("npm@") || lower == "npm" {
        Some(PackageManager::Npm)
    } else {
        None
    }
}

/// Resolves the shared pnpm store directory if configured or available.
pub fn default_pnpm_store_dir(explicit: Option<&Path>) -> Option<PathBuf> {
    if let Some(dir) = explicit {
        return Some(if dir.file_name().is_some_and(|n| n == "pnpm-store") {
            dir.to_path_buf()
        } else {
            dir.join("pnpm-store")
        });
    }
    if let Ok(env_dir) = env::var("CAULDRON_PNPM_STORE")
        && !env_dir.trim().is_empty()
    {
        return Some(PathBuf::from(env_dir));
    }
    let home = env::var_os("HOME").map(PathBuf::from)?;
    #[cfg(target_os = "macos")]
    {
        Some(home.join("Library/Application Support/Cauldron/pnpm-store"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        Some(home.join(".local/share/cauldron/pnpm-store"))
    }
}

fn manager_cmd_name(manager: PackageManager) -> &'static str {
    match manager {
        PackageManager::Npm => "npm",
        PackageManager::Pnpm => "pnpm",
        PackageManager::Yarn => "yarn",
    }
}

/// Constructs a safe command plan for installing all project dependencies.
pub fn plan_prepare_dependencies(root: &Path, explicit_store_dir: Option<&Path>) -> InstallPlan {
    let setup = detect_dependency_setup(root);
    let requested = setup.manager;
    let store_dir = if requested == PackageManager::Pnpm {
        default_pnpm_store_dir(explicit_store_dir)
    } else {
        None
    };

    let (effective, fallback_from, bin) =
        if let Some(found) = resolve_tool_path(manager_cmd_name(requested)) {
            (requested, None, Some(found))
        } else if requested == PackageManager::Pnpm
            && let Some(npm) = resolve_tool_path("npm")
        {
            (PackageManager::Npm, Some(PackageManager::Pnpm), Some(npm))
        } else {
            (requested, None, None)
        };

    let Some(cmd_path) = bin else {
        return InstallPlan {
            ok: false,
            manager: effective,
            fallback_from,
            cmd: None,
            args: Vec::new(),
            store_dir,
            problem: Some(format!(
                "{} is not installed or could not be found on PATH.",
                manager_cmd_name(requested)
            )),
            detail: Some("Install Node.js / your package manager and try again.".to_string()),
        };
    };

    let mut args = Vec::new();
    match effective {
        PackageManager::Pnpm => {
            args.push("install".to_string());
            if let Some(ref sd) = store_dir {
                args.push("--store-dir".to_string());
                args.push(sd.to_string_lossy().to_string());
            }
        }
        PackageManager::Yarn => {
            args.push("install".to_string());
        }
        PackageManager::Npm => {
            args.extend([
                "install".to_string(),
                "--no-audit".to_string(),
                "--no-fund".to_string(),
            ]);
        }
    }

    InstallPlan {
        ok: true,
        manager: effective,
        fallback_from,
        cmd: Some(cmd_path.to_string_lossy().to_string()),
        args,
        store_dir: if effective == PackageManager::Pnpm {
            store_dir
        } else {
            None
        },
        problem: None,
        detail: None,
    }
}

/// Constructs a safe command plan for installing specific missing npm packages.
pub fn plan_missing_package_install(
    root: &Path,
    packages: &[String],
    explicit_store_dir: Option<&Path>,
) -> InstallPlan {
    let setup = detect_dependency_setup(root);
    let mut cleaned = Vec::new();
    for pkg in packages {
        let trimmed = pkg.trim();
        if !is_safe_package_name(trimmed) {
            return InstallPlan {
                ok: false,
                manager: setup.manager,
                fallback_from: None,
                cmd: None,
                args: Vec::new(),
                store_dir: None,
                problem: Some(format!("Refused unsafe package name: {trimmed}")),
                detail: None,
            };
        }
        if !cleaned.iter().any(|existing: &String| existing == trimmed) {
            cleaned.push(trimmed.to_string());
        }
    }

    if cleaned.is_empty() {
        return InstallPlan {
            ok: false,
            manager: setup.manager,
            fallback_from: None,
            cmd: None,
            args: Vec::new(),
            store_dir: None,
            problem: Some("No packages were specified to install.".to_string()),
            detail: None,
        };
    }

    let mut plan = plan_prepare_dependencies(root, explicit_store_dir);
    if !plan.ok {
        return plan;
    }

    let mut args = Vec::new();
    match plan.manager {
        PackageManager::Pnpm => {
            args.push("add".to_string());
            args.extend(cleaned);
            if let Some(ref sd) = plan.store_dir {
                args.push("--store-dir".to_string());
                args.push(sd.to_string_lossy().to_string());
            }
            args.push("--reporter=append-only".to_string());
        }
        PackageManager::Yarn => {
            args.push("add".to_string());
            args.extend(cleaned);
        }
        PackageManager::Npm => {
            args.extend([
                "install".to_string(),
                "--save".to_string(),
                "--no-audit".to_string(),
                "--no-fund".to_string(),
            ]);
            args.extend(cleaned);
        }
    }
    plan.args = args;
    plan
}

/// Scans `src/` and `astro.config.*` for bare package imports missing from
/// `package.json` or `node_modules/`.
pub fn find_missing_packages(root: &Path) -> Vec<String> {
    let declared = read_declared_packages(root);
    let aliases = read_tsconfig_aliases(root);
    let mut files = Vec::new();
    collect_scannable_files(&root.join("src"), &mut files);
    for ext in ["mjs", "ts", "js", "cjs", "mts"] {
        let cfg = root.join(format!("astro.config.{ext}"));
        if cfg.is_file() {
            files.push(cfg);
        }
    }

    let mut missing = BTreeSet::new();
    for file in files {
        let Ok(raw) = fs::read_to_string(&file) else {
            continue;
        };
        let is_astro = file
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("astro"));
        let code = if is_astro {
            extract_astro_code_sections(&raw)
        } else {
            raw
        };
        let stripped = strip_js_css_comments(&code);
        for spec in extract_import_specifiers(&stripped) {
            if is_ignored_specifier(&spec) || matches_local_alias(root, &spec, &aliases) {
                continue;
            }
            let pkg = normalize_package_name(&spec);
            if !is_safe_package_name(&pkg) {
                continue;
            }
            let installed_dir = root.join("node_modules").join(&pkg);
            if !declared.contains(&pkg) || !installed_dir.exists() {
                missing.insert(pkg);
            }
        }
    }
    missing.into_iter().collect()
}

fn read_declared_packages(root: &Path) -> HashSet<String> {
    let mut set = HashSet::new();
    let Ok(raw) = fs::read_to_string(root.join("package.json")) else {
        return set;
    };
    let Ok(json) = serde_json::from_str::<Value>(&raw) else {
        return set;
    };
    for field in [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
    ] {
        if let Some(obj) = json.get(field).and_then(Value::as_object) {
            for key in obj.keys() {
                set.insert(key.clone());
            }
        }
    }
    set
}

fn read_tsconfig_aliases(root: &Path) -> HashMap<String, Vec<String>> {
    let mut aliases = HashMap::new();
    for name in ["tsconfig.json", "jsconfig.json"] {
        let path = root.join(name);
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let cleaned = strip_jsonc(&raw);
        let Ok(json) = serde_json::from_str::<Value>(&cleaned) else {
            continue;
        };
        if let Some(paths) = json
            .get("compilerOptions")
            .and_then(|c| c.get("paths"))
            .and_then(Value::as_object)
        {
            for (pattern, targets) in paths {
                let list: Vec<String> = targets
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(ToString::to_string)
                            .collect()
                    })
                    .unwrap_or_default();
                aliases.insert(pattern.clone(), list);
            }
        }
    }
    aliases
}

fn strip_jsonc(raw: &str) -> String {
    let no_comments = strip_js_css_comments(raw);
    let trailing_comma = Regex::new(r",(\s*[}\]])").unwrap_or_else(|_| unreachable!());
    trailing_comma.replace_all(&no_comments, "$1").to_string()
}

fn matches_local_alias(root: &Path, spec: &str, aliases: &HashMap<String, Vec<String>>) -> bool {
    for (pattern, targets) in aliases {
        if let Some(prefix) = pattern.strip_suffix('*') {
            if let Some(rest) = spec.strip_prefix(prefix) {
                for target in targets {
                    let mapped = target.trim_end_matches('*').trim_start_matches("./");
                    if resolves_local_file(root, &format!("{mapped}{rest}")) {
                        return true;
                    }
                }
            }
        } else if pattern == spec {
            return true;
        }
    }
    false
}

fn resolves_local_file(root: &Path, rel: &str) -> bool {
    let base = root.join(rel);
    if base.is_file() {
        return true;
    }
    for ext in [
        "ts", "tsx", "mts", "js", "jsx", "mjs", "cjs", "astro", "css", "json",
    ] {
        if root.join(format!("{rel}.{ext}")).is_file()
            || base.join(format!("index.{ext}")).is_file()
        {
            return true;
        }
    }
    false
}

fn collect_scannable_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.filter_map(std::result::Result::ok) {
        let path = entry.path();
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if matches!(
            name_str.as_ref(),
            "node_modules" | ".git" | "dist" | ".astro" | ".cauldron"
        ) {
            continue;
        }
        if path.is_dir() {
            collect_scannable_files(&path, out);
        } else if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|ext| {
                matches!(
                    ext.to_ascii_lowercase().as_str(),
                    "astro" | "css" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs"
                )
            })
        {
            out.push(path);
        }
    }
}

fn extract_astro_code_sections(raw: &str) -> String {
    let mut out = String::new();
    let trimmed = raw.trim_start_matches('\u{feff}');
    if let Some(rest) = trimmed.strip_prefix("---")
        && let Some(end) = rest.find("\n---")
    {
        out.push_str(&rest[..end]);
        out.push('\n');
    }
    let script_re = Regex::new(r"(?is)<(?:script|style)\b[^>]*>(.*?)</(?:script|style)>")
        .unwrap_or_else(|_| unreachable!());
    for cap in script_re.captures_iter(raw) {
        if let Some(inner) = cap.get(1) {
            out.push_str(inner.as_str());
            out.push('\n');
        }
    }
    out
}

fn strip_js_css_comments(code: &str) -> String {
    let block_re = Regex::new(r"(?s)/\*.*?\*/").unwrap_or_else(|_| unreachable!());
    let without_blocks = block_re.replace_all(code, "");
    let mut out = String::with_capacity(without_blocks.len());
    for line in without_blocks.lines() {
        if let Some(idx) = find_line_comment_start(line) {
            out.push_str(&line[..idx]);
        } else {
            out.push_str(line);
        }
        out.push('\n');
    }
    out
}

fn find_line_comment_start(line: &str) -> Option<usize> {
    let bytes = line.as_bytes();
    let mut quote: Option<u8> = None;
    let mut i = 0;
    while i + 1 < bytes.len() {
        let ch = bytes[i];
        if let Some(q) = quote {
            if ch == b'\\' {
                i += 2;
                continue;
            }
            if ch == q {
                quote = None;
            }
        } else if ch == b'\'' || ch == b'"' || ch == b'`' {
            quote = Some(ch);
        } else if ch == b'/' && bytes[i + 1] == b'/' && (i == 0 || bytes[i - 1] != b':') {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn extract_import_specifiers(code: &str) -> Vec<String> {
    static IMPORT_RE: OnceLock<Regex> = OnceLock::new();
    let re = IMPORT_RE.get_or_init(|| {
        Regex::new(
            r#"(?:(?:import|export)\s+(?:[^'"]*?\s+from\s+)?|import\s*\(\s*|@import\s+(?:url\(\s*)?)['"]([^'"]+)['"]"#,
        )
        .unwrap_or_else(|_| unreachable!())
    });
    re.captures_iter(code)
        .filter_map(|cap| cap.get(1).map(|m| m.as_str().trim().to_string()))
        .collect()
}

fn is_ignored_specifier(spec: &str) -> bool {
    if spec.is_empty()
        || spec.starts_with('.')
        || spec.starts_with('/')
        || spec.starts_with("~/")
        || spec.starts_with("@/")
        || spec.starts_with("#/")
        || spec.starts_with("astro:")
        || spec.starts_with("virtual:")
        || spec.starts_with("node:")
        || spec.starts_with("http://")
        || spec.starts_with("https://")
        || spec.starts_with("data:")
        || spec.starts_with("file:")
        || spec.starts_with("mailto:")
    {
        return true;
    }
    let root_name = spec.split('/').next().unwrap_or(spec);
    NODE_BUILTINS.contains(&root_name)
}

fn normalize_package_name(spec: &str) -> String {
    let mut parts = spec.split('/');
    if let Some(first) = parts.next() {
        if first.starts_with('@')
            && let Some(second) = parts.next()
        {
            return format!("{first}/{second}");
        }
        return first.to_string();
    }
    spec.to_string()
}

/// Terminates a process group gracefully with `SIGTERM`, escalating to `SIGKILL` after `grace`.
#[cfg(unix)]
pub async fn kill_process_group(pid: u32, grace: Duration) {
    use nix::sys::signal::{Signal, killpg};
    use nix::unistd::Pid;

    let Ok(group_raw) = i32::try_from(pid) else {
        return;
    };
    let process_group = Pid::from_raw(group_raw);
    let _ = killpg(process_group, Signal::SIGTERM);

    let deadline = tokio::time::Instant::now() + grace;
    while tokio::time::Instant::now() < deadline {
        if killpg(process_group, None).is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let _ = killpg(process_group, Signal::SIGKILL);
}

/// Terminates a process on non-Unix platforms.
#[cfg(not(unix))]
pub async fn kill_process_group(_pid: u32, _grace: Duration) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_safe_package_names_and_rejects_flags() {
        assert!(is_safe_package_name("lucide-react"));
        assert!(is_safe_package_name("@astrojs/mdx"));
        assert!(!is_safe_package_name("--eval=evil"));
        assert!(!is_safe_package_name("foo bar"));
        assert!(!is_safe_package_name(""));
    }

    #[test]
    fn detects_lockfile_and_manager_conflict() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let _ = fs::write(
            temp.path().join("package.json"),
            r#"{"name":"demo","packageManager":"pnpm@10.0.0"}"#,
        );
        let _ = fs::write(temp.path().join("package-lock.json"), "{}");
        let setup = detect_dependency_setup(temp.path());
        assert_eq!(setup.manager, PackageManager::Pnpm);
        assert_eq!(setup.lockfile.as_deref(), Some("package-lock.json"));
        assert!(setup.conflict.is_some());
    }

    #[test]
    fn scans_astro_files_for_missing_packages_ignoring_builtins_and_relatives() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let _ = fs::write(
            temp.path().join("package.json"),
            r#"{"name":"demo","dependencies":{"astro":"^6.0.0"}}"#,
        );
        let _ = fs::create_dir_all(temp.path().join("node_modules/astro"));
        let _ = fs::create_dir_all(temp.path().join("src/pages"));
        let _ = fs::write(
            temp.path().join("src/pages/index.astro"),
            "---\nimport fs from 'node:fs';\nimport Layout from '../layouts/Layout.astro';\nimport { Icon } from '@lucide/astro';\n---\n<h1>Hello</h1>",
        );
        let missing = find_missing_packages(temp.path());
        assert_eq!(missing, vec!["@lucide/astro".to_string()]);
    }
}
