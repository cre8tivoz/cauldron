//! Safe atomic Hermes profile `.env` connection management and 90-second gateway pickup tracking.

use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use cauldron_quality::{child_path_for_tools, resolve_tool_path, spawn_tool_command};
use serde::{Deserialize, Serialize};
use tokio::io::AsyncReadExt as _;
use uuid::Uuid;

/// Duration (ms) to allow Hermes's profile gateway to pick up a rewritten `.env`.
pub const HERMES_PICKUP_MS: i64 = 90_000;
const HERMES_CREATE_TIMEOUT: Duration = Duration::from_secs(30);

/// Status of the local Hermes CLI and its `cauldron` profile directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HermesProfileStatus {
    /// Whether the `hermes` executable was found in `PATH` or known install dirs.
    pub installed: bool,
    /// Whether the `~/.hermes/profiles/cauldron` directory exists.
    pub profile_exists: bool,
    /// Absolute path to the expected profile directory.
    pub profile_dir: String,
}

static HERMES_CONNECTION_CHANGED_AT: AtomicI64 = AtomicI64::new(0);

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// Resolves the Hermes profile `.env` file (`CAULDRON_HERMES_ENV_FILE` or `~/.hermes/profiles/cauldron/.env`).
pub fn hermes_env_file() -> PathBuf {
    if let Ok(explicit) = env::var("CAULDRON_HERMES_ENV_FILE")
        && !explicit.trim().is_empty()
    {
        return PathBuf::from(explicit);
    }
    let home = env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map_or_else(|| PathBuf::from("/"), PathBuf::from);
    home.join(".hermes/profiles/cauldron/.env")
}

fn write_env_file_atomic_0600(file: &Path, content: &str) -> std::io::Result<()> {
    let parent = file.parent().unwrap_or_else(|| Path::new("."));
    let base = file.file_name().and_then(|n| n.to_str()).unwrap_or(".env");
    let pid = std::process::id();
    let suffix = &Uuid::new_v4().simple().to_string()[..12];
    let temp = parent.join(format!("{base}.cauldron-{pid}-{suffix}"));

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }

    let write_res = (|| -> std::io::Result<()> {
        let mut f = opts.open(&temp)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&temp);
        return Err(err);
    }

    if let Err(err) = fs::rename(&temp, file) {
        let _ = fs::remove_file(&temp);
        return Err(err);
    }
    Ok(())
}

/// Updates `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` inside the given Hermes profile `.env`
/// file atomically (`0o600`), preserving all other settings and comments.
///
/// Returns `false` (without creating directories or rewriting) if the parent directory
/// does not exist or if the file already holds the exact same values.
pub fn write_hermes_connection_at(file: &Path, url: &str, code: &str) -> bool {
    let Some(parent) = file.parent() else {
        return false;
    };
    if !parent.is_dir() {
        return false;
    }

    let before = fs::read_to_string(file).unwrap_or_default();
    let mut kept: Vec<&str> = before
        .split('\n')
        .filter(|line| {
            !line.starts_with("CAULDRON_MCP_URL=") && !line.starts_with("CAULDRON_MCP_CODE=")
        })
        .collect();
    while kept.last().is_some_and(|l| l.is_empty()) {
        kept.pop();
    }

    let url_line = format!("CAULDRON_MCP_URL={url}");
    let code_line = format!("CAULDRON_MCP_CODE={code}");
    let mut lines: Vec<String> = kept.into_iter().map(ToString::to_string).collect();
    lines.push(url_line);
    lines.push(code_line);
    lines.push(String::new());
    let after = lines.join("\n");

    if after == before {
        return false;
    }

    if write_env_file_atomic_0600(file, &after).is_ok() {
        HERMES_CONNECTION_CHANGED_AT.store(now_epoch_ms(), Ordering::SeqCst);
        return true;
    }
    false
}

/// Updates `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` inside Hermes's profile `.env`
/// atomically (`0o600`), preserving all other settings and comments.
///
/// Returns `false` (without creating directories or rewriting) if the parent directory
/// does not exist or if the file already holds the exact same values.
pub fn write_hermes_connection(url: &str, code: &str) -> bool {
    write_hermes_connection_at(&hermes_env_file(), url, code)
}

/// Removes `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` from the given Hermes profile `.env` atomically.
pub fn clear_hermes_connection_at(file: &Path) -> bool {
    let Ok(before) = fs::read_to_string(file) else {
        return false;
    };
    let mut kept: Vec<&str> = before
        .split('\n')
        .filter(|line| {
            !line.starts_with("CAULDRON_MCP_URL=") && !line.starts_with("CAULDRON_MCP_CODE=")
        })
        .collect();
    while kept.last().is_some_and(|l| l.is_empty()) {
        kept.pop();
    }
    let after = if kept.is_empty() {
        String::new()
    } else {
        format!("{}\n", kept.join("\n"))
    };
    if after == before {
        return false;
    }
    write_env_file_atomic_0600(file, &after).is_ok()
}

/// Removes `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` from Hermes's profile `.env` atomically on quit.
pub fn clear_hermes_connection() -> bool {
    clear_hermes_connection_at(&hermes_env_file())
}

/// Returns the expected Hermes `cauldron` profile directory.
pub fn hermes_profile_dir() -> PathBuf {
    hermes_env_file().parent().map_or_else(
        || PathBuf::from(".hermes/profiles/cauldron"),
        Path::to_path_buf,
    )
}

/// Checks Hermes installation and profile state using explicit paths (safe for unit tests).
pub fn check_hermes_profile_status_in(
    profile_dir: &Path,
    hermes_bin: Option<&Path>,
) -> HermesProfileStatus {
    HermesProfileStatus {
        installed: hermes_bin.is_some(),
        profile_exists: profile_dir.is_dir(),
        profile_dir: profile_dir.to_string_lossy().into_owned(),
    }
}

/// Reports whether the Hermes CLI is installed and whether its `cauldron` profile exists.
pub fn hermes_profile_status() -> HermesProfileStatus {
    let bin = resolve_tool_path("hermes");
    check_hermes_profile_status_in(&hermes_profile_dir(), bin.as_deref())
}

/// Runs `hermes profile create cauldron` explicitly after user confirmation.
///
/// # Errors
/// Returns a clear user-facing error if Hermes is missing, creation times out,
/// the command exits non-zero, or the profile directory still does not exist afterwards.
pub async fn create_hermes_cauldron_profile_in(
    profile_dir: &Path,
    binary_override: Option<PathBuf>,
) -> Result<HermesProfileStatus, String> {
    let Some(bin) = binary_override.or_else(|| resolve_tool_path("hermes")) else {
        return Err(
            "Hermes is not installed on this computer yet. Install Hermes first, then try again."
                .to_string(),
        );
    };

    if profile_dir.is_dir() {
        return Ok(check_hermes_profile_status_in(profile_dir, Some(&bin)));
    }

    let path_env = child_path_for_tools();
    let mut child = spawn_tool_command(&bin, ["profile", "create", "cauldron"], |cmd| {
        cmd.env("PATH", &path_env)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    })
    .map_err(|err| format!("Could not start Hermes to create the 'cauldron' profile: {err}"))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stdout_pipe {
            let _ = pipe.read_to_end(&mut buf).await;
        }
        buf
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stderr_pipe {
            let _ = pipe.read_to_end(&mut buf).await;
        }
        buf
    });

    let wait_res = tokio::time::timeout(HERMES_CREATE_TIMEOUT, child.wait()).await;
    let Ok(exit_res) = wait_res else {
        let _ = child.kill().await;
        let _ = child.wait().await;
        stdout_task.abort();
        stderr_task.abort();
        return Err(
            "Timed out waiting for `hermes profile create cauldron` to finish.".to_string(),
        );
    };
    let status = exit_res
        .map_err(|err| format!("Could not wait for `hermes profile create cauldron`: {err}"))?;

    let drain_timeout = Duration::from_secs(2);
    let stdout_buf = tokio::time::timeout(drain_timeout, stdout_task)
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();
    let stderr_buf = tokio::time::timeout(drain_timeout, stderr_task)
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();

    if !status.success() {
        let stderr_text = String::from_utf8_lossy(&stderr_buf).trim().to_string();
        let stdout_text = String::from_utf8_lossy(&stdout_buf).trim().to_string();
        let detail = if !stderr_text.is_empty() {
            stderr_text
        } else if !stdout_text.is_empty() {
            stdout_text
        } else {
            format!("exit status {status}")
        };
        return Err(format!(
            "Could not create Hermes profile 'cauldron': {detail}"
        ));
    }

    let next = check_hermes_profile_status_in(profile_dir, Some(&bin));
    if !next.profile_exists {
        return Err(format!(
            "Hermes exited cleanly, but '{}' was still not created.",
            next.profile_dir
        ));
    }
    Ok(next)
}

/// Runs `hermes profile create cauldron` against the default Hermes profile location.
///
/// # Errors
/// See [`create_hermes_cauldron_profile_in`].
pub async fn create_hermes_cauldron_profile(
    binary_override: Option<PathBuf>,
) -> Result<HermesProfileStatus, String> {
    create_hermes_cauldron_profile_in(&hermes_profile_dir(), binary_override).await
}

/// Returns remaining milliseconds in the 90-second Hermes gateway pickup window.
pub fn hermes_pickup_wait_ms(now_ms: Option<i64>) -> i64 {
    let changed_at = HERMES_CONNECTION_CHANGED_AT.load(Ordering::SeqCst);
    if changed_at == 0 {
        return 0;
    }
    let now = now_ms.unwrap_or_else(now_epoch_ms);
    (changed_at + HERMES_PICKUP_MS - now).max(0)
}
