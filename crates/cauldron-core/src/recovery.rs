//! Crash-safe Inspector and Content draft recovery stored per site in user data.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::CoreError;
use crate::files::{hash_of, write_file_atomic};

/// A single unsaved Inspector or Content draft persisted for crash recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    /// Stable draft key identifying the field/control.
    pub key: String,
    /// Relative site file path.
    pub file: String,
    /// Source line number.
    pub line: u32,
    /// Source column number.
    pub column: u32,
    /// Element or entry name.
    pub name: String,
    /// Field being edited.
    pub field: String,
    /// Unsaved draft value.
    pub value: String,
    /// Optional disk hash when editing started.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_hash: Option<String>,
    /// Optional content schema hash.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schema_hash: Option<String>,
    /// Timestamp when saved (accepts ISO-8601 string or epoch ms from TypeScript).
    #[serde(deserialize_with = "deserialize_saved_at")]
    pub saved_at: String,
}

fn deserialize_saved_at<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    struct SavedAtVisitor;

    impl serde::de::Visitor<'_> for SavedAtVisitor {
        type Value = String;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a timestamp string or integer")
        }

        fn visit_str<E: serde::de::Error>(self, v: &str) -> Result<Self::Value, E> {
            Ok(v.to_string())
        }

        fn visit_string<E: serde::de::Error>(self, v: String) -> Result<Self::Value, E> {
            Ok(v)
        }

        fn visit_u64<E: serde::de::Error>(self, v: u64) -> Result<Self::Value, E> {
            Ok(v.to_string())
        }

        fn visit_i64<E: serde::de::Error>(self, v: i64) -> Result<Self::Value, E> {
            Ok(v.to_string())
        }
    }

    deserializer.deserialize_any(SavedAtVisitor)
}

/// Result of reading persisted drafts for a site.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftsRead {
    /// Recovered drafts.
    pub drafts: Vec<Draft>,
    /// Visible problem message if the recovery file existed but was damaged.
    pub problem: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct RecoveryEnvelope {
    root: String,
    drafts: Vec<Draft>,
}

fn recovery_file(user_data: &Path, site_root: &str) -> PathBuf {
    let digest = hash_of(site_root);
    user_data
        .join("recovery")
        .join(format!("{}.json", &digest[..16]))
}

/// Persists drafts for `site_root`, removing the file if `drafts` is empty.
///
/// # Errors
/// Returns [`CoreError::Io`] or [`CoreError::Json`] if writing or removing fails.
pub fn save_drafts(user_data: &Path, site_root: &str, drafts: &[Draft]) -> Result<(), CoreError> {
    let target = recovery_file(user_data, site_root);
    if drafts.is_empty() {
        return clear_drafts(user_data, site_root);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|source| CoreError::Io {
            path: parent.to_path_buf(),
            source,
        })?;
    }
    let payload = serde_json::to_string_pretty(&RecoveryEnvelope {
        root: site_root.to_string(),
        drafts: drafts.to_vec(),
    })
    .map_err(|source| CoreError::Json {
        context: "recovery drafts".to_string(),
        source,
    })?;
    write_file_atomic(&target, &payload)
}

/// Loads persisted drafts for `site_root`. Missing file = empty list with no
/// problem; damaged JSON or bad shape surfaces a visible problem.
pub fn load_drafts(user_data: &Path, site_root: &str) -> DraftsRead {
    let target = recovery_file(user_data, site_root);
    let text = match fs::read_to_string(&target) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return DraftsRead {
                drafts: Vec::new(),
                problem: None,
            };
        }
        Err(err) => {
            return DraftsRead {
                drafts: Vec::new(),
                problem: Some(format!("Recovery drafts could not be read: {err}")),
            };
        }
    };

    let val: Value = match serde_json::from_str(&text) {
        Ok(val) => val,
        Err(err) => {
            return DraftsRead {
                drafts: Vec::new(),
                problem: Some(format!("Recovery drafts file is damaged: {err}")),
            };
        }
    };

    let Some(drafts_val) = val.get("drafts").filter(|v| v.is_array()) else {
        return DraftsRead {
            drafts: Vec::new(),
            problem: Some("Recovery drafts file is missing a valid drafts list.".to_string()),
        };
    };

    match serde_json::from_value::<Vec<Draft>>(drafts_val.clone()) {
        Ok(drafts) => DraftsRead {
            drafts,
            problem: None,
        },
        Err(err) => DraftsRead {
            drafts: Vec::new(),
            problem: Some(format!("Recovery drafts file has an invalid entry: {err}")),
        },
    }
}

/// Removes the persisted recovery file for `site_root` if present.
///
/// # Errors
/// Returns [`CoreError::Io`] if deletion fails for a reason other than `NotFound`.
pub fn clear_drafts(user_data: &Path, site_root: &str) -> Result<(), CoreError> {
    let target = recovery_file(user_data, site_root);
    match fs::remove_file(&target) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(source) => Err(CoreError::Io {
            path: target,
            source,
        }),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn saves_loads_and_clears_drafts() {
        let dir = tempdir().unwrap();
        let draft = Draft {
            key: "text:1".to_string(),
            file: "src/pages/index.astro".to_string(),
            line: 10,
            column: 3,
            name: "h1".to_string(),
            field: "text".to_string(),
            value: "Hello".to_string(),
            base_hash: Some("abc".to_string()),
            schema_hash: None,
            saved_at: "2026-12-21T00:00:00Z".to_string(),
        };
        save_drafts(dir.path(), "/tmp/site", std::slice::from_ref(&draft)).unwrap();
        let loaded = load_drafts(dir.path(), "/tmp/site");
        assert!(loaded.problem.is_none());
        assert_eq!(loaded.drafts, vec![draft]);

        save_drafts(dir.path(), "/tmp/site", &[]).unwrap();
        let empty = load_drafts(dir.path(), "/tmp/site");
        assert!(empty.problem.is_none());
        assert_eq!(empty.drafts.len(), 0);
    }

    #[test]
    fn deserializes_numeric_saved_at_from_typescript() {
        let json = r#"{
            "key": "text:1",
            "file": "src/pages/index.astro",
            "line": 4,
            "column": 2,
            "name": "p",
            "field": "text",
            "value": "Draft",
            "savedAt": 1766380000000
        }"#;
        let parsed: Draft = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.saved_at, "1766380000000");
    }
}
