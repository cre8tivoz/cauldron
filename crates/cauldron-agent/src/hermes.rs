//! Safe atomic Hermes profile `.env` connection management and 90-second gateway pickup tracking.

use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

/// Duration (ms) to allow Hermes's profile gateway to pick up a rewritten `.env`.
pub const HERMES_PICKUP_MS: i64 = 90_000;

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

/// Updates `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` inside Hermes's profile `.env`
/// atomically (`0o600`), preserving all other settings and comments.
///
/// Returns `false` (without creating directories or rewriting) if the parent directory
/// does not exist or if the file already holds the exact same values.
pub fn write_hermes_connection(url: &str, code: &str) -> bool {
    let file = hermes_env_file();
    let Some(parent) = file.parent() else {
        return false;
    };
    if !parent.is_dir() {
        return false;
    }

    let before = fs::read_to_string(&file).unwrap_or_default();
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

    if write_env_file_atomic_0600(&file, &after).is_ok() {
        HERMES_CONNECTION_CHANGED_AT.store(now_epoch_ms(), Ordering::SeqCst);
        return true;
    }
    false
}

/// Removes `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` from Hermes's profile `.env` atomically on quit.
pub fn clear_hermes_connection() -> bool {
    let file = hermes_env_file();
    let Ok(before) = fs::read_to_string(&file) else {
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
    write_env_file_atomic_0600(&file, &after).is_ok()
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
