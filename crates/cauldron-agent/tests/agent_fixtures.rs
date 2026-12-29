//! 1:1 Rust port of all 26 signed-off protocol fixture tests from `scripts/test-agent.mjs`,
//! plus first-class Antigravity (`agy`), native `OpenRouter` SSE/tool-calling, and OS Keychain tests.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::too_many_lines,
    clippy::needless_raw_string_hashes
)]

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Router;
use axum::response::IntoResponse;
use axum::routing::post;
use cauldron_agent::{
    AgentEvent, AgentTool, AiFailureKind, AiProvider, AiSettings, ChatMessage, CliAgentOptions,
    KeyStore, KeyStoreError, KeychainBackend, McpConnection, OpenRouterRequest, PromptContext,
    RETIRED_ANTHROPIC_MESSAGE, ai_failure_copy, build_prompt, check_hermes_profile_status_in,
    classify_status, clear_hermes_connection_at, create_hermes_cauldron_profile_in,
    hermes_pickup_wait_ms, is_safe_session_id, run_cli_agent, run_openrouter_agent, test_model,
    trim_history, validate_base_url, write_hermes_connection_at,
};
use cauldron_catalogue::find_direction;
use cauldron_mcp::tools_for;
use serde_json::{Value, json};
use tokio::net::TcpListener;
use tokio::sync::Notify;

fn write_node_fixture(dir: &Path, name: &str, js_body: &str) -> PathBuf {
    let path = dir.join(name);
    let script = format!("#!/usr/bin/env node\n{js_body}\n");
    fs::write(&path, script).expect("write fixture script");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&path).expect("meta").permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&path, perms).expect("chmod");
    }
    path
}

async fn run_fixture(options: CliAgentOptions) -> Vec<AgentEvent> {
    let events = Arc::new(Mutex::new(Vec::new()));
    let done = Arc::new(Notify::new());
    let events_cb = Arc::clone(&events);
    let done_cb = Arc::clone(&done);

    let _handle = run_cli_agent(options, move |ev| {
        let terminal = matches!(ev, AgentEvent::Done { .. } | AgentEvent::Error { .. });
        events_cb.lock().expect("lock").push(ev);
        if terminal {
            done_cb.notify_one();
        }
    });

    tokio::time::timeout(Duration::from_secs(10), done.notified())
        .await
        .expect("fixture completed within 10s");
    events.lock().expect("lock").clone()
}

#[tokio::test]
async fn claude_protocol_fixtures_all_pass() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path().to_path_buf();

    // 1. API error cannot become a successful run
    let bin = write_node_fixture(
        &root,
        "claude-api-err",
        r#"console.log(JSON.stringify({type:'result',subtype:'error_during_execution',api_error:'429 limit'}));"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Error { text }) if text.contains("429")));

    // 2. Edit tool reports paths, Bash has no paths
    let bin = write_node_fixture(
        &root,
        "claude-tools",
        r#"
console.log(JSON.stringify({type:'assistant',message:{content:[
  {type:'tool_use',name:'Edit',input:{file_path:'/site/src/pages/index.astro'}},
  {type:'tool_use',name:'Bash',input:{command:'ls'}}
]}}));
console.log(JSON.stringify({type:'result',subtype:'success',result:'ok'}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    let tools: Vec<_> = evs
        .iter()
        .filter(|e| matches!(e, AgentEvent::Tool { .. }))
        .cloned()
        .collect();
    assert_eq!(
        tools,
        vec![
            AgentEvent::Tool {
                name: "Edit".to_string(),
                paths: Some(vec!["/site/src/pages/index.astro".to_string()]),
            },
            AgentEvent::Tool {
                name: "Bash".to_string(),
                paths: None,
            },
        ]
    );

    // 3. Nonzero exit overrides premature success event
    let bin = write_node_fixture(
        &root,
        "claude-exit7",
        r#"console.log(JSON.stringify({type:'result',subtype:'success',result:'premature'})); process.exit(7);"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Error { text }) if text.contains("code 7")));

    // 4. Trailing event without newline is consumed
    let bin = write_node_fixture(
        &root,
        "claude-no-nl",
        r#"process.stdout.write(JSON.stringify({type:'result',subtype:'success',result:'last chunk'}));"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert_eq!(
        evs.last(),
        Some(&AgentEvent::Done {
            text: "last chunk".to_string()
        })
    );

    // 5. is_error: true with exit 0 cannot become a successful run
    let bin = write_node_fixture(
        &root,
        "claude-is-error",
        r#"console.log(JSON.stringify({type:'result',subtype:'success',is_error:true,result:'Not logged in · Please run /login',terminal_reason:'api_error'}));"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(
        matches!(evs.last(), Some(AgentEvent::Error { text }) if text.contains("Not logged in"))
    );

    // 6. Claude resume passes --resume <sessionId>
    let bin = write_node_fixture(
        &root,
        "claude-resume",
        r#"
const idx = process.argv.indexOf('--resume');
if (idx === -1 || process.argv[idx + 1] !== 'fixture-session') process.exit(2);
console.log(JSON.stringify({type:'result',subtype:'success',result:'resumed'}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: Some("fixture-session".to_string()),
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Done { .. })));

    // 7. Cancel kills a SIGTERM-trapping process and emits no Done
    let bin = write_node_fixture(
        &root,
        "claude-cancel",
        r#"
process.on('SIGTERM', () => {});
console.log(JSON.stringify({type:'system',subtype:'init',session_id:'fixture-cancel'}));
setInterval(() => {}, 1000);
"#,
    );
    let events = Arc::new(Mutex::new(Vec::new()));
    let done = Arc::new(Notify::new());
    let ev_cb = Arc::clone(&events);
    let done_cb = Arc::clone(&done);
    let handle = run_cli_agent(
        CliAgentOptions {
            tool: AgentTool::Claude,
            root: root.clone(),
            prompt: "protocol fixture".to_string(),
            session_id: None,
            mcp: None,
            timeout_ms: None,
            binary_override: Some(bin),
        },
        move |ev| {
            let term = matches!(ev, AgentEvent::Done { .. } | AgentEvent::Error { .. });
            ev_cb.lock().expect("lock").push(ev);
            if term {
                done_cb.notify_one();
            }
        },
    );
    tokio::time::sleep(Duration::from_millis(250)).await;
    handle.cancel(false);
    tokio::time::timeout(Duration::from_secs(6), done.notified())
        .await
        .expect("cancel completed");
    let cancel_evs = events.lock().expect("lock").clone();
    assert!(
        matches!(cancel_evs.last(), Some(AgentEvent::Error { text }) if text.contains("Cancelled"))
    );
    assert!(
        !cancel_evs
            .iter()
            .any(|e| matches!(e, AgentEvent::Done { .. }))
    );

    // 8 & 9. Timeout stops hung process AND hung descendant holding stdout/stderr open
    let bin = write_node_fixture(
        &root,
        "claude-timeout-desc",
        r#"
const { spawn } = require('node:child_process');
process.on('SIGTERM', () => {});
spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);'], {
  stdio: ['ignore', 1, 2],
});
setInterval(() => {}, 1000);
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: Some(150),
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(
        evs.last(),
        Some(AgentEvent::Error { text }) if text.to_ascii_lowercase().contains("timed out")
    ));
}

#[tokio::test]
async fn codex_protocol_fixtures_all_pass() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path().to_path_buf();

    // 10, 13, 16, 17, 19: thread_id, agent_message, MCP flags (secret NOT in argv),
    // startup_timeout_sec=60, mcp_tool_call, non-fatal error notice
    let bin = write_node_fixture(
        &root,
        "codex-mcp",
        r#"
const argv = process.argv.slice(2);
if (argv.some(a => a.includes('fixture-code'))) process.exit(10);
if (process.env.CAULDRON_MCP_CODE !== 'fixture-code') process.exit(11);
if (!argv.includes('mcp_servers.cauldron.url="http://127.0.0.1:5555/mcp"')) process.exit(12);
if (!argv.includes('mcp_servers.cauldron.startup_timeout_sec=60')) process.exit(13);
if (!argv.includes('mcp_servers.cauldron.default_tools_approval_mode="approve"')) process.exit(14);
if (!argv.includes('mcp_servers.cauldron.env_http_headers={ "x-cauldron-code" = "CAULDRON_MCP_CODE" }')) process.exit(15);
console.log(JSON.stringify({type:'thread.started',thread_id:'fixture-thread'}));
console.log(JSON.stringify({type:'item.completed',item:{type:'error',message:'Skill descriptions were shortened.'}}));
console.log(JSON.stringify({type:'item.completed',item:{type:'mcp_tool_call',server:'cauldron',tool:'list_pages',status:'completed'}}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'hello'}}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Codex,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: Some(McpConnection {
            url: "http://127.0.0.1:5555/mcp".to_string(),
            code: "fixture-code".to_string(),
        }),
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(evs.contains(&AgentEvent::Session {
        session_id: "fixture-thread".to_string(),
    }));
    assert!(evs.contains(&AgentEvent::Tool {
        name: "cauldron.list_pages".to_string(),
        paths: None,
    }));
    assert!(evs.iter().any(|e| matches!(
        e,
        AgentEvent::Status { text } if text.contains("Skill descriptions were shortened.")
    )));
    assert!(matches!(evs.last(), Some(AgentEvent::Done { text }) if text == "hello"));

    // 11 & 14: Codex resume has NO -C flag, keeps MCP + sandbox_mode="workspace-write"
    let bin = write_node_fixture(
        &root,
        "codex-resume",
        r#"
const argv = process.argv.slice(2);
if (argv.includes('-C')) process.exit(2);
if (argv[0] !== 'exec' || argv[1] !== 'resume' || argv[2] !== 'fixture-thread') process.exit(3);
if (!argv.includes('sandbox_mode="workspace-write"')) process.exit(4);
if (!argv.includes('mcp_servers.cauldron.url="http://127.0.0.1:5555/mcp"')) process.exit(5);
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'continued'}}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Codex,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: Some("fixture-thread".to_string()),
        mcp: Some(McpConnection {
            url: "http://127.0.0.1:5555/mcp".to_string(),
            code: "fixture-code".to_string(),
        }),
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Done { text }) if text == "continued"));

    // 15: No MCP -> no -c or mcp_servers
    let bin = write_node_fixture(
        &root,
        "codex-no-mcp",
        r#"
const argv = process.argv.slice(2);
if (argv.includes('-c') || argv.some(a => a.includes('mcp_servers'))) process.exit(2);
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'plain'}}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Codex,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Done { text }) if text == "plain"));

    // 12 & 18: turn.failed with exit 0 is still Error
    let bin = write_node_fixture(
        &root,
        "codex-turn-failed",
        r#"console.log(JSON.stringify({type:'turn.failed',error:{message:'stream disconnected'}}));"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Codex,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(
        evs.last(),
        Some(AgentEvent::Error { text }) if text.contains("stream disconnected")
    ));
}

#[tokio::test]
async fn hermes_protocol_and_env_fixtures_all_pass() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path().to_path_buf();
    let env_file = root.join("hermes-profile.env");

    // 20 & 21: Hermes argv, env vars, and --resume
    let bin = write_node_fixture(
        &root,
        "hermes-ok",
        r#"
const argv = process.argv.slice(2);
if (argv[0] !== '-p' || argv[1] !== 'cauldron' || argv[2] !== 'chat' || argv[3] !== '-q') process.exit(2);
if (process.env.CAULDRON_MCP_URL !== 'http://127.0.0.1:9/mcp') process.exit(3);
if (process.env.CAULDRON_MCP_CODE !== 'fixture-code') process.exit(4);
const rIdx = argv.indexOf('--resume');
if (rIdx === -1 || argv[rIdx + 1] !== 'fixture-hermes-session') process.exit(5);
console.log(JSON.stringify({type:'system',session_id:'fixture-hermes-session'}));
console.log(JSON.stringify({type:'result',subtype:'success',result:'fixture reply'}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Hermes,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: Some("fixture-hermes-session".to_string()),
        mcp: Some(McpConnection {
            url: "http://127.0.0.1:9/mcp".to_string(),
            code: "fixture-code".to_string(),
        }),
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(evs.contains(&AgentEvent::Session {
        session_id: "fixture-hermes-session".to_string(),
    }));
    assert_eq!(
        evs.last(),
        Some(&AgentEvent::Done {
            text: "fixture reply".to_string(),
        })
    );

    // 22: Failing Hermes run reports exit code 3
    let bin = write_node_fixture(
        &root,
        "hermes-fail",
        r#"console.error('hermes boom'); process.exit(3);"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Hermes,
        root: root.clone(),
        prompt: "protocol fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(matches!(evs.last(), Some(AgentEvent::Error { text }) if text.contains("code 3")));

    // 23: hermes_pickup_wait_ms + safe clear/write without touching real ~/.hermes
    assert_eq!(hermes_pickup_wait_ms(Some(i64::MAX / 2)), 0);
    let missing_env = root.join("missing-dir/.env");
    assert!(!write_hermes_connection_at(
        &missing_env,
        "http://127.0.0.1:9/mcp",
        "code"
    ));
    assert!(!missing_env.exists());

    fs::write(&env_file, "EXISTING=1\n").expect("seed temp hermes env");
    assert!(write_hermes_connection_at(
        &env_file,
        "http://127.0.0.1:9/mcp",
        "code"
    ));
    let written = fs::read_to_string(&env_file).expect("read temp hermes env");
    assert!(written.contains("EXISTING=1"));
    assert!(written.contains("CAULDRON_MCP_URL=http://127.0.0.1:9/mcp"));
    assert!(written.contains("CAULDRON_MCP_CODE=code"));

    assert!(clear_hermes_connection_at(&env_file));
    let cleared = fs::read_to_string(&env_file).expect("read cleared temp hermes env");
    assert_eq!(cleared, "EXISTING=1\n");
}

#[tokio::test]
async fn antigravity_agy_protocol_fixtures_all_pass() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path().to_path_buf();

    // Streaming init -> step_update (text_delta + tool) -> result, plus workspace MCP config injection & cleanup
    let bin = write_node_fixture(
        &root,
        "agy-ok",
        r#"
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
if (!argv.includes('-p') || !argv.includes('--output-format') || !argv.includes('stream-json')) process.exit(2);
const cIdx = argv.indexOf('--conversation');
if (cIdx === -1 || argv[cIdx + 1] !== 'agy-conv-1') process.exit(3);
const mcpCfg = JSON.parse(fs.readFileSync(path.join(process.cwd(), '.agents', 'mcp_config.json'), 'utf8'));
if (mcpCfg.mcpServers.cauldron.serverUrl !== 'http://127.0.0.1:7777/mcp') process.exit(4);
if (mcpCfg.mcpServers.cauldron.headers['x-cauldron-code'] !== 'agy-secret') process.exit(5);
console.log(JSON.stringify({event:'init',init:{conversation_id:'agy-conv-1'}}));
console.log(JSON.stringify({event:'step_update',step_update:{step_type:'tool',tool_name:'read_design',state:'ACTIVE'}}));
console.log(JSON.stringify({event:'step_update',step_update:{step_type:'agent_response',text_delta:'Updated ',state:'ACTIVE'}}));
console.log(JSON.stringify({event:'step_update',step_update:{step_type:'agent_response',text_delta:'hero.',state:'DONE'}}));
console.log(JSON.stringify({event:'result',result:{status:'ok',text:'Updated hero.',conversation_id:'agy-conv-1'}}));
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Antigravity,
        root: root.clone(),
        prompt: "update hero".to_string(),
        session_id: Some("agy-conv-1".to_string()),
        mcp: Some(McpConnection {
            url: "http://127.0.0.1:7777/mcp".to_string(),
            code: "agy-secret".to_string(),
        }),
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;
    assert!(evs.contains(&AgentEvent::Session {
        session_id: "agy-conv-1".to_string(),
    }));
    assert!(evs.contains(&AgentEvent::Tool {
        name: "read_design".to_string(),
        paths: None,
    }));
    assert_eq!(
        evs.last(),
        Some(&AgentEvent::Done {
            text: "Updated hero.".to_string(),
        })
    );
    // Ephemeral workspace MCP config cleaned up after run exits!
    assert!(!root.join(".agents/mcp_config.json").exists());

    // agy result status: error with exit 0 -> Error event
    let bin_err = write_node_fixture(
        &root,
        "agy-err",
        r#"console.log(JSON.stringify({event:'result',result:{status:'error',error:'Authentication required'}}));"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Antigravity,
        root: root.clone(),
        prompt: "hi".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin_err),
    })
    .await;
    assert!(
        matches!(
            evs.last(),
            Some(AgentEvent::Error { text }) if text.contains("Authentication required")
        ),
        "unexpected agy error fixture events: {evs:?}"
    );
}

#[test]
fn prompt_brief_and_session_validation_match_signed_off_rules() {
    assert!(is_safe_session_id("fixture-session_01:abc"));
    assert!(!is_safe_session_id("--malicious-flag"));
    assert!(!is_safe_session_id(""));

    let dir = find_direction("clear-ground").ok().flatten();
    let codex_prompt = build_prompt(&PromptContext {
        request: "Refresh hero",
        tool: AgentTool::Codex,
        site_name: "Demo",
        direction: dir.as_ref(),
        selection_summary: None,
        catalogue: None,
    });
    assert!(codex_prompt.contains("## Generated-site standards"));
    assert!(codex_prompt.contains("must not collide at any"));
    assert!(codex_prompt.contains("document.fonts.ready"));
    assert!(codex_prompt.contains("Escape to close"));
    assert!(codex_prompt.contains("44px touch target"));
    assert!(codex_prompt.contains("contextual option"));
    assert!(codex_prompt.contains("server called cauldron"));
    assert!(codex_prompt.contains("Do not open, click or otherwise drive the Cauldron"));
    assert!(codex_prompt.contains("say plainly that Cauldron's connection is missing"));
    assert!(codex_prompt.contains("tools.mcp__cauldron__"));
    assert!(codex_prompt.contains("ALL_TOOLS"));
    assert!(!codex_prompt.contains("If the actions are not offered to you"));

    let agy_prompt = build_prompt(&PromptContext {
        request: "Refresh hero",
        tool: AgentTool::Antigravity,
        site_name: "Demo",
        direction: dir.as_ref(),
        selection_summary: None,
        catalogue: None,
    });
    assert!(!agy_prompt.contains("ALL_TOOLS"));
    assert!(agy_prompt.contains("If the actions are not offered to you"));
}

#[derive(Debug)]
struct MockKeychain {
    available: bool,
    store: Mutex<HashMap<String, String>>,
}

impl KeychainBackend for MockKeychain {
    fn is_available(&self) -> bool {
        self.available
    }
    fn set_secret(&self, account: &str, secret: &str) -> Result<(), String> {
        self.store
            .lock()
            .expect("lock")
            .insert(account.to_string(), secret.to_string());
        Ok(())
    }
    fn get_secret(&self, account: &str) -> Result<Option<String>, String> {
        Ok(self.store.lock().expect("lock").get(account).cloned())
    }
    fn delete_secret(&self, account: &str) -> Result<(), String> {
        self.store.lock().expect("lock").remove(account);
        Ok(())
    }
}

#[test]
fn keystore_refuses_no_keychain_and_never_exposes_raw_key_in_status() {
    let temp = tempfile::tempdir().expect("tempdir");

    let unavailable = KeyStore::new(
        temp.path().join("no-kc"),
        Arc::new(MockKeychain {
            available: false,
            store: Mutex::new(HashMap::new()),
        }),
    );
    assert!(matches!(
        unavailable.save_key(AiProvider::Openrouter, "sk-or-test-123"),
        Err(KeyStoreError::NoKeychain)
    ));

    let ks = KeyStore::new(
        temp.path().join("ok-kc"),
        Arc::new(MockKeychain {
            available: true,
            store: Mutex::new(HashMap::new()),
        }),
    );
    assert!(
        ks.save_key(AiProvider::Openrouter, "sk-or-super-secret")
            .is_ok()
    );
    let status = ks.status();
    let status_json = serde_json::to_string(&status).expect("serialize");
    assert!(!status_json.contains("sk-or-super-secret"));
    assert_eq!(status.keys.get("openrouter"), Some(&true));
    assert_eq!(status.keys.get("ollama"), Some(&true));
    assert!(ks.remove_key(AiProvider::Openrouter).is_ok());
    assert!(!ks.has_key(AiProvider::Openrouter));
}

#[tokio::test]
async fn openrouter_client_streams_sse_executes_tools_and_classifies_errors() {
    assert_eq!(classify_status(401), AiFailureKind::Authorization);
    assert_eq!(classify_status(402), AiFailureKind::Credits);
    assert_eq!(classify_status(429), AiFailureKind::RateLimit);
    assert!(ai_failure_copy(AiFailureKind::Authorization, "OpenRouter").contains("rejected"));

    // trim_history never orphans tool messages
    let history = vec![
        ChatMessage {
            role: "user".to_string(),
            content: Some("first".to_string()),
            tool_calls: None,
            tool_call_id: None,
        },
        ChatMessage {
            role: "assistant".to_string(),
            content: None,
            tool_calls: Some(vec![json!({"id":"call_1"})]),
            tool_call_id: None,
        },
        ChatMessage {
            role: "tool".to_string(),
            content: Some("result".to_string()),
            tool_calls: None,
            tool_call_id: Some("call_1".to_string()),
        },
    ];
    let trimmed = trim_history(&history, 2);
    assert_eq!(trimmed.first().map(|m| m.role.as_str()), Some("user"));

    // Real loopback OpenAI-compatible SSE server with 1 tool-call turn + 1 final text turn
    let turn = Arc::new(Mutex::new(0usize));
    let turn_for_route = Arc::clone(&turn);
    let app = Router::new().route(
        "/chat/completions",
        post(move |body: axum::Json<Value>| {
            let turn = Arc::clone(&turn_for_route);
            async move {
                if body.get("stream").and_then(Value::as_bool) == Some(false) {
                    return (
                        axum::http::StatusCode::OK,
                        axum::Json(json!({"choices":[{"message":{"content":"ready"}}]})),
                    )
                        .into_response();
                }
                let current = {
                    let mut g = turn.lock().expect("lock");
                    let c = *g;
                    *g += 1;
                    c
                };
                let sse = if current == 0 {
                    "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"c1\",\"function\":{\"name\":\"list_pages\",\"arguments\":\"{}\"}}]}}]}\n\ndata: [DONE]\n\n"
                } else {
                    "data: {\"choices\":[{\"delta\":{\"content\":\"Found \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"index.\"}}]}\n\ndata: [DONE]\n\n"
                };
                (
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    sse,
                )
                    .into_response()
            }
        }),
    );

    let listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let settings = AiSettings {
        provider: AiProvider::Openrouter,
        model: "anthropic/claude-sonnet-5.6".to_string(),
        base_url: Some(format!("http://127.0.0.1:{port}")),
    };

    let probe = test_model(&settings, Some("sk-or-test")).await;
    assert!(probe.ok);

    let streamed = Arc::new(Mutex::new(Vec::new()));
    let streamed_cb = Arc::clone(&streamed);
    let res = run_openrouter_agent(
        OpenRouterRequest {
            settings: &settings,
            api_key: Some("sk-or-test"),
            system_prompt: "System",
            user_prompt: "List my pages",
            history: &[],
            tools: &tools_for("Demo"),
        },
        Arc::new(|name, _args| {
            Box::pin(async move { Ok(format!("{{\"tool\":\"{name}\",\"pages\":[\"/\"]}}")) })
        }),
        move |ev| {
            streamed_cb.lock().expect("lock").push(ev);
        },
    )
    .await;

    assert!(res.is_ok());
    let evs = streamed.lock().expect("lock").clone();
    assert!(evs.contains(&AgentEvent::Tool {
        name: "list_pages".to_string(),
        paths: None,
    }));
    assert_eq!(
        evs.last(),
        Some(&AgentEvent::Done {
            text: "Found index.".to_string(),
        })
    );

    // Mid-stream 200 OK SSE error chunk (OpenRouter Streaming spec) must fail visibly, never Done.
    let err_app = Router::new().route(
        "/chat/completions",
        post(|| async {
            let sse = ": OPENROUTER PROCESSING\n\ndata: {\"id\":\"gen-1\",\"error\":{\"code\":429,\"message\":\"Rate limited\"},\"choices\":[{\"index\":0,\"delta\":{\"content\":\"\"},\"finish_reason\":\"error\"}]}\n\ndata: [DONE]\n\n";
            (
                [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                sse,
            )
                .into_response()
        }),
    );
    let err_listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("bind");
    let err_port = err_listener.local_addr().expect("addr").port();
    tokio::spawn(async move {
        let _ = axum::serve(err_listener, err_app).await;
    });
    let err_settings = AiSettings {
        provider: AiProvider::Openrouter,
        model: "anthropic/claude-sonnet-5.6".to_string(),
        base_url: Some(format!("http://127.0.0.1:{err_port}")),
    };
    let err_events = Arc::new(Mutex::new(Vec::new()));
    let err_cb = Arc::clone(&err_events);
    let err_res = run_openrouter_agent(
        OpenRouterRequest {
            settings: &err_settings,
            api_key: Some("sk-or-test"),
            system_prompt: "System",
            user_prompt: "Test mid-stream error",
            history: &[],
            tools: &[],
        },
        Arc::new(|_, _| Box::pin(async { Ok("{}".to_string()) })),
        move |ev| err_cb.lock().expect("lock").push(ev),
    )
    .await;
    assert_eq!(err_res, Err(AiFailureKind::RateLimit));
    assert!(matches!(
        err_events.lock().expect("lock").last(),
        Some(AgentEvent::Error { text }) if text.contains("limit")
    ));
}

#[tokio::test]
async fn retired_anthropic_settings_are_detected_and_migrated_cleanly() {
    let temp = tempfile::tempdir().expect("tempdir");
    let settings_dir = temp.path().join("ai");
    fs::create_dir_all(&settings_dir).expect("mkdir");
    let legacy_raw = r#"{"provider":"anthropic","model":"claude-sg"}"#;
    let settings_path = settings_dir.join("settings.json");
    fs::write(&settings_path, legacy_raw).expect("write legacy settings");

    let backend = Arc::new(MockKeychain {
        available: true,
        store: Mutex::new(HashMap::new()),
    });
    let ks = KeyStore::new(
        settings_dir,
        Arc::clone(&backend) as Arc<dyn KeychainBackend>,
    );

    // Reading legacy settings never silently rewrites settings.json.
    let status = ks.status();
    assert_eq!(status.settings.provider, AiProvider::Anthropic);
    assert_eq!(status.settings.model, "claude-sg");
    assert_eq!(status.keys.get("anthropic"), Some(&false));
    assert_eq!(
        fs::read_to_string(&settings_path).expect("read settings"),
        legacy_raw
    );

    // Direct Anthropic cannot be newly configured or have a key saved.
    assert!(matches!(
        ks.set_settings(AiProvider::Anthropic, "claude-sg", None),
        Err(KeyStoreError::BadProvider(msg)) if msg == RETIRED_ANTHROPIC_MESSAGE
    ));
    assert!(matches!(
        ks.save_key(AiProvider::Anthropic, "sk-ant-legacy"),
        Err(KeyStoreError::BadProvider(msg)) if msg == RETIRED_ANTHROPIC_MESSAGE
    ));

    // Existing legacy keychain entries can still be removed explicitly.
    backend
        .store
        .lock()
        .expect("lock")
        .insert("anthropic".to_string(), "sk-ant-old".to_string());
    assert!(ks.has_key(AiProvider::Anthropic));
    assert!(ks.remove_key(AiProvider::Anthropic).is_ok());
    assert!(!ks.has_key(AiProvider::Anthropic));

    // OpenRouter test and agent calls refuse retired Anthropic without making HTTP calls.
    let legacy_settings = AiSettings {
        provider: AiProvider::Anthropic,
        model: "claude-sg".to_string(),
        base_url: None,
    };
    let probe = test_model(&legacy_settings, Some("sk-ant-old")).await;
    assert!(!probe.ok);
    assert_eq!(probe.failure, Some(AiFailureKind::Model));
    assert_eq!(probe.problem.as_deref(), Some(RETIRED_ANTHROPIC_MESSAGE));

    let events = Arc::new(Mutex::new(Vec::new()));
    let events_cb = Arc::clone(&events);
    let run_res = run_openrouter_agent(
        OpenRouterRequest {
            settings: &legacy_settings,
            api_key: Some("sk-ant-old"),
            system_prompt: "System",
            user_prompt: "Hello",
            history: &[],
            tools: &[],
        },
        Arc::new(|_, _| Box::pin(async { Ok("{}".to_string()) })),
        move |ev| events_cb.lock().expect("lock").push(ev),
    )
    .await;
    assert_eq!(run_res, Err(AiFailureKind::Model));
    assert_eq!(
        events.lock().expect("lock").as_slice(),
        &[AgentEvent::Error {
            text: RETIRED_ANTHROPIC_MESSAGE.to_string()
        }]
    );

    // One-click migration switches cleanly to OpenRouter defaults without touching saved keys.
    assert!(ks.save_key(AiProvider::Openrouter, "sk-or-keep").is_ok());
    let migrated = ks
        .set_settings(AiProvider::Openrouter, "", None)
        .expect("migrate to openrouter");
    assert_eq!(migrated.provider, AiProvider::Openrouter);
    assert_eq!(migrated.model, "anthropic/claude-sonnet-5.6");
    assert_eq!(
        ks.read_key(AiProvider::Openrouter).as_deref(),
        Some("sk-or-keep")
    );
}

#[tokio::test]
async fn hermes_profile_status_and_opt_in_creation_work_cleanly() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path();
    let profile_dir = root.join("profiles/cauldron");

    // Missing Hermes CLI reports installed=false without touching disk.
    let missing_cli = check_hermes_profile_status_in(&profile_dir, None);
    assert!(!missing_cli.installed);
    assert!(!missing_cli.profile_exists);
    assert!(!profile_dir.exists());

    // Fake Hermes binary asserting exact argv and creating profile dir on success.
    let ok_bin = write_node_fixture(
        root,
        "hermes-create-ok",
        &format!(
            r#"
const fs = require('node:fs');
const args = process.argv.slice(2);
if (JSON.stringify(args) !== JSON.stringify(['profile', 'create', 'cauldron'])) {{
  console.error('unexpected args: ' + JSON.stringify(args));
  process.exit(2);
}}
fs.mkdirSync({}, {{ recursive: true }});
"#,
            serde_json::to_string(&profile_dir.to_string_lossy().into_owned()).expect("json")
        ),
    );
    let before = check_hermes_profile_status_in(&profile_dir, Some(&ok_bin));
    assert!(before.installed);
    assert!(!before.profile_exists);
    assert!(!profile_dir.exists());

    let created = create_hermes_cauldron_profile_in(&profile_dir, Some(ok_bin))
        .await
        .expect("create profile succeeds");
    assert!(created.installed);
    assert!(created.profile_exists);
    assert!(profile_dir.is_dir());

    // Failing Hermes binary surfaces stderr visibly.
    let missing_profile_dir = root.join("profiles/cauldron-fail");
    let fail_bin = write_node_fixture(
        root,
        "hermes-create-fail",
        r#"console.error('permission denied'); process.exit(1);"#,
    );
    let err = create_hermes_cauldron_profile_in(&missing_profile_dir, Some(fail_bin))
        .await
        .expect_err("create profile should fail");
    assert!(err.contains("permission denied"), "err={err}");
}

#[tokio::test]
async fn cli_buffers_split_multibyte_utf8_across_stdout_and_stderr() {
    let temp = tempfile::tempdir().expect("tempdir");
    let root = temp.path().to_path_buf();
    let bin = write_node_fixture(
        &root,
        "utf8-split",
        r#"
const errBytes = Buffer.from('Café 🎉\n', 'utf8');
const errSplit = errBytes.indexOf(0xC3) + 1;
const line = Buffer.from(JSON.stringify({ type: 'result', subtype: 'success', result: 'Café 🎉' }) + '\n', 'utf8');
const outSplit = line.indexOf(0xC3) + 1;
process.stderr.write(errBytes.subarray(0, errSplit));
process.stdout.write(line.subarray(0, outSplit));
setTimeout(() => {
  process.stderr.write(errBytes.subarray(errSplit));
  process.stdout.write(line.subarray(outSplit));
}, 25);
"#,
    );
    let evs = run_fixture(CliAgentOptions {
        tool: AgentTool::Claude,
        root,
        prompt: "utf8 fixture".to_string(),
        session_id: None,
        mcp: None,
        timeout_ms: None,
        binary_override: Some(bin),
    })
    .await;

    let statuses: Vec<_> = evs
        .iter()
        .filter_map(|e| match e {
            AgentEvent::Status { text } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(statuses, vec!["Café 🎉"]);
    assert_eq!(
        evs.last(),
        Some(&AgentEvent::Done {
            text: "Café 🎉".to_string()
        })
    );
}

#[tokio::test]
async fn openrouter_rejects_remote_http_invalid_probes_and_incomplete_streams() {
    // 1. Base URL validation (#9)
    assert!(validate_base_url(AiProvider::Openrouter, "https://openrouter.ai/api/v1").is_ok());
    assert!(validate_base_url(AiProvider::Openrouter, "http://127.0.0.1:8080/v1").is_ok());
    assert!(validate_base_url(AiProvider::Openrouter, "http://localhost:8080/v1").is_ok());
    assert!(validate_base_url(AiProvider::Openrouter, "http://[::1]:8080/v1").is_ok());
    assert!(validate_base_url(AiProvider::Ollama, "http://192.168.1.5:11434/v1").is_ok());
    assert!(validate_base_url(AiProvider::Openrouter, "http://example.com/v1").is_err());
    assert!(validate_base_url(AiProvider::Openai, "http://example.com/v1").is_err());
    assert!(validate_base_url(AiProvider::Ollama, "ftp://127.0.0.1:11434/v1").is_err());

    let temp = tempfile::tempdir().expect("tempdir");
    let backend = Arc::new(MockKeychain {
        available: true,
        store: Mutex::new(HashMap::new()),
    });
    let ks = KeyStore::new(
        temp.path().to_path_buf(),
        Arc::clone(&backend) as Arc<dyn KeychainBackend>,
    );
    assert!(matches!(
        ks.set_settings(
            AiProvider::Openrouter,
            "",
            Some("http://example.com/v1".to_string())
        ),
        Err(KeyStoreError::BadProvider(_))
    ));

    let remote_http = AiSettings {
        provider: AiProvider::Openrouter,
        model: "anthropic/claude-sonnet-5.6".to_string(),
        base_url: Some("http://example.com/v1".to_string()),
    };
    let remote_probe = test_model(&remote_http, Some("sk-or-test")).await;
    assert!(!remote_probe.ok);
    assert_eq!(remote_probe.failure, Some(AiFailureKind::Connection));

    let remote_events = Arc::new(Mutex::new(Vec::new()));
    let remote_cb = Arc::clone(&remote_events);
    let remote_run = run_openrouter_agent(
        OpenRouterRequest {
            settings: &remote_http,
            api_key: Some("sk-or-test"),
            system_prompt: "System",
            user_prompt: "Hi",
            history: &[],
            tools: &[],
        },
        Arc::new(|_, _| Box::pin(async { Ok("{}".to_string()) })),
        move |ev| remote_cb.lock().expect("lock").push(ev),
    )
    .await;
    assert_eq!(remote_run, Err(AiFailureKind::Connection));
    assert!(matches!(
        remote_events.lock().expect("lock").last(),
        Some(AgentEvent::Error { .. })
    ));

    // 2. Non-streaming probe validation (#10)
    let probe_app = Router::new()
        .route(
            "/html/chat/completions",
            post(|| async {
                (
                    [(axum::http::header::CONTENT_TYPE, "text/html")],
                    "<html><body>proxy error</body></html>",
                )
                    .into_response()
            }),
        )
        .route(
            "/err/chat/completions",
            post(|| async {
                (
                    axum::http::StatusCode::OK,
                    axum::Json(json!({"error":{"code":401,"message":"bad key"}})),
                )
                    .into_response()
            }),
        )
        .route(
            "/empty/chat/completions",
            post(|| async { (axum::http::StatusCode::OK, axum::Json(json!({}))).into_response() }),
        )
        .route(
            "/sse-empty/chat/completions",
            post(|| async {
                (
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    "",
                )
                    .into_response()
            }),
        )
        .route(
            "/sse-truncated/chat/completions",
            post(|| async {
                (
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    "data: {\"choices\":[{\"delta\":{\"content\":\"half\"}}]}\n\n",
                )
                    .into_response()
            }),
        )
        .route(
            "/sse-malformed/chat/completions",
            post(|| async {
                (
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    "data: {not-json\n\ndata: [DONE]\n\n",
                )
                    .into_response()
            }),
        )
        .route(
            "/sse-bad-tool-args/chat/completions",
            post(|| async {
                let sse = "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"c1\",\"function\":{\"name\":\"read_file\",\"arguments\":\"{\\\"file\\\":\\\"/ind\"}}]}}]}\n\ndata: [DONE]\n\n";
                (
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    sse,
                )
                    .into_response()
            }),
        );

    let listener = TcpListener::bind(("127.0.0.1", 0)).await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, probe_app).await;
    });

    for path in ["html", "err", "empty"] {
        let settings = AiSettings {
            provider: AiProvider::Openrouter,
            model: "anthropic/claude-sonnet-5.6".to_string(),
            base_url: Some(format!("http://127.0.0.1:{port}/{path}")),
        };
        let probe = test_model(&settings, Some("sk-or-test")).await;
        assert!(!probe.ok, "expected probe failure for /{path}");
        if path == "err" {
            assert_eq!(probe.failure, Some(AiFailureKind::Authorization));
        }
    }

    // 3. Incomplete/malformed SSE streams and truncated tool-call args (#11)
    for (path, expected_err) in [
        ("sse-empty", AiFailureKind::Connection),
        ("sse-truncated", AiFailureKind::Connection),
        ("sse-malformed", AiFailureKind::Unknown),
        ("sse-bad-tool-args", AiFailureKind::Unknown),
    ] {
        let settings = AiSettings {
            provider: AiProvider::Openrouter,
            model: "anthropic/claude-sonnet-5.6".to_string(),
            base_url: Some(format!("http://127.0.0.1:{port}/{path}")),
        };
        let events = Arc::new(Mutex::new(Vec::new()));
        let events_cb = Arc::clone(&events);
        let tool_called = Arc::new(Mutex::new(false));
        let tool_flag = Arc::clone(&tool_called);
        let res = run_openrouter_agent(
            OpenRouterRequest {
                settings: &settings,
                api_key: Some("sk-or-test"),
                system_prompt: "System",
                user_prompt: "Test",
                history: &[],
                tools: &tools_for("Demo"),
            },
            Arc::new(move |_, _| {
                let flag = Arc::clone(&tool_flag);
                Box::pin(async move {
                    *flag.lock().expect("lock") = true;
                    Ok("{}".to_string())
                })
            }),
            move |ev| events_cb.lock().expect("lock").push(ev),
        )
        .await;
        assert_eq!(res, Err(expected_err), "unexpected result for /{path}");
        assert!(
            !*tool_called.lock().expect("lock"),
            "tool must not execute for /{path}"
        );
        let captured = events.lock().expect("lock").clone();
        assert!(
            matches!(captured.last(), Some(AgentEvent::Error { .. })),
            "expected trailing Error for /{path}, got {captured:?}"
        );
        assert!(
            !captured
                .iter()
                .any(|e| matches!(e, AgentEvent::Done { .. })),
            "must not emit Done for /{path}"
        );
    }
}
