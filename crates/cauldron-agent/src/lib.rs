//! Ban-proof official CLI agent drivers (`agy`, `codex`, `hermes`, external `claude`),
//! native HTTPS `OpenRouter` / `OpenAI`-compatible client, and OS Keychain storage.

pub mod cli;
pub mod events;
pub mod hermes;
pub mod keys;
pub mod openrouter;
pub mod prompt;

pub use cli::{
    AgentHandle, CliAgentOptions, DEFAULT_AGENT_TIMEOUT_MS, normalise_agy_line,
    normalise_claude_line, normalise_codex_line, run_cli_agent,
};
pub use events::{AgentEvent, AgentTool, McpConnection, is_safe_session_id};
pub use hermes::{
    HERMES_PICKUP_MS, HermesProfileStatus, check_hermes_profile_status_in, clear_hermes_connection,
    clear_hermes_connection_at, create_hermes_cauldron_profile, create_hermes_cauldron_profile_in,
    hermes_env_file, hermes_pickup_wait_ms, hermes_profile_dir, hermes_profile_status,
    write_hermes_connection, write_hermes_connection_at,
};
pub use keys::{
    AiProvider, AiSettings, AiStatus, KeyStore, KeyStoreError, KeychainBackend, OsKeychain,
    RETIRED_ANTHROPIC_MESSAGE, validate_base_url,
};
pub use openrouter::{
    AiFailureKind, ChatMessage, KEY_AGENT_MAX_STEPS, KEY_HISTORY_LIMIT, ModelTestResult,
    OpenRouterRequest, ToolExecutorFn, ai_failure_copy, classify_status, key_history_key,
    run_openrouter_agent, test_model, trim_history,
};
pub use prompt::{PromptContext, build_prompt};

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
