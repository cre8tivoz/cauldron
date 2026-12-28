//! Git publishing with pre-publish safety gates, static export, and Cloudflare/Vercel/GitHub Pages deploys.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use cauldron_core::{load_drafts, package_slug, write_file_atomic};
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::build::build_site;
use crate::runtime::{child_path_for_tools, resolve_tool_path, spawn_tool_command};

/// Single entry from `git status --porcelain -z`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitChange {
    /// Two-character porcelain status code.
    pub status: String,
    /// File path (renames formatted as `"from → to"`).
    pub file: String,
}

/// Snapshot of a site folder's Git repository state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoState {
    /// Whether `root` itself is a Git worktree top-level.
    pub is_repo: bool,
    /// Current branch name (`"HEAD"` if detached).
    pub branch: String,
    /// Working-tree changes.
    pub changes: Vec<GitChange>,
    /// Whether a push remote is configured.
    pub has_remote: bool,
    /// Resolved remote name (if any).
    pub remote: Option<String>,
    /// Subject of the latest commit.
    pub last_commit: String,
    /// Number of commits ahead of upstream (or total commits if no upstream yet).
    pub unpushed: u32,
}

/// Options for [`publish_git`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishOptions {
    /// Commit message (required when working tree has uncommitted changes).
    pub message: String,
    /// Whether to push after committing.
    pub push: bool,
    /// Count of unsaved editor buffers (must be `0` to publish).
    #[serde(default)]
    pub unsaved_buffers: usize,
}

/// Result of [`publish_git`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishOutcome {
    /// Whether the operation succeeded.
    pub ok: bool,
    /// Failure summary.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// Additional stderr/log detail.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    /// Number of files committed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub committed: Option<usize>,
    /// Whether a push was completed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pushed: Option<bool>,
    /// Commit summary output.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    /// Push output.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub upload: Option<String>,
    /// Commit message used.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// Result of exporting a built static `dist/` folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticExportResult {
    /// Whether export succeeded.
    pub ok: bool,
    /// Built output folder path.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dist_path: Option<PathBuf>,
    /// Failure explanation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// Build log tail.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub log: Option<String>,
}

/// Result shared by Cloudflare Pages, Vercel, and GitHub Pages deploys.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployResult {
    /// Whether deploy succeeded.
    pub ok: bool,
    /// Live deployment URL when available.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Extra status note.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// True if failure looks like missing CLI sign-in/authentication.
    pub is_auth_error: bool,
    /// Files created during deploy (e.g. `wrangler.toml`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_files: Option<Vec<String>>,
    /// Error summary.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// CLI log tail.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub log: Option<String>,
}

/// Validates a Git ref or remote argument to prevent `--flag` injection or control characters.
pub fn is_safe_git_ref_arg(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && !value
            .chars()
            .any(|c| c.is_whitespace() || (c as u32) <= 0x1F || (c as u32) == 0x7F)
}

/// Validates a GitHub `owner/repo` slug strictly.
pub fn is_safe_github_repo_slug(slug: &str) -> bool {
    static SLUG_RE: OnceLock<Regex> = OnceLock::new();
    let re = SLUG_RE.get_or_init(|| {
        Regex::new(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})/[A-Za-z0-9._-]{1,100}$")
            .unwrap_or_else(|_| unreachable!())
    });
    if !re.is_match(slug) {
        return false;
    }
    let Some((_, repo)) = slug.split_once('/') else {
        return false;
    };
    repo != "." && repo != ".." && !repo.starts_with('-')
}

async fn run_cmd(
    bin: &Path,
    args: &[&str],
    cwd: &Path,
    timeout: Duration,
    extra_env: &[(&str, &str)],
) -> std::result::Result<(bool, String, String), String> {
    let child = spawn_tool_command(bin, args, |cmd| {
        cmd.current_dir(cwd)
            .env("PATH", child_path_for_tools())
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("CI", "1")
            .env("FORCE_COLOR", "0")
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
    })
    .map_err(|err| format!("Failed to start {}: {err}", bin.display()))?;

    let output = tokio::time::timeout(timeout, child.wait_with_output())
        .await
        .map_err(|_| format!("Command timed out after {}s.", timeout.as_secs()))?
        .map_err(|err| format!("Failed to start {}: {err}", bin.display()))?;

    Ok((
        output.status.success(),
        String::from_utf8_lossy(&output.stdout).to_string(),
        String::from_utf8_lossy(&output.stderr).to_string(),
    ))
}

fn parse_porcelain_z(raw: &str) -> Vec<GitChange> {
    let entries: Vec<&str> = raw.split('\0').filter(|s| !s.is_empty()).collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < entries.len() {
        let entry = entries[i];
        let bytes = entry.as_bytes();
        if bytes.len() < 4 {
            i += 1;
            continue;
        }
        let x = bytes[0];
        let y = bytes[1];
        let status = entry.get(..2).unwrap_or("").trim().to_string();
        let file = entry.get(3..).unwrap_or("");
        if (matches!(x, b'R' | b'C') || matches!(y, b'R' | b'C')) && i + 1 < entries.len() {
            let from = entries[i + 1];
            out.push(GitChange {
                status,
                file: format!("{from} → {file}"),
            });
            i += 2;
            continue;
        }
        out.push(GitChange {
            status,
            file: file.to_string(),
        });
        i += 1;
    }
    out
}

/// Inspects Git repository status, branch, remote resolution, and unpushed commit count.
#[allow(clippy::too_many_lines)]
pub async fn repo_state(root: &Path) -> RepoState {
    let empty = RepoState {
        is_repo: false,
        branch: String::new(),
        changes: Vec::new(),
        has_remote: false,
        remote: None,
        last_commit: String::new(),
        unpushed: 0,
    };

    let Some(git) = resolve_tool_path("git") else {
        return empty;
    };

    let Ok((ok, top_out, _)) = run_cmd(
        &git,
        &["rev-parse", "--show-toplevel"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    else {
        return empty;
    };
    if !ok {
        return empty;
    }

    let canon_root = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let canon_top =
        fs::canonicalize(top_out.trim()).unwrap_or_else(|_| PathBuf::from(top_out.trim()));
    if canon_root != canon_top {
        return empty;
    }

    let branch = match run_cmd(
        &git,
        &["rev-parse", "--abbrev-ref", "HEAD"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    {
        Ok((true, out, _)) => out.trim().to_string(),
        _ => run_cmd(
            &git,
            &["symbolic-ref", "--short", "HEAD"],
            root,
            Duration::from_secs(10),
            &[],
        )
        .await
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.trim().to_string())
        .unwrap_or_default(),
    };

    let changes = run_cmd(
        &git,
        &["status", "--porcelain", "-z"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    .ok()
    .filter(|(ok, _, _)| *ok)
    .map(|(_, out, _)| parse_porcelain_z(&out))
    .unwrap_or_default();

    let remotes: Vec<String> = run_cmd(&git, &["remote"], root, Duration::from_secs(10), &[])
        .await
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| {
            out.lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default();

    let remote = resolve_push_remote(&git, root, &branch, &remotes).await;

    let last_commit = run_cmd(
        &git,
        &["log", "-1", "--pretty=%s"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    .ok()
    .filter(|(ok, _, _)| *ok)
    .map(|(_, out, _)| out.trim().to_string())
    .unwrap_or_default();

    let has_upstream = run_cmd(
        &git,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    .is_ok_and(|(ok, _, _)| ok);

    let unpushed = if has_upstream {
        run_cmd(
            &git,
            &["rev-list", "--count", "@{u}..HEAD"],
            root,
            Duration::from_secs(10),
            &[],
        )
        .await
        .ok()
        .filter(|(ok, _, _)| *ok)
        .and_then(|(_, out, _)| out.trim().parse::<u32>().ok())
        .unwrap_or(0)
    } else if remote.is_some() && !branch.is_empty() && branch != "HEAD" {
        run_cmd(
            &git,
            &["rev-list", "--count", "HEAD"],
            root,
            Duration::from_secs(10),
            &[],
        )
        .await
        .ok()
        .filter(|(ok, _, _)| *ok)
        .and_then(|(_, out, _)| out.trim().parse::<u32>().ok())
        .unwrap_or(0)
    } else {
        0
    };

    RepoState {
        is_repo: true,
        branch,
        changes,
        has_remote: remote.is_some(),
        remote,
        last_commit,
        unpushed,
    }
}

async fn resolve_push_remote(
    git: &Path,
    root: &Path,
    branch: &str,
    remotes: &[String],
) -> Option<String> {
    let config_keys = [
        format!("branch.{branch}.pushRemote"),
        "remote.pushDefault".to_string(),
        format!("branch.{branch}.remote"),
    ];
    for key in &config_keys {
        if let Ok((true, out, _)) = run_cmd(
            git,
            &["config", "--get", key],
            root,
            Duration::from_secs(5),
            &[],
        )
        .await
        {
            let trimmed = out.trim();
            if !trimmed.is_empty() && remotes.iter().any(|r| r == trimmed) {
                return Some(trimmed.to_string());
            }
        }
    }
    if remotes.iter().any(|r| r == "origin") {
        Some("origin".to_string())
    } else if remotes.len() == 1 {
        remotes.first().cloned()
    } else {
        None
    }
}

/// Validates all 5 pre-publish safety gates before committing/pushing.
///
/// # Errors
/// Returns an actionable message if any gate fails (not a repo, unsaved buffers, recovery drafts,
/// no changes to publish, or empty commit message).
pub fn check_publish_preconditions(
    state: &RepoState,
    options: &PublishOptions,
    user_data_dir: &Path,
    root: &Path,
) -> std::result::Result<(), String> {
    if !state.is_repo {
        return Err("This site folder is not a Git repository.".to_string());
    }
    if options.unsaved_buffers > 0 {
        return Err("Save or discard unsaved edits before publishing.".to_string());
    }
    let root_str = root.to_string_lossy();
    let drafts = load_drafts(user_data_dir, &root_str);
    if let Some(problem) = drafts.problem {
        return Err(format!("Could not verify crash-recovery drafts: {problem}"));
    }
    if !drafts.drafts.is_empty() {
        return Err("Restore or discard unsaved recovery drafts before publishing.".to_string());
    }
    if state.changes.is_empty() && state.unpushed == 0 {
        return Err("There are no local changes or unpushed commits to publish.".to_string());
    }
    if !state.changes.is_empty() && options.message.trim().is_empty() {
        return Err("Enter a short commit message describing your changes.".to_string());
    }
    Ok(())
}

/// Commits and optionally pushes changes after checking all 5 pre-publish gates.
#[allow(clippy::too_many_lines)]
pub async fn publish_git(
    root: &Path,
    user_data_dir: &Path,
    options: &PublishOptions,
) -> PublishOutcome {
    let state = repo_state(root).await;
    if let Err(problem) = check_publish_preconditions(&state, options, user_data_dir, root) {
        return PublishOutcome {
            ok: false,
            problem: Some(problem),
            details: None,
            committed: None,
            pushed: None,
            commit: None,
            upload: None,
            message: None,
        };
    }

    let Some(git) = resolve_tool_path("git") else {
        return PublishOutcome {
            ok: false,
            problem: Some("Git is not installed or could not be found on PATH.".to_string()),
            details: None,
            committed: None,
            pushed: None,
            commit: None,
            upload: None,
            message: None,
        };
    };

    let mut committed = 0usize;
    let mut commit_output = String::new();
    if !state.changes.is_empty() {
        if let Err(err) | Ok((false, _, err)) =
            run_cmd(&git, &["add", "-A"], root, Duration::from_secs(60), &[]).await
        {
            return PublishOutcome {
                ok: false,
                problem: Some("git add failed.".to_string()),
                details: Some(err),
                committed: Some(0),
                pushed: Some(false),
                commit: None,
                upload: None,
                message: None,
            };
        }
        match run_cmd(
            &git,
            &["commit", "-m", options.message.trim()],
            root,
            Duration::from_secs(60),
            &[],
        )
        .await
        {
            Ok((true, out, _)) => {
                committed = state.changes.len();
                commit_output = out.trim().to_string();
            }
            Ok((false, out, err)) => {
                return PublishOutcome {
                    ok: false,
                    problem: Some("git commit failed.".to_string()),
                    details: Some(format!("{out}\n{err}").trim().to_string()),
                    committed: Some(0),
                    pushed: Some(false),
                    commit: None,
                    upload: None,
                    message: None,
                };
            }
            Err(err) => {
                return PublishOutcome {
                    ok: false,
                    problem: Some(err),
                    details: None,
                    committed: Some(0),
                    pushed: Some(false),
                    commit: None,
                    upload: None,
                    message: None,
                };
            }
        }
    }

    if !options.push {
        return PublishOutcome {
            ok: true,
            problem: None,
            details: None,
            committed: Some(committed),
            pushed: Some(false),
            commit: Some(commit_output),
            upload: Some(String::new()),
            message: Some(options.message.trim().to_string()),
        };
    }

    let has_upstream = run_cmd(
        &git,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    .is_ok_and(|(ok, _, _)| ok);

    let push_res = if has_upstream {
        run_cmd(&git, &["push"], root, Duration::from_secs(60), &[]).await
    } else {
        let Some(ref remote) = state.remote else {
            return PublishOutcome {
                ok: false,
                problem: Some("No Git remote is configured for push.".to_string()),
                details: None,
                committed: Some(committed),
                pushed: Some(false),
                commit: Some(commit_output),
                upload: None,
                message: Some(options.message.trim().to_string()),
            };
        };
        if state.branch == "HEAD"
            || !is_safe_git_ref_arg(remote)
            || !is_safe_git_ref_arg(&state.branch)
        {
            return PublishOutcome {
                ok: false,
                problem: Some(
                    "Cannot push from a detached HEAD or unsafe branch/remote name.".to_string(),
                ),
                details: None,
                committed: Some(committed),
                pushed: Some(false),
                commit: Some(commit_output),
                upload: None,
                message: Some(options.message.trim().to_string()),
            };
        }
        run_cmd(
            &git,
            &["push", "--set-upstream", "--", remote, &state.branch],
            root,
            Duration::from_secs(60),
            &[],
        )
        .await
    };

    match push_res {
        Ok((true, out, err)) => PublishOutcome {
            ok: true,
            problem: None,
            details: None,
            committed: Some(committed),
            pushed: Some(true),
            commit: Some(commit_output),
            upload: Some(format!("{out}\n{err}").trim().to_string()),
            message: Some(options.message.trim().to_string()),
        },
        Ok((false, out, err)) => PublishOutcome {
            ok: false,
            problem: Some("git push failed.".to_string()),
            details: Some(format!("{out}\n{err}").trim().to_string()),
            committed: Some(committed),
            pushed: Some(false),
            commit: Some(commit_output),
            upload: None,
            message: Some(options.message.trim().to_string()),
        },
        Err(err) => PublishOutcome {
            ok: false,
            problem: Some(err),
            details: None,
            committed: Some(committed),
            pushed: Some(false),
            commit: Some(commit_output),
            upload: None,
            message: Some(options.message.trim().to_string()),
        },
    }
}

/// Builds the Astro site into its output `dist/` folder for static hosting.
pub async fn export_static_site(root: &Path) -> StaticExportResult {
    match build_site(root).await {
        Ok(res) if res.ok && res.dist.is_dir() => StaticExportResult {
            ok: true,
            dist_path: Some(res.dist),
            problem: None,
            log: Some(res.log),
        },
        Ok(res) => StaticExportResult {
            ok: false,
            dist_path: None,
            problem: Some("Site build failed before export.".to_string()),
            log: Some(res.log),
        },
        Err(err) => StaticExportResult {
            ok: false,
            dist_path: None,
            problem: Some(err.to_string()),
            log: None,
        },
    }
}

fn prefix_root_relative_url(url: &str, base: &str) -> String {
    if !url.starts_with('/') || url.starts_with("//") {
        return url.to_string();
    }
    if url == base || url.starts_with(&format!("{base}/")) {
        return url.to_string();
    }
    format!("{base}{url}")
}

fn rewrite_srcset_value(raw: &str, base: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 16);
    let mut pos = 0;
    let bytes = raw.as_bytes();

    while pos < bytes.len() {
        // Preserve leading ASCII whitespace and separating commas verbatim.
        let sep_start = pos;
        while pos < bytes.len() && (bytes[pos].is_ascii_whitespace() || bytes[pos] == b',') {
            pos += 1;
        }
        out.push_str(&raw[sep_start..pos]);
        if pos >= bytes.len() {
            break;
        }

        // Read URL token up to whitespace. Note: per HTML srcset parsing, a comma
        // inside a URL (e.g. `data:image/png;base64,AAAA`) is part of the URL;
        // only trailing commas immediately before whitespace/end end a descriptor-less candidate.
        let url_start = pos;
        while pos < bytes.len() && !bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        let token = &raw[url_start..pos];
        let trimmed_url = token.trim_end_matches(',');
        let trailing_commas = &token[trimmed_url.len()..];
        let has_trailing_comma = !trailing_commas.is_empty();

        out.push_str(&prefix_root_relative_url(trimmed_url, base));
        out.push_str(trailing_commas);

        if has_trailing_comma {
            continue;
        }

        // Otherwise copy the optional descriptor verbatim up to the next separating comma.
        let desc_start = pos;
        while pos < bytes.len() && bytes[pos] != b',' {
            pos += 1;
        }
        out.push_str(&raw[desc_start..pos]);
    }
    out
}

/// Rewrites root-relative asset/link paths in HTML/CSS for project-subpath GitHub Pages (`/<repo>/`).
pub fn rewrite_github_pages_base(content: &str, repo_name: &str, is_css: bool) -> String {
    let base = format!("/{}", repo_name.trim_matches('/'));
    if base == "/" {
        return content.to_string();
    }
    if is_css {
        static CSS_URL_RE: OnceLock<Regex> = OnceLock::new();
        let re = CSS_URL_RE.get_or_init(|| {
            Regex::new(r#"url\(\s*(['"]?)(/[^)'"]*)"#).unwrap_or_else(|_| unreachable!())
        });
        re.replace_all(content, |caps: &regex::Captures<'_>| {
            let quote = caps.get(1).map_or("", |m| m.as_str());
            let url = caps.get(2).map_or("", |m| m.as_str());
            format!("url({quote}{}", prefix_root_relative_url(url, &base))
        })
        .to_string()
    } else {
        static ATTR_RE: OnceLock<Regex> = OnceLock::new();
        static SRCSET_RE: OnceLock<Regex> = OnceLock::new();
        let attr_re = ATTR_RE.get_or_init(|| {
            Regex::new(r#"\b(href|src|action|poster)\s*=\s*(["'])(/[^"']*)"#)
                .unwrap_or_else(|_| unreachable!())
        });
        let pass1 = attr_re.replace_all(content, |caps: &regex::Captures<'_>| {
            let attr = caps.get(1).map_or("", |m| m.as_str());
            let quote = caps.get(2).map_or("", |m| m.as_str());
            let url = caps.get(3).map_or("", |m| m.as_str());
            format!("{attr}={quote}{}", prefix_root_relative_url(url, &base))
        });
        let srcset_re = SRCSET_RE.get_or_init(|| {
            Regex::new(r#"\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')"#)
                .unwrap_or_else(|_| unreachable!())
        });
        srcset_re
            .replace_all(&pass1, |caps: &regex::Captures<'_>| {
                let (quote, raw) = if let Some(m) = caps.get(1) {
                    ('"', m.as_str())
                } else {
                    ('\'', caps.get(2).map_or("", |m| m.as_str()))
                };
                let rewritten = rewrite_srcset_value(raw, &base);
                format!("srcset={quote}{rewritten}{quote}")
            })
            .to_string()
    }
}

/// Deploys the built `dist/` folder to Cloudflare Pages via `wrangler`.
#[allow(clippy::too_many_lines)]
pub async fn deploy_cloudflare_pages(
    root: &Path,
    project_name: Option<&str>,
    write_wrangler_config: bool,
) -> DeployResult {
    let build = match build_site(root).await {
        Ok(b) if b.ok && b.dist.join("index.html").is_file() => b,
        Ok(b) => {
            return DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: false,
                created_files: None,
                problem: Some("Site build failed or produced no index.html.".to_string()),
                log: Some(b.log),
            };
        }
        Err(err) => {
            return DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: false,
                created_files: None,
                problem: Some(err.to_string()),
                log: None,
            };
        }
    };

    let slug = project_name
        .map(package_slug)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            root.file_name()
                .and_then(|n| n.to_str())
                .map(package_slug)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| "cauldron-site".to_string());

    let out_rel = build
        .dist
        .strip_prefix(root)
        .map_or_else(|_| "dist".to_string(), |p| p.to_string_lossy().to_string());

    let mut created_files = Vec::new();
    if write_wrangler_config {
        let cfg = root.join("wrangler.toml");
        if !cfg.exists() {
            let content = format!(
                "name = \"{slug}\"\ncompatibility_date = \"2026-11-09\"\npages_build_output_dir = \"{out_rel}\"\n"
            );
            if write_file_atomic(&cfg, &content).is_ok() {
                created_files.push("wrangler.toml".to_string());
            }
        }
    }

    let Some(wrangler) = resolve_tool_path("wrangler") else {
        return DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: false,
            created_files: if created_files.is_empty() {
                None
            } else {
                Some(created_files)
            },
            problem: Some("Wrangler CLI was not found on PATH. Install Wrangler and sign in with `wrangler login`.".to_string()),
            log: None,
        };
    };

    let res = run_cmd(
        &wrangler,
        &[
            "pages",
            "deploy",
            &out_rel,
            "--project-name",
            &slug,
            "--branch",
            "main",
        ],
        root,
        Duration::from_secs(120),
        &[],
    )
    .await;

    match res {
        Ok((true, out, err)) => {
            let combined = format!("{out}\n{err}");
            let url = extract_matching_url(&combined, r"https://[A-Za-z0-9.-]+\.pages\.dev[^\s]*");
            DeployResult {
                ok: true,
                url,
                note: None,
                is_auth_error: false,
                created_files: if created_files.is_empty() {
                    None
                } else {
                    Some(created_files)
                },
                problem: None,
                log: Some(combined),
            }
        }
        Ok((false, out, err)) => {
            let combined = format!("{out}\n{err}");
            let lower = combined.to_ascii_lowercase();
            let is_auth = lower.contains("cloudflare_api_token")
                || lower.contains("wrangler login")
                || lower.contains("unauthorized")
                || lower.contains("401");
            DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: is_auth,
                created_files: if created_files.is_empty() {
                    None
                } else {
                    Some(created_files)
                },
                problem: Some("Cloudflare Pages deploy failed.".to_string()),
                log: Some(combined),
            }
        }
        Err(problem) => DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: false,
            created_files: None,
            problem: Some(problem),
            log: None,
        },
    }
}

struct TempDirCleanup(PathBuf);

impl Drop for TempDirCleanup {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn create_unique_temp_dir(prefix: &str) -> std::io::Result<PathBuf> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let base = std::env::temp_dir();
    let pid = std::process::id();
    for _ in 0..32 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = base.join(format!("{prefix}{pid}-{nanos}-{seq}"));
        match fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(err) => return Err(err),
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "Could not create a unique temporary staging directory.",
    ))
}

fn copy_dir_recursive_no_symlinks(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if file_type.is_symlink() {
            continue;
        }
        let target = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive_no_symlinks(&entry.path(), &target)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn stage_vercel_dist(
    dist: &Path,
    root: &Path,
    project_name: Option<&str>,
) -> std::io::Result<(TempDirCleanup, PathBuf)> {
    let slug = slug_for_site(root, project_name);
    let staging_parent = create_unique_temp_dir("cauldron-vercel-")?;
    let guard = TempDirCleanup(staging_parent.clone());
    let staging_dir = staging_parent.join(slug);
    copy_dir_recursive_no_symlinks(dist, &staging_dir)?;
    Ok((guard, staging_dir))
}

fn vercel_deploy_result(res: std::result::Result<(bool, String, String), String>) -> DeployResult {
    match res {
        Ok((true, out, err)) => {
            let combined = format!("{out}\n{err}");
            let url = extract_matching_url(&combined, r"https://[A-Za-z0-9.-]+\.vercel\.app[^\s]*");
            DeployResult {
                ok: true,
                url,
                note: None,
                is_auth_error: false,
                created_files: None,
                problem: None,
                log: Some(combined),
            }
        }
        Ok((false, out, err)) => {
            let combined = format!("{out}\n{err}");
            let lower = combined.to_ascii_lowercase();
            DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: lower.contains("not authenticated")
                    || lower.contains("vercel login"),
                created_files: None,
                problem: Some("Vercel deploy failed.".to_string()),
                log: Some(combined),
            }
        }
        Err(problem) => DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: false,
            created_files: None,
            problem: Some(problem),
            log: None,
        },
    }
}

fn deploy_error(problem: String, log: Option<String>) -> DeployResult {
    DeployResult {
        ok: false,
        url: None,
        note: None,
        is_auth_error: false,
        created_files: None,
        problem: Some(problem),
        log,
    }
}

/// Deploys the built `dist/` folder to Vercel via the `vercel` CLI, staging under `project_name` slug.
pub async fn deploy_vercel(root: &Path, project_name: Option<&str>) -> DeployResult {
    let build = match build_site(root).await {
        Ok(b) if b.ok && b.dist.join("index.html").is_file() => b,
        Ok(b) => {
            return deploy_error(
                "Site build failed or produced no index.html.".to_string(),
                Some(b.log),
            );
        }
        Err(err) => return deploy_error(err.to_string(), None),
    };

    let Some(vercel) = resolve_tool_path("vercel") else {
        return deploy_error(
            "Vercel CLI was not found on PATH. Install it and sign in with `vercel login`."
                .to_string(),
            None,
        );
    };

    let (staging_guard, staging_dir) = match stage_vercel_dist(&build.dist, root, project_name) {
        Ok(staged) => staged,
        Err(err) => {
            return deploy_error(
                format!("Could not stage build output for Vercel: {err}"),
                None,
            );
        }
    };

    let staging_str = staging_dir.to_string_lossy().to_string();
    let res = run_cmd(
        &vercel,
        &["deploy", &staging_str, "--prod", "--yes"],
        &staging_guard.0,
        Duration::from_secs(180),
        &[("VERCEL_TELEMETRY_DISABLED", "1")],
    )
    .await;
    drop(staging_guard);

    vercel_deploy_result(res)
}

fn parse_github_repo_from_remote(url: &str) -> Option<String> {
    let trimmed = url.trim().trim_end_matches('/');
    let path_part = trimmed
        .strip_prefix("https://github.com/")
        .or_else(|| trimmed.strip_prefix("http://github.com/"))
        .or_else(|| trimmed.strip_prefix("ssh://git@github.com/"))
        .or_else(|| trimmed.strip_prefix("git@github.com:"))?;
    let clean = path_part.strip_suffix(".git").unwrap_or(path_part);
    is_safe_github_repo_slug(clean).then(|| clean.to_string())
}

fn slug_for_site(root: &Path, preferred: Option<&str>) -> String {
    let raw = preferred
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| root.file_name().and_then(|n| n.to_str()))
        .unwrap_or("cauldron-site");
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !slug.is_empty() {
            slug.push('-');
            prev_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty() {
        "cauldron-site".to_string()
    } else {
        trimmed.to_string()
    }
}

fn resolve_github_repo_target(
    root: &Path,
    input: Option<&str>,
    remote_url: Option<&str>,
    gh_login: Option<&str>,
) -> Result<String, String> {
    if let Some(raw) = input.map(str::trim).filter(|s| !s.is_empty())
        && is_safe_github_repo_slug(raw)
    {
        return Ok(raw.to_string());
    }
    if let Some(remote) = remote_url
        && let Some(parsed) = parse_github_repo_from_remote(remote)
    {
        return Ok(parsed);
    }
    if let Some(login) = gh_login.map(str::trim).filter(|s| !s.is_empty()) {
        let name = slug_for_site(root, input);
        let candidate = format!("{login}/{name}");
        if is_safe_github_repo_slug(&candidate) {
            return Ok(candidate);
        }
        return Err(format!("Invalid GitHub repository slug: {candidate}"));
    }
    Err("Could not determine the GitHub repository name for this site.".to_string())
}

fn shell_quote_posix(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ft = entry.file_type()?;
        if ft.is_symlink() {
            continue;
        }
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if ft.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else if ft.is_file() {
            fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

fn rewrite_dir_base(dir: &Path, repo_short: &str) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            rewrite_dir_base(&path, repo_short);
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            let is_css = ext.eq_ignore_ascii_case("css");
            let is_html = ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm");
            if (is_css || is_html)
                && let Ok(src) = fs::read_to_string(&path)
            {
                let next = rewrite_github_pages_base(&src, repo_short, is_css);
                if next != src {
                    let _ = fs::write(&path, next);
                }
            }
        }
    }
}

struct StagingDirGuard(std::path::PathBuf);

impl StagingDirGuard {
    fn create() -> std::io::Result<Self> {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0_u128, |d| d.as_nanos());
        let dir =
            std::env::temp_dir().join(format!("cauldron-ghpages-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir)?;
        Ok(Self(dir))
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for StagingDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn fail_deploy(is_auth_error: bool, problem: String, log: Option<String>) -> DeployResult {
    DeployResult {
        ok: false,
        url: None,
        note: None,
        is_auth_error,
        created_files: None,
        problem: Some(problem),
        log,
    }
}

/// Builds, pushes to `gh-pages`, and configures GitHub Pages for the site.
#[allow(clippy::too_many_lines)]
pub async fn deploy_github_pages(root: &Path, repo_name: Option<&str>) -> DeployResult {
    let Some(gh) = resolve_tool_path("gh") else {
        return fail_deploy(
            true,
            "GitHub CLI (`gh`) was not found on PATH.".to_string(),
            None,
        );
    };
    let Some(git) = resolve_tool_path("git") else {
        return fail_deploy(false, "Git was not found on PATH.".to_string(), None);
    };

    match run_cmd(&gh, &["auth", "status"], root, Duration::from_secs(15), &[]).await {
        Ok((true, _, _)) => {}
        Ok((false, out, err)) => {
            return fail_deploy(
                true,
                "Sign in with `gh auth login` before deploying to GitHub Pages.".to_string(),
                Some(format!("{out}\n{err}")),
            );
        }
        Err(problem) => return fail_deploy(true, problem, None),
    }

    let remote_url = if root.join(".git").exists() {
        run_cmd(
            &git,
            &["remote", "get-url", "origin"],
            root,
            Duration::from_secs(10),
            &[],
        )
        .await
        .ok()
        .and_then(|(ok, out, _)| ok.then(|| out.trim().to_string()))
    } else {
        None
    };

    let gh_login = if repo_name
        .map(str::trim)
        .is_some_and(is_safe_github_repo_slug)
        || remote_url
            .as_deref()
            .and_then(parse_github_repo_from_remote)
            .is_some()
    {
        None
    } else {
        match run_cmd(
            &gh,
            &["api", "user", "--jq", ".login"],
            root,
            Duration::from_secs(15),
            &[],
        )
        .await
        {
            Ok((true, out, _)) if !out.trim().is_empty() => Some(out.trim().to_string()),
            Ok((_, out, err)) => {
                return fail_deploy(
                    true,
                    "Could not read your GitHub username from `gh`.".to_string(),
                    Some(format!("{out}\n{err}")),
                );
            }
            Err(problem) => return fail_deploy(true, problem, None),
        }
    };

    let repo_slug = match resolve_github_repo_target(
        root,
        repo_name,
        remote_url.as_deref(),
        gh_login.as_deref(),
    ) {
        Ok(slug) => slug,
        Err(problem) => return fail_deploy(false, problem, None),
    };

    let build = match build_site(root).await {
        Ok(b) if b.ok && b.dist.join("index.html").is_file() => b,
        Ok(b) => {
            return fail_deploy(
                false,
                "Site build failed or produced no index.html.".to_string(),
                Some(b.log),
            );
        }
        Err(err) => return fail_deploy(false, err.to_string(), None),
    };

    let mut logs = vec![build.log];

    let view_ok = run_cmd(
        &gh,
        &["repo", "view", &repo_slug, "--json", "nameWithOwner"],
        root,
        Duration::from_secs(15),
        &[],
    )
    .await
    .is_ok_and(|(ok, _, _)| ok);
    if !view_ok {
        match run_cmd(
            &gh,
            &["repo", "create", &repo_slug, "--public"],
            root,
            Duration::from_secs(30),
            &[],
        )
        .await
        {
            Ok((true, out, _)) => {
                if !out.trim().is_empty() {
                    logs.push(out.trim().to_string());
                }
            }
            Ok((false, out, err)) => {
                logs.push(format!("{out}\n{err}"));
                return fail_deploy(
                    false,
                    format!("Could not create GitHub repository {repo_slug}."),
                    Some(logs.join("\n")),
                );
            }
            Err(problem) => return fail_deploy(false, problem, Some(logs.join("\n"))),
        }
    }

    let (owner, repo_short) = repo_slug
        .split_once('/')
        .unwrap_or(("", repo_slug.as_str()));
    let is_user_root_site = repo_short.eq_ignore_ascii_case(&format!("{owner}.github.io"));
    let has_cname = build.dist.join("CNAME").exists() || root.join("public/CNAME").exists();

    let staging = match StagingDirGuard::create() {
        Ok(dir) => dir,
        Err(err) => {
            return fail_deploy(
                false,
                format!("Could not create temporary deploy folder: {err}"),
                Some(logs.join("\n")),
            );
        }
    };
    if let Err(err) = copy_dir_recursive(&build.dist, staging.path()) {
        return fail_deploy(
            false,
            format!("Could not copy built site files: {err}"),
            Some(logs.join("\n")),
        );
    }
    if !is_user_root_site && !has_cname {
        rewrite_dir_base(staging.path(), repo_short);
    }
    if let Err(err) = fs::write(staging.path().join(".nojekyll"), "") {
        return fail_deploy(
            false,
            format!("Could not prepare .nojekyll marker: {err}"),
            Some(logs.join("\n")),
        );
    }

    let cred_helper = format!(
        "credential.helper=!{} auth git-credential",
        shell_quote_posix(&gh.to_string_lossy())
    );
    let remote_push_url = format!("https://github.com/{repo_slug}.git");
    let git_steps: Vec<Vec<String>> = vec![
        vec!["init".into(), "-b".into(), "gh-pages".into()],
        vec!["config".into(), "user.name".into(), "Cauldron".into()],
        vec![
            "config".into(),
            "user.email".into(),
            "cauldron@users.noreply.github.com".into(),
        ],
        vec!["add".into(), "-A".into()],
        vec![
            "commit".into(),
            "-m".into(),
            "Deploy static site to GitHub Pages".into(),
        ],
        vec![
            "-c".into(),
            "credential.helper=".into(),
            "-c".into(),
            cred_helper,
            "push".into(),
            "--force".into(),
            remote_push_url,
            "gh-pages".into(),
        ],
    ];
    for step in &git_steps {
        let args: Vec<&str> = step.iter().map(String::as_str).collect();
        match run_cmd(&git, &args, staging.path(), Duration::from_secs(60), &[]).await {
            Ok((true, _, _)) => {}
            Ok((false, out, err)) => {
                logs.push(format!("{out}\n{err}"));
                return fail_deploy(
                    false,
                    "Failed to push built site to the gh-pages branch.".to_string(),
                    Some(logs.join("\n")),
                );
            }
            Err(problem) => return fail_deploy(false, problem, Some(logs.join("\n"))),
        }
    }

    let pages_endpoint = format!("repos/{repo_slug}/pages");
    let mut pages_url = format!("https://{owner}.github.io/{repo_short}/");
    if is_user_root_site {
        pages_url = format!("https://{owner}.github.io/");
    }

    let pages_get = run_cmd(
        &gh,
        &["api", &pages_endpoint],
        root,
        Duration::from_secs(15),
        &[],
    )
    .await;
    match pages_get {
        Ok((true, out, _)) => {
            let parsed = serde_json::from_str::<serde_json::Value>(&out).ok();
            if let Some(ref val) = parsed {
                if let Some(u) = val.get("html_url").and_then(serde_json::Value::as_str) {
                    pages_url = u.to_string();
                }
                let wrong_source = val.get("build_type").and_then(serde_json::Value::as_str)
                    == Some("workflow")
                    || val
                        .pointer("/source/branch")
                        .and_then(serde_json::Value::as_str)
                        != Some("gh-pages")
                    || val
                        .pointer("/source/path")
                        .and_then(serde_json::Value::as_str)
                        != Some("/");
                if wrong_source {
                    match run_cmd(
                        &gh,
                        &[
                            "api",
                            "-X",
                            "PUT",
                            &pages_endpoint,
                            "-f",
                            "build_type=legacy",
                            "-f",
                            "source[branch]=gh-pages",
                            "-f",
                            "source[path]=/",
                        ],
                        root,
                        Duration::from_secs(20),
                        &[],
                    )
                    .await
                    {
                        Ok((true, upd_out, _)) => {
                            if let Ok(upd_val) = serde_json::from_str::<serde_json::Value>(&upd_out)
                                && let Some(u) =
                                    upd_val.get("html_url").and_then(serde_json::Value::as_str)
                            {
                                pages_url = u.to_string();
                            }
                        }
                        Ok((false, uout, uerr)) => {
                            logs.push(format!("{uout}\n{uerr}"));
                            return fail_deploy(
                                false,
                                "Pushed files, but could not configure GitHub Pages source."
                                    .to_string(),
                                Some(logs.join("\n")),
                            );
                        }
                        Err(problem) => return fail_deploy(false, problem, Some(logs.join("\n"))),
                    }
                }
            }
        }
        Ok((false, _, _)) => {
            match run_cmd(
                &gh,
                &[
                    "api",
                    "-X",
                    "POST",
                    &pages_endpoint,
                    "-f",
                    "build_type=legacy",
                    "-f",
                    "source[branch]=gh-pages",
                    "-f",
                    "source[path]=/",
                ],
                root,
                Duration::from_secs(20),
                &[],
            )
            .await
            {
                Ok((true, post_out, _)) => {
                    if let Ok(post_val) = serde_json::from_str::<serde_json::Value>(&post_out)
                        && let Some(u) =
                            post_val.get("html_url").and_then(serde_json::Value::as_str)
                    {
                        pages_url = u.to_string();
                    }
                }
                Ok((false, pout, perr)) => {
                    logs.push(format!("{pout}\n{perr}"));
                    return fail_deploy(
                        false,
                        "Pushed files, but could not enable GitHub Pages.".to_string(),
                        Some(logs.join("\n")),
                    );
                }
                Err(problem) => return fail_deploy(false, problem, Some(logs.join("\n"))),
            }
        }
        Err(problem) => return fail_deploy(false, problem, Some(logs.join("\n"))),
    }

    DeployResult {
        ok: true,
        url: Some(pages_url),
        note: Some(format!(
            "Deployed {repo_slug} to GitHub Pages (gh-pages branch)."
        )),
        is_auth_error: false,
        created_files: None,
        problem: None,
        log: Some(logs.join("\n")),
    }
}

fn extract_matching_url(text: &str, pattern: &str) -> Option<String> {
    let re = Regex::new(pattern).ok()?;
    re.find(text).map(|m| m.as_str().to_string())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn resolves_github_repo_targets_from_site_name_remote_or_slug() {
        assert_eq!(
            parse_github_repo_from_remote("https://github.com/cre8tivoz/my-site.git").as_deref(),
            Some("cre8tivoz/my-site")
        );
        assert_eq!(
            parse_github_repo_from_remote("git@github.com:cre8tivoz/my-site.git").as_deref(),
            Some("cre8tivoz/my-site")
        );
        assert_eq!(
            slug_for_site(Path::new("/tmp/My Cool Site"), Some("My Site!")),
            "my-site"
        );
        assert_eq!(
            resolve_github_repo_target(
                Path::new("/tmp/my-site"),
                Some("my-site"),
                None,
                Some("cre8tivoz")
            )
            .unwrap(),
            "cre8tivoz/my-site"
        );
        assert_eq!(
            resolve_github_repo_target(
                Path::new("/tmp/my-site"),
                Some("owner/explicit"),
                None,
                Some("cre8tivoz")
            )
            .unwrap(),
            "owner/explicit"
        );
    }

    #[test]
    fn validates_git_refs_and_github_slugs() {
        assert!(is_safe_git_ref_arg("origin"));
        assert!(is_safe_git_ref_arg("rusty-cauldron-m3-tauri-shell"));
        assert!(!is_safe_git_ref_arg("--upload-pack=evil"));
        assert!(!is_safe_git_ref_arg("bad branch"));

        assert!(is_safe_github_repo_slug("cre8tivoz/cauldron"));
        assert!(!is_safe_github_repo_slug("cre8tivoz/.."));
        assert!(!is_safe_github_repo_slug("-bad/repo"));
    }

    #[test]
    fn rewrites_github_pages_root_relative_paths() {
        let html = r#"<link href="/styles.css"><link href="/my-site/already.css"><img src="/images/a.webp" srcset="data:image/png;base64,AAAA 1x, /img-1x.webp 1x, /my-site/img-2x.webp 2x, //cdn.example/img-3x.webp 3x"><a href="//cdn.example/x">"#;
        let out = rewrite_github_pages_base(html, "my-site", false);
        assert!(out.contains(r#"href="/my-site/styles.css""#));
        assert!(out.contains(r#"href="/my-site/already.css""#));
        assert!(out.contains(r#"src="/my-site/images/a.webp""#));
        assert!(out.contains(
            r#"srcset="data:image/png;base64,AAAA 1x, /my-site/img-1x.webp 1x, /my-site/img-2x.webp 2x, //cdn.example/img-3x.webp 3x""#
        ));
        assert!(out.contains(r#"href="//cdn.example/x""#));

        let bare =
            rewrite_github_pages_base(r#"<img srcset="/a.webp,/b.webp 2x">"#, "my-site", false);
        assert!(bare.contains(r#"srcset="/my-site/a.webp,/b.webp 2x""#));

        let css = r"body{background:url('/bg.png');mask:url('/my-site/mask.svg');}";
        let css_out = rewrite_github_pages_base(css, "my-site", true);
        assert!(css_out.contains("url('/my-site/bg.png')"));
        assert!(css_out.contains("url('/my-site/mask.svg')"));
    }

    #[test]
    fn parse_porcelain_z_handles_worktree_renames_and_utf8() {
        let raw = " R new-name.md\0old-name.md\0M  café.astro\0";
        let changes = parse_porcelain_z(raw);
        assert_eq!(changes.len(), 2);
        assert_eq!(changes[0].status, "R");
        assert_eq!(changes[0].file, "old-name.md → new-name.md");
        assert_eq!(changes[1].status, "M");
        assert_eq!(changes[1].file, "café.astro");
    }

    #[test]
    fn stages_vercel_dist_under_slug_skips_symlinks_and_cleans_up_on_drop() {
        let tmp = tempfile::tempdir().unwrap();
        let site = tmp.path().join("My Site");
        let dist = site.join("dist");
        fs::create_dir_all(dist.join("assets")).unwrap();
        fs::write(dist.join("index.html"), "<h1>Hi</h1>").unwrap();
        fs::write(dist.join("assets/app.css"), "body {}").unwrap();

        #[cfg(unix)]
        std::os::unix::fs::symlink(tmp.path(), dist.join("escape-link")).unwrap();

        let (guard, staged_dir) = stage_vercel_dist(&dist, &site, Some("Custom Launch")).unwrap();
        assert_eq!(
            staged_dir.file_name().and_then(|n| n.to_str()),
            Some("custom-launch")
        );
        assert!(staged_dir.join("index.html").is_file());
        assert!(staged_dir.join("assets/app.css").is_file());
        assert!(!staged_dir.join("escape-link").exists());

        let parent = guard.0.clone();
        assert!(parent.is_dir());
        drop(guard);
        assert!(!parent.exists());

        let (fallback_guard, fallback_dir) = stage_vercel_dist(&dist, &site, None).unwrap();
        assert_eq!(
            fallback_dir.file_name().and_then(|n| n.to_str()),
            Some("my-site")
        );
        drop(fallback_guard);
    }
}
