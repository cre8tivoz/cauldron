//! OS Keychain-backed BYOK API key store (`OpenRouter` default, `Ollama` local, plus optional providers).
//!
//! Security invariants:
//! - Keys are stored exclusively via the OS Keychain (`keyring`: macOS Keychain, Windows Credential
//!   Manager, Linux Secret Service). If no keychain is available, saving is refused — plaintext
//!   keys are NEVER written to disk.
//! - No public status method ever returns raw key bytes to the renderer (`has_key` booleans only).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use cauldron_core::write_file_atomic;
use serde::{Deserialize, Serialize};
use thiserror::Error;

const KEYRING_SERVICE: &str = "com.cre8tivoz.cauldron";

/// User-facing explanation returned when retired direct Anthropic BYOK settings or keys are used.
pub const RETIRED_ANTHROPIC_MESSAGE: &str = "Direct Anthropic API keys are no longer supported. Switch to OpenRouter in Your AI key settings to use Claude models, or pick Claude Code.";

/// Supported BYOK / local model providers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AiProvider {
    /// `OpenRouter` unified gateway (default).
    Openrouter,
    /// Local `Ollama` / `vLLM` / `Unsloth` server (`http://localhost:11434/v1`, no key needed).
    Ollama,
    /// Optional direct `OpenAI` key.
    Openai,
    /// Optional direct Anthropic key.
    Anthropic,
}

impl AiProvider {
    /// All known providers, including retired legacy variants for read-only migration detection.
    pub const ALL: [Self; 4] = [
        Self::Openrouter,
        Self::Ollama,
        Self::Openai,
        Self::Anthropic,
    ];

    /// Active providers offered in **Your AI key** settings.
    pub const SELECTABLE: [Self; 3] = [Self::Openrouter, Self::Openai, Self::Ollama];

    /// Returns `true` for retired legacy providers that cannot be newly configured or called.
    pub const fn is_retired(self) -> bool {
        matches!(self, Self::Anthropic)
    }

    /// Parses a provider slug string.
    pub fn from_slug(slug: &str) -> Option<Self> {
        match slug.trim().to_ascii_lowercase().as_str() {
            "openrouter" => Some(Self::Openrouter),
            "ollama" => Some(Self::Ollama),
            "openai" => Some(Self::Openai),
            "anthropic" => Some(Self::Anthropic),
            _ => None,
        }
    }

    /// Stable lowercase slug.
    pub const fn slug(self) -> &'static str {
        match self {
            Self::Openrouter => "openrouter",
            Self::Ollama => "ollama",
            Self::Openai => "openai",
            Self::Anthropic => "anthropic",
        }
    }

    /// Human-readable label shown in error copy and settings UI.
    pub const fn label(self) -> &'static str {
        match self {
            Self::Openrouter => "OpenRouter",
            Self::Ollama => "Ollama (on this computer)",
            Self::Openai => "OpenAI",
            Self::Anthropic => "Anthropic",
        }
    }

    /// Default model slug for each provider.
    pub const fn default_model(self) -> &'static str {
        match self {
            Self::Openrouter => "anthropic/claude-sonnet-5.6",
            Self::Ollama => "qwen3",
            Self::Openai => "gpt-6.3-astra",
            Self::Anthropic => "claude-sonnet-4-5",
        }
    }

    /// Default `OpenAI`-compatible base URL for HTTP chat completions.
    pub const fn default_base_url(self) -> &'static str {
        match self {
            Self::Openrouter => "https://openrouter.ai/api/v1",
            Self::Ollama => "http://localhost:11434/v1",
            Self::Openai => "https://api.openai.com/v1",
            Self::Anthropic => "https://api.anthropic.com/v1",
        }
    }

    /// Whether this provider requires an API key in the OS Keychain.
    pub const fn needs_key(self) -> bool {
        !matches!(self, Self::Ollama)
    }
}

/// Persisted non-secret BYOK settings (`settings.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiSettings {
    /// Active provider.
    pub provider: AiProvider,
    /// Selected model slug.
    pub model: String,
    /// Optional custom `OpenAI`-compatible base URL (for Ollama / vLLM / Unsloth).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            provider: AiProvider::Openrouter,
            model: AiProvider::Openrouter.default_model().to_string(),
            base_url: None,
        }
    }
}

/// Renderer-safe status snapshot (NEVER includes raw secret keys).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiStatus {
    /// Current non-secret settings.
    pub settings: AiSettings,
    /// Whether an OS Keychain is available for secure key storage.
    pub keychain: bool,
    /// Boolean presence map per provider.
    pub keys: BTreeMap<String, bool>,
}

/// Structured errors returned by [`KeyStore`].
#[derive(Debug, Error)]
pub enum KeyStoreError {
    /// Invalid provider or model identifier.
    #[error("{0}")]
    BadProvider(String),
    /// Empty, whitespace-containing, or overly long API key.
    #[error("{0}")]
    BadKey(String),
    /// OS Keychain is unavailable (key refused rather than written in plaintext).
    #[error("This computer has no keychain Cauldron can use, so the key was not saved.")]
    NoKeychain,
    /// Filesystem or backend failure.
    #[error("Key storage error: {0}")]
    Io(String),
}

/// Pluggable keychain backend (OS native [`OsKeychain`] in production, in-memory in tests).
pub trait KeychainBackend: Send + Sync + std::fmt::Debug {
    /// Returns `true` if secure keychain storage is usable on this machine.
    fn is_available(&self) -> bool;
    /// Stores `secret` for `account`.
    ///
    /// # Errors
    /// Returns a backend error string on failure.
    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String>;
    /// Reads `secret` for `account` (`Ok(None)` if absent).
    ///
    /// # Errors
    /// Returns a backend error string on failure.
    fn get_secret(&self, account: &str) -> Result<Option<String>, String>;
    /// Deletes `secret` for `account`.
    ///
    /// # Errors
    /// Returns a backend error string on failure.
    fn delete_secret(&self, account: &str) -> Result<(), String>;
}

/// Production OS Keychain backend powered by `keyring` (Apple Keychain / Windows `CredMan` / Linux Secret Service).
#[derive(Debug, Default)]
pub struct OsKeychain;

impl KeychainBackend for OsKeychain {
    fn is_available(&self) -> bool {
        keyring::Entry::new(KEYRING_SERVICE, "cauldron-availability-probe").is_ok()
    }

    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| e.to_string())?;
        entry.set_password(secret).map_err(|e| e.to_string())
    }

    fn get_secret(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(err.to_string()),
        }
    }

    fn delete_secret(&self, account: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, account).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        }
    }
}

/// Validates an `OpenAI`-compatible base URL before saving or sending credentials.
///
/// Allows `https://` for any host, `http://` for loopback hosts (or keyless `Ollama`),
/// and rejects missing hosts, non-HTTP(S) schemes, and remote plaintext `http://` URLs
/// for key-bearing providers.
///
/// # Errors
/// Returns a user-facing error message if `raw_url` is invalid or unsafe.
pub fn validate_base_url(provider: AiProvider, raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim();
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Base URL must be a valid http:// or https:// URL.".to_string())?;
    let Some(host) = parsed.host() else {
        return Err("Base URL must include a host name or IP address.".to_string());
    };
    let is_loopback = match host {
        url::Host::Domain(domain) => {
            let lower = domain.to_ascii_lowercase();
            lower == "localhost" || lower.ends_with(".localhost")
        }
        url::Host::Ipv4(ip) => ip.is_loopback(),
        url::Host::Ipv6(ip) => ip.is_loopback(),
    };
    match parsed.scheme() {
        "https" => Ok(trimmed.to_string()),
        "http" if !provider.needs_key() || is_loopback => Ok(trimmed.to_string()),
        "http" => Err(format!(
            "{} requires an https:// base URL (or http:// on localhost) so your API key is not sent in plaintext.",
            provider.label()
        )),
        _ => Err("Base URL must use https:// or http://.".to_string()),
    }
}

/// Manages non-secret settings on disk and encrypted API keys in the OS Keychain.
#[derive(Debug, Clone)]
pub struct KeyStore {
    dir: PathBuf,
    keychain: Arc<dyn KeychainBackend>,
}

impl KeyStore {
    /// Creates a [`KeyStore`] storing `settings.json` in `dir` and keys in `keychain`.
    pub fn new(dir: PathBuf, keychain: Arc<dyn KeychainBackend>) -> Self {
        Self { dir, keychain }
    }

    /// Creates a production [`KeyStore`] backed by [`OsKeychain`].
    pub fn with_os_keychain(dir: PathBuf) -> Self {
        Self::new(dir, Arc::new(OsKeychain))
    }

    fn settings_path(&self) -> PathBuf {
        self.dir.join("settings.json")
    }

    /// Reads `settings.json`, falling back to `OpenRouter` defaults if missing or corrupt.
    pub fn settings(&self) -> AiSettings {
        fs::read_to_string(self.settings_path())
            .ok()
            .and_then(|raw| serde_json::from_str::<AiSettings>(&raw).ok())
            .unwrap_or_default()
    }

    /// Updates active provider/model settings after validating model syntax.
    ///
    /// # Errors
    /// Returns [`KeyStoreError::BadProvider`] if `model` contains whitespace or exceeds 200 chars.
    pub fn set_settings(
        &self,
        provider: AiProvider,
        model: &str,
        base_url: Option<String>,
    ) -> Result<AiSettings, KeyStoreError> {
        if provider.is_retired() {
            return Err(KeyStoreError::BadProvider(
                RETIRED_ANTHROPIC_MESSAGE.to_string(),
            ));
        }
        let trimmed = model.trim();
        if trimmed.len() > 200 || trimmed.chars().any(char::is_whitespace) {
            return Err(KeyStoreError::BadProvider(
                "Model name cannot contain spaces or exceed 200 characters.".to_string(),
            ));
        }
        let validated_base_url = if let Some(raw) = base_url {
            if raw.trim().is_empty() {
                None
            } else {
                Some(validate_base_url(provider, &raw).map_err(KeyStoreError::BadProvider)?)
            }
        } else {
            None
        };
        let next = AiSettings {
            provider,
            model: if trimmed.is_empty() {
                provider.default_model().to_string()
            } else {
                trimmed.to_string()
            },
            base_url: validated_base_url,
        };
        let _ = fs::create_dir_all(&self.dir);
        let json =
            serde_json::to_string_pretty(&next).map_err(|e| KeyStoreError::Io(e.to_string()))?;
        write_file_atomic(&self.settings_path(), &json)
            .map_err(|e| KeyStoreError::Io(e.to_string()))?;
        Ok(next)
    }

    /// Validates and saves a key into the OS Keychain; refuses if keychain is unavailable.
    ///
    /// # Errors
    /// Returns [`KeyStoreError`] if provider is Ollama, key is invalid, or keychain is unavailable.
    pub fn save_key(&self, provider: AiProvider, raw_key: &str) -> Result<(), KeyStoreError> {
        if provider.is_retired() {
            return Err(KeyStoreError::BadProvider(
                RETIRED_ANTHROPIC_MESSAGE.to_string(),
            ));
        }
        if !provider.needs_key() {
            return Err(KeyStoreError::BadProvider(format!(
                "{} runs locally and does not use an API key.",
                provider.label()
            )));
        }
        let trimmed = raw_key.trim();
        if trimmed.is_empty() || trimmed.len() > 500 || trimmed.chars().any(char::is_whitespace) {
            return Err(KeyStoreError::BadKey(
                "API key must be 1–500 non-whitespace characters.".to_string(),
            ));
        }
        if !self.keychain.is_available() {
            return Err(KeyStoreError::NoKeychain);
        }
        self.keychain
            .set_secret(provider.slug(), trimmed)
            .map_err(KeyStoreError::Io)
    }

    /// Reads the raw secret key for internal HTTP requests only (NEVER forward to renderer).
    pub fn read_key(&self, provider: AiProvider) -> Option<String> {
        if !provider.needs_key() {
            return None;
        }
        if !self.keychain.is_available() {
            return None;
        }
        self.keychain
            .get_secret(provider.slug())
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
    }

    /// Removes a provider's key from the OS Keychain.
    ///
    /// # Errors
    /// Returns [`KeyStoreError::Io`] if deletion fails.
    pub fn remove_key(&self, provider: AiProvider) -> Result<(), KeyStoreError> {
        if !provider.needs_key() {
            return Ok(());
        }
        self.keychain
            .delete_secret(provider.slug())
            .map_err(KeyStoreError::Io)
    }

    /// Returns whether `provider` is ready (`true` for Ollama, else true iff key exists in Keychain).
    pub fn has_key(&self, provider: AiProvider) -> bool {
        if !provider.needs_key() {
            return true;
        }
        self.read_key(provider).is_some()
    }

    /// Returns renderer-safe [`AiStatus`] with boolean key flags only (never raw keys).
    pub fn status(&self) -> AiStatus {
        let settings = self.settings();
        let keychain = self.keychain.is_available();
        let mut keys = BTreeMap::new();
        for p in AiProvider::ALL {
            keys.insert(p.slug().to_string(), self.has_key(p));
        }
        AiStatus {
            settings,
            keychain,
            keys,
        }
    }

    /// Returns the settings directory path.
    pub fn dir(&self) -> &Path {
        &self.dir
    }
}
