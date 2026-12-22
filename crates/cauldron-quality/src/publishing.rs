//! Git publishing with pre-publish safety gates, static export, and Cloudflare/Vercel/GitHub Pages deploys.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;

use cauldron_core::{load_drafts, package_slug, write_file_atomic};
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::build::build_site;
use crate::runtime::{child_path_for_tools, resolve_tool_path};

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
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .current_dir(cwd)
        .env("PATH", child_path_for_tools())
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("CI", "1")
        .env("FORCE_COLOR", "0")
        .env("NO_COLOR", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (k, v) in extra_env {
        cmd.env(k, v);
    }

    let output = tokio::time::timeout(timeout, cmd.output())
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
        if entry.len() < 4 {
            i += 1;
            continue;
        }
        let status = entry[..2].trim().to_string();
        let file = &entry[3..];
        if (entry.starts_with('R') || entry.starts_with('C')) && i + 1 < entries.len() {
            let from = entries[i + 1];
            out.push(GitChange {
                status,
                file: format!("{from} → {file}"),
            });
            i += 2;
        } else {
            out.push(GitChange {
                status,
                file: file.to_string(),
            });
            i += 1;
        }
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

    let branch = run_cmd(
        &git,
        &["rev-parse", "--abbrev-ref", "HEAD"],
        root,
        Duration::from_secs(10),
        &[],
    )
    .await
    .ok()
    .filter(|(ok, _, _)| *ok)
    .map(|(_, out, _)| out.trim().to_string())
    .unwrap_or_default();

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

/// Rewrites root-relative asset/link paths in HTML/CSS for project-subpath GitHub Pages (`/<repo>/`).
pub fn rewrite_github_pages_base(content: &str, repo_name: &str, is_css: bool) -> String {
    let base = format!("/{}", repo_name.trim_matches('/'));
    if is_css {
        static CSS_URL_RE: OnceLock<Regex> = OnceLock::new();
        let re = CSS_URL_RE.get_or_init(|| {
            Regex::new(r#"url\(\s*(['"]?)/([^/])"#).unwrap_or_else(|_| unreachable!())
        });
        re.replace_all(content, format!("url($1{base}/$2"))
            .to_string()
    } else {
        static ATTR_RE: OnceLock<Regex> = OnceLock::new();
        let re = ATTR_RE.get_or_init(|| {
            Regex::new(r#"\b(href|src|action|poster)\s*=\s*(["'])/([^/])"#)
                .unwrap_or_else(|_| unreachable!())
        });
        re.replace_all(content, format!("$1=$2{base}/$3"))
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

/// Deploys the built `dist/` folder to Vercel via the `vercel` CLI.
pub async fn deploy_vercel(root: &Path) -> DeployResult {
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

    let Some(vercel) = resolve_tool_path("vercel") else {
        return DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: false,
            created_files: None,
            problem: Some(
                "Vercel CLI was not found on PATH. Install it and sign in with `vercel login`."
                    .to_string(),
            ),
            log: None,
        };
    };

    let dist_str = build.dist.to_string_lossy().to_string();
    match run_cmd(
        &vercel,
        &["deploy", &dist_str, "--prod", "--yes"],
        root,
        Duration::from_secs(180),
        &[("VERCEL_TELEMETRY_DISABLED", "1")],
    )
    .await
    {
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

/// Validates and checks prerequisites for deploying the built `dist/` folder to GitHub Pages.
pub async fn deploy_github_pages(root: &Path, repo_slug: Option<&str>) -> DeployResult {
    let Some(gh) = resolve_tool_path("gh") else {
        return DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: true,
            created_files: None,
            problem: Some("GitHub CLI (`gh`) was not found on PATH.".to_string()),
            log: None,
        };
    };

    if let Some(slug) = repo_slug
        && !is_safe_github_repo_slug(slug)
    {
        return DeployResult {
            ok: false,
            url: None,
            note: None,
            is_auth_error: false,
            created_files: None,
            problem: Some(format!("Invalid GitHub repository slug: {slug}")),
            log: None,
        };
    }

    match run_cmd(&gh, &["auth", "status"], root, Duration::from_secs(15), &[]).await {
        Ok((true, _, _)) => {}
        Ok((false, out, err)) => {
            return DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: true,
                created_files: None,
                problem: Some(
                    "Sign in with `gh auth login` before deploying to GitHub Pages.".to_string(),
                ),
                log: Some(format!("{out}\n{err}")),
            };
        }
        Err(problem) => {
            return DeployResult {
                ok: false,
                url: None,
                note: None,
                is_auth_error: true,
                created_files: None,
                problem: Some(problem),
                log: None,
            };
        }
    }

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

    DeployResult {
        ok: true,
        url: None,
        note: Some(format!(
            "Built static output ready at {} for GitHub Pages publishing.",
            build.dist.display()
        )),
        is_auth_error: false,
        created_files: None,
        problem: None,
        log: Some(build.log),
    }
}

fn extract_matching_url(text: &str, pattern: &str) -> Option<String> {
    let re = Regex::new(pattern).ok()?;
    re.find(text).map(|m| m.as_str().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let html =
            r#"<link href="/styles.css"><img src="/images/a.webp"><a href="//cdn.example/x">"#;
        let out = rewrite_github_pages_base(html, "my-site", false);
        assert!(out.contains(r#"href="/my-site/styles.css""#));
        assert!(out.contains(r#"src="/my-site/images/a.webp""#));
        assert!(out.contains(r#"href="//cdn.example/x""#));
    }
}
