//! Safe filesystem primitives: SHA-256 hashing, atomic writes, exclusive
//! creation, strict symlink-aware root containment, SSRF host guards, and
//! direction persistence (`cauldron/tokens.css`, `DESIGN.md`, `design.json`).

use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::{Component, Path, PathBuf};

use cauldron_catalogue::{DesignDirection, design_document, find_direction, tokens_css};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use uuid::Uuid;

use crate::error::CoreError;

const MAX_SYMLINK_DEPTH: usize = 40;
const MAX_TEMP_ATTEMPTS: usize = 8;

/// UTF-8 file contents paired with their lowercase hex SHA-256 hash.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileSnapshot {
    /// UTF-8 text read from disk.
    pub text: String,
    /// Lowercase 64-character SHA-256 hex digest of `text`.
    pub hash: String,
}

/// Computes lowercase 64-character hex SHA-256 of raw bytes.
pub fn hash_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

/// Computes lowercase 64-character hex SHA-256 of UTF-8 text.
pub fn hash_of(text: &str) -> String {
    hash_bytes(text.as_bytes())
}

/// Reads a UTF-8 file and returns its text along with its SHA-256 hash.
///
/// # Errors
/// Returns [`CoreError::Io`] if the file cannot be read as UTF-8.
pub fn read_file(path: &Path) -> Result<FileSnapshot, CoreError> {
    let text = fs::read_to_string(path).map_err(|source| CoreError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    let hash = hash_of(&text);
    Ok(FileSnapshot { text, hash })
}

fn open_temp_sibling(target: &Path, mode: Option<u32>) -> Result<(PathBuf, fs::File), CoreError> {
    let parent = target.parent().unwrap_or_else(|| Path::new("."));
    let base = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let pid = std::process::id();

    for _ in 0..MAX_TEMP_ATTEMPTS {
        let token = Uuid::new_v4().simple().to_string();
        let temp_name = format!(".{base}.cauldron-{pid}-{}", &token[..12]);
        let temp_path = parent.join(temp_name);
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(unix)]
        if let Some(m) = mode {
            use std::os::unix::fs::OpenOptionsExt as _;
            opts.mode(m);
        }
        #[cfg(not(unix))]
        let _ = mode;

        match opts.open(&temp_path) {
            Ok(file) => return Ok((temp_path, file)),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(source) => {
                return Err(CoreError::Io {
                    path: temp_path,
                    source,
                });
            }
        }
    }
    Err(CoreError::Invalid(format!(
        "could not allocate unique temp file beside `{}`",
        target.display()
    )))
}

/// Atomically writes raw bytes to `target` via an exclusive sibling temp file
/// and `rename`, never following a pre-existing symlink at `target`.
///
/// # Errors
/// Returns [`CoreError::Io`] if creating, writing, syncing, or renaming fails.
pub fn write_bytes_atomic(target: &Path, bytes: &[u8], mode: Option<u32>) -> Result<(), CoreError> {
    let (temp_path, mut file) = open_temp_sibling(target, mode)?;
    let write_res = file
        .write_all(bytes)
        .and_then(|()| file.flush())
        .and_then(|()| file.sync_all());
    drop(file);

    if let Err(source) = write_res {
        let _ = fs::remove_file(&temp_path);
        return Err(CoreError::Io {
            path: temp_path,
            source,
        });
    }

    if let Err(source) = fs::rename(&temp_path, target) {
        let _ = fs::remove_file(&temp_path);
        return Err(CoreError::Io {
            path: target.to_path_buf(),
            source,
        });
    }
    Ok(())
}

/// Atomically writes UTF-8 text to `target`.
///
/// # Errors
/// Returns [`CoreError::Io`] on filesystem failure.
pub fn write_file_atomic(target: &Path, content: &str) -> Result<(), CoreError> {
    write_bytes_atomic(target, content.as_bytes(), None)
}

/// Exclusively creates `target` via an atomic sibling temp file + hard-link
/// publish so an existing file is never overwritten.
///
/// # Errors
/// Returns [`CoreError::AlreadyExists`] if `target` already exists, or
/// [`CoreError::Io`] on other I/O errors.
pub fn create_bytes_atomic(target: &Path, bytes: &[u8]) -> Result<(), CoreError> {
    let (temp_path, mut file) = open_temp_sibling(target, None)?;
    let write_res = file
        .write_all(bytes)
        .and_then(|()| file.flush())
        .and_then(|()| file.sync_all());
    drop(file);

    if let Err(source) = write_res {
        let _ = fs::remove_file(&temp_path);
        return Err(CoreError::Io {
            path: temp_path,
            source,
        });
    }

    let link_res = fs::hard_link(&temp_path, target);
    let _ = fs::remove_file(&temp_path);
    match link_res {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
            Err(CoreError::AlreadyExists {
                path: target.to_path_buf(),
            })
        }
        Err(source) => Err(CoreError::Io {
            path: target.to_path_buf(),
            source,
        }),
    }
}

/// Exclusively creates a UTF-8 file without overwriting an existing one.
///
/// # Errors
/// Returns [`CoreError::AlreadyExists`] or [`CoreError::Io`].
pub fn create_file_atomic(target: &Path, content: &str) -> Result<(), CoreError> {
    create_bytes_atomic(target, content.as_bytes())
}

fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn resolve_real(path: &Path, depth: usize) -> Option<PathBuf> {
    if depth > MAX_SYMLINK_DEPTH {
        return None;
    }
    let abs = if path.is_absolute() {
        lexical_normalize(path)
    } else {
        lexical_normalize(&std::env::current_dir().ok()?.join(path))
    };

    if let Ok(canonical) = fs::canonicalize(&abs) {
        return Some(canonical);
    }

    if let Ok(meta) = fs::symlink_metadata(&abs)
        && meta.file_type().is_symlink()
    {
        let link_target = fs::read_link(&abs).ok()?;
        let resolved_link = if link_target.is_absolute() {
            link_target
        } else {
            abs.parent()?.join(link_target)
        };
        return resolve_real(&resolved_link, depth + 1);
    }

    let parent = abs.parent()?;
    if parent == abs {
        return Some(abs);
    }
    let file_name = abs.file_name()?;
    let real_parent = resolve_real(parent, depth + 1)?;
    Some(real_parent.join(file_name))
}

/// Returns `true` strictly if `target` resolves inside `root` (never equal to
/// `root` itself, never escaping via `..` or dangling/chained symlinks).
pub fn is_inside(root: &Path, target: &Path) -> bool {
    let (Some(real_root), Some(real_target)) = (resolve_real(root, 0), resolve_real(target, 0))
    else {
        return false;
    };
    real_target != real_root && real_target.starts_with(&real_root)
}

/// Returns `true` if `path` itself is a symbolic link.
pub fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink())
}

fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || a >= 224
}

fn is_private_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_private_ipv4(v4);
    }
    let segs = ip.segments();
    ip.is_unspecified()
        || ip.is_loopback()
        || (segs[0] & 0xfe00) == 0xfc00
        || (segs[0] & 0xffc0) == 0xfe80
        || (segs[0] & 0xff00) == 0xff00
}

/// Returns `true` if `host` parses as a private, loopback, link-local, or
/// multicast IP address (SSRF guard).
pub fn is_private_or_local_ip(host: &str) -> bool {
    let trimmed = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.');
    match trimmed.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => is_private_ipv4(v4),
        Ok(IpAddr::V6(v6)) => is_private_ipv6(v6),
        Err(_) => false,
    }
}

/// Returns `true` if `hostname` targets localhost, internal domains, or private IPs.
pub fn is_blocked_remote_hostname(hostname: &str) -> bool {
    let clean = hostname
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if clean.is_empty() {
        return true;
    }
    if clean == "localhost"
        || [".localhost", ".local", ".internal"]
            .iter()
            .any(|suffix| clean.ends_with(suffix))
    {
        return true;
    }
    is_private_or_local_ip(&clean)
}

#[derive(Debug, Serialize, Deserialize)]
struct SavedDirectionFile {
    id: String,
    name: Option<String>,
    tokens: Option<DesignDirection>,
}

/// Result of reading `cauldron/design.json` from a site folder.
#[derive(Debug, Clone, PartialEq)]
pub struct DirectionRead {
    /// Loaded direction, or `None` if no direction has been chosen yet.
    pub direction: Option<DesignDirection>,
    /// Visible problem message if the file existed but could not be read/parsed.
    pub problem: Option<String>,
}

/// Saves a design direction into `<root>/cauldron/{tokens.css,DESIGN.md,design.json}`.
///
/// # Errors
/// Returns [`CoreError::OutsideRoot`] if any destination escapes `root` or is a
/// symlink, or [`CoreError::Io`] / [`CoreError::Json`] on write failures.
pub fn write_direction(root: &Path, direction: &DesignDirection) -> Result<(), CoreError> {
    let folder = root.join("cauldron");
    if !is_inside(root, &folder) || is_symlink(&folder) {
        return Err(CoreError::OutsideRoot { path: folder });
    }
    let tokens_path = folder.join("tokens.css");
    let doc_path = folder.join("DESIGN.md");
    let json_path = folder.join("design.json");

    for target in [&tokens_path, &doc_path, &json_path] {
        if !is_inside(root, target) || is_symlink(target) {
            return Err(CoreError::OutsideRoot {
                path: target.clone(),
            });
        }
    }

    let payload = serde_json::to_string_pretty(&SavedDirectionFile {
        id: direction.id.clone(),
        name: Some(direction.name.clone()),
        tokens: Some(direction.clone()),
    })
    .map_err(|source| CoreError::Json {
        context: "cauldron/design.json".to_string(),
        source,
    })?;

    fs::create_dir_all(&folder).map_err(|source| CoreError::Io {
        path: folder.clone(),
        source,
    })?;
    write_file_atomic(&tokens_path, &tokens_css(direction))?;
    write_file_atomic(&doc_path, &design_document(direction))?;
    write_file_atomic(&json_path, &payload)?;
    Ok(())
}

/// Reads `<root>/cauldron/design.json`. A missing file returns `None` with no
/// problem; a damaged file surfaces a visible problem instead of pretending no
/// direction is set.
pub fn read_direction(root: &Path) -> DirectionRead {
    let target = root.join("cauldron/design.json");
    let text = match fs::read_to_string(&target) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return DirectionRead {
                direction: None,
                problem: None,
            };
        }
        Err(err) => {
            return DirectionRead {
                direction: None,
                problem: Some(format!("The design setting could not be read: {err}")),
            };
        }
    };

    let parsed: SavedDirectionFile = match serde_json::from_str(&text) {
        Ok(parsed) => parsed,
        Err(err) => {
            return DirectionRead {
                direction: None,
                problem: Some(format!("The design setting could not be read: {err}")),
            };
        }
    };

    if let Some(mut tokens) = parsed.tokens
        && tokens.id == parsed.id
        && !tokens.type_scale.is_empty()
        && !tokens.fonts.display.family.is_empty()
    {
        if tokens.fonts.detail.is_none()
            && let Ok(Some(preset)) = find_direction(&tokens.id)
        {
            tokens.fonts.detail = preset.fonts.detail;
        }
        return DirectionRead {
            direction: Some(tokens),
            problem: None,
        };
    }

    match find_direction(&parsed.id) {
        Ok(found) => DirectionRead {
            direction: found,
            problem: None,
        },
        Err(err) => DirectionRead {
            direction: None,
            problem: Some(format!("The design setting could not be read: {err}")),
        },
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn atomic_write_and_exclusive_create_work() {
        let dir = tempdir().unwrap();
        let file = dir.path().join("hello.astro");
        create_file_atomic(&file, "v1").unwrap();
        assert!(matches!(
            create_file_atomic(&file, "v2"),
            Err(CoreError::AlreadyExists { .. })
        ));
        write_file_atomic(&file, "v2").unwrap();
        let snap = read_file(&file).unwrap();
        assert_eq!(snap.text, "v2");
        assert_eq!(snap.hash, hash_of("v2"));
    }

    #[test]
    fn is_inside_rejects_root_itself_parent_escape_and_symlink_escape() {
        let outer = tempdir().unwrap();
        let site = outer.path().join("site");
        fs::create_dir(&site).unwrap();
        let outside_file = outer.path().join("secret.txt");
        fs::write(&outside_file, "nope").unwrap();

        assert!(!is_inside(&site, &site));
        assert!(is_inside(&site, &site.join("src/pages/index.astro")));
        assert!(!is_inside(&site, &site.join("../secret.txt")));

        #[cfg(unix)]
        {
            let link = site.join("escape.txt");
            std::os::unix::fs::symlink(&outside_file, &link).unwrap();
            assert!(!is_inside(&site, &link));
        }
    }

    #[test]
    fn ssrf_filters_block_local_and_private_addresses() {
        assert!(is_blocked_remote_hostname("localhost"));
        assert!(is_blocked_remote_hostname("foo.localhost."));
        assert!(is_blocked_remote_hostname("127.0.0.1"));
        assert!(is_blocked_remote_hostname("[::ffff:127.0.0.1]"));
        assert!(is_blocked_remote_hostname("10.0.0.5"));
        assert!(is_blocked_remote_hostname("192.168.1.1"));
        assert!(is_blocked_remote_hostname("169.254.169.254"));
        assert!(!is_blocked_remote_hostname("example.com"));
        assert!(!is_private_or_local_ip("8.8.8.8"));
    }
}
