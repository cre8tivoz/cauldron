//! Ban-proof official CLI agent drivers (`agy`, `codex`, `hermes`, external
//! `claude`) and native HTTPS `OpenRouter` client with OS keychain storage.
//!
//! Populated in Milestone 4 (`rusty-cauldron-m4-agents`).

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
}

#[cfg(test)]
mod tests {
    use super::AgentTool;

    #[test]
    fn picker_order_puts_antigravity_first_and_claude_last() {
        assert_eq!(AgentTool::DEFAULT, AgentTool::Antigravity);
        assert_eq!(AgentTool::PICKER_ORDER[0], AgentTool::Antigravity);
        assert_eq!(AgentTool::PICKER_ORDER[4], AgentTool::Claude);
    }
}
