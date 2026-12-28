# Cauldron architecture: data and files on disk

This document lists what Cauldron writes and where. Read `docs/architecture/overview.md` first for the Rust/Tauri core, webviews, and IPC model.

The governing rule is simple: **the site on disk is the product, and the app's own state lives in the OS app-data directory, never inside the user's site.** Site files written inside a project (design tokens, design document, managed responsive CSS block, copied components, uploaded images) are ordinary files meant to travel with the site. Recents, run records, drafts, AI settings, and dev-server PIDs stay in app data.

Three roots, never mixed:

| Root                                                                                                                                                        | Examples                                                                         | Lifetime                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| The site folder chosen by the person                                                                                                                        | `src/pages/`, `cauldron/tokens.css`, `public/images/`                            | Travels with the site, builds without Cauldron, may be version-controlled by the person                                        |
| `app.path().app_data_dir()` (e.g. `~/Library/Application Support/com.cre8tivoz.cauldron` on macOS)                                                          | `recents.json`, `runs/`, `recovery/`, `ai/settings.json`, `preview-servers.json` | App state, safe to discard between sessions, never needed by the built site                                                    |
| Shared pnpm store (`CAULDRON_PNPM_STORE`, or `~/Library/Application Support/Cauldron/pnpm-store` on macOS / `~/.local/share/cauldron/pnpm-store` elsewhere) | `pnpm-store/`                                                                    | Shared download store outside any site, managed by `default_pnpm_store_dir()` in `crates/cauldron-quality/src/dependencies.rs` |

## What a created site contains

`cauldron_create_project` (`src-tauri/src/commands/site.rs`) creates the folder exclusively (`mkdir` fails if it already exists). `ASTRO_VERSION_TESTED` is pinned to `"7.4.7"` in `crates/cauldron-catalogue/src/starters.rs`, and `CAULDRON_PACKAGE_MANAGER` is `"pnpm@10.34.2"` in `crates/cauldron-core/src/projects.rs`.

The five built-in starters come from `starter_templates()` in `crates/cauldron-catalogue/src/starters.rs`: `penta`, `sunday-table`, `good-trade`, `the-desk`, and `minimal`. `validate_project_name()` in `crates/cauldron-core/src/projects.rs` refuses empty names, leading/trailing whitespace, separators, colons, dotfiles, control characters, and names over 100 characters.

| Path in the site                                  | Written by                                                                     | Purpose                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`                                    | `cauldron_create_project`                                                      | Plain Astro manifest with `dev`, `build`, and `preview` scripts; declares `packageManager` when pnpm is used                                                                         |
| `astro.config.mjs`, `tsconfig.json`, `.gitignore` | `cauldron_create_project`                                                      | Ordinary Astro project files; `.gitignore` excludes `node_modules/`, `dist/`, and `.astro/`                                                                                          |
| `src/pages/`                                      | Starters, `ActionRequest::CreatePage` in `crates/cauldron-edit/src/actions.rs` | Pages walked by `list_pages()` in `crates/cauldron-core/src/site.rs`                                                                                                                 |
| `src/layouts/`                                    | Starters                                                                       | Layouts, including `Base.astro`                                                                                                                                                      |
| `src/components/`                                 | Starters, `cauldron_add_piece` in `src-tauri/src/commands/catalogue.rs`        | Ordinary editable `.astro` components copied from `catalogue/pieces/` (never linked to Cauldron)                                                                                     |
| `src/styles/`                                     | Optional, from the site or an agent                                            | The only CSS folder accepted by `source_at()` for whole-file source writes                                                                                                           |
| `src/content/` and schema file                    | The site and the person                                                        | Content collections (`md`, `mdx`, `json`, `yaml`, `yml`); `crates/cauldron-edit/src/content.rs` checks `src/content.config.ts`, `src/content/config.ts`, and `src/content.config.js` |
| `cauldron/tokens.css`                             | `write_direction()` in `crates/cauldron-catalogue/src/directions.rs`           | Colour, type, spacing, and font tokens under `--cauldron-*`                                                                                                                          |
| `cauldron/DESIGN.md`                              | `write_direction()`                                                            | Direction brief with measured contrast pairs read by agents                                                                                                                          |
| `cauldron/design.json`                            | `write_direction()`                                                            | Machine-readable direction record (`id`, `name`, and tokens)                                                                                                                         |
| `cauldron/responsive.css`                         | `crates/cauldron-edit/src/css.rs`                                              | Responsive rules (`max-width: 768px` / `375px`) wrapped between `/* cauldron:responsive:start */` and `/* cauldron:responsive:end */`                                                |
| `public/images/`                                  | `save_asset_file()` in `crates/cauldron-quality/src/assets.rs`                 | Uploaded and dropped images saved exclusively with sanitised filenames                                                                                                               |

`node_modules/`, `dist/`, `.astro/`, and other build folders are skipped when `Runs` snapshots a site (`SKIP_ANY_DEPTH` and `SKIP_ROOT_DIRS` in `crates/cauldron-core/src/runs.rs`).

## App state in app data

`app.path().app_data_dir()` is resolved once during startup in `src-tauri/src/lib.rs` and stored on `AppState`.

| Path under app data            | Shape                                                                                                                 | Owner                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `recents.json`                 | JSON list of recent project records                                                                                   | `recents_file()` / `load_recents()` / `add_recent()` / `remove_recent()` in `crates/cauldron-core/src/projects.rs` |
| `runs/<hash12>/`               | Per-site run history; `<hash12>` is the first 12 hex characters of the SHA-256 of the site root                       | `Runs` in `crates/cauldron-core/src/runs.rs`                                                                       |
| `runs/<hash12>/<run-id>.json`  | One persisted `Run` record: tool, prompt, timestamps, status, changed files, hashes, ownership, highlights, and notes | `persist_run()` in `crates/cauldron-core/src/runs.rs`                                                              |
| `runs/<hash12>/blobs/<sha256>` | Content-addressed pre-run copies of changed files (up to `MAX_UNDOABLE_RUNS = 30` most recent non-undone runs)        | `Runs::start()` / `Runs::undo()`                                                                                   |
| `recovery/<hash16>.json`       | Unsaved editor drafts for one site; `<hash16>` is the first 16 hex characters of the SHA-256 of the site root         | `recovery_file()` / `save_drafts()` / `load_drafts()` in `crates/cauldron-core/src/recovery.rs`                    |
| `ai/settings.json`             | Non-secret provider and model choice for the built-in AI key client                                                   | `KeyStore` in `crates/cauldron-agent/src/keys.rs`                                                                  |
| `preview-servers.json`         | Tracked Astro dev-server PIDs, roots, ports, and start identifiers                                                    | `AppState::server_registry_path()` (`src-tauri/src/state.rs`) and `crates/cauldron-quality/src/dev_server.rs`      |

API keys are **not** stored under app data: `KeyStore` writes them directly to the OS keychain via Rust `keyring` (`service = "com.cre8tivoz.cauldron"`). On MCP server startup, `remove_legacy_code_store()` (`crates/cauldron-mcp/src/server.rs`) deletes any leftover `<app_data_dir>/mcp-codes.json` from older versions.

If a person resolves a content-entry conflict with `keepMine: true`, `write_conflict_copy()` (`src-tauri/src/commands/edit.rs`) writes a backup beside the target file in the site as `<stem>.conflict-<epoch_ms>.<ext>` before applying the edit.

## How a site becomes a recent project

Opening or creating a project calls `add_recent()` (`crates/cauldron-core/src/projects.rs`), which canonicalises symlinks and moves the entry to the front. `cauldron_projects_home` (`src-tauri/src/commands/site.rs`) reads `recents.json` and adds live `missing`, `prepared`, and saved `palette` status for each folder (via `read_project_palette()`, reading `cauldron/design.json` or falling back to `cauldron/tokens.css`, keeping `thumbnailUrl: null` with no JPEG preview thumbnails captured into app data).

`load_recents()` treats a missing file as an empty list, but refuses to overwrite an unreadable or malformed `recents.json` — damage is surfaced as an error rather than silently discarded. `remove_recent()` edits only `recents.json` and never deletes a site folder.

## Runs, drafts, and undo safety

- **Runs (`crates/cauldron-core/src/runs.rs`):** snapshots hash site files with SHA-256 and store pre-run bytes in `blobs/<sha256>`. Up to `MAX_UNDOABLE_RUNS = 30` non-undone runs retain blobs; pruning is skipped if `incomplete_history` is true so damaged history never drops backups. Interrupted runs load as failed rather than stuck running. Undo checks every file hash and ownership state before restoring any file.
- **History (`crates/cauldron-core/src/history.rs`):** keeps in-memory before/after text, hashes, and `created` flags for editor actions, including grouped multi-file transactions that roll back earlier files if a later write clashes. When a file has moved on, `merge_region()` requires a unique match of 80 characters (`CONTEXT_WINDOW = 80`) either side of the change; otherwise undo refuses.
- **Draft recovery (`crates/cauldron-core/src/recovery.rs`):** stores typed-but-unsaved edits outside the site under `recovery/<hash16>.json`. A damaged recovery file is reported rather than treated as empty.
- **Dev-server cleanup (`crates/cauldron-quality/src/dev_server.rs`):** `cleanup_orphaned_dev_servers()` signals only tracked processes whose start identity and Astro dev ownership match `preview-servers.json`.

## What Cauldron does not write into the site

`source_at()` (`crates/cauldron-edit/src/actions.rs`) restricts whole-file writes to `.astro` under `src/pages`, `src/layouts`, or `src/components`, and `.css` under `src/styles`, refusing symlinks and files over 512 KiB. `save_asset_file()` (`crates/cauldron-quality/src/assets.rs`) is the explicit asset path and writes only to `public/images/` with sanitised names and exclusive creation. Cauldron never adds a runtime dependency to `package.json`, and never installs packages without explicit user consent.

## Safety rules the layout implies

- **Hash-conflict refusal:** mutating actions, content saves, SEO saves, section edits, and draft restores require a matching SHA-256 `baseHash` (and `expectedSchemaHash` for content entries). A stale hash refuses with the disk text rather than overwriting.
- **Atomic writes:** `write_bytes_atomic()` (`crates/cauldron-core/src/files.rs`) writes a unique sibling temp file (`.<base>.cauldron-<pid>-<12hex>`), calls `flush` + `sync_all`, and renames into place. `create_bytes_atomic()` links exclusively (`hard_link`) so an existing path is never clobbered.
- **Containment:** `is_inside()` resolves symlinks up to 40 hops (`MAX_SYMLINK_DEPTH = 40`), handling non-existent leaf paths via their parent directory, and rejects the root itself or any path escaping it.
- **Undo before overwrite:** `History` and `Runs` validate disk hashes and backups before restoring files.

Deleting the app-data directory removes recents, recovery drafts, run history/blobs, dev-server tracking, and `ai/settings.json`. It never touches any site folder or OS keychain entries.
