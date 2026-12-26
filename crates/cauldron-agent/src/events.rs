//! Core agent tool types, 6 normalized streaming events, session validation, and MCP connection info.

use std::sync::OnceLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

/// Agent tools supported by Cauldron in the locked UI picker order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AgentTool {
    /// Antigravity CLI (`agy`) — default first-class agent.
    Antigravity,
    /// `OpenAI` Codex CLI (`codex`).
    Codex,
    /// Hermes CLI (`hermes`).
    Hermes,
    /// Bring-your-own `OpenRouter` API key (or `OpenAI`-compatible local server).
    OpenRouter,
    /// User-installed Claude Code CLI (`claude`) invoked as an external binary only.
    Claude,
}

impl AgentTool {
    /// Canonical picker order locked in `docs/blueprint/RUSTY_CAULDRON_PLAN.md`.
    pub const PICKER_ORDER: [Self; 5] = [
        Self::Antigravity,
        Self::Codex,
        Self::Hermes,
        Self::OpenRouter,
        Self::Claude,
    ];

    /// Default selected agent tool for new sessions.
    pub const DEFAULT: Self = Self::Antigravity;

    /// Human-readable label shown in the agent picker.
    pub const fn label(self) -> &'static str {
        match self {
            Self::Antigravity => "Antigravity (agy)",
            Self::Codex => "Codex",
            Self::Hermes => "Hermes",
            Self::OpenRouter => "OpenRouter Key",
            Self::Claude => "Claude Code",
        }
    }

    /// Parses a UI tool slug (`"antigravity"`, `"agy"`, `"codex"`, `"hermes"`, `"openrouter"`, `"key"`, `"claude"`).
    pub fn from_slug(slug: &str) -> Option<Self> {
        match slug.trim().to_ascii_lowercase().as_str() {
            "antigravity" | "agy" => Some(Self::Antigravity),
            "codex" => Some(Self::Codex),
            "hermes" => Some(Self::Hermes),
            "openrouter" | "key" => Some(Self::OpenRouter),
            "claude" => Some(Self::Claude),
            _ => None,
        }
    }

    /// Stable slug serialized for the UI picker and sessions.
    pub const fn slug(self) -> &'static str {
        match self {
            Self::Antigravity => "antigravity",
            Self::Codex => "codex",
            Self::Hermes => "hermes",
            Self::OpenRouter => "openrouter",
            Self::Claude => "claude",
        }
    }
}

/// Exact 6 normalized stream events shared across all CLI agents and the native `OpenRouter` client.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum AgentEvent {
    /// Agent reported a resumable thread/session/conversation ID (kept in host, not sent raw to renderer).
    Session {
        /// Validated session identifier.
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    /// Assistant response text (incremental chunk when `delta == Some(true)`).
    Text {
        /// Text content.
        text: String,
        /// True when `text` is an incremental delta rather than a complete message.
        #[serde(skip_serializing_if = "Option::is_none")]
        delta: Option<bool>,
    },
    /// Tool invocation reported by the agent.
    Tool {
        /// Canonical tool name.
        name: String,
        /// Optional file paths touched by the tool.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        paths: Option<Vec<String>>,
    },
    /// Non-fatal progress notice or stderr output.
    Status {
        /// Notice text.
        text: String,
    },
    /// Successful terminal completion event.
    Done {
        /// Final assistant reply text.
        text: String,
    },
    /// Terminal failure, cancellation, or timeout event.
    Error {
        /// Visible failure message.
        text: String,
    },
}

/// Loopback MCP server connection passed into CLI agents.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpConnection {
    /// Loopback URL (`http://127.0.0.1:<port>/mcp`).
    pub url: String,
    /// Per-session in-memory secret passed via header/env (never on `argv`).
    pub code: String,
}

/// Validates a session/thread/conversation ID against `^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`
/// so untrusted output can never inject CLI flags into `--resume` or `--conversation`.
pub fn is_safe_session_id(value: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$").unwrap_or_else(|_| unreachable!())
    });
    re.is_match(value)
}
