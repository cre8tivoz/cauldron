# Security model — Cauldron

Status: v1, 17 November 2026 (updated 27 December 2026). Devin security scans read this file as this repository's security model. It is the **Cauldron** component of the cre8tivoz portfolio threat model (six independent repositories, no shared backend). Facts marked **[Billy]** are the owner's decisions; everything else describes the code as it stands. It does not replace `AGENTS.md`, which stays the entry point.

## System overview

A local macOS Rust + Tauri v2 desktop app (unsigned Apple Silicon build from GitHub Releases) that creates and edits ordinary Astro sites in the person's own folder. It spawns Antigravity (`agy`), Codex, Hermes, and Claude Code agents (plus the built-in "Your AI key" HTTP client), package managers, dev servers, and Git, and displays the site in native child webviews.

Code: Rust workspace under `crates/` and `src-tauri/` (`unsafe_code = "forbid"`), capability ACL in `src-tauri/capabilities/main.json`, and the React renderer plus typed Tauri bridge (`src/tauri-bridge.ts`) under `src/`.

## Trust boundaries and entry points

- **Renderer to Rust backend:** `src/tauri-bridge.ts` wraps `@tauri-apps/api/core` `invoke()` and `@tauri-apps/api/event` `listen()` behind a frozen (`writable: false, configurable: false`) `window.cauldron` API invoking Tauri commands in `src-tauri/src/commands/*.rs`. Every command is a privileged entry point.
- **Preview to editor (`AGENTS.md` rule 8):** `src-tauri/capabilities/main.json` (`"main-editor-only"`) grants permissions (`core:default`, `dialog:allow-open`, `opener:allow-open-path`, `opener:allow-open-url`) solely to `"webviews": ["main"]` and intentionally omits `"windows"`, so child preview webviews (`preview` and `compare-{phone,tablet,desktop}`) inside window `main` receive zero Tauri IPC capabilities. New windows and popups are denied (`NewWindowResponse::Deny`). The preview init script (`src-tauri/src/preview.rs`) forwards only trusted (`event.isTrusted`) intents (`pick`, `height`, `exit-preview`) to a per-session loopback HTTP receiver (`http://127.0.0.1:<port>/intent`) authenticated by a per-session UUID v4 token and validated against the active Astro dev-server origin. Library piece previews are served via the isolated custom URI scheme `cauldron-preview://` with CSP `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'`.
- **Rust backend to the machine:** CLI agents (`crates/cauldron-agent/src/{cli,hermes}.rs`), the built-in BYOK client (`crates/cauldron-agent/src/openrouter.rs`, direct `reqwest` rustls calls to the chosen provider's endpoint only), package managers (`crates/cauldron-quality/src/dependencies.rs`), dev servers (`crates/cauldron-quality/src/dev_server.rs`), static builds and Git/host publishing (`crates/cauldron-quality/src/{build,publishing}.rs`), stock photo downloads (`crates/cauldron-quality/src/assets.rs`, HTTPS-only with manual redirect SSRF/private-IP blocking), and loopback MCP (`crates/cauldron-mcp/src/server.rs`, `axum` on `127.0.0.1:0/mcp` rejecting non-loopback peers, any `Origin` header, non-loopback `Host`, invalid `x-cauldron-code` via `subtle::ConstantTimeEq`, and bodies over 1,000,000 bytes).
- **Untrusted inputs:** opened site folders and their `package.json` scripts, scripts running in preview webviews, agent output (including session IDs validated by `is_safe_session_id`), templates, library pieces, and remote stock-photo URLs and redirects.

## Assets

- The person's Mac and files outside the open site folder.
- Their Git credentials and agent configuration.
- Their AI provider keys (Your AI key).
- Integrity of the site they are editing.

## Attackers

**[Billy] In scope:**

- Malicious sites or projects opened in Cauldron, including scripts running in the preview.
- Hostile agent output steering privileged actions.

## Existing controls

Tauri v2 capability isolation grants IPC permissions only to `"webviews": ["main"]` (`src-tauri/capabilities/main.json`), and `src-tauri/tauri.conf.json` sets a strict Content Security Policy for the main editor window. External `target="_blank"` `http:` and `https:` links in the renderer are intercepted by `src/tauri-bridge.ts` and opened via `cauldron_open_external` (`tauri-plugin-opener`, validating `http://` or `https://`).

Child preview and compare webviews (`src-tauri/src/preview.rs`) have zero Tauri capabilities and set `NewWindowResponse::Deny` on window opening; `pick` intents check `is_inside(&root, file_path)` before reading files. The preview can navigate within its own view, while intents are accepted only when the envelope token matches the per-session UUID v4 token and the envelope origin matches the active Astro dev server.

File operations in `crates/cauldron-core` and `crates/cauldron-edit` enforce path containment (`is_inside`, resolving symlinks up to 40 hops), the `source_at` allowlist (`.astro` under `src/{pages,layouts,components}` and `.css` under `src/styles`, refusing symlinks and files over 512 KiB), atomic writes (`write_bytes_atomic` / `create_bytes_atomic`), and SHA-256 `baseHash` conflict checks.

Codex runs with `--sandbox workspace-write` (and `sandbox_workspace_write.writable_roots` on resume) and receives the MCP access code through `CAULDRON_MCP_CODE` (`env_http_headers`), never on argv. Claude and Antigravity MCP config files are cleaned up on exit via `TempFileGuard` (Claude's temp file uses mode `0o600`); Hermes profile `.env` updates use mode `0o600` and are cleared on exit.

AI provider keys (`crates/cauldron-agent/src/keys.rs`) are stored directly in the OS keychain via Rust `keyring` (`service = "com.cre8tivoz.cauldron"`), with non-secret provider and model settings stored atomically in `<app_data_dir>/ai/settings.json`. No key files (`.bin` or plaintext) are written to disk; saving is refused (`KeyStoreError::NoKeychain`) when no keychain is available. No Tauri command returns a raw key (`cauldron_ai_status` returns boolean presence only), and failures are reported by static status class (`authorization`, `credits`, `rate-limit`, `model`, `connection`, `unknown`), never echoing provider error text. Unit tests use an in-memory mock `Keychain` and never touch the person's OS keychain.

The BYOK agent edits sites only through the same checked actions (`crates/cauldron-mcp/src/tools.rs` and `crates/cauldron-edit/src/actions.rs`) as CLI MCP calls, so its edits join a run and can be undone.

## Out of scope / accepted risk

- **[Billy]** Unsigned Apple Silicon distribution (`Cauldron-darwin-arm64-<version>.zip`) and macOS Gatekeeper "Open Anyway" first-launch steps are accepted risk. There is no Apple Developer certificate, so code signing and notarisation are not planned (settled in `AGENTS.md`).

## Open questions

None currently.
