//! Loopback `127.0.0.1` Model Context Protocol HTTP server powered by `axum`.
//!
//! Security invariants:
//! - Binds strictly to `127.0.0.1:0` (never exposed to the network).
//! - Rejects non-loopback peers, any `Origin` header, or non-loopback `Host` headers (`403`).
//! - Single route `POST /mcp`; any other method/path returns `404`.
//! - Constant-time `x-cauldron-code` verification (`subtle::ConstantTimeEq`) against a
//!   memory-only 24-byte random `base64url` token; legacy `mcp-codes.json` is deleted on start.
//! - Hard 1,000,000-byte request body cap.

use std::collections::VecDeque;
use std::fs::OpenOptions;
use std::future::Future;
use std::io::Write as _;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use base64::Engine as _;
use cauldron_edit::{ActionRequest, ActionResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;
use tokio::net::TcpListener;
use tokio::sync::{Notify, oneshot};
use uuid::Uuid;

use crate::tools::{to_action_request, tools_for};

const MAX_BODY_BYTES: usize = 1_000_000;
const MAX_MCP_CALLS: usize = 200;
const DEFAULT_PROTOCOL_VERSION: &str = "2025-11-25";
const SUPPORTED_PROTOCOL_VERSIONS: &[&str] =
    &["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];

/// Recorded MCP tool invocation (in-memory ring buffer, max 200 entries).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpCall {
    /// Tool name.
    pub tool: String,
    /// Whether the tool succeeded.
    pub ok: bool,
    /// Epoch milliseconds.
    pub at: i64,
}

/// Boxed async quality-run callback.
pub type QualityRunFn = Arc<
    dyn Fn(Option<Vec<String>>) -> Pin<Box<dyn Future<Output = Result<Value, String>> + Send>>
        + Send
        + Sync,
>;

/// Callbacks supplied by the desktop host to handle MCP tool invocations.
pub struct McpCallbacks {
    /// Human-readable site name shown in `initialize.instructions` and `tools/list`.
    pub site_name: String,
    /// App version string shown in `initialize.serverInfo.version`.
    pub app_version: String,
    /// Optional user-data dir for deleting legacy `mcp-codes.json`.
    pub user_data_dir: Option<PathBuf>,
    /// Runs a checked [`cauldron_edit::ActionRequest`].
    pub run_action: Arc<dyn Fn(ActionRequest) -> ActionResult + Send + Sync>,
    /// Reads the current preview element selection (`null` if none).
    pub read_selection: Arc<dyn Fn() -> Value + Send + Sync>,
    /// Reads the active site design direction / tokens / `DESIGN.md`.
    pub read_design: Arc<dyn Fn() -> Value + Send + Sync>,
    /// Runs the serialized site quality check.
    pub quality_run: QualityRunFn,
}

impl std::fmt::Debug for McpCallbacks {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("McpCallbacks")
            .field("site_name", &self.site_name)
            .field("app_version", &self.app_version)
            .finish_non_exhaustive()
    }
}

#[derive(Debug)]
struct ServerState {
    code: String,
    port: u16,
    callbacks: McpCallbacks,
    client_connected: AtomicBool,
    connected_notify: Notify,
    calls: Mutex<VecDeque<McpCall>>,
}

/// Handle to a running loopback MCP server.
#[derive(Debug)]
pub struct McpServerHandle {
    /// Full loopback URL (`http://127.0.0.1:<port>/mcp`).
    pub url: String,
    /// In-memory per-session secret required in the `x-cauldron-code` header.
    pub code: String,
    /// Ephemeral bound loopback port.
    pub port: u16,
    shared: Arc<ServerState>,
    shutdown: Mutex<Option<oneshot::Sender<()>>>,
}

impl McpServerHandle {
    /// Returns `true` once any authenticated client has called `tools/list`.
    pub fn has_client_connected(&self) -> bool {
        self.shared.client_connected.load(Ordering::SeqCst)
    }

    /// Waits until an authenticated client calls `tools/list` (or returns immediately if already connected).
    pub async fn wait_for_client_connected(&self) {
        if self.has_client_connected() {
            return;
        }
        self.shared.connected_notify.notified().await;
    }

    /// Returns a snapshot of recent MCP tool calls (max 200).
    pub fn calls(&self) -> Vec<McpCall> {
        self.shared
            .calls
            .lock()
            .map(|q| q.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// Clears the in-memory call log.
    pub fn clear_calls(&self) {
        if let Ok(mut q) = self.shared.calls.lock() {
            q.clear();
        }
    }

    /// Stops the loopback MCP server cleanly.
    pub fn close(&self) {
        if let Ok(mut slot) = self.shutdown.lock()
            && let Some(tx) = slot.take()
        {
            note_mcp_log(&json!({ "event": "close", "port": self.port }));
            let _ = tx.send(());
        }
    }
}

/// Generates a 24-byte random `base64url` access code held in memory only.
pub fn generate_access_code() -> String {
    let u1 = Uuid::new_v4();
    let u2 = Uuid::new_v4();
    let mut bytes = [0u8; 24];
    bytes[..16].copy_from_slice(u1.as_bytes());
    bytes[16..24].copy_from_slice(&u2.as_bytes()[..8]);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// Constant-time comparison for `x-cauldron-code`.
pub fn codes_match(given: &str, expected: &str) -> bool {
    let a = given.as_bytes();
    let b = expected.as_bytes();
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// Deletes any legacy world-readable `<user_data>/mcp-codes.json` file left on disk.
pub fn remove_legacy_code_store(user_data_dir: &Path) {
    let _ = std::fs::remove_file(user_data_dir.join("mcp-codes.json"));
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

fn note_mcp_log(entry: &Value) {
    let Ok(file) = std::env::var("CAULDRON_MCP_LOG") else {
        return;
    };
    if file.trim().is_empty() {
        return;
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(file) {
        let mut obj = entry.clone();
        if let Some(map) = obj.as_object_mut() {
            map.insert("at".to_string(), json!(now_epoch_ms()));
        }
        let _ = writeln!(f, "{obj}");
    }
}

fn record_call(shared: &ServerState, tool: &str, ok: bool) {
    if let Ok(mut q) = shared.calls.lock() {
        if q.len() >= MAX_MCP_CALLS {
            q.pop_front();
        }
        q.push_back(McpCall {
            tool: tool.to_string(),
            ok,
            at: now_epoch_ms(),
        });
    }
}

fn json_response(status: StatusCode, body: &Value) -> Response {
    let payload = serde_json::to_vec(body).unwrap_or_default();
    (
        status,
        [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
        payload,
    )
        .into_response()
}

fn is_allowed_loopback_host(host: &str, port: u16) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    lower == format!("127.0.0.1:{port}")
        || lower == format!("localhost:{port}")
        || lower == format!("[::1]:{port}")
        || lower == "127.0.0.1"
        || lower == "localhost"
}

/// Starts the loopback `127.0.0.1` `axum` MCP server on an OS-assigned ephemeral port.
///
/// # Errors
/// Returns an I/O error if binding `127.0.0.1:0` fails.
pub async fn start_mcp_server(callbacks: McpCallbacks) -> std::io::Result<McpServerHandle> {
    if let Some(ref dir) = callbacks.user_data_dir {
        remove_legacy_code_store(dir);
    }

    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let port = listener.local_addr()?.port();
    let code = generate_access_code();
    let url = format!("http://127.0.0.1:{port}/mcp");

    let shared = Arc::new(ServerState {
        code: code.clone(),
        port,
        callbacks,
        client_connected: AtomicBool::new(false),
        connected_notify: Notify::new(),
        calls: Mutex::new(VecDeque::with_capacity(MAX_MCP_CALLS)),
    });

    let app = Router::new()
        .route(
            "/mcp",
            axum::routing::post(handle_mcp_post).fallback(handle_method_not_allowed),
        )
        .fallback(any(handle_not_found))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .with_state(Arc::clone(&shared));

    let (tx, rx) = oneshot::channel::<()>();
    note_mcp_log(&json!({ "event": "start", "url": url }));

    tokio::spawn(async move {
        let server = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async move {
            let _ = rx.await;
        });
        let _ = server.await;
    });

    Ok(McpServerHandle {
        url,
        code,
        port,
        shared,
        shutdown: Mutex::new(Some(tx)),
    })
}

async fn handle_not_found() -> Response {
    json_response(StatusCode::NOT_FOUND, &json!({ "error": "Use POST /mcp" }))
}

async fn handle_method_not_allowed() -> Response {
    let mut resp = json_response(
        StatusCode::METHOD_NOT_ALLOWED,
        &json!({ "error": "Method not allowed; use POST /mcp" }),
    );
    if let Ok(val) = header::HeaderValue::from_str("POST") {
        resp.headers_mut().insert(header::ALLOW, val);
    }
    resp
}

fn negotiate_protocol_version(params: &Value, headers: &HeaderMap) -> &'static str {
    let requested = params
        .get("protocolVersion")
        .and_then(Value::as_str)
        .or_else(|| {
            headers
                .get("mcp-protocol-version")
                .and_then(|v| v.to_str().ok())
        });
    if let Some(req) = requested
        && let Some(&matched) = SUPPORTED_PROTOCOL_VERSIONS.iter().find(|&&v| v == req)
    {
        return matched;
    }
    DEFAULT_PROTOCOL_VERSION
}

#[allow(clippy::too_many_lines)]
async fn handle_mcp_post(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    State(shared): State<Arc<ServerState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !peer.ip().is_loopback() {
        return json_response(
            StatusCode::FORBIDDEN,
            &json!({ "error": "Loopback clients only." }),
        );
    }

    if headers.contains_key(header::ORIGIN) {
        return json_response(
            StatusCode::FORBIDDEN,
            &json!({ "error": "Browser Origin headers are refused on the local MCP endpoint." }),
        );
    }

    if let Some(host_val) = headers.get(header::HOST).and_then(|v| v.to_str().ok())
        && !is_allowed_loopback_host(host_val, shared.port)
    {
        return json_response(
            StatusCode::FORBIDDEN,
            &json!({ "error": "Non-loopback Host header refused." }),
        );
    }

    let given_code = headers
        .get("x-cauldron-code")
        .and_then(|v| v.to_str().ok())
        .or_else(|| {
            headers
                .get(header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.strip_prefix("Bearer "))
        });

    if !given_code.is_some_and(|c| codes_match(c, &shared.code)) {
        return json_response(
            StatusCode::UNAUTHORIZED,
            &json!({ "error": "Missing or wrong access code for this site." }),
        );
    }

    if body.len() > MAX_BODY_BYTES {
        return json_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            &json!({ "error": "Request body exceeds 1 MB limit." }),
        );
    }

    let Ok(parsed) = serde_json::from_slice::<Value>(&body) else {
        return json_response(
            StatusCode::BAD_REQUEST,
            &json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": "Bad JSON" }
            }),
        );
    };

    let Some(obj) = parsed.as_object() else {
        return json_response(
            StatusCode::BAD_REQUEST,
            &json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32600, "message": "Expected a JSON-RPC request object." }
            }),
        );
    };

    let has_id = obj.contains_key("id");
    let id = obj.get("id").cloned().unwrap_or(Value::Null);
    let method = obj.get("method").and_then(Value::as_str).unwrap_or("");
    let params = obj.get("params").cloned().unwrap_or_else(|| json!({}));

    note_mcp_log(&json!({ "event": "message", "method": method }));

    if !has_id && method.starts_with("notifications/") {
        return StatusCode::ACCEPTED.into_response();
    }

    match method {
        "initialize" => {
            let negotiated = negotiate_protocol_version(&params, &headers);
            json_response(
                StatusCode::OK,
                &json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "protocolVersion": negotiated,
                        "capabilities": { "tools": {} },
                        "serverInfo": {
                            "name": "cauldron",
                            "version": shared.callbacks.app_version,
                        },
                        "instructions": format!(
                            "Cauldron is editing {}. Read the design direction before changing anything.",
                            shared.callbacks.site_name
                        ),
                    }
                }),
            )
        }
        "notifications/initialized" => StatusCode::ACCEPTED.into_response(),
        "ping" => json_response(
            StatusCode::OK,
            &json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
        ),
        "tools/list" => {
            shared.client_connected.store(true, Ordering::SeqCst);
            shared.connected_notify.notify_waiters();
            let list = tools_for(&shared.callbacks.site_name);
            json_response(
                StatusCode::OK,
                &json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": list } }),
            )
        }
        "tools/call" => {
            shared.client_connected.store(true, Ordering::SeqCst);
            shared.connected_notify.notify_waiters();
            handle_tool_call(&shared, id, &params).await
        }
        other => json_response(
            StatusCode::OK,
            &json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": format!("Unknown method: {other}") }
            }),
        ),
    }
}

async fn handle_tool_call(shared: &ServerState, id: Value, params: &Value) -> Response {
    let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
    let args = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));

    match tool_name {
        "read_selection" => {
            let val = (shared.callbacks.read_selection)();
            record_call(shared, tool_name, true);
            return mcp_text_result(&id, &val, false);
        }
        "read_design" => {
            let val = (shared.callbacks.read_design)();
            record_call(shared, tool_name, true);
            return mcp_text_result(&id, &val, false);
        }
        "run_quality" => {
            let pages = args.get("pages").and_then(Value::as_array).map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
            });
            match (shared.callbacks.quality_run)(pages).await {
                Ok(report) => {
                    record_call(shared, tool_name, true);
                    return mcp_text_result(&id, &report, false);
                }
                Err(msg) => {
                    record_call(shared, tool_name, false);
                    return mcp_plain_error(&id, &format!("The quality check failed: {msg}"));
                }
            }
        }
        _ => {}
    }

    let req = match to_action_request(tool_name, &args) {
        Ok(Some(action)) => action,
        Ok(None) => {
            return json_response(
                StatusCode::OK,
                &json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32602, "message": format!("Unknown tool: {tool_name}") }
                }),
            );
        }
        Err(msg) => {
            record_call(shared, tool_name, false);
            return mcp_plain_error(&id, &format!("The action was refused: {msg}"));
        }
    };

    let result = (shared.callbacks.run_action)(req);
    record_call(shared, tool_name, result.ok);
    let val = serde_json::to_value(&result).unwrap_or_else(|_| json!({ "ok": result.ok }));
    mcp_text_result(&id, &val, !result.ok)
}

fn mcp_text_result(id: &Value, value: &Value, is_error: bool) -> Response {
    let text = serde_json::to_string_pretty(value).unwrap_or_else(|_| "{}".to_string());
    json_response(
        StatusCode::OK,
        &json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": text }],
                "isError": is_error,
            }
        }),
    )
}

fn mcp_plain_error(id: &Value, message: &str) -> Response {
    json_response(
        StatusCode::OK,
        &json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "content": [{ "type": "text", "text": message }],
                "isError": true,
            }
        }),
    )
}
