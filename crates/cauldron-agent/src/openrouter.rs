//! Native Rust HTTPS `OpenRouter` (and `OpenAI`-compatible local Ollama/vLLM/Unsloth) client.
//!
//! Replaces the Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`) with plain `reqwest`
//! HTTPS calls to `/v1/chat/completions`, SSE streaming, multi-step tool calling, and structured
//! status-class error reporting that NEVER leaks raw provider error text or API keys.

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use cauldron_mcp::ToolDefinition;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::events::AgentEvent;
use crate::keys::{AiProvider, AiSettings, RETIRED_ANTHROPIC_MESSAGE, validate_base_url};

/// Maximum tool-calling iterations per user turn.
pub const KEY_AGENT_MAX_STEPS: usize = 24;
/// Maximum retained conversation messages per `(root, provider)`.
pub const KEY_HISTORY_LIMIT: usize = 40;
/// Maximum buffered bytes allowed for a single SSE line before aborting the stream.
const MAX_SSE_LINE_BYTES: usize = 4 * 1024 * 1024;

/// Failure categories reported to the user and console (never raw provider text).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AiFailureKind {
    /// HTTP 401 or 403.
    Authorization,
    /// HTTP 402 (insufficient credits).
    Credits,
    /// HTTP 429.
    RateLimit,
    /// HTTP 404 (unknown model).
    Model,
    /// Network timeout, connection refused, or HTTP 5xx.
    Connection,
    /// Any other failure.
    Unknown,
}

/// Classifies an HTTP status code into a safe [`AiFailureKind`].
pub const fn classify_status(status: u16) -> AiFailureKind {
    match status {
        401 | 403 => AiFailureKind::Authorization,
        402 => AiFailureKind::Credits,
        429 => AiFailureKind::RateLimit,
        404 => AiFailureKind::Model,
        0 | 500..=599 => AiFailureKind::Connection,
        _ => AiFailureKind::Unknown,
    }
}

/// Static user-facing error copy for each [`AiFailureKind`] (never echoes raw provider errors).
pub fn ai_failure_copy(kind: AiFailureKind, provider_label: &str) -> String {
    match kind {
        AiFailureKind::Authorization => {
            format!(
                "{provider_label} rejected the API key. Check your key in Settings and try again."
            )
        }
        AiFailureKind::Credits => {
            format!("{provider_label} reported insufficient credits for this account.")
        }
        AiFailureKind::RateLimit => {
            format!("{provider_label} rate-limited this request. Wait a moment and try again.")
        }
        AiFailureKind::Model => {
            format!(
                "{provider_label} could not find the selected model. Check the model slug in Settings."
            )
        }
        AiFailureKind::Connection => {
            format!(
                "Could not reach {provider_label}. Check your internet connection or local server URL."
            )
        }
        AiFailureKind::Unknown => {
            format!("{provider_label} could not complete the request.")
        }
    }
}

/// Computes the history cache key pinning history to `(site_root, provider)`.
pub fn key_history_key(root: &str, provider: AiProvider) -> String {
    json!([root, provider.slug()]).to_string()
}

/// OpenAI-compatible chat message stored in conversation history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessage {
    /// `"system"`, `"user"`, `"assistant"`, or `"tool"`.
    pub role: String,
    /// Text content (optional when an assistant message only issues tool calls).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    /// Optional tool calls requested by the assistant.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<Value>>,
    /// Matching `tool_call_id` when `role == "tool"`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
}

/// Trims conversation history to at most `limit` messages without ever orphaning a `tool`
/// message from its preceding `user` turn.
pub fn trim_history(messages: &[ChatMessage], limit: usize) -> Vec<ChatMessage> {
    if messages.len() <= limit {
        return messages.to_vec();
    }
    let start = messages.len() - limit;
    let tail = &messages[start..];
    if let Some(first_user) = tail.iter().position(|m| m.role == "user") {
        return tail[first_user..].to_vec();
    }
    if let Some(last_user) = messages.iter().rposition(|m| m.role == "user") {
        return messages[last_user..].to_vec();
    }
    tail.to_vec()
}

/// Boxed async tool executor callback invoked when the model emits a tool call.
pub type ToolExecutorFn = Arc<
    dyn Fn(String, Value) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send>>
        + Send
        + Sync,
>;

/// Result of testing a saved key / model endpoint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ModelTestResult {
    /// True if the provider replied cleanly.
    pub ok: bool,
    /// Optional structured failure category.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure: Option<AiFailureKind>,
    /// Optional user-facing message.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
}

fn chat_completions_url(settings: &AiSettings) -> String {
    let base = settings
        .base_url
        .as_deref()
        .unwrap_or_else(|| settings.provider.default_base_url())
        .trim_end_matches('/');
    format!("{base}/chat/completions")
}

fn build_request(
    client: &reqwest::Client,
    settings: &AiSettings,
    api_key: Option<&str>,
    body: &Value,
) -> reqwest::RequestBuilder {
    let mut req = client.post(chat_completions_url(settings)).json(body);
    let bearer = match settings.provider {
        AiProvider::Ollama => Some("ollama"),
        _ => api_key,
    };
    if let Some(key) = bearer {
        req = req.header("Authorization", format!("Bearer {key}"));
    }
    if settings.provider == AiProvider::Openrouter {
        req = req
            .header("HTTP-Referer", "https://github.com/cre8tivoz/cauldron")
            .header("X-Title", "Cauldron");
    }
    req
}

fn validate_probe_response(val: &Value, provider_label: &str) -> ModelTestResult {
    if let Some(err_obj) = val.get("error").filter(|e| !e.is_null()) {
        let code = err_obj
            .get("code")
            .and_then(Value::as_u64)
            .and_then(|c| u16::try_from(c).ok());
        let kind = code.map_or(AiFailureKind::Unknown, classify_status);
        return ModelTestResult {
            ok: false,
            failure: Some(kind),
            problem: Some(ai_failure_copy(kind, provider_label)),
        };
    }
    let has_completion = val
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .is_some_and(|first| {
            first.get("message").is_some_and(Value::is_object)
                || first.get("text").is_some_and(Value::is_string)
        });
    if has_completion {
        ModelTestResult {
            ok: true,
            failure: None,
            problem: None,
        }
    } else {
        ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Unknown),
            problem: Some(ai_failure_copy(AiFailureKind::Unknown, provider_label)),
        }
    }
}

/// Verifies connectivity and auth against the configured provider with a 16-token probe.
pub async fn test_model(settings: &AiSettings, api_key: Option<&str>) -> ModelTestResult {
    if settings.provider.is_retired() {
        return ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Model),
            problem: Some(RETIRED_ANTHROPIC_MESSAGE.to_string()),
        };
    }

    let effective_base = settings
        .base_url
        .as_deref()
        .unwrap_or_else(|| settings.provider.default_base_url());
    if let Err(msg) = validate_base_url(settings.provider, effective_base) {
        return ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Connection),
            problem: Some(msg),
        };
    }

    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
    else {
        return ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Connection),
            problem: Some(ai_failure_copy(
                AiFailureKind::Connection,
                settings.provider.label(),
            )),
        };
    };

    let body = json!({
        "model": settings.model,
        "messages": [{ "role": "user", "content": "Reply with the single word: ready" }],
        "max_tokens": 16,
        "stream": false,
    });

    match build_request(&client, settings, api_key, &body)
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
            Ok(val) => validate_probe_response(&val, settings.provider.label()),
            Err(_) => ModelTestResult {
                ok: false,
                failure: Some(AiFailureKind::Unknown),
                problem: Some(ai_failure_copy(
                    AiFailureKind::Unknown,
                    settings.provider.label(),
                )),
            },
        },
        Ok(resp) => {
            let kind = classify_status(resp.status().as_u16());
            ModelTestResult {
                ok: false,
                failure: Some(kind),
                problem: Some(ai_failure_copy(kind, settings.provider.label())),
            }
        }
        Err(_) => ModelTestResult {
            ok: false,
            failure: Some(AiFailureKind::Connection),
            problem: Some(ai_failure_copy(
                AiFailureKind::Connection,
                settings.provider.label(),
            )),
        },
    }
}

/// Parameters for [`run_openrouter_agent`].
pub struct OpenRouterRequest<'a> {
    pub settings: &'a AiSettings,
    pub api_key: Option<&'a str>,
    pub system_prompt: &'a str,
    pub user_prompt: &'a str,
    pub history: &'a [ChatMessage],
    pub tools: &'a [ToolDefinition],
}

impl std::fmt::Debug for OpenRouterRequest<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("OpenRouterRequest")
            .field("settings", &self.settings)
            .field("api_key", &self.api_key.map(|_| "[REDACTED]"))
            .field("system_prompt_len", &self.system_prompt.len())
            .field("user_prompt_len", &self.user_prompt.len())
            .field("history_len", &self.history.len())
            .field("tools_len", &self.tools.len())
            .finish()
    }
}

/// Runs a streaming multi-step `OpenRouter` / `OpenAI`-compatible chat completion with tool calls,
/// emitting the exact same [`AgentEvent`] variants as the CLI drivers.
///
/// # Errors
/// Returns an [`AiFailureKind`] after emitting a matching [`AgentEvent::Error`] when the HTTP
/// transport, provider status, or response stream fails.
#[allow(clippy::too_many_lines)]
pub async fn run_openrouter_agent<F>(
    req: OpenRouterRequest<'_>,
    execute_tool: ToolExecutorFn,
    on_event: F,
) -> Result<Vec<ChatMessage>, AiFailureKind>
where
    F: Fn(AgentEvent) + Send + Sync,
{
    let OpenRouterRequest {
        settings,
        api_key,
        system_prompt,
        user_prompt,
        history,
        tools,
    } = req;
    if settings.provider.is_retired() {
        on_event(AgentEvent::Error {
            text: RETIRED_ANTHROPIC_MESSAGE.to_string(),
        });
        return Err(AiFailureKind::Model);
    }
    let effective_base = settings
        .base_url
        .as_deref()
        .unwrap_or_else(|| settings.provider.default_base_url());
    if let Err(msg) = validate_base_url(settings.provider, effective_base) {
        on_event(AgentEvent::Error { text: msg });
        return Err(AiFailureKind::Connection);
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
    else {
        let kind = AiFailureKind::Connection;
        on_event(AgentEvent::Error {
            text: ai_failure_copy(kind, settings.provider.label()),
        });
        return Err(kind);
    };

    let openai_tools: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "type": "function",
                "function": {
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.input_schema,
                }
            })
        })
        .collect();

    let mut conversation = history.to_vec();
    conversation.push(ChatMessage {
        role: "user".to_string(),
        content: Some(user_prompt.to_string()),
        tool_calls: None,
        tool_call_id: None,
    });

    let mut final_reply = String::new();

    for _step in 0..KEY_AGENT_MAX_STEPS {
        let mut request_messages = Vec::with_capacity(conversation.len() + 1);
        request_messages.push(json!({ "role": "system", "content": system_prompt }));
        for msg in &conversation {
            request_messages.push(serde_json::to_value(msg).unwrap_or(Value::Null));
        }

        let mut payload = json!({
            "model": settings.model,
            "messages": request_messages,
            "stream": true,
        });
        if !openai_tools.is_empty()
            && let Some(obj) = payload.as_object_mut()
        {
            obj.insert("tools".to_string(), Value::Array(openai_tools.clone()));
        }

        let Ok(resp) = build_request(&client, settings, api_key, &payload)
            .send()
            .await
        else {
            let kind = AiFailureKind::Connection;
            on_event(AgentEvent::Error {
                text: ai_failure_copy(kind, settings.provider.label()),
            });
            return Err(kind);
        };

        if !resp.status().is_success() {
            let kind = classify_status(resp.status().as_u16());
            on_event(AgentEvent::Error {
                text: ai_failure_copy(kind, settings.provider.label()),
            });
            return Err(kind);
        }

        let mut step_text = String::new();
        let mut pending_calls: Vec<(String, String, String)> = Vec::new();
        let mut sse_buf: Vec<u8> = Vec::new();
        let mut sse_state = SseStreamState::default();
        let mut stream = resp.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            let Ok(bytes) = chunk_res else {
                let kind = AiFailureKind::Connection;
                on_event(AgentEvent::Error {
                    text: ai_failure_copy(kind, settings.provider.label()),
                });
                return Err(kind);
            };
            sse_buf.extend_from_slice(&bytes);
            while let Some(raw_line) = take_next_sse_line(&mut sse_buf) {
                if let Err(kind) = process_sse_line(
                    &raw_line,
                    &mut sse_state,
                    &mut step_text,
                    &mut final_reply,
                    &mut pending_calls,
                    &on_event,
                ) {
                    on_event(AgentEvent::Error {
                        text: ai_failure_copy(kind, settings.provider.label()),
                    });
                    return Err(kind);
                }
            }
            if sse_buf.len() > MAX_SSE_LINE_BYTES {
                let kind = AiFailureKind::Connection;
                on_event(AgentEvent::Error {
                    text: ai_failure_copy(kind, settings.provider.label()),
                });
                return Err(kind);
            }
        }
        if !sse_buf.is_empty() {
            let trailing = String::from_utf8_lossy(&sse_buf).into_owned();
            if let Err(kind) = process_sse_line(
                &trailing,
                &mut sse_state,
                &mut step_text,
                &mut final_reply,
                &mut pending_calls,
                &on_event,
            ) {
                on_event(AgentEvent::Error {
                    text: ai_failure_copy(kind, settings.provider.label()),
                });
                return Err(kind);
            }
        }

        if !sse_state.saw_valid_chunk
            || !(sse_state.saw_done_sentinel || sse_state.saw_finish_reason)
        {
            let kind = AiFailureKind::Connection;
            on_event(AgentEvent::Error {
                text: ai_failure_copy(kind, settings.provider.label()),
            });
            return Err(kind);
        }

        if pending_calls.is_empty() {
            conversation.push(ChatMessage {
                role: "assistant".to_string(),
                content: Some(step_text),
                tool_calls: None,
                tool_call_id: None,
            });
            on_event(AgentEvent::Done { text: final_reply });
            return Ok(trim_history(&conversation, KEY_HISTORY_LIMIT));
        }

        let Ok(validated_calls) = validate_tool_calls(&pending_calls) else {
            let kind = AiFailureKind::Unknown;
            on_event(AgentEvent::Error {
                text: ai_failure_copy(kind, settings.provider.label()),
            });
            return Err(kind);
        };

        let tool_calls_json: Vec<Value> = validated_calls
            .iter()
            .map(|(id, name, raw_args, _)| {
                json!({
                    "id": id,
                    "type": "function",
                    "function": { "name": name, "arguments": raw_args }
                })
            })
            .collect();

        conversation.push(ChatMessage {
            role: "assistant".to_string(),
            content: if step_text.is_empty() {
                None
            } else {
                Some(step_text)
            },
            tool_calls: Some(tool_calls_json),
            tool_call_id: None,
        });

        for (id, name, _raw_args, parsed_args) in validated_calls {
            let paths = parsed_args
                .get("file")
                .and_then(Value::as_str)
                .map(|f| vec![f.to_string()]);
            on_event(AgentEvent::Tool {
                name: name.clone(),
                paths,
            });
            let result_text = match execute_tool(name, parsed_args).await {
                Ok(out) => out,
                Err(err) => format!("Tool error: {err}"),
            };
            conversation.push(ChatMessage {
                role: "tool".to_string(),
                content: Some(result_text),
                tool_calls: None,
                tool_call_id: Some(id),
            });
        }
    }

    on_event(AgentEvent::Done { text: final_reply });
    Ok(trim_history(&conversation, KEY_HISTORY_LIMIT))
}

#[derive(Default)]
struct SseStreamState {
    saw_valid_chunk: bool,
    saw_done_sentinel: bool,
    saw_finish_reason: bool,
}

fn process_sse_line<F>(
    raw_line: &str,
    state: &mut SseStreamState,
    step_text: &mut String,
    final_reply: &mut String,
    pending_calls: &mut Vec<(String, String, String)>,
    on_event: &F,
) -> Result<(), AiFailureKind>
where
    F: Fn(AgentEvent) + Send + Sync,
{
    let line = raw_line.trim();
    let Some(data) = line.strip_prefix("data:") else {
        return Ok(());
    };
    let trimmed = data.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    if trimmed == "[DONE]" {
        state.saw_done_sentinel = true;
        return Ok(());
    }
    let val = serde_json::from_str::<Value>(trimmed).map_err(|_| AiFailureKind::Unknown)?;

    // OpenRouter emits mid-stream failures on an already-committed HTTP 200 SSE stream
    // as a top-level `error` object and/or `choices[0].finish_reason == "error"`.
    if let Some(err_obj) = val.get("error").filter(|e| !e.is_null()) {
        let code = err_obj
            .get("code")
            .and_then(Value::as_u64)
            .and_then(|c| u16::try_from(c).ok());
        return Err(code.map_or(AiFailureKind::Unknown, classify_status));
    }

    if val.get("choices").is_some_and(Value::is_array) {
        state.saw_valid_chunk = true;
    }
    let first_choice = val.get("choices").and_then(|c| c.get(0));
    if let Some(reason) = first_choice
        .and_then(|c| c.get("finish_reason"))
        .and_then(Value::as_str)
    {
        if reason == "error" {
            return Err(AiFailureKind::Unknown);
        }
        if !reason.is_empty() {
            state.saw_finish_reason = true;
        }
    }
    let Some(delta) = first_choice.and_then(|c| c.get("delta")) else {
        return Ok(());
    };

    if let Some(text) = delta.get("content").and_then(Value::as_str)
        && !text.is_empty()
    {
        step_text.push_str(text);
        final_reply.push_str(text);
        on_event(AgentEvent::Text {
            text: text.to_string(),
            delta: Some(true),
        });
    }

    if let Some(calls) = delta.get("tool_calls").and_then(Value::as_array) {
        for tc in calls {
            let idx = tc
                .get("index")
                .and_then(Value::as_u64)
                .and_then(|u| usize::try_from(u).ok())
                .unwrap_or(0);
            while pending_calls.len() <= idx {
                pending_calls.push((String::new(), String::new(), String::new()));
            }
            if let Some(id) = tc.get("id").and_then(Value::as_str) {
                pending_calls[idx].0.push_str(id);
            }
            if let Some(func) = tc.get("function") {
                if let Some(name) = func.get("name").and_then(Value::as_str) {
                    pending_calls[idx].1.push_str(name);
                }
                if let Some(args) = func.get("arguments").and_then(Value::as_str) {
                    pending_calls[idx].2.push_str(args);
                }
            }
        }
    }
    Ok(())
}

fn validate_tool_calls(
    pending_calls: &[(String, String, String)],
) -> Result<Vec<(String, String, String, Value)>, ()> {
    let mut validated = Vec::with_capacity(pending_calls.len());
    for (id, name, raw_args) in pending_calls {
        if name.trim().is_empty() {
            return Err(());
        }
        let parsed_args = if raw_args.trim().is_empty() {
            json!({})
        } else {
            serde_json::from_str::<Value>(raw_args).map_err(|_| ())?
        };
        validated.push((id.clone(), name.clone(), raw_args.clone(), parsed_args));
    }
    Ok(validated)
}

fn take_next_sse_line(buf: &mut Vec<u8>) -> Option<String> {
    let nl = buf.iter().position(|&b| b == b'\n')?;
    let line_bytes: Vec<u8> = buf.drain(..=nl).collect();
    Some(String::from_utf8_lossy(&line_bytes[..nl]).into_owned())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    #[test]
    fn buffers_multibyte_utf8_split_across_sse_chunks() {
        let full = "data: {\"text\":\"Café 🎉\"}\n";
        let bytes = full.as_bytes();
        // Split right inside the 2-byte UTF-8 sequence for 'é' (0xC3 0xA9).
        let split_idx = bytes
            .iter()
            .position(|&b| b == 0xC3)
            .expect("utf8 lead byte")
            + 1;
        let mut buf = Vec::new();
        buf.extend_from_slice(&bytes[..split_idx]);
        assert!(take_next_sse_line(&mut buf).is_none());
        buf.extend_from_slice(&bytes[split_idx..]);
        let line = take_next_sse_line(&mut buf).expect("complete line");
        assert_eq!(line, "data: {\"text\":\"Café 🎉\"}");
        assert_eq!(buf, [] as [u8; 0]);
    }
}
