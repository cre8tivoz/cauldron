//! Asset image saving (exclusive atomic non-clobbering) and SSRF-hardened stock photo download.

use std::net::ToSocketAddrs;
use std::path::Path;
use std::time::Duration;

use cauldron_core::{
    create_bytes_atomic, is_blocked_remote_hostname, is_inside, is_private_or_local_ip,
};
use serde::{Deserialize, Serialize};
use url::Url;

const MAX_STOCK_BYTES: usize = 25 * 1024 * 1024;
const MAX_REDIRECT_HOPS: usize = 5;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);

/// Policy when a target asset filename already exists in `public/images/`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum CollisionPolicy {
    /// Try `stem-2.ext` .. `stem-1000.ext`.
    #[default]
    Rename,
    /// Fail instead of renaming or overwriting.
    Refuse,
}

/// Curated stock photo entry (`CURATED_STOCK_PHOTOS` stays empty per WDL-171).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockPhoto {
    /// Photo identifier.
    pub id: String,
    /// Display title.
    pub title: String,
    /// Photographer credit.
    pub photographer: String,
    /// Source provider (`"Unsplash"` or `"Pexels"`).
    pub source: String,
    /// Attribution page URL.
    pub source_url: String,
    /// Thumbnail URL.
    pub thumb_url: String,
    /// Full-resolution download URL.
    pub full_url: String,
    /// Associated design direction ID.
    pub direction_id: String,
    /// Category tag.
    pub category: String,
}

/// Result of saving an image into `public/images/`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetSaveResult {
    /// Whether the asset was saved.
    pub ok: bool,
    /// Site-relative path (e.g. `"/images/hero.webp"`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relative_path: Option<String>,
    /// Failure explanation if `ok == false`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

/// Returns curated stock photos matching optional query and direction filters.
pub fn get_curated_photos(_query: Option<&str>, _direction_id: Option<&str>) -> Vec<StockPhoto> {
    Vec::new()
}

fn sanitize_asset_filename(file_name: &str) -> std::result::Result<String, String> {
    let trimmed = file_name.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || Path::new(trimmed).is_absolute()
    {
        return Err("Invalid asset file name.".to_string());
    }
    let base = Path::new(trimmed)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid asset file name.".to_string())?;
    let cleaned: String = base
        .to_ascii_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '-'
            }
        })
        .collect();
    let stripped = cleaned.trim_start_matches('.').to_string();
    if stripped.is_empty() {
        return Err("Asset file name has no usable characters.".to_string());
    }
    Ok(stripped)
}

fn split_stem_ext(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(idx) if idx > 0 => (&name[..idx], &name[idx..]),
        _ => (name, ""),
    }
}

/// Saves image bytes atomically under `<root>/public/images/` without overwriting existing files.
pub fn save_asset_file(
    root: &Path,
    file_name: &str,
    bytes: &[u8],
    policy: CollisionPolicy,
) -> AssetSaveResult {
    if bytes.is_empty() {
        return AssetSaveResult {
            ok: false,
            relative_path: None,
            problem: Some("Image data is empty.".to_string()),
        };
    }

    let safe_name = match sanitize_asset_filename(file_name) {
        Ok(name) => name,
        Err(problem) => {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some(problem),
            };
        }
    };

    let images_dir = root.join("public").join("images");
    if !is_inside(root, &images_dir) {
        return AssetSaveResult {
            ok: false,
            relative_path: None,
            problem: Some("public/images resolves outside the site folder.".to_string()),
        };
    }
    if let Err(err) = std::fs::create_dir_all(&images_dir) {
        return AssetSaveResult {
            ok: false,
            relative_path: None,
            problem: Some(format!("Could not create public/images: {err}")),
        };
    }

    let (stem, ext) = split_stem_ext(&safe_name);
    let max_attempts = match policy {
        CollisionPolicy::Rename => 1000,
        CollisionPolicy::Refuse => 1,
    };

    for attempt in 1..=max_attempts {
        let candidate_name = if attempt == 1 {
            safe_name.clone()
        } else {
            format!("{stem}-{attempt}{ext}")
        };
        let target = images_dir.join(&candidate_name);
        if !is_inside(root, &target) {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some("Asset path escapes the site folder.".to_string()),
            };
        }
        match create_bytes_atomic(&target, bytes) {
            Ok(()) => {
                return AssetSaveResult {
                    ok: true,
                    relative_path: Some(format!("/images/{candidate_name}")),
                    problem: None,
                };
            }
            Err(
                cauldron_core::CoreError::AlreadyExists { .. }
                | cauldron_core::CoreError::Io { .. },
            ) if policy == CollisionPolicy::Rename && target.exists() => {}
            Err(err) => {
                return AssetSaveResult {
                    ok: false,
                    relative_path: None,
                    problem: Some(format!("Could not save asset: {err}")),
                };
            }
        }
    }

    AssetSaveResult {
        ok: false,
        relative_path: None,
        problem: Some("Too many files with the same name in public/images.".to_string()),
    }
}

/// Validates a remote stock-photo URL against HTTPS-only and SSRF rules (including DNS lookup).
///
/// # Errors
/// Returns an error message if the URL is not `https://`, points to a blocked local/private host,
/// or resolves to a private/loopback IP address.
pub fn validate_stock_photo_url(
    raw_url: &str,
    check_dns: bool,
) -> std::result::Result<Url, String> {
    let parsed = Url::parse(raw_url).map_err(|_| "Invalid image URL.".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Only https:// image URLs are allowed.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Image URL has no host.".to_string())?;
    if is_blocked_remote_hostname(host) {
        return Err(format!("Blocked local or private host: {host}"));
    }
    if check_dns {
        let port = parsed.port_or_known_default().unwrap_or(443);
        let addrs = (host, port)
            .to_socket_addrs()
            .map_err(|err| format!("Could not resolve host {host}: {err}"))?;
        let mut saw_any = false;
        for addr in addrs {
            saw_any = true;
            if is_private_or_local_ip(&addr.ip().to_string()) {
                return Err(format!(
                    "Blocked private or loopback IP address resolved for {host}."
                ));
            }
        }
        if !saw_any {
            return Err(format!("Host {host} returned no IP addresses."));
        }
    }
    Ok(parsed)
}

fn ext_for_image_mime(content_type: &str) -> Option<&'static str> {
    let mime = content_type.split(';').next()?.trim().to_ascii_lowercase();
    match mime.as_str() {
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/webp" => Some("webp"),
        "image/avif" => Some("avif"),
        "image/gif" => Some("gif"),
        _ => None,
    }
}

/// Downloads a remote HTTPS image with SSRF checks on every redirect hop (max 5)
/// and a 25 MiB byte limit, then saves it into `public/images/`.
#[allow(clippy::too_many_lines)]
pub async fn download_and_save_stock_photo(
    root: &Path,
    photo_id: &str,
    raw_url: &str,
) -> AssetSaveResult {
    let client = match reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some(format!("Could not create HTTP client: {err}")),
            };
        }
    };

    let mut current = match validate_stock_photo_url(raw_url, true) {
        Ok(url) => url,
        Err(problem) => {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some(problem),
            };
        }
    };

    for _hop in 0..=MAX_REDIRECT_HOPS {
        let resp = match client.get(current.clone()).send().await {
            Ok(r) => r,
            Err(err) => {
                return AssetSaveResult {
                    ok: false,
                    relative_path: None,
                    problem: Some(format!("Could not download image: {err}")),
                };
            }
        };

        if resp.status().is_redirection() {
            let Some(location) = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
            else {
                return AssetSaveResult {
                    ok: false,
                    relative_path: None,
                    problem: Some("Redirect response had no Location header.".to_string()),
                };
            };
            let Ok(next_url) = current.join(location) else {
                return AssetSaveResult {
                    ok: false,
                    relative_path: None,
                    problem: Some("Invalid redirect URL.".to_string()),
                };
            };
            current = match validate_stock_photo_url(next_url.as_str(), true) {
                Ok(u) => u,
                Err(problem) => {
                    return AssetSaveResult {
                        ok: false,
                        relative_path: None,
                        problem: Some(problem),
                    };
                }
            };
            continue;
        }

        if !resp.status().is_success() {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some(format!(
                    "Image download failed with HTTP {}.",
                    resp.status()
                )),
            };
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let Some(ext) = ext_for_image_mime(content_type) else {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some(format!("Unsupported image content type: {content_type}")),
            };
        };

        if let Some(len) = resp.content_length()
            && usize::try_from(len).unwrap_or(usize::MAX) > MAX_STOCK_BYTES
        {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some("Image exceeds the 25 MB limit.".to_string()),
            };
        }

        let Ok(bytes) = resp.bytes().await else {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some("Failed while reading image stream.".to_string()),
            };
        };
        if bytes.len() > MAX_STOCK_BYTES {
            return AssetSaveResult {
                ok: false,
                relative_path: None,
                problem: Some("Image exceeds the 25 MB limit.".to_string()),
            };
        }

        let stem = if photo_id.trim().is_empty() {
            "photo"
        } else {
            photo_id.trim()
        };
        return save_asset_file(
            root,
            &format!("{stem}.{ext}"),
            &bytes,
            CollisionPolicy::Rename,
        );
    }

    AssetSaveResult {
        ok: false,
        relative_path: None,
        problem: Some("Too many redirects while downloading image.".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_assets_atomically_and_renames_on_collision() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let first = save_asset_file(
            temp.path(),
            "Hero Photo.webp",
            b"img1",
            CollisionPolicy::Rename,
        );
        assert!(first.ok);
        assert_eq!(
            first.relative_path.as_deref(),
            Some("/images/hero-photo.webp")
        );

        let second = save_asset_file(
            temp.path(),
            "Hero Photo.webp",
            b"img2",
            CollisionPolicy::Rename,
        );
        assert!(second.ok);
        assert_eq!(
            second.relative_path.as_deref(),
            Some("/images/hero-photo-2.webp")
        );

        let refused = save_asset_file(
            temp.path(),
            "Hero Photo.webp",
            b"img3",
            CollisionPolicy::Refuse,
        );
        assert!(!refused.ok);

        let traversal =
            save_asset_file(temp.path(), "../evil.png", b"img4", CollisionPolicy::Rename);
        assert!(!traversal.ok);
    }

    #[test]
    fn rejects_non_https_and_local_ssrf_urls() {
        assert!(validate_stock_photo_url("http://example.com/a.jpg", false).is_err());
        assert!(validate_stock_photo_url("https://localhost/a.jpg", false).is_err());
        assert!(validate_stock_photo_url("https://127.0.0.1/a.jpg", false).is_err());
        assert!(validate_stock_photo_url("https://169.254.169.254/latest", false).is_err());
        assert!(validate_stock_photo_url("https://images.unsplash.com/photo-1", false).is_ok());
    }
}
