# Agent runtime: models, keys and the edit boundary

The Agent column in Cauldron can work in two ways. Both start from the same prompt, both edit the site through the same checked actions, and both report into the same run list.

The code lives in `crates/cauldron-agent/src/{lib,cli,hermes,keys,openrouter,prompt,events}.rs`, `crates/cauldron-mcp/src/{server,tools}.rs`, `crates/cauldron-edit/src/actions.rs`, and `src-tauri/src/commands/agents.rs`, with the UI in `src/components/AgentPanel.tsx` and `src/components/AiKeySettings.tsx`.

## Way one: drive an installed agent CLI

`AgentTool::PICKER_ORDER` (`crates/cauldron-agent/src/events.rs`) lists five choices, with `Antigravity (agy)` as default:

1. `antigravity` — Antigravity (`agy`)
2. `codex` — Codex (`codex`)
3. `hermes` — Hermes (`hermes`)
4. `openrouter` (alias `key`) — Your AI key (built-in HTTP client below)
5. `claude` — Claude Code (`claude`)

`run_cli_agent()` (`crates/cauldron-agent/src/cli.rs`) spawns the installed binary with the working directory set to the site root, resolving the executable via `resolve_tool_path()` (`crates/cauldron-quality/src/runtime.rs`) so GUI launches find tools installed outside the default `PATH`.

| Agent             | Invocation                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Antigravity (agy) | `agy -p <prompt> --output-format stream-json --mode accept-edits`                                  |
| Codex             | `codex exec <prompt> --json <conn_args> -C <root> --skip-git-repo-check --sandbox workspace-write` |
| Hermes            | `hermes -p cauldron chat -q <prompt> --format stream-json -Q`                                      |
| Claude Code       | `claude -p <prompt> --output-format stream-json --verbose --permission-mode acceptEdits`           |

Each CLI is wired to Cauldron's loopback MCP server so it calls checked actions instead of editing files behind the app's back:

- **Antigravity (`agy`)** receives `.agents/mcp_config.json` merged inside the site root (with `mcpServers.cauldron = { serverUrl, headers: { "x-cauldron-code": code } }`) guarded by `TempFileGuard` so prior contents are restored or removed on exit, plus `--settings {"permissions":{"allow":["mcp(cauldron/*)"]}}`.
- **Codex** receives per-run `-c` overrides (`mcp_servers.cauldron.url`, `env_http_headers = { "x-cauldron-code" = "CAULDRON_MCP_CODE" }`, `startup_timeout_sec=60`, `default_tools_approval_mode="approve"`). The secret access code is passed via the `CAULDRON_MCP_CODE` environment variable, never on `argv`.
- **Hermes** receives `CAULDRON_MCP_URL` and `CAULDRON_MCP_CODE` in the child environment, and `write_hermes_connection()` (`crates/cauldron-agent/src/hermes.rs`) atomically writes (`0o600`) those lines into `~/.hermes/profiles/cauldron/.env` (or `CAULDRON_HERMES_ENV_FILE`) only if the profile directory already exists. `clear_hermes_connection()` strips those two lines on exit. When Hermes is selected and the `cauldron` profile is missing, the Agent panel offers an opt-in setup prompt that runs `hermes profile create cauldron` only after confirmation.
- **Claude Code** receives a `0o600` temp JSON file (`cauldron-mcp-{pid}-{suffix}.json`) via `--mcp-config <path>` (removed on exit by `TempFileGuard`) plus `--allowedTools mcp__cauldron__*`.

Session IDs are validated against `is_safe_session_id` (`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`) before resuming (`--conversation <id>` for `agy`, `codex exec resume <id> ... -c sandbox_mode="workspace-write" -c sandbox_workspace_write.writable_roots=[<root>]` for Codex, `--resume <id>` for Hermes and Claude).

Jobs run in their own Unix process group (`process_group(0)`) with a 10-minute timeout (`DEFAULT_AGENT_TIMEOUT_MS`). On cancel or timeout, `kill_process_group()` sends `SIGTERM`, waits up to 2 seconds (0 ms on immediate shutdown cancel), then sends `SIGKILL`.

## Way two: your own API key

The built-in "Your AI key" client in `crates/cauldron-agent/src/openrouter.rs` talks straight to the chosen provider using `reqwest` (`rustls` + JSON + SSE streaming — no Vercel AI SDK). It supports three active `AiProvider` variants over OpenAI-compatible `/chat/completions` endpoints:

- **OpenRouter** (`https://openrouter.ai/api/v1`, default model `anthropic/claude-sonnet-5.6`; sets `HTTP-Referer` and `X-Title`)
- **OpenAI** (`https://api.openai.com/v1`, default model `gpt-6.3-astra`)
- **Ollama** (`http://localhost:11434/v1`, default model `qwen3`; local, no key required)

Direct Anthropic BYOK (`provider: "anthropic"`) is retired. Legacy `settings.json` files from older Electron installs are still read without silently overwriting them so the settings panel can offer a one-click **Switch to OpenRouter** button (and **Remove old Anthropic key** if a legacy keychain entry exists). Claude models remain available through OpenRouter, and Claude Code stays in the agent picker.

It runs up to 24 tool-calling steps (`KEY_AGENT_MAX_STEPS`, 120s per-request timeout; 30s for `test_model`). Per-site conversation history keeps up to 40 messages (`KEY_HISTORY_LIMIT`) in memory keyed by `(site_root, provider)`, trimmed via `trim_history` so tool results are never orphaned from their preceding user message. History is never written to disk.

## Where keys live

`KeyStore` (`crates/cauldron-agent/src/keys.rs`) separates non-secret settings from secrets:

- `<app_data_dir>/ai/settings.json` — the chosen provider and model, written atomically.
- **OS keychain** — API keys are stored directly via Rust `keyring` (`KEYRING_SERVICE = "com.cre8tivoz.cauldron"`, account = provider slug). No `.bin` or plaintext key files are written to disk.

When no OS keychain is available, saving is refused (`KeyStoreError::NoKeychain`) rather than falling back to disk storage. `cauldron_ai_status` returns settings, keychain availability, boolean presence per provider (`ollama` is always `true`), and `pickerOrder` — never raw keys. Provider failures are mapped to static classes (`authorization`, `credits`, `rate-limit`, `model`, `connection`, `unknown`) without echoing raw provider error text or keys.

Model IDs must be non-whitespace strings up to 200 characters (empty falls back to the provider's default); API keys must be 1–500 non-whitespace characters.

## The edit boundary

`build_prompt()` (`crates/cauldron-agent/src/prompt.rs`) instructs agents to edit through Cauldron's tools and includes the active direction, the 15 `TASTE_RULES`, generated-site standards, and the current selection summary.

Those tools are served by an `axum` loopback HTTP server (`crates/cauldron-mcp/src/server.rs`):

- binds strictly to `127.0.0.1:0` at `POST /mcp` (non-POST returns `405`, other paths return `404`);
- rejects non-loopback peer IPs (`403`), any `Origin` header (`403`), and non-loopback `Host` headers (`403`);
- generates a fresh 24-byte random `base64url` access code per session in memory and verifies `x-cauldron-code` (or `Authorization: Bearer`) using `subtle::ConstantTimeEq` (`401` on mismatch);
- rejects request bodies over `1_000_000` bytes (`MAX_BODY_BYTES`, `413`);
- removes any legacy `<app_data_dir>/mcp-codes.json` file at startup.

Exact 12 tools defined in `crates/cauldron-mcp/src/tools.rs`: `list_pages`, `read_page_outline`, `run_quality`, `read_selection`, `read_design`, `edit_element_text`, `edit_element_attribute`, `edit_element_style`, `edit_css_rule`, `create_page`, `read_source`, and `write_source`.

Both MCP calls and the BYOK client map into `ActionRequest` and execute via `run_action()` (`crates/cauldron-edit/src/actions.rs`), which enforces:

- `baseHash` SHA-256 verification on mutating writes (refusing stale hashes with `ActionClash`);
- exclusive atomic creation when `write_source` passes `baseHash: null`;
- `source_at()` restrictions (`.astro` under `src/{pages,layouts,components}` and `.css` under `src/styles`, no symlinks, max 512 KiB);
- no general shell/filesystem tool, no manifest editing, and no arbitrary asset writing.

Writes made during a run are tracked for review and whole-run undo. Changes detected on disk outside checked actions are recorded separately as direct edits.

## When a run fails

Streamed output normalises into six `AgentEvent` variants (`session`, `text`, `tool`, `status`, `done`, `error`). `emit_agent_event_to_ui()` strips raw `sessionId` values before sending `{ "type": "session" }` to the editor webview. Non-zero exit codes, `is_error: true`, `turn.failed`, SSE mid-stream `error` objects, spawn failures, cancellations, and timeouts all surface as errors and record the run as failed.

`crates/cauldron-agent/tests/agent_fixtures.rs` exercises CLI parsing, MCP env/config wiring, mock `Keychain` refusal, and SSE streaming/tool execution against stand-in executables and a local mock OpenRouter server. `crates/cauldron-edit/tests/lifecycle.rs` verifies the edit, history, and run-undo lifecycle.

## What is deliberately not here

There is no telemetry, analytics, or tracking. There is no cloud relay: MCP binds to loopback only, your AI key talks directly to the provider you chose, and deploys use your local CLI credentials. Nothing continues editing a site when Cauldron is closed.
