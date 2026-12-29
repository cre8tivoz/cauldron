//! Official ban-proof CLI subprocess drivers for Antigravity (`agy`), Codex (`codex`),
//! Hermes (`hermes`), and external Claude Code (`claude`).
//!
//! Hard rule: Cauldron NEVER reads, copies, proxies, or touches any CLI agent's sign-in
//! credentials. Every tool runs solely through its official CLI binary and emits the same
//! 6 normalized [`AgentEvent`] variants.

use std::collections::HashMap;
use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use cauldron_quality::{
    child_path_for_tools, kill_process_group, resolve_tool_path, spawn_tool_command,
};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, BufReader};
use tokio::sync::Notify;
use uuid::Uuid;

use crate::events::{AgentEvent, AgentTool, McpConnection, is_safe_session_id};
use crate::hermes::write_hermes_connection;

/// Default maximum wall-clock duration for a CLI agent run (10 minutes).
pub const DEFAULT_AGENT_TIMEOUT_MS: u64 = 10 * 60 * 1000;

/// Options controlling a single CLI agent run.
#[derive(Debug, Clone)]
pub struct CliAgentOptions {
    /// Which CLI tool to invoke (`Antigravity`, `Codex`, `Hermes`, or `Claude`).
    pub tool: AgentTool,
    /// Site root working directory.
    pub root: PathBuf,
    /// Full prompt/brief text.
    pub prompt: String,
    /// Optional previous session/thread/conversation ID to resume.
    pub session_id: Option<String>,
    /// Optional loopback MCP server connection details.
    pub mcp: Option<McpConnection>,
    /// Optional override for run timeout in milliseconds (defaults to 10 minutes).
    pub timeout_ms: Option<u64>,
    /// Optional explicit binary path override (primarily for deterministic fixture tests).
    pub binary_override: Option<PathBuf>,
}

/// Handle allowing the host UI to cancel a running CLI agent cleanly.
#[derive(Debug, Clone)]
pub struct AgentHandle {
    cancelled: Arc<AtomicBool>,
    immediate: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl AgentHandle {
    /// Creates an inert handle (used when startup failed before spawning).
    pub fn noop() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(true)),
            immediate: Arc::new(AtomicBool::new(false)),
            notify: Arc::new(Notify::new()),
        }
    }

    /// Requests cancellation (`immediate == true` escalates directly to `SIGKILL`).
    pub fn cancel(&self, immediate: bool) {
        self.cancelled.store(true, Ordering::SeqCst);
        if immediate {
            self.immediate.store(true, Ordering::SeqCst);
        }
        self.notify.notify_waiters();
    }
}

struct TempFileGuard {
    path: Option<PathBuf>,
    restore_contents: Option<String>,
}

impl TempFileGuard {
    fn none() -> Self {
        Self {
            path: None,
            restore_contents: None,
        }
    }

    fn cleanup(&mut self) {
        if let Some(p) = self.path.take() {
            if let Some(prev) = self.restore_contents.take() {
                let _ = fs::write(&p, prev);
            } else {
                let _ = fs::remove_file(&p);
            }
        }
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        self.cleanup();
    }
}

fn write_temp_0600(path: &Path, content: &str) -> std::io::Result<()> {
    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path)?;
    f.write_all(content.as_bytes())?;
    f.sync_all()?;
    Ok(())
}

fn write_claude_mcp_config(mcp: &McpConnection) -> std::io::Result<TempFileGuard> {
    let pid = std::process::id();
    let suffix = &Uuid::new_v4().simple().to_string()[..12];
    let path = env::temp_dir().join(format!("cauldron-mcp-{pid}-{suffix}.json"));
    let body = serde_json::to_string_pretty(&json!({
        "mcpServers": {
            "cauldron": {
                "type": "http",
                "url": mcp.url,
                "headers": {
                    "x-cauldron-code": mcp.code
                }
            }
        }
    }))
    .unwrap_or_default();
    write_temp_0600(&path, &body)?;
    Ok(TempFileGuard {
        path: Some(path),
        restore_contents: None,
    })
}

fn write_agy_workspace_mcp_config(root: &Path, mcp: &McpConnection) -> TempFileGuard {
    let dir = root.join(".agents");
    let config_path = dir.join("mcp_config.json");
    let existing = fs::read_to_string(&config_path).ok();
    let mut root_obj = existing
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .unwrap_or_else(|| json!({}));
    if !root_obj.is_object() {
        root_obj = json!({});
    }
    if let Some(map) = root_obj.as_object_mut() {
        let servers = map
            .entry("mcpServers".to_string())
            .or_insert_with(|| json!({}));
        if let Some(srv_map) = servers.as_object_mut() {
            srv_map.insert(
                "cauldron".to_string(),
                json!({
                    "serverUrl": mcp.url,
                    "headers": {
                        "x-cauldron-code": mcp.code
                    }
                }),
            );
        }
    }
    let _ = fs::create_dir_all(&dir);
    let body = serde_json::to_string_pretty(&root_obj).unwrap_or_default();
    if fs::write(&config_path, body).is_ok() {
        TempFileGuard {
            path: Some(config_path),
            restore_contents: existing,
        }
    } else {
        TempFileGuard::none()
    }
}

fn command_name_for(tool: AgentTool) -> &'static str {
    match tool {
        AgentTool::Antigravity => "agy",
        AgentTool::Codex => "codex",
        AgentTool::Hermes => "hermes",
        AgentTool::Claude => "claude",
        AgentTool::OpenRouter => "",
    }
}

struct Invocation {
    command: String,
    args: Vec<String>,
    extra_env: HashMap<String, String>,
    guard: TempFileGuard,
}

fn build_invocation(options: &CliAgentOptions) -> Result<Invocation, String> {
    let safe_session = options
        .session_id
        .as_deref()
        .filter(|s| is_safe_session_id(s))
        .map(ToString::to_string);

    let mut extra_env = HashMap::new();
    let mut guard = TempFileGuard::none();
    let mut args = Vec::new();

    match options.tool {
        AgentTool::Antigravity => {
            args.extend([
                "-p".to_string(),
                options.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--mode".to_string(),
                "accept-edits".to_string(),
            ]);
            if let Some(ref mcp) = options.mcp {
                guard = write_agy_workspace_mcp_config(&options.root, mcp);
                args.push("--settings".to_string());
                args.push(json!({ "permissions": { "allow": ["mcp(cauldron/*)"] } }).to_string());
            }
            if let Some(ref sid) = safe_session {
                args.push("--conversation".to_string());
                args.push(sid.clone());
            }
            Ok(Invocation {
                command: "agy".to_string(),
                args,
                extra_env,
                guard,
            })
        }
        AgentTool::Codex => {
            let mut conn_args = Vec::new();
            if let Some(ref mcp) = options.mcp {
                let url_json =
                    serde_json::to_string(&mcp.url).unwrap_or_else(|_| "\"\"".to_string());
                conn_args.extend([
                    "-c".to_string(),
                    format!("mcp_servers.cauldron.url={url_json}"),
                    "-c".to_string(),
                    r#"mcp_servers.cauldron.env_http_headers={ "x-cauldron-code" = "CAULDRON_MCP_CODE" }"#.to_string(),
                    "-c".to_string(),
                    "mcp_servers.cauldron.startup_timeout_sec=60".to_string(),
                    "-c".to_string(),
                    r#"mcp_servers.cauldron.default_tools_approval_mode="approve""#.to_string(),
                ]);
                extra_env.insert("CAULDRON_MCP_CODE".to_string(), mcp.code.clone());
            }

            if let Some(ref sid) = safe_session {
                let root_arr = serde_json::to_string(&[options.root.to_string_lossy().to_string()])
                    .unwrap_or_else(|_| "[]".to_string());
                args.extend([
                    "exec".to_string(),
                    "resume".to_string(),
                    sid.clone(),
                    options.prompt.clone(),
                    "--json".to_string(),
                ]);
                args.extend(conn_args);
                args.extend([
                    "-c".to_string(),
                    r#"sandbox_mode="workspace-write""#.to_string(),
                    "-c".to_string(),
                    format!("sandbox_workspace_write.writable_roots={root_arr}"),
                    "--skip-git-repo-check".to_string(),
                ]);
            } else {
                args.extend([
                    "exec".to_string(),
                    options.prompt.clone(),
                    "--json".to_string(),
                ]);
                args.extend(conn_args);
                args.extend([
                    "-C".to_string(),
                    options.root.to_string_lossy().to_string(),
                    "--skip-git-repo-check".to_string(),
                    "--sandbox".to_string(),
                    "workspace-write".to_string(),
                ]);
            }
            Ok(Invocation {
                command: "codex".to_string(),
                args,
                extra_env,
                guard,
            })
        }
        AgentTool::Hermes => {
            args.extend([
                "-p".to_string(),
                "cauldron".to_string(),
                "chat".to_string(),
                "-q".to_string(),
                options.prompt.clone(),
                "--format".to_string(),
                "stream-json".to_string(),
                "-Q".to_string(),
            ]);
            if let Some(ref sid) = safe_session {
                args.push("--resume".to_string());
                args.push(sid.clone());
            }
            if let Some(ref mcp) = options.mcp {
                extra_env.insert("CAULDRON_MCP_URL".to_string(), mcp.url.clone());
                extra_env.insert("CAULDRON_MCP_CODE".to_string(), mcp.code.clone());
                let _ = write_hermes_connection(&mcp.url, &mcp.code);
            }
            Ok(Invocation {
                command: "hermes".to_string(),
                args,
                extra_env,
                guard,
            })
        }
        AgentTool::Claude => {
            args.extend([
                "-p".to_string(),
                options.prompt.clone(),
                "--output-format".to_string(),
                "stream-json".to_string(),
                "--verbose".to_string(),
                "--permission-mode".to_string(),
                "acceptEdits".to_string(),
            ]);
            if let Some(ref mcp) = options.mcp {
                let cfg_guard = write_claude_mcp_config(mcp)
                    .map_err(|err| format!("Could not write temporary MCP config: {err}"))?;
                if let Some(ref cfg_path) = cfg_guard.path {
                    args.push("--mcp-config".to_string());
                    args.push(cfg_path.to_string_lossy().to_string());
                    args.push("--allowedTools".to_string());
                    args.push("mcp__cauldron__*".to_string());
                }
                guard = cfg_guard;
            }
            if let Some(ref sid) = safe_session {
                args.push("--resume".to_string());
                args.push(sid.clone());
            }
            Ok(Invocation {
                command: "claude".to_string(),
                args,
                extra_env,
                guard,
            })
        }
        AgentTool::OpenRouter => Err(
            "The key agent runs through the native OpenRouter client, not a CLI command."
                .to_string(),
        ),
    }
}

fn tool_event_from_input(name: &str, input: Option<&Value>) -> AgentEvent {
    let mut paths = Vec::new();
    if let Some(obj) = input.and_then(Value::as_object) {
        for key in ["file_path", "notebook_path"] {
            if let Some(val) = obj.get(key).and_then(Value::as_str)
                && !val.trim().is_empty()
            {
                paths.push(val.to_string());
            }
        }
    }
    AgentEvent::Tool {
        name: name.to_string(),
        paths: if paths.is_empty() { None } else { Some(paths) },
    }
}

fn push_claude_result(obj: &serde_json::Map<String, Value>, events: &mut Vec<AgentEvent>) {
    let exit_code = obj.get("exit_code").and_then(Value::as_i64);
    let is_error = obj
        .get("is_error")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let subtype = obj.get("subtype").and_then(Value::as_str);
    let api_error = obj.get("api_error").and_then(Value::as_str);
    let text = obj.get("text").and_then(Value::as_str);
    let result_str = obj.get("result").and_then(Value::as_str);
    let err_str = obj.get("error").and_then(Value::as_str);

    if let Some(code) = exit_code
        && code != 0
    {
        let msg = text.or(err_str).map_or_else(
            || format!("The agent stopped with code {code}."),
            ToString::to_string,
        );
        events.push(AgentEvent::Error { text: msg });
    } else if is_error {
        let msg = result_str
            .or(text)
            .or(err_str)
            .unwrap_or("The agent reported an error and did not finish the job.")
            .to_string();
        events.push(AgentEvent::Error { text: msg });
    } else if let Some(t) = text
        && api_error.is_none()
        && subtype.is_none_or(|s| s == "success")
    {
        events.push(AgentEvent::Done {
            text: t.to_string(),
        });
    } else if api_error.is_some() || subtype.is_some_and(|s| s != "success") {
        let msg = result_str
            .or(api_error)
            .unwrap_or("The agent could not run.")
            .to_string();
        events.push(AgentEvent::Error { text: msg });
    } else if let Some(r) = result_str {
        events.push(AgentEvent::Done {
            text: r.to_string(),
        });
    }
}

/// Parses one NDJSON line emitted by Claude Code or Hermes (`stream-json`).
pub fn normalise_claude_line(line: &str) -> Vec<AgentEvent> {
    let Ok(val) = serde_json::from_str::<Value>(line.trim()) else {
        return Vec::new();
    };
    let Some(obj) = val.as_object() else {
        return Vec::new();
    };

    let mut events = Vec::new();
    if let Some(sid) = obj.get("session_id").and_then(Value::as_str)
        && is_safe_session_id(sid)
    {
        events.push(AgentEvent::Session {
            session_id: sid.to_string(),
        });
    }

    let kind = obj.get("type").and_then(Value::as_str).unwrap_or("");
    match kind {
        "text" => {
            if let Some(text) = obj.get("text").and_then(Value::as_str) {
                events.push(AgentEvent::Text {
                    text: text.to_string(),
                    delta: Some(true),
                });
            }
        }
        "tool_use" => {
            if let Some(name) = obj.get("name").and_then(Value::as_str) {
                events.push(tool_event_from_input(name, obj.get("input")));
            }
        }
        "assistant" => {
            if let Some(blocks) = obj
                .get("message")
                .and_then(|m| m.get("content"))
                .and_then(Value::as_array)
            {
                for block in blocks {
                    let btype = block.get("type").and_then(Value::as_str).unwrap_or("");
                    if btype == "text"
                        && let Some(text) = block.get("text").and_then(Value::as_str)
                        && !text.is_empty()
                    {
                        events.push(AgentEvent::Text {
                            text: text.to_string(),
                            delta: None,
                        });
                    } else if btype == "tool_use"
                        && let Some(name) = block.get("name").and_then(Value::as_str)
                    {
                        events.push(tool_event_from_input(name, block.get("input")));
                    }
                }
            }
        }
        "result" => push_claude_result(obj, &mut events),
        _ => {}
    }

    events
}

fn push_codex_mcp_call(message: &serde_json::Map<String, Value>, events: &mut Vec<AgentEvent>) {
    let status = message.get("status").and_then(Value::as_str).unwrap_or("");
    if status == "in_progress" {
        return;
    }
    let parts: Vec<&str> = [
        message.get("server").and_then(Value::as_str),
        message.get("tool").and_then(Value::as_str),
    ]
    .into_iter()
    .flatten()
    .filter(|s| !s.is_empty())
    .collect();
    let label = if parts.is_empty() {
        "mcp".to_string()
    } else {
        parts.join(".")
    };
    events.push(AgentEvent::Tool {
        name: label.clone(),
        paths: None,
    });
    if status == "failed" {
        let detail = message
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let status_text = format!("{label} failed. {detail}").trim().to_string();
        events.push(AgentEvent::Status { text: status_text });
    }
}

/// Parses one NDJSON line emitted by Codex (`codex exec --json`).
pub fn normalise_codex_line(line: &str) -> Vec<AgentEvent> {
    let Ok(val) = serde_json::from_str::<Value>(line.trim()) else {
        return Vec::new();
    };
    let Some(obj) = val.as_object() else {
        return Vec::new();
    };

    let mut events = Vec::new();
    if let Some(sid) = obj.get("session_id").and_then(Value::as_str)
        && is_safe_session_id(sid)
    {
        events.push(AgentEvent::Session {
            session_id: sid.to_string(),
        });
    }
    if obj.get("type").and_then(Value::as_str) == Some("thread.started")
        && let Some(tid) = obj.get("thread_id").and_then(Value::as_str)
        && is_safe_session_id(tid)
    {
        events.push(AgentEvent::Session {
            session_id: tid.to_string(),
        });
    }

    let nested = obj.get("item").and_then(Value::as_object);
    let message = nested
        .or_else(|| obj.get("msg").and_then(Value::as_object))
        .unwrap_or(obj);
    let msg_type = message
        .get("type")
        .and_then(Value::as_str)
        .or_else(|| obj.get("type").and_then(Value::as_str))
        .unwrap_or("");

    let notice = nested.is_some() && msg_type.contains("error");

    if msg_type.contains("session")
        && let Some(id) = message.get("id").and_then(Value::as_str)
        && is_safe_session_id(id)
    {
        events.push(AgentEvent::Session {
            session_id: id.to_string(),
        });
    }

    let text = message
        .get("message")
        .and_then(Value::as_str)
        .or_else(|| message.get("text").and_then(Value::as_str))
        .or_else(|| message.get("content").and_then(Value::as_str))
        .unwrap_or("");
    if !text.is_empty() && !notice {
        events.push(AgentEvent::Text {
            text: text.to_string(),
            delta: None,
        });
    }

    if let Some(name) = message.get("name").and_then(Value::as_str)
        && !name.is_empty()
    {
        let paths: Vec<String> = if let Some(arr) = message.get("paths").and_then(Value::as_array) {
            arr.iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        } else if let Some(p) = message.get("path").and_then(Value::as_str) {
            vec![p.to_string()]
        } else {
            Vec::new()
        };
        events.push(AgentEvent::Tool {
            name: name.to_string(),
            paths: if paths.is_empty() { None } else { Some(paths) },
        });
    }

    if msg_type == "mcp_tool_call" {
        push_codex_mcp_call(message, &mut events);
    }

    if notice {
        events.push(AgentEvent::Status {
            text: if text.is_empty() {
                "Codex reported a problem.".to_string()
            } else {
                text.to_string()
            },
        });
    } else if msg_type.contains("error") || msg_type.contains("failed") {
        let err_msg = if text.is_empty() {
            obj.get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .unwrap_or("The agent reported an error.")
                .to_string()
        } else {
            text.to_string()
        };
        events.push(AgentEvent::Error { text: err_msg });
    }

    events
}

/// Parses one NDJSON line emitted by Antigravity CLI (`agy -p --output-format stream-json`).
pub fn normalise_agy_line(line: &str) -> Vec<AgentEvent> {
    let Ok(val) = serde_json::from_str::<Value>(line.trim()) else {
        return Vec::new();
    };
    let Some(obj) = val.as_object() else {
        return Vec::new();
    };

    let mut events = Vec::new();
    let event_kind = obj.get("event").and_then(Value::as_str).unwrap_or("");

    match event_kind {
        "init" => {
            if let Some(cid) = obj
                .get("init")
                .and_then(|i| i.get("conversation_id"))
                .and_then(Value::as_str)
                .or_else(|| obj.get("conversation_id").and_then(Value::as_str))
                && is_safe_session_id(cid)
            {
                events.push(AgentEvent::Session {
                    session_id: cid.to_string(),
                });
            }
        }
        "step_update" => {
            let step = obj
                .get("step_update")
                .and_then(Value::as_object)
                .unwrap_or(obj);
            if let Some(cid) = step.get("conversation_id").and_then(Value::as_str)
                && is_safe_session_id(cid)
            {
                events.push(AgentEvent::Session {
                    session_id: cid.to_string(),
                });
            }
            if let Some(delta) = step.get("text_delta").and_then(Value::as_str)
                && !delta.is_empty()
            {
                events.push(AgentEvent::Text {
                    text: delta.to_string(),
                    delta: Some(true),
                });
            }
            let step_type = step.get("step_type").and_then(Value::as_str).unwrap_or("");
            if step_type == "tool"
                && let Some(tool_name) = step.get("tool_name").and_then(Value::as_str)
                && !tool_name.is_empty()
            {
                events.push(tool_event_from_input(tool_name, step.get("tool_info")));
            }
        }
        "result" => {
            let res = obj.get("result").and_then(Value::as_object).unwrap_or(obj);
            if let Some(cid) = res.get("conversation_id").and_then(Value::as_str)
                && is_safe_session_id(cid)
            {
                events.push(AgentEvent::Session {
                    session_id: cid.to_string(),
                });
            }
            let status = res.get("status").and_then(Value::as_str).unwrap_or("ok");
            let err_msg = res.get("error").and_then(|e| {
                e.as_str()
                    .or_else(|| e.get("message").and_then(Value::as_str))
            });
            if status.eq_ignore_ascii_case("error") || err_msg.is_some() {
                events.push(AgentEvent::Error {
                    text: err_msg
                        .unwrap_or("Antigravity CLI reported an error.")
                        .to_string(),
                });
            } else {
                let text = res
                    .get("text")
                    .and_then(Value::as_str)
                    .or_else(|| res.get("response").and_then(Value::as_str))
                    .unwrap_or("")
                    .to_string();
                events.push(AgentEvent::Done { text });
            }
        }
        _ => {}
    }

    events
}

fn parse_line_for_tool(tool: AgentTool, line: &str) -> Vec<AgentEvent> {
    match tool {
        AgentTool::Antigravity => normalise_agy_line(line),
        AgentTool::Codex => normalise_codex_line(line),
        AgentTool::Hermes | AgentTool::Claude => normalise_claude_line(line),
        AgentTool::OpenRouter => Vec::new(),
    }
}

/// Spawns an official CLI agent subprocess in its own process group, streams normalized
/// [`AgentEvent`]s into `on_event`, and enforces timeouts and process-group teardown.
#[allow(clippy::too_many_lines)]
pub fn run_cli_agent<F>(options: CliAgentOptions, on_event: F) -> AgentHandle
where
    F: Fn(AgentEvent) + Send + Sync + 'static,
{
    let on_event = Arc::new(on_event);
    let Invocation {
        command: command_name,
        args,
        extra_env,
        guard: mut temp_guard,
    } = match build_invocation(&options) {
        Ok(inv) => inv,
        Err(msg) => {
            on_event(AgentEvent::Error { text: msg });
            return AgentHandle::noop();
        }
    };

    let binary = options
        .binary_override
        .clone()
        .or_else(|| resolve_tool_path(&command_name));
    let Some(bin_path) = binary else {
        temp_guard.cleanup();
        on_event(AgentEvent::Error {
            text: format!(
                "{command_name} could not be found. It is not installed, or it is installed somewhere Cauldron could not resolve (check ~/.local/bin and your shell's PATH). Nothing was sent to any provider."
            ),
        });
        return AgentHandle::noop();
    };

    if let Ok(log_file) = env::var("CAULDRON_AGENT_ARGS_LOG")
        && !log_file.trim().is_empty()
        && let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_file)
    {
        let _ = writeln!(
            f,
            "{}",
            json!({
                "tool": options.tool.slug(),
                "command": command_name_for(options.tool),
                "args": args,
                "sessionId": options.session_id,
            })
        );
    }

    let cancelled = Arc::new(AtomicBool::new(false));
    let immediate = Arc::new(AtomicBool::new(false));
    let notify = Arc::new(Notify::new());
    let handle = AgentHandle {
        cancelled: Arc::clone(&cancelled),
        immediate: Arc::clone(&immediate),
        notify: Arc::clone(&notify),
    };

    let timeout_ms = options.timeout_ms.unwrap_or(DEFAULT_AGENT_TIMEOUT_MS);

    tokio::spawn(async move {
        let mut child_opt = None;
        let mut last_spawn_err = None;
        for attempt in 0..5_u32 {
            let spawn_res = spawn_tool_command(&bin_path, &args, |cmd| {
                cmd.current_dir(&options.root)
                    .env("PATH", child_path_for_tools())
                    .env("FORCE_COLOR", "0")
                    .env("NO_COLOR", "1")
                    .envs(&extra_env)
                    .stdin(Stdio::null())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());

                #[cfg(unix)]
                cmd.process_group(0);
            });
            match spawn_res {
                Ok(c) => {
                    child_opt = Some(c);
                    break;
                }
                Err(err) if err.kind() == std::io::ErrorKind::ExecutableFileBusy && attempt < 4 => {
                    last_spawn_err = Some(err);
                    tokio::time::sleep(Duration::from_millis(25)).await;
                }
                Err(err) => {
                    last_spawn_err = Some(err);
                    break;
                }
            }
        }
        let Some(mut child) = child_opt else {
            temp_guard.cleanup();
            let msg = last_spawn_err.map_or_else(|| "unknown error".to_string(), |e| e.to_string());
            on_event(AgentEvent::Error {
                text: format!("{command_name} could not start: {msg}"),
            });
            return;
        };

        let pid = child.id();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let terminal: Arc<Mutex<Option<AgentEvent>>> = Arc::new(Mutex::new(None));
        let said_something = Arc::new(Mutex::new(String::new()));
        let stderr_tail = Arc::new(Mutex::new(String::new()));

        let tool = options.tool;
        let out_handle = {
            let on_event = Arc::clone(&on_event);
            let terminal = Arc::clone(&terminal);
            let said_something = Arc::clone(&said_something);
            tokio::spawn(async move {
                let Some(out) = stdout else {
                    return;
                };
                let mut reader = BufReader::new(out);
                let mut chunk = [0u8; 4096];
                let mut buf: Vec<u8> = Vec::new();
                let consume_line = |line: &str| {
                    let trimmed = line.trim();
                    if trimmed.is_empty() {
                        return;
                    }
                    for ev in parse_line_for_tool(tool, trimmed) {
                        match &ev {
                            AgentEvent::Done { .. } | AgentEvent::Error { .. } => {
                                if let Ok(mut slot) = terminal.lock() {
                                    let already_error =
                                        matches!(slot.as_ref(), Some(AgentEvent::Error { .. }));
                                    if !already_error {
                                        *slot = Some(ev);
                                    }
                                }
                            }
                            AgentEvent::Text { text, delta } => {
                                if let Ok(mut said) = said_something.lock() {
                                    if *delta == Some(true) {
                                        said.push_str(text);
                                    } else {
                                        said.clone_from(text);
                                    }
                                }
                                on_event(ev);
                            }
                            _ => on_event(ev),
                        }
                    }
                };

                while let Ok(n) = reader.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
                        let line_bytes: Vec<u8> = buf.drain(..=pos).collect();
                        let line = String::from_utf8_lossy(&line_bytes[..pos]);
                        consume_line(&line);
                    }
                }
                if !buf.is_empty() {
                    let line = String::from_utf8_lossy(&buf);
                    if !line.trim().is_empty() {
                        consume_line(&line);
                    }
                }
            })
        };

        let err_handle = {
            let on_event = Arc::clone(&on_event);
            let stderr_tail = Arc::clone(&stderr_tail);
            tokio::spawn(async move {
                let Some(err_stream) = stderr else {
                    return;
                };
                let mut reader = BufReader::new(err_stream);
                let mut chunk = [0u8; 4096];
                let mut buf: Vec<u8> = Vec::new();
                let consume_stderr = |line: &str| {
                    if let Ok(mut tail) = stderr_tail.lock() {
                        tail.push_str(line);
                        tail.push('\n');
                        if tail.len() > 2000 {
                            let mut safe_start = tail.len() - 2000;
                            while safe_start < tail.len() && !tail.is_char_boundary(safe_start) {
                                safe_start += 1;
                            }
                            tail.drain(..safe_start);
                        }
                    }
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        on_event(AgentEvent::Status {
                            text: trimmed.to_string(),
                        });
                    }
                };
                while let Ok(n) = reader.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    while let Some(pos) = buf.iter().position(|&b| b == b'\n') {
                        let line_bytes: Vec<u8> = buf.drain(..=pos).collect();
                        let line = String::from_utf8_lossy(&line_bytes[..pos]);
                        consume_stderr(&line);
                    }
                }
                if !buf.is_empty() {
                    let line = String::from_utf8_lossy(&buf);
                    if !line.trim().is_empty() {
                        consume_stderr(&line);
                    }
                }
            })
        };

        let mut timed_out = false;
        let mut exit_code: Option<i32> = None;

        let sleep_fut = async {
            if timeout_ms > 0 {
                tokio::time::sleep(Duration::from_millis(timeout_ms)).await;
            } else {
                std::future::pending::<()>().await;
            }
        };
        tokio::pin!(sleep_fut);

        let cancel_notified = notify.notified();
        tokio::pin!(cancel_notified);
        let cancel_fut = async {
            if !cancelled.load(Ordering::SeqCst) {
                cancel_notified.await;
            }
        };
        tokio::pin!(cancel_fut);

        tokio::select! {
            status = child.wait() => {
                exit_code = status.ok().and_then(|s| s.code());
            }
            () = &mut cancel_fut => {
                if let Some(p) = pid {
                    let grace = if immediate.load(Ordering::SeqCst) {
                        Duration::from_millis(0)
                    } else {
                        Duration::from_secs(2)
                    };
                    kill_process_group(p, grace).await;
                }
                let _ = child.kill().await;
                let _ = tokio::time::timeout(Duration::from_millis(300), child.wait()).await;
            }
            () = &mut sleep_fut => {
                timed_out = true;
                if let Some(p) = pid {
                    kill_process_group(p, Duration::from_secs(2)).await;
                }
                let _ = child.kill().await;
                let _ = tokio::time::timeout(Duration::from_millis(300), child.wait()).await;
            }
        }

        let drain_limit = if cancelled.load(Ordering::SeqCst) || timed_out {
            Duration::from_millis(250)
        } else {
            Duration::from_secs(2)
        };
        let out_abort = out_handle.abort_handle();
        let err_abort = err_handle.abort_handle();
        if tokio::time::timeout(drain_limit, out_handle).await.is_err() {
            out_abort.abort();
        }
        if tokio::time::timeout(drain_limit, err_handle).await.is_err() {
            err_abort.abort();
        }

        temp_guard.cleanup();

        let was_cancelled = cancelled.load(Ordering::SeqCst);
        let term = terminal.lock().ok().and_then(|mut g| g.take());
        let said = said_something.lock().map(|g| g.clone()).unwrap_or_default();
        let err_str = stderr_tail
            .lock()
            .map(|g| g.trim().to_string())
            .unwrap_or_default();

        if was_cancelled {
            on_event(AgentEvent::Error {
                text: "Cancelled.".to_string(),
            });
        } else if timed_out {
            let secs = timeout_ms.div_ceil(1000);
            on_event(AgentEvent::Error {
                text: format!("{command_name} timed out after {secs} s and was stopped."),
            });
        } else if let Some(AgentEvent::Error { text }) = term {
            on_event(AgentEvent::Error { text });
        } else if exit_code != Some(0) {
            let code_label = exit_code.map_or_else(|| "unknown".to_string(), |c| c.to_string());
            let suffix = if err_str.is_empty() {
                String::new()
            } else {
                format!(" {err_str}")
            };
            on_event(AgentEvent::Error {
                text: format!("{command_name} stopped with code {code_label}.{suffix}"),
            });
        } else if let Some(done_ev) = term {
            on_event(done_ev);
        } else {
            on_event(AgentEvent::Done {
                text: if said.is_empty() {
                    format!("{command_name} finished.")
                } else {
                    said
                },
            });
        }
    });

    handle
}
