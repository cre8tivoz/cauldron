//! Astro dev-server lifecycle, port allocation, readiness parsing, and orphan PID reaper.

use std::collections::HashSet;
use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use cauldron_core::write_file_atomic;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Child;
use tokio::sync::oneshot;

use crate::dependencies::kill_process_group;
use crate::error::{QualityError, Result};
use crate::runtime::{child_path_for_tools, spawn_tool_command};

const DEFAULT_PORT: u16 = 4321;
const STARTUP_TIMEOUT: Duration = Duration::from_secs(60);
const KILL_GRACE: Duration = Duration::from_secs(2);
const START_TIME_TOLERANCE_MS: i64 = 10_000;

/// Tracked Astro dev server metadata stored in `<user_data>/preview-servers.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewServerRecord {
    /// OS process ID (and Unix process-group leader ID).
    pub pid: u32,
    /// Site root directory.
    pub root: String,
    /// Loopback port bound by Astro.
    pub port: u16,
    /// Epoch milliseconds when Cauldron spawned the process.
    pub started_at: i64,
    /// Optional OS-reported process start time (`ps -o lstart=`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub process_start: Option<String>,
}

/// Live handle to a running `astro dev` process.
#[derive(Debug)]
pub struct DevServerHandle {
    /// Loopback URL (`http://127.0.0.1:<port>/`).
    pub url: String,
    /// Bound port.
    pub port: u16,
    /// Child PID.
    pub pid: u32,
    /// Site root.
    pub root: PathBuf,
    registry_path: Option<PathBuf>,
    child: Mutex<Option<Child>>,
}

static ACTIVE_PIDS: OnceLock<Mutex<HashSet<u32>>> = OnceLock::new();

fn active_pids() -> &'static Mutex<HashSet<u32>> {
    ACTIVE_PIDS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn ansi_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\x1b\[[0-9;]*m").unwrap_or_else(|_| unreachable!()))
}

fn local_url_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"https?://(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)/?")
            .unwrap_or_else(|_| unreachable!())
    })
}

/// Strips ANSI color escape codes from terminal output.
pub fn strip_ansi(input: &str) -> String {
    ansi_regex().replace_all(input, "").to_string()
}

/// Extracts the loopback port from an Astro dev-server stdout line, if present.
pub fn parse_local_url_port(line: &str) -> Option<u16> {
    let cleaned = strip_ansi(line);
    local_url_regex()
        .captures(&cleaned)
        .and_then(|caps| caps.get(1))
        .and_then(|m| m.as_str().parse::<u16>().ok())
}

/// Picks `127.0.0.1:4321` if free, otherwise allocates an OS-assigned ephemeral loopback port.
///
/// # Errors
/// Returns an error if binding a loopback socket fails.
pub fn find_free_port(preferred: u16) -> Result<u16> {
    if let Ok(listener) = TcpListener::bind(("127.0.0.1", preferred)) {
        let port = listener.local_addr()?.port();
        drop(listener);
        return Ok(port);
    }
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn read_registry(registry_path: &Path) -> Vec<PreviewServerRecord> {
    let Ok(raw) = fs::read_to_string(registry_path) else {
        return Vec::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn write_registry(registry_path: &Path, records: &[PreviewServerRecord]) {
    if let Ok(json) = serde_json::to_string_pretty(records) {
        let _ = write_file_atomic(registry_path, &json);
    }
}

fn record_server(registry_path: &Path, record: PreviewServerRecord) {
    let mut records = read_registry(registry_path);
    records.retain(|item| item.pid != record.pid);
    records.push(record);
    write_registry(registry_path, &records);
}

fn unrecord_server(registry_path: &Path, pid: u32) {
    let mut records = read_registry(registry_path);
    let before = records.len();
    records.retain(|item| item.pid != pid);
    if records.len() != before {
        write_registry(registry_path, &records);
    }
}

#[cfg(unix)]
fn query_process_start(pid: u32) -> Option<String> {
    let out = std::process::Command::new("ps")
        .args(["-ww", "-p", &pid.to_string(), "-o", "lstart="])
        .env("TZ", "UTC")
        .env("LC_ALL", "C")
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

#[cfg(not(unix))]
fn query_process_start(_pid: u32) -> Option<String> {
    None
}

#[cfg(unix)]
fn is_owned_astro_process(record: &PreviewServerRecord) -> bool {
    let args_out = std::process::Command::new("ps")
        .args(["-ww", "-p", &record.pid.to_string(), "-o", "args="])
        .env("TZ", "UTC")
        .env("LC_ALL", "C")
        .output();
    let Ok(args_out) = args_out else {
        return false;
    };
    if !args_out.status.success() {
        return false;
    }
    let args = String::from_utf8_lossy(&args_out.stdout).trim().to_string();
    if !args.contains("astro") || !args.contains("dev") || !args.contains("127.0.0.1") {
        return false;
    }
    if !args.contains(&record.port.to_string()) {
        return false;
    }

    if let Some(ref expected_start) = record.process_start {
        let Some(actual_start) = query_process_start(record.pid) else {
            return false;
        };
        if actual_start != *expected_start {
            return false;
        }
    } else if (now_epoch_ms() - record.started_at).abs() < START_TIME_TOLERANCE_MS {
        // Recent record without lstart still needs cwd or root match below.
    }

    let canonical_root = fs::canonicalize(&record.root)
        .unwrap_or_else(|_| PathBuf::from(&record.root))
        .to_string_lossy()
        .to_string();

    if args.contains(&record.root) || args.contains(&canonical_root) {
        return true;
    }

    #[cfg(target_os = "linux")]
    if let Ok(cwd) = fs::read_link(format!("/proc/{}/cwd", record.pid)) {
        let cwd_canon = fs::canonicalize(&cwd).unwrap_or(cwd);
        return cwd_canon.to_string_lossy() == canonical_root;
    }

    #[cfg(target_os = "macos")]
    if let Ok(lsof) = std::process::Command::new("lsof")
        .args(["-a", "-p", &record.pid.to_string(), "-d", "cwd", "-Fn"])
        .output()
        && lsof.status.success()
    {
        let text = String::from_utf8_lossy(&lsof.stdout);
        for line in text.lines() {
            if let Some(dir) = line.strip_prefix('n') {
                let cwd_canon = fs::canonicalize(dir).unwrap_or_else(|_| PathBuf::from(dir));
                if cwd_canon.to_string_lossy() == canonical_root {
                    return true;
                }
            }
        }
    }

    false
}

#[cfg(not(unix))]
fn is_owned_astro_process(_record: &PreviewServerRecord) -> bool {
    false
}

/// Cleans up orphaned Astro dev servers left behind by a previous crashed session,
/// verifying process identity before signaling so reused PIDs are never harmed.
pub async fn cleanup_orphaned_dev_servers(registry_path: &Path) -> usize {
    let records = read_registry(registry_path);
    if records.is_empty() {
        return 0;
    }
    let live: HashSet<u32> = active_pids().lock().map(|g| g.clone()).unwrap_or_default();

    let mut remaining = Vec::new();
    let mut reaped = 0usize;
    for rec in records {
        if live.contains(&rec.pid) {
            remaining.push(rec);
            continue;
        }
        if is_owned_astro_process(&rec) {
            kill_process_group(rec.pid, Duration::from_millis(600)).await;
            reaped += 1;
        }
    }
    write_registry(registry_path, &remaining);
    reaped
}

/// Starts `<site_root>/node_modules/.bin/astro dev --host 127.0.0.1 --port <port>`
/// and waits up to 60s for the loopback readiness URL.
///
/// # Errors
/// Returns an error if the Astro binary is missing, port allocation fails, spawning fails,
/// or Astro does not emit a local URL within 60 seconds.
#[allow(clippy::too_many_lines)]
pub async fn start_dev_server<F>(
    site_root: &Path,
    registry_path: Option<&Path>,
    on_output: F,
) -> Result<DevServerHandle>
where
    F: Fn(&str) + Send + Sync + 'static,
{
    if let Some(reg) = registry_path {
        let _ = cleanup_orphaned_dev_servers(reg).await;
    }

    let astro_bin = if cfg!(windows) {
        site_root.join("node_modules/.bin/astro.cmd")
    } else {
        site_root.join("node_modules/.bin/astro")
    };
    if !astro_bin.exists() {
        return Err(QualityError::InvalidInput(
            "Astro binary was not found in node_modules/.bin/astro. Prepare site dependencies first."
                .to_string(),
        ));
    }

    let port = find_free_port(DEFAULT_PORT)?;
    let port_str = port.to_string();
    let mut child = spawn_tool_command(
        &astro_bin,
        ["dev", "--host", "127.0.0.1", "--port", &port_str],
        |cmd| {
            cmd.current_dir(site_root)
                .env("PATH", child_path_for_tools())
                .env("FORCE_COLOR", "0")
                .env("NO_COLOR", "1")
                .env("ASTRO_DEV_BACKGROUND", "1")
                .env("ASTRO_PREVIEW_BACKGROUND", "1")
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());

            #[cfg(unix)]
            cmd.process_group(0);
        },
    )?;
    let pid = child.id().ok_or_else(|| {
        QualityError::Process("Astro dev server exited before reporting a process ID.".to_string())
    })?;

    if let Ok(mut guard) = active_pids().lock() {
        guard.insert(pid);
    }
    if let Some(reg) = registry_path {
        record_server(
            reg,
            PreviewServerRecord {
                pid,
                root: site_root.to_string_lossy().to_string(),
                port,
                started_at: now_epoch_ms(),
                process_start: query_process_start(pid),
            },
        );
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (ready_tx, ready_rx) = oneshot::channel::<std::result::Result<u16, String>>();
    let ready_tx = Arc::new(Mutex::new(Some(ready_tx)));
    let on_output = Arc::new(on_output);

    if let Some(out) = stdout {
        let tx = Arc::clone(&ready_tx);
        let cb = Arc::clone(&on_output);
        tokio::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let cleaned = strip_ansi(&line);
                cb(&cleaned);
                let lower = cleaned.to_ascii_lowercase();
                if lower.contains("already running") || lower.contains("already in use") {
                    if let Ok(mut slot) = tx.lock()
                        && let Some(sender) = slot.take()
                    {
                        let _ = sender.send(Err(cleaned));
                    }
                } else if let Some(bound_port) = parse_local_url_port(&cleaned)
                    && let Ok(mut slot) = tx.lock()
                    && let Some(sender) = slot.take()
                {
                    let _ = sender.send(Ok(bound_port));
                }
            }
        });
    }

    if let Some(err) = stderr {
        let tx = Arc::clone(&ready_tx);
        let cb = Arc::clone(&on_output);
        tokio::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let cleaned = strip_ansi(&line);
                cb(&cleaned);
                let lower = cleaned.to_ascii_lowercase();
                if (lower.contains("already running") || lower.contains("already in use"))
                    && let Ok(mut slot) = tx.lock()
                    && let Some(sender) = slot.take()
                {
                    let _ = sender.send(Err(cleaned));
                }
            }
        });
    }

    drop(ready_tx);
    let ready_result = tokio::time::timeout(STARTUP_TIMEOUT, ready_rx).await;
    match ready_result {
        Ok(Ok(Ok(bound_port))) => Ok(DevServerHandle {
            url: format!("http://127.0.0.1:{bound_port}/"),
            port: bound_port,
            pid,
            root: site_root.to_path_buf(),
            registry_path: registry_path.map(Path::to_path_buf),
            child: Mutex::new(Some(child)),
        }),
        other => {
            kill_process_group(pid, KILL_GRACE).await;
            let _ = child.kill().await;
            let _ = child.wait().await;
            if let Ok(mut guard) = active_pids().lock() {
                guard.remove(&pid);
            }
            if let Some(reg) = registry_path {
                unrecord_server(reg, pid);
            }
            let message = match other {
                Ok(Ok(Err(detail))) => format!("Astro dev server failed: {detail}"),
                Ok(Err(_)) => "Astro dev server exited before becoming ready.".to_string(),
                Err(_) => "Timed out waiting 60 seconds for Astro dev server to start.".to_string(),
                Ok(Ok(Ok(_))) => unreachable!(),
            };
            Err(QualityError::Process(message))
        }
    }
}

impl DevServerHandle {
    /// Stops the Astro dev server process group cleanly and removes its PID record.
    pub async fn stop(&self) {
        kill_process_group(self.pid, KILL_GRACE).await;
        let maybe_child = self.child.lock().ok().and_then(|mut slot| slot.take());
        if let Some(mut child) = maybe_child {
            let _ = tokio::time::timeout(Duration::from_millis(2500), child.wait()).await;
        }
        if let Ok(mut guard) = active_pids().lock() {
            guard.remove(&self.pid);
        }
        if let Some(ref reg) = self.registry_path {
            unrecord_server(reg, self.pid);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_local_urls_after_stripping_ansi() {
        let line = "\x1b[32m  ┃ Local    http://127.0.0.1:4321/\x1b[0m";
        assert_eq!(parse_local_url_port(line), Some(4321));
        assert_eq!(parse_local_url_port("http://localhost:5173/"), Some(5173));
        assert_eq!(parse_local_url_port("no url here"), None);
    }

    #[test]
    fn allocates_free_loopback_port() {
        let port = find_free_port(DEFAULT_PORT);
        assert!(port.is_ok());
        if let Ok(p) = port {
            assert!(p > 0);
        }
    }

    #[tokio::test]
    async fn orphan_cleanup_ignores_nonexistent_and_unowned_pids() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let reg = temp.path().join("preview-servers.json");
        let current_pid = std::process::id();
        write_registry(
            &reg,
            &[PreviewServerRecord {
                pid: current_pid,
                root: temp.path().to_string_lossy().to_string(),
                port: 4321,
                started_at: now_epoch_ms(),
                process_start: Some("not-a-real-start".to_string()),
            }],
        );
        let reaped = cleanup_orphaned_dev_servers(&reg).await;
        assert_eq!(reaped, 0);
        assert_eq!(read_registry(&reg), Vec::<PreviewServerRecord>::new());
    }
}
