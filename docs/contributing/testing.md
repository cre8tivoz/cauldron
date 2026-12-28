# Testing Cauldron

There are two kinds of check in this repo. Source checks (`npm run check`) run on Linux or macOS and catch type, lint, formatting, Rust compiler, and unit/integration test failures. The Mac smoke check builds and launches the real Tauri v2 binary hidden to prove startup and embedded-catalogue loading. Neither is a substitute for verifying interactive journeys in the running app.

## The gate: `npm run check`

`npm run check` is:

```text
npm run typecheck && npm run lint && cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && npm test
```

where `npm test` runs `cargo test --workspace`. It stops at the first failure, so a red check is a stop signal, not something to work around.

| Layer       | Command                                                 | What it catches                                                                                                           |
| ----------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Types       | `tsc --noEmit`                                          | TypeScript type errors across `src/`. Nothing is emitted.                                                                 |
| Lint        | `oxlint`                                                | JS/TS rules: unused code, bad patterns.                                                                                   |
| Format      | `oxfmt --check`                                         | Files not in repo format, including Markdown docs. Fix with `npm run lint:fix`.                                           |
| Rust format | `cargo fmt --all -- --check`                            | Rust formatting mismatches across all workspace crates.                                                                   |
| Rust lints  | `cargo clippy --workspace --all-targets -- -D warnings` | Clippy warnings treated as errors (`unsafe_code = "forbid"`, `unwrap_used`/`expect_used`/`panic`/`unimplemented` denied). |
| Rust tests  | `cargo test --workspace`                                | Unit and integration tests across the 7 workspace crates.                                                                 |

`npm run lint` runs `oxlint` followed by `oxfmt --check`. To apply JS/TS/Markdown formatting fixes, run `npm run lint:fix` (`oxlint --fix && oxfmt --write`), then re-run `npm run check`.

> **Fresh checkout note:** `tauri::generate_context!()` checks `frontendDist` (`dist-renderer/`). Run `npm run build` (`vite build --config vite.tauri.config.mts`) once on a fresh checkout before running `cargo clippy` or `cargo test`.

## What `cargo test --workspace` covers

| Crate                | Location                     | What it covers                                                                                                                                                                                       |
| -------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cauldron-catalogue` | `crates/cauldron-catalogue/` | Loading all 10 directions, 33 pieces (with lookbook expansion), 8 showcase palettes, contrast math, side-stripe ban, and starters.                                                                   |
| `cauldron-core`      | `crates/cauldron-core/`      | Atomic writes, `is_inside` symlink containment, SSRF filters, project/recents validation, draft recovery, `History`, and `Runs`.                                                                     |
| `cauldron-edit`      | `crates/cauldron-edit/`      | HTML/Astro/UTF-8 editing, `lightningcss` CSS and responsive rules, content collections/YAML, sections, SEO, and `tests/lifecycle.rs`.                                                                |
| `cauldron-mcp`       | `crates/cauldron-mcp/`       | Crate identity, DOM snapshot LCS diffing, CSS rule diffs (atomic `@keyframes`), and changed-page filtering.                                                                                          |
| `cauldron-agent`     | `crates/cauldron-agent/`     | Picker order, UTF-8 SSE buffering, and `tests/agent_fixtures.rs` (stand-in CLIs for `claude`, `codex`, `hermes`, `agy`, mock `Keychain`, local mock OpenRouter SSE server). No real model is called. |
| `cauldron-quality`   | `crates/cauldron-quality/`   | Package validation, static asset safety/SSRF, fonts, taste/CSS rules, static outDir guards, dev-server parsing/cleanup, GitHub Pages rewriting, and `browser-checks-unverified` reporting.           |
| `cauldron-desktop`   | `src-tauri/`                 | Command tests for page creation, piece add/replace, draft restore, responsive style wiring, content entry saves, section undo, and selection refresh.                                                |

## The Mac layer

| Command              | What it actually does                                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`      | Runs `vite build --config vite.tauri.config.mts` to output `dist-renderer/`.                                                                                                                                           |
| `npm run package`    | Runs `cargo tauri build --bundles app` to produce `target/release/bundle/macos/Cauldron.app`. Does not run `tsc` or `clippy`.                                                                                          |
| `npm run smoke`      | Runs `node scripts/smoke.mjs`: Vite build + `cargo build -p cauldron-desktop`, then launches `target/debug/cauldron-desktop` hidden with `CAULDRON_SMOKE=1` (60s timeout), requiring exit `0` and `CAULDRON_SMOKE_OK`. |
| `npm run verify:mac` | `npm run check`, then `npm run smoke`. Local gate before opening or merging a PR that touches app code on a Mac.                                                                                                       |

**`npm run package` does not type-check or run Rust lints.** Vite strips TypeScript types without checking them, so a build can exit `0` with type errors. Always run `npm run check` first.

Smoke is startup evidence only: `src-tauri/src/lib.rs` verifies the `"main"` window exists and that the embedded catalogue loads (`directions=10 pieces=33 taste_rules=15`), sleeps briefly, prints `CAULDRON_SMOKE_OK`, and exits `0`. It does not prove interactive clicks, preview navigation, project creation, agent runs, or publishing. Say what it proved, nothing more.

## Removed Electron/CDP suites

The old Node/Electron/CDP harnesses (`scripts/test-core.mjs`, `scripts/test-agent.mjs`, `test:app:shell`, `test:projects:ui`, `test:library:ui`, `test:ai-key:ui`, and `test:library:render`) were removed with the Electron shell. Automated verification today is `npm run check` plus `npm run smoke`, supplemented by manual testing inside the running Mac app (`npm start` or the built `Cauldron.app`).

## What a failure means

| Result                       | What it means                                                             | Next move                                                                                |
| ---------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `tsc --noEmit` error         | TypeScript source does not type-check. Vite would strip types and exit 0. | Fix the types rather than hiding them with casts.                                        |
| `oxlint` error               | JS/TS code breaks a repo lint rule.                                       | Fix the code named in the message.                                                       |
| `oxfmt --check` error        | Formatting mismatch (Markdown docs included).                             | Run `npm run lint:fix`, then re-run `npm run check`.                                     |
| `cargo fmt --check` error    | Rust formatting mismatch.                                                 | Run `cargo fmt --all`, then re-run `npm run check`.                                      |
| `cargo clippy` error         | Rust lint or pedantic check failed (`-D warnings`).                       | Fix the warning cleanly; do not weaken workspace lints in `Cargo.toml`.                  |
| `cargo test` failure         | A Rust unit or integration assertion failed.                              | Run `cargo test -p <crate> <test_name>` to reproduce, then fix the underlying behaviour. |
| `frontendDist` missing error | `dist-renderer/` has not been built yet before running Cargo commands.    | Run `npm run build`, then re-run `npm run check`.                                        |
| Smoke exits non-zero         | `cauldron-desktop` did not print `CAULDRON_SMOKE_OK` within 60 seconds.   | Read stdout/stderr printed by `scripts/smoke.mjs`.                                       |

## Pre-commit hook and CI

`npm run hooks:install` (`scripts/install-hooks.mjs`) is opt-in, once per checkout. It sets `core.hooksPath` to `.githooks`. `.githooks/pre-commit` checks `node` against `package.json`'s `engines.node` (trying `.nvmrc` via `nvm` when available), exports `NODE_ENV=development`, and runs `npm run check`.

CI in `.github/workflows/ci.yml`:

- **`check` (runs on `pull_request`, `ubuntu-latest`, 15m timeout):** installs Linux WebKit/GTK libraries (`libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`), runs `npm ci`, `npm run typecheck`, `npm run lint`, `npx vite build --config vite.tauri.config.mts`, installs stable Rust with `clippy` and `rustfmt`, restores/saves Cargo registry, git DB, and `target/` via `actions/cache@v4` keyed on `**/Cargo.lock`, then runs `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace`.
- **`tauri-mac-smoke` (runs only on manual `workflow_dispatch`, `macos-latest`, 12m timeout):** runs `npm ci`, installs stable Rust, restores/saves Cargo caches via `actions/cache@v4` keyed on `**/Cargo.lock`, runs `npm run smoke` (8m step timeout, 60s launch timeout inside `scripts/smoke.mjs`, expecting `CAULDRON_SMOKE_OK`), and uploads **no** Actions artifacts.

## Writing a test that fails when the behaviour breaks

Write assertions against the outcome a person sees or the file on disk, not an internal helper. Name the test after the behaviour it protects, and keep one behaviour per test where practical.

To check a new test:

1. Break the behaviour deliberately (revert the fix or alter the deciding line).
2. Run the real test command (`cargo test -p <crate>` or `npm run check`) and verify this specific test's assertion fails.
3. Restore the code, confirm it passes, and run `npm run check`.

Never weaken a check or threshold to make it pass. `AGENTS.md` is explicit: do not lower accessibility thresholds or silence failures. No `--no-verify` on failing work.

## When you cannot run the Mac half

If you are not on a Mac (for example, on Linux CI or a Linux dev box), say so plainly in the PR and in your report. Run `npm run build` and `npm run check`, list the Mac checks you did not run (`npm run smoke`, `npm run package`, interactive Mac testing), and never describe a Mac journey as verified.
