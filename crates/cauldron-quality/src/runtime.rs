//! GUI-launch executable resolution and login-shell `PATH` discovery.
//!
//! A packaged or dock-launched desktop app does not inherit a developer terminal's
//! `PATH`, so bare `node`, `pnpm`, `agy`, `codex`, `hermes`, and `claude` calls
//! fail with `ENOENT`. This module locates real installed binaries read-only
//! without installing anything or modifying shell config.

use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

const RESOLUTION_TTL: Duration = Duration::from_secs(30);
const MIN_NODE_MAJOR: u64 = 22;
#[cfg(unix)]
const LOGIN_SHELL_TIMEOUT: Duration = Duration::from_secs(3);
#[cfg(unix)]
const MAX_LOGIN_SHELL_OUTPUT_BYTES: u64 = 256 * 1024;
const PATH_SENTINEL_START: &str = "__CAULDRON_PATH_START__";
const PATH_SENTINEL_END: &str = "__CAULDRON_PATH_END__";

/// Default CLI tool names probed during GUI-launch resolution.
pub const DEFAULT_TOOL_NAMES: &[&str] =
    &["node", "npm", "pnpm", "agy", "codex", "hermes", "claude"];

/// Resolved executable location.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToolLocation {
    /// Tool command name (e.g. `"node"`, `"agy"`).
    pub name: String,
    /// Absolute path to the executable binary.
    pub path: String,
}

/// Result of resolving installed tools and child `PATH`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedRuntime {
    /// Resolved Node.js binary (`>= 22` preferred), if found.
    pub node_path: Option<String>,
    /// Ordered search directories placed at the head of child `PATH`.
    pub executable_dirs: Vec<String>,
    /// Found tool binaries.
    pub tools: Vec<ToolLocation>,
    /// Requested tools that were not found.
    pub missing: Vec<String>,
    /// User-visible problems encountered during discovery.
    pub problems: Vec<String>,
    /// Child `PATH` string ready to inject into spawned processes.
    pub path_env: String,
}

/// Options controlling [`resolve_installed_executables`].
#[derive(Debug, Clone, Default)]
pub struct ResolveOptions {
    /// Tool names to locate. Defaults to [`DEFAULT_TOOL_NAMES`].
    pub names: Option<Vec<String>>,
    /// Extra directories checked ahead of standard locations.
    pub extra_dirs: Vec<PathBuf>,
    /// Bypass the 30-second cache.
    pub no_cache: bool,
}

#[derive(Debug, Clone)]
struct CachedRuntime {
    value: ResolvedRuntime,
    expires: Instant,
}

#[derive(Debug, Clone)]
struct LoginShellResult {
    dirs: Vec<String>,
    problem: Option<String>,
}

static RESOLUTION_CACHE: OnceLock<Mutex<HashMap<String, CachedRuntime>>> = OnceLock::new();
static LOGIN_SHELL_CACHE: OnceLock<Mutex<Option<LoginShellResult>>> = OnceLock::new();

fn resolution_cache() -> &'static Mutex<HashMap<String, CachedRuntime>> {
    RESOLUTION_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn login_shell_cache() -> &'static Mutex<Option<LoginShellResult>> {
    LOGIN_SHELL_CACHE.get_or_init(|| Mutex::new(None))
}

/// Clears cached PATH/runtime lookups (for tests or post-install refreshes).
pub fn reset_runtime_resolution_cache() {
    if let Ok(mut guard) = resolution_cache().lock() {
        guard.clear();
    }
    if let Ok(mut guard) = login_shell_cache().lock() {
        *guard = None;
    }
}

fn home_dir() -> PathBuf {
    env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map_or_else(|| PathBuf::from("/"), PathBuf::from)
}

fn parse_version_parts(name: &str) -> Vec<u64> {
    name.trim_start_matches('v')
        .split('.')
        .map(|part| part.parse::<u64>().unwrap_or(0))
        .collect()
}

fn major_from_version_dir(name: &str) -> Option<u64> {
    let stripped = name.strip_prefix('v').unwrap_or(name);
    let digits: String = stripped.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse::<u64>().ok()
    }
}

fn collect_versioned_node_candidates(
    versions_dir: &Path,
    suffix: &str,
) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(versions_dir) else {
        return (Vec::new(), Vec::new());
    };
    let mut versions: Vec<String> = entries
        .filter_map(std::result::Result::ok)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| major_from_version_dir(name).is_some())
        .collect();

    versions.sort_by_key(|a| std::cmp::Reverse(parse_version_parts(a)));

    let mut compatible = Vec::new();
    let mut fallback = Vec::new();
    for version in versions {
        if let Some(major) = major_from_version_dir(&version) {
            let bin = versions_dir.join(&version).join(suffix);
            if major >= MIN_NODE_MAJOR {
                compatible.push(bin);
            } else {
                fallback.push(bin);
            }
        }
    }
    (compatible, fallback)
}

fn candidate_node_paths(home: &Path) -> Vec<PathBuf> {
    let manager_roots = [
        (".nvm/versions/node", "bin/node"),
        (".local/share/fnm/node-versions", "installation/bin/node"),
        (
            "Library/Application Support/fnm/node-versions",
            "installation/bin/node",
        ),
        (".local/share/mise/installs/node", "bin/node"),
        (".asdf/installs/nodejs", "bin/node"),
        (".volta/tools/image/node", "bin/node"),
    ];

    let mut compatible = Vec::new();
    let mut fallback = Vec::new();
    for (rel_dir, suffix) in manager_roots {
        let (compat, older) = collect_versioned_node_candidates(&home.join(rel_dir), suffix);
        compatible.extend(compat);
        fallback.extend(older);
    }

    let mut candidates = compatible;
    candidates.push(home.join(".volta/bin/node"));
    candidates.push(home.join(".asdf/shims/node"));
    candidates.push(PathBuf::from("/opt/homebrew/bin/node"));
    candidates.push(PathBuf::from("/usr/local/bin/node"));
    candidates.push(home.join(".local/bin/node"));
    candidates.push(home.join(".hermes/node/bin/node"));
    candidates.extend(fallback);
    candidates
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        (meta.permissions().mode() & 0o111) != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Returns the first existing executable file from `paths`.
pub fn first_existing(paths: &[PathBuf]) -> Option<PathBuf> {
    paths
        .iter()
        .find(|candidate| is_executable_file(candidate))
        .cloned()
}

/// Extracts colon-delimited existing `PATH` directories between sentinel markers,
/// ignoring any MOTD or login-shell banners.
pub fn parse_login_shell_path_output(stdout: &str) -> Vec<String> {
    let payload = if let Some(start) = stdout.find(PATH_SENTINEL_START) {
        let after = start + PATH_SENTINEL_START.len();
        if let Some(end) = stdout[after..].find(PATH_SENTINEL_END) {
            &stdout[after..after + end]
        } else {
            stdout
        }
    } else {
        stdout
    };

    payload
        .trim()
        .split(':')
        .filter(|dir| !dir.is_empty() && Path::new(dir).is_dir())
        .map(ToString::to_string)
        .collect()
}

fn login_shell_dirs() -> LoginShellResult {
    if let Ok(guard) = login_shell_cache().lock()
        && let Some(cached) = guard.as_ref()
    {
        return cached.clone();
    }

    let result = probe_login_shell();
    if let Ok(mut guard) = login_shell_cache().lock() {
        *guard = Some(result.clone());
    }
    result
}

#[cfg(unix)]
fn probe_login_shell() -> LoginShellResult {
    let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    probe_login_shell_with(Path::new(&shell), &home_dir(), LOGIN_SHELL_TIMEOUT)
}

#[cfg(unix)]
fn spawn_capped_reader<R: std::io::Read + Send + 'static>(
    pipe: Option<R>,
) -> std::sync::mpsc::Receiver<Vec<u8>> {
    use std::io::Read as _;

    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(stream) = pipe {
            let _ = stream
                .take(MAX_LOGIN_SHELL_OUTPUT_BYTES)
                .read_to_end(&mut buf);
        }
        let _ = tx.send(buf);
    });
    rx
}

#[cfg(unix)]
fn kill_shell_process_group(child: &mut std::process::Child) {
    if let Ok(pgid) = i32::try_from(child.id()) {
        let _ = nix::sys::signal::killpg(
            nix::unistd::Pid::from_raw(pgid),
            nix::sys::signal::Signal::SIGKILL,
        );
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(unix)]
fn probe_login_shell_with(shell: &Path, home: &Path, timeout: Duration) -> LoginShellResult {
    use std::os::unix::process::CommandExt as _;

    if !shell.exists() {
        return LoginShellResult {
            dirs: Vec::new(),
            problem: None,
        };
    }
    let is_fish = shell
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n == "fish");
    let command = if is_fish {
        format!("printf '{PATH_SENTINEL_START}%s{PATH_SENTINEL_END}' (string join ':' $PATH)")
    } else {
        format!("printf '{PATH_SENTINEL_START}%s{PATH_SENTINEL_END}' \"$PATH\"")
    };

    let mut cmd = Command::new(shell);
    cmd.args(["-l", "-c", &command])
        .env_clear()
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .env("HOME", home)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) => {
            return LoginShellResult {
                dirs: Vec::new(),
                problem: Some(format!("A login shell could not be run: {err}")),
            };
        }
    };

    let out_rx = spawn_capped_reader(child.stdout.take());
    let err_rx = spawn_capped_reader(child.stderr.take());
    let timeout_result = || LoginShellResult {
        dirs: Vec::new(),
        problem: Some(format!(
            "A login shell ({}) timed out after {} ms while reporting its PATH.",
            shell.display(),
            timeout.as_millis()
        )),
    };

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if Instant::now() >= deadline => {
                kill_shell_process_group(&mut child);
                return timeout_result();
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(err) => break Err(err),
        }
    };

    let Ok(stdout_bytes) = out_rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
    else {
        kill_shell_process_group(&mut child);
        return timeout_result();
    };
    let Ok(stderr_bytes) = err_rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
    else {
        kill_shell_process_group(&mut child);
        return timeout_result();
    };

    match status {
        Ok(exit) if exit.success() => LoginShellResult {
            dirs: parse_login_shell_path_output(&String::from_utf8_lossy(&stdout_bytes)),
            problem: None,
        },
        Ok(_) => {
            let stderr = String::from_utf8_lossy(&stderr_bytes).trim().to_string();
            let suffix = if stderr.is_empty() {
                String::new()
            } else {
                format!(": {stderr}")
            };
            LoginShellResult {
                dirs: Vec::new(),
                problem: Some(format!(
                    "A login shell ({}) did not report its PATH{suffix}.",
                    shell.display()
                )),
            }
        }
        Err(err) => LoginShellResult {
            dirs: Vec::new(),
            problem: Some(format!("A login shell could not be run: {err}")),
        },
    }
}

#[cfg(not(unix))]
fn probe_login_shell() -> LoginShellResult {
    LoginShellResult {
        dirs: Vec::new(),
        problem: None,
    }
}

fn parse_path_dirs(value: Option<&str>) -> Vec<String> {
    let sep = if cfg!(windows) { ';' } else { ':' };
    let mut seen = HashSet::new();
    let mut dirs = Vec::new();
    for dir in value.unwrap_or_default().split(sep) {
        if dir.is_empty() || !seen.insert(dir.to_string()) {
            continue;
        }
        if Path::new(dir).exists() {
            dirs.push(dir.to_string());
        }
    }
    dirs
}

fn join_path_dirs(dirs: &[String]) -> String {
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for dir in dirs {
        if !dir.is_empty() && seen.insert(dir.as_str()) {
            out.push(dir.as_str());
        }
    }
    out.join(sep)
}

/// Resolves installed CLI executables and constructs a GUI-safe child `PATH`.
#[allow(clippy::too_many_lines)]
pub fn resolve_installed_executables(options: &ResolveOptions) -> ResolvedRuntime {
    let names: Vec<String> = options.names.clone().unwrap_or_else(|| {
        DEFAULT_TOOL_NAMES
            .iter()
            .map(|name| (*name).to_string())
            .collect()
    });
    let current_path = env::var("PATH").unwrap_or_default();
    let cache_key = format!(
        "{:?}|{:?}|{}|{}",
        names, options.extra_dirs, options.no_cache, current_path
    );

    if !options.no_cache
        && let Ok(guard) = resolution_cache().lock()
        && let Some(entry) = guard.get(&cache_key)
        && Instant::now() < entry.expires
    {
        return entry.value.clone();
    }

    let home = home_dir();
    let mut problems = Vec::new();
    let env_path_dirs = parse_path_dirs(Some(&current_path));
    let login = login_shell_dirs();
    if let Some(problem) = login.problem {
        problems.push(problem);
    }

    let mut node_candidates: Vec<PathBuf> = options
        .extra_dirs
        .iter()
        .map(|dir| dir.join("node"))
        .collect();
    node_candidates.extend(candidate_node_paths(&home));
    node_candidates.extend(env_path_dirs.iter().map(|dir| Path::new(dir).join("node")));
    node_candidates.extend(login.dirs.iter().map(|dir| Path::new(dir).join("node")));

    let node_path = first_existing(&node_candidates);

    let mut dir_order = Vec::new();
    let mut add_dir = |dir: String| {
        if !dir.is_empty() && !dir_order.contains(&dir) && Path::new(&dir).exists() {
            dir_order.push(dir);
        }
    };

    if let Some(ref np) = node_path
        && let Some(parent) = np.parent()
    {
        add_dir(parent.to_string_lossy().to_string());
    }
    for dir in &options.extra_dirs {
        add_dir(dir.to_string_lossy().to_string());
    }
    for dir in &env_path_dirs {
        add_dir(dir.clone());
    }
    add_dir(home.join(".local/bin").to_string_lossy().to_string());
    add_dir("/usr/local/bin".to_string());
    add_dir("/opt/homebrew/bin".to_string());
    for dir in &login.dirs {
        add_dir(dir.clone());
    }

    let mut tools = Vec::new();
    let mut missing = Vec::new();
    for name in &names {
        let found = if name == "node" {
            node_path.clone()
        } else {
            let candidates: Vec<PathBuf> = dir_order
                .iter()
                .map(|dir| Path::new(dir).join(name))
                .collect();
            first_existing(&candidates)
        };
        if let Some(path) = found {
            tools.push(ToolLocation {
                name: name.clone(),
                path: path.to_string_lossy().to_string(),
            });
        } else {
            missing.push(name.clone());
        }
    }

    if node_path.is_none() {
        problems.push(
            "No Node.js installation was found. Install Node (nodejs.org, or through nvm) so site dependencies can be prepared.".to_string(),
        );
    }

    let mut merged_dirs = dir_order.clone();
    merged_dirs.extend(env_path_dirs);
    let path_env = join_path_dirs(&merged_dirs);

    let value = ResolvedRuntime {
        node_path: node_path.map(|p| p.to_string_lossy().to_string()),
        executable_dirs: dir_order,
        tools,
        missing,
        problems,
        path_env,
    };

    if let Ok(mut guard) = resolution_cache().lock() {
        guard.insert(
            cache_key,
            CachedRuntime {
                value: value.clone(),
                expires: Instant::now() + RESOLUTION_TTL,
            },
        );
    }

    value
}

/// Builds a child `PATH` string with discovered executable directories prepended.
pub fn child_path_for_tools() -> String {
    let runtime = resolve_installed_executables(&ResolveOptions {
        names: Some(Vec::new()),
        ..ResolveOptions::default()
    });
    if runtime.executable_dirs.is_empty() {
        env::var("PATH").unwrap_or_default()
    } else {
        runtime.path_env
    }
}

/// Resolves a bare command name (e.g. `"pnpm"`, `"git"`, `"agy"`) to its absolute path.
pub fn resolve_tool_path(name: &str) -> Option<PathBuf> {
    let runtime = resolve_installed_executables(&ResolveOptions {
        names: Some(vec![name.to_string()]),
        ..ResolveOptions::default()
    });
    runtime
        .tools
        .into_iter()
        .next()
        .map(|t| PathBuf::from(t.path))
}

#[cfg(unix)]
fn is_shebangless_text_script(path: &Path) -> bool {
    use std::io::Read as _;

    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut head = [0_u8; 512];
    let Ok(n) = file.read(&mut head) else {
        return false;
    };
    let slice = &head[..n];
    n > 0 && !slice.starts_with(b"#!") && !slice.contains(&0)
}

#[cfg(target_os = "macos")]
fn is_unexecutable_binary_on_macos(path: &Path) -> bool {
    use std::io::Read as _;
    use std::os::unix::fs::PermissionsExt as _;

    // Native Mach-O (32/64-bit) and Universal/Fat Mach-O (32/64-bit) magics
    // are executed directly by the macOS kernel rather than falling back to /bin/sh.
    const MACHO_MAGICS: [[u8; 4]; 8] = [
        [0xFE, 0xED, 0xFA, 0xCE],
        [0xCE, 0xFA, 0xED, 0xFE],
        [0xFE, 0xED, 0xFA, 0xCF],
        [0xCF, 0xFA, 0xED, 0xFE],
        [0xCA, 0xFE, 0xBA, 0xBE],
        [0xBE, 0xBA, 0xFE, 0xCA],
        [0xCA, 0xFE, 0xBA, 0xBF],
        [0xBF, 0xBA, 0xFE, 0xCA],
    ];

    // Only inspect explicit paths; bare command names are resolved via PATH.
    if !path.as_os_str().as_encoded_bytes().contains(&b'/') {
        return false;
    }
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || (meta.permissions().mode() & 0o111 == 0) {
        return false;
    }
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut head = [0_u8; 512];
    let Ok(n) = file.read(&mut head) else {
        return false;
    };
    let slice = &head[..n];
    if n == 0 || slice.starts_with(b"#!") || !slice.contains(&0) {
        return false;
    }
    let is_macho = slice.len() >= 4 && MACHO_MAGICS.iter().any(|magic| slice.starts_with(magic));
    !is_macho
}

/// Spawns an external tool command, retrying shebang-less POSIX `sh` text shims
/// (such as modern `pnpm` v11+/v12 launchers before native binary installation)
/// via `/bin/sh -- <bin> <args...>` when the OS rejects direct exec with `ENOEXEC`.
///
/// Binary files containing NUL bytes are never passed to `/bin/sh`.
///
/// # Errors
/// Returns any OS spawn error from executing `bin` (or `/bin/sh` when falling back
/// for a shebang-less text script).
pub fn spawn_tool_command<I, S, F>(
    bin: &Path,
    args: I,
    mut configure: F,
) -> std::io::Result<tokio::process::Child>
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
    F: FnMut(&mut tokio::process::Command),
{
    #[cfg(target_os = "macos")]
    if is_unexecutable_binary_on_macos(bin) {
        return Err(std::io::Error::from_raw_os_error(
            nix::errno::Errno::ENOEXEC as i32,
        ));
    }

    let collected: Vec<std::ffi::OsString> = args
        .into_iter()
        .map(|arg| arg.as_ref().to_os_string())
        .collect();

    let mut cmd = tokio::process::Command::new(bin);
    cmd.args(&collected);
    configure(&mut cmd);

    match cmd.spawn() {
        Ok(child) => Ok(child),
        #[cfg(unix)]
        Err(err)
            if err.raw_os_error() == Some(nix::errno::Errno::ENOEXEC as i32)
                && is_shebangless_text_script(bin) =>
        {
            let mut sh = tokio::process::Command::new("/bin/sh");
            sh.arg("--").arg(bin).args(&collected);
            configure(&mut sh);
            sh.spawn()
        }
        Err(err) => Err(err),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sentinel_path_ignoring_login_banners() {
        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let path_str = temp.path().to_string_lossy();
            let raw = format!(
                "Welcome to Ubuntu!\n{PATH_SENTINEL_START}{path_str}:/nonexistent/cauldron/dir{PATH_SENTINEL_END}\nbye"
            );
            let parsed = parse_login_shell_path_output(&raw);
            assert_eq!(parsed, vec![path_str.to_string()]);
        }
    }

    #[test]
    fn version_ordering_sorts_numerically_descending() {
        assert!(parse_version_parts("v26.13.0") > parse_version_parts("v9.8.0"));
        assert!(parse_version_parts("v22.23.4") > parse_version_parts("v20.11.0"));
    }

    #[test]
    fn prefers_compatible_node_22_across_version_managers_before_fallbacks() {
        let make_exec = |path: &Path| {
            if let Some(parent) = path.parent() {
                assert!(fs::create_dir_all(parent).is_ok());
            }
            assert!(fs::write(path, "#!/bin/sh\n").is_ok());
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt as _;
                assert!(fs::set_permissions(path, fs::Permissions::from_mode(0o755)).is_ok());
            }
        };

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let home = temp.path();
            let nvm18 = home.join(".nvm/versions/node/v18.20.0/bin/node");
            let nvm20 = home.join(".nvm/versions/node/v20.19.0/bin/node");
            let fnm22 = home.join(".local/share/fnm/node-versions/v22.23.4/installation/bin/node");
            let asdf22 = home.join(".asdf/installs/nodejs/22.14.0/bin/node");
            make_exec(&nvm18);
            make_exec(&nvm20);
            make_exec(&fnm22);
            make_exec(&asdf22);

            let candidates = candidate_node_paths(home);
            let idx = |target: &Path| candidates.iter().position(|p| p == target);
            let (Some(fnm_i), Some(asdf_i), Some(nvm20_i), Some(nvm18_i)) =
                (idx(&fnm22), idx(&asdf22), idx(&nvm20), idx(&nvm18))
            else {
                assert!(idx(&fnm22).is_some(), "missing fnm22");
                assert!(idx(&asdf22).is_some(), "missing asdf22");
                assert!(idx(&nvm20).is_some(), "missing nvm20");
                assert!(idx(&nvm18).is_some(), "missing nvm18");
                return;
            };
            assert!(fnm_i < asdf_i);
            assert!(asdf_i < nvm20_i);
            assert!(nvm20_i < nvm18_i);
            assert_eq!(first_existing(&candidates), Some(fnm22));
        }

        let fallback_dir = tempfile::tempdir().ok();
        assert!(fallback_dir.is_some());
        if let Some(temp) = fallback_dir {
            let home = temp.path();
            let nvm18 = home.join(".nvm/versions/node/v18.20.0/bin/node");
            make_exec(&nvm18);
            let candidates = candidate_node_paths(home);
            assert!(candidates.contains(&nvm18));
        }
    }

    #[cfg(unix)]
    #[test]
    fn login_shell_probe_times_out_and_reaps_hanging_shell() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let script = temp.path().join("hang-shell");
            assert!(fs::write(&script, "#!/bin/sh\nsleep 10\n").is_ok());
            assert!(fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).is_ok());

            let started = Instant::now();
            let result = probe_login_shell_with(&script, temp.path(), Duration::from_millis(150));
            assert!(started.elapsed() < Duration::from_secs(2));
            assert_eq!(result.dirs, Vec::<String>::new());
            assert!(
                result
                    .problem
                    .as_deref()
                    .is_some_and(|p| p.contains("timed out"))
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn login_shell_probe_does_not_hang_on_background_child_holding_pipe() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let script = temp.path().join("bg-pipe-shell");
            let body = format!(
                "#!/bin/sh\nsleep 10 &\nprintf '{PATH_SENTINEL_START}%s{PATH_SENTINEL_END}' '{}'\n",
                temp.path().display()
            );
            assert!(fs::write(&script, body).is_ok());
            assert!(fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).is_ok());

            let started = Instant::now();
            let result = probe_login_shell_with(&script, temp.path(), Duration::from_millis(150));
            assert!(started.elapsed() < Duration::from_secs(2));
            assert_eq!(result.dirs, Vec::<String>::new());
            assert!(
                result
                    .problem
                    .as_deref()
                    .is_some_and(|p| p.contains("timed out"))
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn login_shell_probe_parses_path_within_deadline() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let script = temp.path().join("ok-shell");
            let body = format!(
                "#!/bin/sh\nprintf '{PATH_SENTINEL_START}%s{PATH_SENTINEL_END}' '{}'\n",
                temp.path().display()
            );
            assert!(fs::write(&script, body).is_ok());
            assert!(fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).is_ok());

            let result = probe_login_shell_with(&script, temp.path(), Duration::from_secs(2));
            assert_eq!(result.dirs, vec![temp.path().to_string_lossy().to_string()]);
            assert!(result.problem.is_none());
        }
    }

    #[test]
    fn resolves_node_in_current_environment() {
        reset_runtime_resolution_cache();
        let resolved = resolve_installed_executables(&ResolveOptions {
            names: Some(vec!["node".to_string()]),
            no_cache: true,
            ..ResolveOptions::default()
        });
        assert!(resolved.node_path.is_some());
        assert_eq!(resolved.tools.len(), 1);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn spawns_shebangless_sh_shim_without_expanding_arguments() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let shim = temp.path().join("fake-pnpm");
            let script = "printf 'arg0=%s|arg1=%s|arg2=%s\\n' \"$0\" \"$1\" \"$2\"\n";
            assert!(fs::write(&shim, script).is_ok());
            assert!(fs::set_permissions(&shim, fs::Permissions::from_mode(0o755)).is_ok());

            let child = spawn_tool_command(&shim, ["hello world", "$(echo nope)"], |cmd| {
                cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
            });
            assert!(child.is_ok(), "spawn failed: {:?}", child.err());
            if let Ok(proc_child) = child {
                let output = proc_child.wait_with_output().await;
                assert!(output.is_ok());
                if let Ok(out) = output {
                    assert!(out.status.success(), "status={:?}", out.status);
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    let expected = format!(
                        "arg0={}|arg1=hello world|arg2=$(echo nope)\n",
                        shim.display()
                    );
                    assert_eq!(stdout, expected);
                }
            }
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn refuses_shell_fallback_for_binary_files() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().ok();
        assert!(dir.is_some());
        if let Some(temp) = dir {
            let bin = temp.path().join("fake-binary");
            assert!(fs::write(&bin, b"\x00ELFfake-binary-bytes").is_ok());
            assert!(fs::set_permissions(&bin, fs::Permissions::from_mode(0o755)).is_ok());

            let res = spawn_tool_command(&bin, ["arg"], |cmd| {
                cmd.stdout(Stdio::null()).stderr(Stdio::null());
            });
            assert!(res.is_err());
            if let Err(err) = res {
                assert_eq!(err.raw_os_error(), Some(nix::errno::Errno::ENOEXEC as i32));
            }
        }
    }
}
