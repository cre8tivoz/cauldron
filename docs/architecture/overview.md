# Cauldron architecture: the running app

Cauldron is a Rust + Tauri v2 + React + TypeScript Mac desktop app (version 0.154.0, MIT) for building real Astro sites. This document describes the shape of the running app: which layer owns what, how a change travels from the interface to a file, and where a developer should make a change. `AGENTS.md` holds the working rules; this document describes the code as it stands.

Read `docs/architecture/data-and-files.md` alongside it for the files themselves.

## Execution contexts

| Context                       | Where the code lives                                                                                                                       | What it owns                                                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust / Tauri core             | `src-tauri/src/{main,lib,state,preview}.rs`, `src-tauri/src/commands/*.rs`, and `crates/cauldron-{catalogue,core,edit,mcp,agent,quality}/` | Window lifecycle, Tauri commands, embedded catalogue, site dev server, file writes, agent jobs, loopback MCP server, runs, history, quality checks, publishing, and app state on disk |
| React editor webview (`main`) | `src/renderer.tsx`, `src/tauri-bridge.ts`, `src/App.tsx`, `src/components/`, `src/cauldron-types.ts`, `src/declarations.d.ts`              | The interface, selection and draft UI, measuring the preview stage, overlay visibility tracking, and calling the Rust backend through `window.cauldron`                               |
| Native child preview webviews | Managed by `src-tauri/src/preview.rs`: primary `preview` plus compare views `compare-phone`, `compare-tablet`, `compare-desktop`           | Rendering the built site from the local Astro dev server with zero Tauri IPC capabilities, `NewWindowResponse::Deny`, and posting trusted intents to a loopback receiver              |
| Astro dev server child        | Spawned by `start_dev_server()` in `crates/cauldron-quality/src/dev_server.rs`                                                             | Running the site's own `astro dev` server on `127.0.0.1`. Cauldron does not replace Astro's dev server or compiler                                                                    |

The preview is not a DOM iframe or a React component. `src-tauri/src/preview.rs` attaches child webviews directly to the `"main"` window with `window.add_child(WebviewBuilder::new(label, WebviewUrl::External(parsed)), ...)`. Neither `preview` nor `compare-{phone,tablet,desktop}` receives any Tauri IPC capabilities (`src-tauri/capabilities/main.json` lists `"webviews": ["main"]` and omits `"windows"`). Library piece previews are served separately from the embedded catalogue through the custom URI scheme `cauldron-preview://` (`handle_preview_protocol` in `src-tauri/src/lib.rs`) with CSP `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'`.

## Startup and the window

`src-tauri/src/main.rs` calls `cauldron_desktop_lib::run()` in `src-tauri/src/lib.rs`. On startup it:

1. Registers `tauri_plugin_dialog` and `tauri_plugin_opener` (there is no single-instance plugin in `src-tauri/Cargo.toml`).
2. Registers the `cauldron-preview://` custom URI scheme handler for isolated component previews.
3. Resolves `user_data_dir` via `app.path().app_data_dir()` and ensures the directory exists.
4. Starts the loopback HTTP intent receiver (`start_intent_receiver`) on `127.0.0.1:0` with a per-session UUID v4 token and stores `AppState` in Tauri managed state.
5. Loads the `"main"` window declared in `src-tauri/tauri.conf.json` (`1440 × 900`, minimum `1280 × 800`, starting `visible: false`).

If `CAULDRON_SMOKE=1` is set, startup keeps the window hidden, verifies the `"main"` window exists and the embedded catalogue loads (`directions=10`, `pieces=33`, `taste_rules=15`), sleeps 400 ms, prints `CAULDRON_SMOKE_OK directions=10 pieces=33 taste_rules=15`, and exits `0` (or prints `CAULDRON_SMOKE_FAIL ...` to stderr and exits `1`). Otherwise it spawns `cleanup_orphaned_dev_servers()` asynchronously and calls `win.show()` on `"main"`.

On `RunEvent::Exit`, `AppState::shutdown()` cancels active installs or agent jobs, closes the MCP server, clears Hermes connection entries, and stops the Astro dev server and static dist preview server.

The frontend is built by Vite (`vite.tauri.config.mts`) into `dist-renderer/`; Cargo compiles the Rust workspace (`Cargo.toml`, Edition `2024`, MSRV `1.92`, `unsafe_code = "forbid"`), and `cargo tauri build --bundles app` packages `Cauldron.app` from `src-tauri/tauri.conf.json`. External `target="_blank"` `http:` and `https:` links inside the editor renderer are intercepted by `src/tauri-bridge.ts` and routed through `cauldron_open_external` (`tauri-plugin-opener`, validating `http://` or `https://`).

## Who owns the preview rectangle

The renderer owns the geometry; Rust places and hides the native child webviews.

`src/App.tsx` holds `stageRef`, measures the `.stage` element with `getBoundingClientRect()`, and sends the rectangle through `window.cauldron.setPreviewBounds()` (`cauldron_preview_bounds`). A `ResizeObserver` and window `resize` listener update the bounds directly. `computePreviewBounds()` in `src/preview-viewport.ts` narrows the rectangle to 768px or 375px for tablet and phone presets and centres it; desktop uses the full stage width.

`apply_webview_bounds()` in `src-tauri/src/preview.rs` positions the `"preview"` webview and hides it (`webview.hide()`) when width or height is zero. `src/App.tsx` sends `{ x: 0, y: 0, width: 0, height: 0 }` when compare mode is active, when a modal dialog is blocking, when the active view is not `build`, or when `PreviewOverlayProvider` (`src/components/ui/preview-overlay.tsx`) reports an open Radix overlay portal (`Dialog`, `Select`, `Popover`, `DropdownMenu`, or `Tooltip`). Compare mode works the same way from `src/components/PreviewStage.tsx`: it sends `compare-{phone,tablet,desktop}` rectangles (zoom clamped to `0.25..=1.0`) to `cauldron_preview_compare`, setting `hidden: true` while overlays are open so the compare webviews stay alive without destroying page state, or sending `[]` when a modal blocks or the stage is too narrow (`< minimumStageWidth()`).

## The IPC surface

`src/tauri-bridge.ts` installs `window.cauldron` (`installTauriBridge()`, called in `src/renderer.tsx` before React renders) as a non-writable, non-configurable object typed as `CauldronApi` in `src/declarations.d.ts` and `src/cauldron-types.ts`. It wraps `@tauri-apps/api/core`'s `invoke()` for commands and `@tauri-apps/api/event`'s `listen()` (restricted to `CAULDRON_EVENTS`) for backend-to-editor events.

`src-tauri/capabilities/main.json` (`"main-editor-only"`) grants `core:default`, `dialog:allow-open`, `opener:allow-open-path`, and `opener:allow-open-url` strictly to `"webviews": ["main"]`. The `"windows"` key is intentionally omitted so child preview webviews inside window `main` receive zero capabilities. `src-tauri/tauri.conf.json` sets the main window CSP.

The 84 Tauri commands live in `src-tauri/src/commands/` and are registered in `src-tauri/src/lib.rs`:

| Module                  | Commands | Representative calls                                                                                                                                                                                                                                                                                                            |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commands/site.rs`      | 16       | `cauldron_projects_home`, `cauldron_open_site_dialog`, `cauldron_open_site`, `cauldron_create_project`, `cauldron_detect_dependencies`, `cauldron_prepare_dependencies`, `cauldron_install_missing_packages`, `cauldron_new_page`, `cauldron_open_external`                                                                     |
| `commands/preview.rs`   | 7        | `cauldron_start_preview`, `cauldron_stop_preview`, `cauldron_preview_reload`, `cauldron_preview_open_page`, `cauldron_preview_bounds`, `cauldron_pick_mode`, `cauldron_preview_compare`                                                                                                                                         |
| `commands/edit.rs`      | 29       | `cauldron_apply_text`, `cauldron_apply_attribute`, `cauldron_apply_style`, `cauldron_force_write`, `cauldron_undo`, `cauldron_redo`, draft recovery, page sections, content collections, and SEO commands                                                                                                                       |
| `commands/catalogue.rs` | 10       | `cauldron_directions`, `cauldron_direction`, `cauldron_set_direction`, `cauldron_library`, `cauldron_library_preview`, `cauldron_add_piece`, `cauldron_save_asset_image`                                                                                                                                                        |
| `commands/quality.rs`   | 8        | `cauldron_quality_run`, `cauldron_repo_state`, `cauldron_publish`, `cauldron_export_static`, `cauldron_open_dist_folder`, `cauldron_deploy_cloudflare`, `cauldron_deploy_vercel`, `cauldron_deploy_github_pages`                                                                                                                |
| `commands/agents.rs`    | 14       | `cauldron_runs`, `cauldron_run_start`, `cauldron_run_finish`, `cauldron_run_undo`, `cauldron_highlight`, `cauldron_run_action`, `cauldron_action_catalogue`, `cauldron_agent_send`, `cauldron_agent_cancel`, `cauldron_ai_status`, `cauldron_ai_settings`, `cauldron_ai_key_save`, `cauldron_ai_key_remove`, `cauldron_ai_test` |

Backend state updates are emitted via `app.emit_to("main", ...)` on `cauldron:site`, `cauldron:preview`, `cauldron:status`, `cauldron:problem`, `cauldron:selection`, `cauldron:history`, `cauldron:preview-height`, `cauldron:exit-preview`, `cauldron:drafts`, `cauldron:agent-event` (`session` events are scrubbed of raw `sessionId`), `cauldron:agent-done`, and `cauldron:prepare-progress`.

In the other direction, the preview init script (`src-tauri/src/preview.rs`) has no access to `window.cauldron` or Tauri IPC. All DOM listeners check `event.isTrusted`, and only four intent kinds are accepted by `start_intent_receiver` on `http://127.0.0.1:<port>/intent` (after validating the per-session UUID v4 token and matching the active Astro dev-server origin): `pick` (verified with `is_inside(&root, file_path)` before reading source), `height` (main preview only), `dom-snapshot` (main preview only, capped at `MAX_SNAPSHOT_ELEMENTS` for run diffing), and `exit-preview` (Escape).

## The site's dev server and build

`detect_site()` in `crates/cauldron-core/src/site.rs` checks that the folder exists, has `package.json`, has an Astro dependency or config (`astro.config.{mjs,js,mts,ts,cjs}`), and has `src/pages/`. `start_dev_server()` in `crates/cauldron-quality/src/dev_server.rs` spawns the site's Astro dev server on `127.0.0.1` using `resolve_tool_path()` (`crates/cauldron-quality/src/runtime.rs`) so GUI launches find Node and package managers.

Spawned PIDs are recorded in `<app_data_dir>/preview-servers.json` so `cleanup_orphaned_dev_servers()` can reclaim leftover servers after a crash while refusing to signal unowned or reused PIDs.

Builds run through `build_site()` in `crates/cauldron-quality/src/build.rs` with the site's own package manager (`pnpm`, `yarn`, or `npm`) and a 300-second timeout (`BUILD_TIMEOUT`).

## Actions: one way to change a site

`crates/cauldron-edit/src/actions.rs` defines the 15 `ActionRequest` variants and `run_action()`. Inspector edits, the agent panel, the BYOK client, and external CLI agents over loopback MCP (`crates/cauldron-mcp/src/tools.rs`, 12 tools) all flow through `run_action()`:

- **Checked paths.** `source_at()` limits whole-file `ReadSource` and `WriteSource` operations to `.astro` under `src/pages`, `src/layouts`, or `src/components`, and `.css` under `src/styles`, refusing dot segments, symlinks, paths outside the site (`is_inside`), and files over 512 KiB (`MAX_SOURCE_BYTES`). `EditElement*` actions allow `.astro`, `.html`, `.md`, and `.mdx` inside the site root; `EditCssRule` allows `.css` and `.astro`.
- **Checked versions.** Mutating actions verify the SHA-256 `baseHash` returned by the matching read. A stale hash returns `ActionClash` with the current disk text rather than overwriting. New files via `WriteSource` with `baseHash: null` or `CreatePage` use exclusive atomic creation (`create_file_atomic`).
- **Shared undo, grouped transactions, and run ownership.** Successful writes record before/after text and hashes in `History` (`crates/cauldron-core/src/history.rs`), with grouped rollback when a multi-file edit fails midway. Read-only actions (`ListPages`, `ReadPageSections`, `ReadSource`, `ReadPageOutline`) are tagged so a run never claims them.

## Files are the truth

There is no private working copy of the site. Reads go to disk and writes go back to disk through checked actions. Selection maps back to source through Astro's `data-astro-source-file` and `data-astro-source-loc` attributes, copied to `data-cauldron-*` by the preview init script's `MutationObserver` in `src-tauri/src/preview.rs`. Design directions are embedded from `catalogue/directions/` and written to `cauldron/tokens.css`, `cauldron/DESIGN.md`, and `cauldron/design.json` by `write_direction()` in `crates/cauldron-catalogue/src/directions.rs`. Library pieces are embedded from `catalogue/pieces/` and copied into `src/components/` as standalone `.astro` files by `cauldron_add_piece` (`src-tauri/src/commands/catalogue.rs`).

`History` and `Runs` store before/after text, hashes, and content-addressed blobs solely for undo and run review. When a run finishes, `src-tauri/src/commands/agents.rs` computes changed-element highlights and CSS rule diffs via `compare_snapshots()` and `compare_css_rules()` (`crates/cauldron-mcp/src/compare.rs`), and `cauldron_highlight` toggles highlight overlays inside the live `"preview"` webview. `open_site` in `src-tauri/src/commands/site.rs` stops the previous preview, detects and records the new site, resets `History`, loads saved `Runs`, pushes the site snapshot to `"main"`, and starts the preview.

## Quality and taste checks

`run_static_quality_audit()` in `crates/cauldron-quality/src/lib.rs` runs the static quality check: it calls `build_site()`, scans built `dist/**/*.html` files for HTML size metrics, `<html lang>` + `<main>`, SEO fields (`<title>`, meta description up to 160 chars, `og:image:alt`), and runs `check_taste_of_css()` (`crates/cauldron-quality/src/taste_change.rs`) against inline `<style>` rules when a design direction is active.

Live browser checks (horizontal overflow at 375px/768px/1280px, rendered contrast, keyboard focus, and `axe-core`) are **not** executed during this static audit. `run_static_quality_audit()` always appends `browser-checks-unverified` (`status: "unknown"`, `kind: "failure"`) alongside `opinion-ai-look` (`status: "info"`, `kind: "opinion"`) so unrun checks are never presented as passes.

`crates/cauldron-quality/src/tastes.rs` defines the 15 `TASTE_RULES` and evaluators, and `crates/cauldron-catalogue/src/contrast.rs` defines the approved thresholds (`TEXT_CONTRAST` 4.5, `LARGE_TEXT_CONTRAST` 3.0, `BUTTON_CONTRAST` 4.5, `FOCUS_CONTRAST` 3.0).

## Where to change what

| Task                                          | Files that own it                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Add or rename a Tauri command or event        | `src-tauri/src/commands/*.rs`, `src-tauri/src/lib.rs`, `src/tauri-bridge.ts`, `src/cauldron-types.ts`             |
| Change Tauri permissions or CSP               | `src-tauri/capabilities/main.json`, `src-tauri/tauri.conf.json`                                                   |
| Change preview webviews or intents            | `src-tauri/src/preview.rs`, `src-tauri/src/commands/preview.rs`, `src/App.tsx`, `src/components/PreviewStage.tsx` |
| Change compare zoom or geometry               | `src/preview-compare.ts`, `src/components/PreviewStage.tsx`, `src-tauri/src/preview.rs`                           |
| Change dev-server startup or crash cleanup    | `crates/cauldron-quality/src/dev_server.rs`, `crates/cauldron-quality/src/runtime.rs`                             |
| Add a site-editing action or MCP tool         | `crates/cauldron-edit/src/actions.rs`, `crates/cauldron-mcp/src/tools.rs`, `src-tauri/src/commands/edit.rs`       |
| Change agents, prompts, or BYOK key storage   | `crates/cauldron-agent/src/{cli,hermes,openrouter,keys,prompt,events}.rs`, `src-tauri/src/commands/agents.rs`     |
| Change catalogue pieces, directions, starters | `catalogue/`, `crates/cauldron-catalogue/src/{pieces,directions,starters,showcase,contrast}.rs`                   |
| Change run records, recovery, or undo safety  | `crates/cauldron-core/src/{runs,history,recovery,files,projects}.rs`                                              |
| Change quality, taste, or publishing logic    | `crates/cauldron-quality/src/{lib,build,tastes,taste_change,publishing,assets,fonts,dependencies}.rs`             |
| Change frontend build or desktop packaging    | `vite.tauri.config.mts`, `src-tauri/tauri.conf.json`, `Cargo.toml`, `scripts/smoke.mjs`                           |

Run `npm run check` before packaging: Vite strips TypeScript types without checking them, and `cargo tauri build` does not run `tsc`, `oxlint`, `oxfmt`, `clippy`, or `cargo test`.

Do not add a second bridge or grant capabilities to child preview webviews. New editor IPC belongs in `src/tauri-bridge.ts` with a Rust command in `src-tauri/src/commands/`; new preview observations belong in `src-tauri/src/preview.rs` and must remain intent-only.
