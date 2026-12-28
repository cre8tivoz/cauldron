//! Safe Astro `outDir` parsing, production `astro build` execution, and local `dist/` HTTP server.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::Duration;

use cauldron_core::{PackageManager, is_inside};
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::dependencies::{detect_dependency_setup, kill_process_group};
use crate::error::{QualityError, Result};
use crate::runtime::{child_path_for_tools, resolve_tool_path, spawn_tool_command};

const PROTECTED_OUT_DIRS: &[&str] = &[
    "src",
    "public",
    ".git",
    "node_modules",
    ".astro",
    ".cauldron",
];
const BUILD_TIMEOUT: Duration = Duration::from_secs(300);

/// Resolved Astro build output directory and whether pre-build cleanup is safe.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AstroOutDirInfo {
    /// Absolute path to the build output folder.
    pub dist: PathBuf,
    /// Relative path inside the site root (e.g. `"dist"`).
    pub relative: String,
    /// False if `outDir` is dynamic, conditional, or ambiguous so pre-clean is refused.
    pub can_clean: bool,
    /// True when `outDir` was absent (default `dist`) or statically resolved to a safe relative path.
    pub resolved: bool,
}

/// Output of running `astro build`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildResult {
    /// True iff build exited 0 and the output directory exists.
    pub ok: bool,
    /// Last 2,000 characters of combined build logs.
    pub log: String,
    /// Output directory path.
    pub dist: PathBuf,
}

/// Running loopback static file server for `dist/`.
#[derive(Debug)]
pub struct StaticDistServer {
    /// Base loopback URL (`http://127.0.0.1:<port>/`).
    pub url: String,
    /// Bound port.
    pub port: u16,
    shutdown: Option<oneshot::Sender<()>>,
}

impl StaticDistServer {
    /// Stops the static loopback server.
    pub fn stop(mut self) {
        if let Some(tx) = self.shutdown.take() {
            let _ = tx.send(());
        }
    }
}

fn normalize_lexical(path: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push(comp);
                }
            }
            other => out.push(other),
        }
    }
    out
}

fn is_protected_out_dir(root: &Path, candidate: &Path) -> bool {
    let norm_root = normalize_lexical(root);
    let norm_candidate = normalize_lexical(candidate);
    let Ok(rel) = norm_candidate.strip_prefix(&norm_root) else {
        return true;
    };
    let Some(first) = rel.components().next() else {
        return true;
    };
    let name = first.as_os_str().to_string_lossy();
    PROTECTED_OUT_DIRS.contains(&name.as_ref())
}

fn strip_config_comments(raw: &str) -> String {
    static BLOCK_RE: OnceLock<Regex> = OnceLock::new();
    let block_re =
        BLOCK_RE.get_or_init(|| Regex::new(r"(?s)/\*.*?\*/").unwrap_or_else(|_| unreachable!()));
    let no_block = block_re.replace_all(raw, "");
    let mut out = String::with_capacity(no_block.len());
    for line in no_block.lines() {
        let mut quote: Option<u8> = None;
        let bytes = line.as_bytes();
        let mut cut = line.len();
        let mut i = 0;
        while i + 1 < bytes.len() {
            let b = bytes[i];
            if let Some(q) = quote {
                if b == b'\\' {
                    i += 2;
                    continue;
                }
                if b == q {
                    quote = None;
                }
            } else if b == b'\'' || b == b'"' || b == b'`' {
                quote = Some(b);
            } else if b == b'/' && bytes[i + 1] == b'/' && (i == 0 || bytes[i - 1] != b':') {
                cut = i;
                break;
            }
            i += 1;
        }
        out.push_str(&line[..cut]);
        out.push('\n');
    }
    out
}

/// Resolves `outDir` from `astro.config.*` with strict containment and protected-folder guards.
pub fn resolve_astro_out_dir(root: &Path) -> AstroOutDirInfo {
    static OUT_DIR_KEY_RE: OnceLock<Regex> = OnceLock::new();
    static LITERAL_RE: OnceLock<Regex> = OnceLock::new();

    let default_info = |can_clean: bool, resolved: bool| AstroOutDirInfo {
        dist: root.join("dist"),
        relative: "dist".to_string(),
        can_clean,
        resolved,
    };

    let config_raw = ["mjs", "ts", "js", "cjs", "mts"]
        .iter()
        .find_map(|ext| fs::read_to_string(root.join(format!("astro.config.{ext}"))).ok());
    let Some(raw) = config_raw else {
        return default_info(true, true);
    };

    let cleaned = strip_config_comments(&raw);
    let key_re = OUT_DIR_KEY_RE
        .get_or_init(|| Regex::new(r"\boutDir\s*:").unwrap_or_else(|_| unreachable!()));
    let key_count = key_re.find_iter(&cleaned).count();
    if key_count == 0 {
        return default_info(true, true);
    }
    if key_count > 1 {
        return default_info(false, false);
    }

    let lit_re = LITERAL_RE.get_or_init(|| {
        Regex::new(r#"(?m)\boutDir\s*:\s*(?:'([^']+)'|"([^"]+)")\s*(?:,|}|;|$)"#)
            .unwrap_or_else(|_| unreachable!())
    });
    let Some(caps) = lit_re.captures(&cleaned) else {
        return default_info(false, false);
    };
    let Some(rel_raw) = caps
        .get(1)
        .or_else(|| caps.get(2))
        .map(|m| m.as_str().trim())
    else {
        return default_info(false, false);
    };
    if rel_raw.is_empty() || Path::new(rel_raw).is_absolute() {
        return default_info(false, false);
    }

    let norm_root = normalize_lexical(root);
    let norm_candidate = normalize_lexical(&root.join(rel_raw));
    if !norm_candidate.starts_with(&norm_root)
        || norm_candidate == norm_root
        || !is_inside(root, &norm_candidate)
        || is_protected_out_dir(root, &norm_candidate)
    {
        return default_info(false, false);
    }
    let rel_norm = norm_candidate.strip_prefix(&norm_root).map_or_else(
        |_| rel_raw.trim_start_matches("./").to_string(),
        |p| p.to_string_lossy().replace('\\', "/"),
    );

    AstroOutDirInfo {
        dist: norm_candidate,
        relative: rel_norm,
        can_clean: true,
        resolved: true,
    }
}

fn tail_chars(input: &str, max_chars: usize) -> String {
    let count = input.chars().count();
    if count <= max_chars {
        return input.to_string();
    }
    input.chars().skip(count - max_chars).collect()
}

/// Runs `<package_manager> run build` in `root` with safe `outDir` cleanup and a 5-minute timeout.
///
/// # Errors
/// Returns an error if the package manager cannot be found or spawned.
pub async fn build_site(root: &Path) -> Result<BuildResult> {
    let out_info = resolve_astro_out_dir(root);
    if !out_info.resolved {
        return Ok(BuildResult {
            ok: false,
            log: "Could not statically determine custom outDir from astro.config.*. Use a plain relative string literal for outDir.".to_string(),
            dist: out_info.dist,
        });
    }
    if out_info.can_clean
        && out_info.dist.exists()
        && is_inside(root, &out_info.dist)
        && !is_protected_out_dir(root, &out_info.dist)
    {
        let _ = fs::remove_dir_all(&out_info.dist);
    }

    let setup = detect_dependency_setup(root);
    let bin_name = match setup.manager {
        PackageManager::Pnpm => "pnpm",
        PackageManager::Yarn => "yarn",
        PackageManager::Npm => "npm",
    };
    let bin = resolve_tool_path(bin_name)
        .or_else(|| {
            if setup.manager == PackageManager::Pnpm {
                resolve_tool_path("npm")
            } else {
                None
            }
        })
        .ok_or_else(|| {
            QualityError::Process(format!("Could not find {bin_name} or npm on PATH."))
        })?;

    let child = spawn_tool_command(&bin, ["run", "build"], |cmd| {
        cmd.current_dir(root)
            .env("PATH", child_path_for_tools())
            .env("CI", "1")
            .env("FORCE_COLOR", "0")
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(unix)]
        cmd.process_group(0);
    })?;
    let pid = child.id();

    let output = tokio::time::timeout(BUILD_TIMEOUT, child.wait_with_output()).await;
    match output {
        Ok(Ok(out)) => {
            let stdout = tail_chars(&String::from_utf8_lossy(&out.stdout), 8000);
            let stderr = tail_chars(&String::from_utf8_lossy(&out.stderr), 8000);
            let combined = if stderr.trim().is_empty() {
                stdout
            } else if stdout.trim().is_empty() {
                stderr
            } else {
                format!("{stdout}\n{stderr}")
            };
            let ok = out.status.success() && out_info.dist.is_dir();
            Ok(BuildResult {
                ok,
                log: tail_chars(&combined, 2000),
                dist: out_info.dist,
            })
        }
        Ok(Err(err)) => Ok(BuildResult {
            ok: false,
            log: tail_chars(&err.to_string(), 2000),
            dist: out_info.dist,
        }),
        Err(_) => {
            if let Some(p) = pid {
                kill_process_group(p, Duration::from_secs(2)).await;
            }
            Ok(BuildResult {
                ok: false,
                log: "Site build timed out after 5 minutes.".to_string(),
                dist: out_info.dist,
            })
        }
    }
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("woff2") => "font/woff2",
        Some("json") => "application/json; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3])
            && let Ok(val) = u8::from_str_radix(hex_str, 16)
        {
            out.push(val);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn resolve_dist_request(real_dist: &Path, raw_target: &str) -> std::result::Result<PathBuf, u16> {
    let path_only = raw_target.split(['?', '#']).next().unwrap_or("/");
    let decoded = percent_decode(path_only);
    if decoded.contains('\0') || decoded.contains('\\') {
        return Err(403);
    }

    let trimmed = decoded.trim_start_matches('/');
    let mut candidates = Vec::new();
    if trimmed.is_empty() {
        candidates.push(real_dist.join("index.html"));
    } else {
        let direct = real_dist.join(trimmed);
        candidates.push(direct.clone());
        if !trimmed.ends_with('/') {
            candidates.push(real_dist.join(format!("{trimmed}.html")));
        }
        candidates.push(direct.join("index.html"));
    }

    for candidate in candidates {
        if let Ok(canon) = fs::canonicalize(&candidate) {
            if !canon.starts_with(real_dist) {
                return Err(403);
            }
            if canon.is_file() {
                return Ok(canon);
            }
        }
    }

    Err(404)
}

/// Starts a loopback static HTTP server for `dist_dir`, rejecting symlink or path escapes with `403`.
///
/// # Errors
/// Returns an error if `dist_dir` cannot be canonicalized or the loopback socket cannot bind.
pub async fn serve_dist(dist_dir: &Path) -> Result<StaticDistServer> {
    let real_dist = fs::canonicalize(dist_dir)?;
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut shutdown_rx => break,
                accepted = listener.accept() => {
                    let Ok((mut socket, _)) = accepted else { continue; };
                    let dist = real_dist.clone();
                    tokio::spawn(async move {
                        let mut buf = vec![0u8; 4096];
                        let Ok(n) = socket.read(&mut buf).await else { return; };
                        if n == 0 { return; }
                        let req = String::from_utf8_lossy(&buf[..n]);
                        let first_line = req.lines().next().unwrap_or("");
                        let mut parts = first_line.split_whitespace();
                        let method = parts.next().unwrap_or("");
                        let target = parts.next().unwrap_or("/");
                        if method != "GET" && method != "HEAD" {
                            let _ = socket.write_all(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                            return;
                        }
                        match resolve_dist_request(&dist, target) {
                            Ok(file_path) => {
                                if let Ok(body) = fs::read(&file_path) {
                                    let mime = content_type_for(&file_path);
                                    let header = format!(
                                        "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                                        body.len()
                                    );
                                    let _ = socket.write_all(header.as_bytes()).await;
                                    if method == "GET" {
                                        let _ = socket.write_all(&body).await;
                                    }
                                } else {
                                    let _ = socket.write_all(b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                                }
                            }
                            Err(403) => {
                                let _ = socket.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                            }
                            Err(_) => {
                                let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                            }
                        }
                    });
                }
            }
        }
    });

    Ok(StaticDistServer {
        url: format!("http://127.0.0.1:{port}/"),
        port,
        shutdown: Some(shutdown_tx),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_protected_and_dynamic_out_dirs() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let _ = fs::write(
            temp.path().join("astro.config.mjs"),
            "export default { outDir: 'src' };",
        );
        let info = resolve_astro_out_dir(temp.path());
        assert_eq!(info.relative, "dist");
        assert!(!info.can_clean);
        assert!(!info.resolved);

        let _ = fs::write(
            temp.path().join("astro.config.mjs"),
            "export default { outDir: 'build/../src' };",
        );
        let traversal = resolve_astro_out_dir(temp.path());
        assert!(!traversal.can_clean);
        assert!(!traversal.resolved);

        let _ = fs::write(
            temp.path().join("astro.config.mjs"),
            "export default { outDir: 'dist/' + process.env.MODE };",
        );
        let dynamic = resolve_astro_out_dir(temp.path());
        assert!(!dynamic.can_clean);
        assert!(!dynamic.resolved);

        let _ = fs::write(
            temp.path().join("astro.config.mjs"),
            "export default { outDir: './build-out' };",
        );
        let custom = resolve_astro_out_dir(temp.path());
        assert_eq!(custom.relative, "build-out");
        assert!(custom.can_clean);
        assert!(custom.resolved);
    }

    #[tokio::test]
    async fn serve_dist_serves_index_and_blocks_traversal() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let dist = temp.path().join("dist");
        let _ = fs::create_dir_all(&dist);
        let _ = fs::write(dist.join("index.html"), "<h1>Built</h1>");
        let _ = fs::write(temp.path().join("secret.txt"), "nope");

        let Ok(server) = serve_dist(&dist).await else {
            return;
        };
        let client = reqwest::Client::new();
        let ok_res = client.get(&server.url).send().await;
        assert!(ok_res.is_ok());
        if let Ok(resp) = ok_res {
            assert_eq!(resp.status().as_u16(), 200);
            let body = resp.text().await.unwrap_or_default();
            assert!(body.contains("Built"));
        }

        let bad_url = format!("http://127.0.0.1:{}/../secret.txt", server.port);
        let escape_res = client.get(&bad_url).send().await;
        if let Ok(resp) = escape_res {
            assert!(resp.status().as_u16() == 403 || resp.status().as_u16() == 404);
        }
        server.stop();
    }
}
