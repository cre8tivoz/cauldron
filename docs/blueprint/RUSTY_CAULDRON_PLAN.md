# Rusty Cauldron — Ground-Up Rust Migration, De-Clauding & Living Starters Plan (v2)

> **Integration Branch:** `rusty-cauldron` (via per-milestone sub-branches `rusty-cauldron-m1-*` .. `m6-*`)  
> **Baseline:** Cauldron `v0.153.0` (Electron + Node.js + React/TypeScript, ~68,750 LOC)  
> **Target:** Native **Rust + Tauri v2** Desktop Engine, **Ban-Proof Official Agent Integrations**, **Shadcn Streaming Chat**, and **Rebuilt Living Astro Starter Sites**  
> **Companion Visual PDF:** [`docs/blueprint/Rusty-Cauldron-Blueprint.pdf`](./Rusty-Cauldron-Blueprint.pdf)

---

## 1. Plain-English Summary: What We Are Doing and Why

Cauldron's core idea is right: a desktop app where anyone can open or create a real Astro website, ask an agent to build or refine it, click elements to edit them visually, check design quality, and publish — while the website itself stays ordinary `.astro` files in the user's folder.

What needs fixing is **everything underneath the hood** and **the starter templates a person lands on first**:

1. **Ditch Electron & Node.js for Rust (Tauri v2):** Today, Cauldron ships an entire ~250 MB copy of Google Chrome and Node.js inside every download. Moving to **Tauri v2** makes the entire backend **100% compiled native Rust** while using the browser engine already built into the user's operating system (`WKWebView` on Mac, `WebView2` on Windows, `WebKitGTK` on Linux) to display the UI and the live Astro preview. App downloads drop to **~15 MB**, idle memory drops ~65%, and **Windows and Linux builds work from the exact same Rust codebase**.
2. **"De-Claude" the Repository:** Strip out the unrequested Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`), break apart 4,000+ line LLM-generated god-files into small, auditable 200–400 line Rust modules, replace fragile regex HTML/CSS scanners with real Rust parsers, and enforce strict Rust compiler rules so silent failures and hidden supply-chain timebombs cannot exist.
3. **100% Ban-Proof Agent Support & Preserved CLI Sign-Offs:** Never touch, scrape, or spoof a user's hidden OAuth login tokens. Keep all signed-off **Codex**, **Hermes**, and **Claude Code** protocol behaviours working 1:1, add first-class **Antigravity (`agy`)** support, and replace the Vercel SDK with a clean ~200-line native Rust **OpenRouter** client stored in the OS Keychain (ready for **Ollama / vLLM / Unsloth** later).
4. **Upgrade the Chat UI to Clean Shadcn Streaming Primitives:** Inspection of `src/components/AgentPanel.tsx` showed two things:
   - *Good news:* The chat stream (`src/agent-stream.ts`) does **not** depend on the Vercel AI SDK — all agents already feed into Cauldron's own 6-event stream (`session`, `text` delta, `tool`, `status`, `done`, `error`), so removing the Vercel SDK will **not** break the chat or the signed-off CLI integrations.
   - *What still needs finishing:* While the buttons/select/textarea use `src/components/ui/`, the chat transcript itself still uses hand-rolled `.chat-bubble-*` divs (with a raw `👤` emoji avatar and plain unformatted text lines). We will upgrade the transcript to proper **shadcn streaming chat primitives** (`src/components/ui/chat.tsx`) while keeping the Run summary cards, file pills, "Show changes", and 1-click "Undo this run" intact.
5. **Liberate the Component Library & Rebuild the Starter Sites:** Our audit of `src/main/templates.ts` found that all four themed starters share **one single wireframe stylesheet**, use **zero photography**, have **zero motion**, and use **none** of the 33 pieces from the component library (which are trapped inside 6,250+ lines of escaped TypeScript strings). We will extract every piece into real `.astro` files and **rebuild the starter templates from scratch**.

---

## 2. Before vs. After at a Glance

| Layer | Today (`v0.153.0` — Electron) | Rusty Cauldron (Rust + Tauri v2) |
| :--- | :--- | :--- |
| **App Engine** | Node.js inside Electron (`src/main/*.ts`, ~32k LOC) | **100% Native Rust** workspace crates (`cauldron-*`) |
| **Browser & Preview** | Bundled Chromium (`~250 MB` app download) | **OS Native Webview** (`~15 MB` app download) |
| **OS Support** | macOS only today | **macOS, Windows & Linux** from one Rust codebase |
| **HTML & CSS Editing** | Hand-rolled regex/character scanners (`edit.ts`) | **Real Rust Parsers** (`lightningcss` + span-accurate HTML/Astro) |
| **Built-in Key Chat** | Vercel `ai` + `@ai-sdk/anthropic` + `@ai-sdk/openai` | **~200 lines of plain Rust HTTPS** (`reqwest`) straight to OpenRouter |
| **CLI Agents** | Claude Code, Codex, Hermes (`agent.ts`) | **Antigravity (`agy`)**, **Codex**, **Hermes**, **Claude Code** (all fixture tests ported 1:1) |
| **Chat Interface** | Hand-rolled `.chat-bubble-*` divs + `👤` emoji + bespoke CSS | **Shadcn Streaming Chat** (`src/components/ui/chat.tsx`) + Run/Undo cards |
| **Library & Starters** | Trapped in 7,500+ lines of escaped `.ts` strings; flat wireframe starters | **Real `.astro` files** in `catalogue/`; rebuilt art-directed, motion-rich starters |
| **Safety & Code Quality** | 4,302-line `index.ts` & 12,252-line `test-core.mjs`; loose `as unknown as` casts | Small `<400 LOC` Rust modules, `#![forbid(unsafe_code)]`, zero `.unwrap()` |

---

## 3. System Architecture (How Tauri v2 Fits Together)

```mermaid
flowchart LR
  subgraph UI["App Interface (Cleaned React + Shared UI Kit)"]
    Panels["Shadcn Streaming Chat · TopBar · Inspector · Library · Quality"]
  end

  subgraph RUST["Rust Native Engine (Cargo Workspace — Zero Node.js)"]
    IPC["Typed Commands & Events (tauri-specta)"]
    Core["cauldron-core\nProjects · Atomic Files · Undo History · Runs"]
    Edit["cauldron-edit\nlightningcss + Span HTML/Astro Editor"]
    MCP["cauldron-mcp\n127.0.0.1 Loopback MCP Server (axum)"]
    Agent["cauldron-agent\nagy · codex · hermes · claude + OpenRouter"]
    Qual["cauldron-quality\nContrast Maths · Taste Rules · Build Runner"]
    Cat["catalogue/\nEmbedded Real .astro Pieces & Rebuilt Starters"]
  end

  subgraph PREVIEW["Isolated OS Webviews (Zero App Permissions)"]
    AstroDev["User's Site Child Process\n(astro dev / astro build)"]
    Stage["Live Preview & Multi-Width Compare\n(Native Child Webviews)"]
  end

  Panels <-->|"Auto-typed IPC"| IPC
  IPC --> Core & Edit & Agent & Qual & Cat
  Agent <-->|"Official CLI / HTTPS"| MCP
  MCP -->|"Hash-checked Actions"| Edit
  Edit -->|"Writes plain .astro / .css"| AstroDev
  AstroDev -->|"http://127.0.0.1:port"| Stage
  Stage -.->|"Click & inline-text intent only"| IPC
```

---

## 4. Ban-Proof Agent Strategy, Chat Preservation & De-Clauding Rules

### Why accounts get banned in third-party tools (and our hard rule against it)
Providers ban users when third-party apps dig private OAuth/session tokens out of `~/.claude` or `~/.gemini` or spoof official CLI HTTP headers to call subscription APIs directly.

**Hard Rule in Rusty Cauldron:** Cauldron **never** reads, copies, proxies, or touches any CLI agent's credentials. Every agent runs through one of two strictly official lanes, emitting the **exact same 6 normalized stream events** (`session`, `text`, `tool`, `status`, `done`, `error`) already proven in `scripts/test-agent.mjs`:

```mermaid
flowchart TD
  Prompt["User Prompt + Site Design Direction + Selected Element"] --> Router{"Which Agent Mode?"}

  Router -->|"User's Installed CLI"| CLI["Lane 1: Official CLI Subprocess"]
  Router -->|"User's API Key"| BYOK["Lane 2: Native Rust OpenRouter Client"]

  CLI --> AGY["Antigravity (agy)\nOfficial 'agy acp' JSON-RPC stdio\nor 'agy' headless stream-json"]
  CLI --> CDX["Codex (codex exec)\nPreserves all signed-off resume & error rules"]
  CLI --> HRM["Hermes (hermes chat)\nPreserves profile .env & 90s pickup rules"]
  CLI --> CLD["Claude Code (claude -p)\nPreserves is_error & --mcp-config rules\n(External binary only — 0 Claude SDKs)"]

  BYOK --> OR["OpenRouter HTTPS (/v1/chat/completions)\nKey encrypted in OS Keychain"]
  BYOK -.->|"Later: same HTTP format"| LOCAL["Local Models (Ollama / vLLM / Unsloth)\nSwappable localhost base_url"]

  AGY & CDX & HRM & CLD & OR -->|"Same 6 AgentEvents"| Stream["Shadcn Streaming Chat UI + Loopback MCP Undo Guard"]
```

### Preserving All Signed-Off CLI Edge Cases (`scripts/test-agent.mjs` → `cargo test`)
A lot of hard-won testing went into making Codex, Hermes, and Claude work reliably in Cauldron's chat. Every single fixture in `scripts/test-agent.mjs` gets ported 1:1 into Rust tests before we switch over:
- **Codex:** `thread.started` session capture, `codex exec resume` flag handling (no `-C` on resume), and catching `turn.failed` even when exit code is `0`.
- **Hermes:** Safe `CAULDRON_MCP_URL` / `CAULDRON_MCP_CODE` profile `.env` atomic update + cleanup on quit, plus gateway pickup timing.
- **Claude CLI:** Catching `is_error: true` auth failures when exit code is `0`, `--resume <sessionId>` allowlist validation (`SAFE_SESSION_ID_RE`), and process-group `SIGTERM` → `SIGKILL` cancellation.
- **Antigravity (`agy`):** Official `agy acp` / headless `stream-json` protocol fixture tests added to the same suite.

---

## 5. Component Library & Starter Templates: Audit Findings & Rebuild Plan

| Asset | Verdict | What Happens in Rusty Cauldron |
| :--- | :--- | :--- |
| **10 Design Directions & Token Maths** | **REUSE 100%** | Keep all 10 directions (including *Componine*, *Niki Studio*, *Henry From Online*), contrast-safe `--cauldron-c-primary-text` tokens, and FLUX `.webp` photography in `catalogue/directions/`. |
| **28 Upgraded Library Catalogue Pieces** | **EXTRACT & REFINE** | Extract out of `library-pieces.ts` strings into real, standalone `.astro` files under `catalogue/pieces/<category>/<id>.astro`. |
| **5 Legacy `_starter_` Pieces (`library.ts`)** | **UPGRADE / REPLACE** | Upgrade or replace the 5 flat early starters (*Editorial intro*, *Newsletter footer*, *Heading reveal*, *Woven cloth*, *Soft-light button*) to match the upgraded showpiece bar. |
| **Thin Library Categories** | **EXPAND** | Add high-impact interactive business blocks: filterable work/menu tabs, before/after comparison slider, scroll-choreographed feature showcase, and responsive drawer/header navs. |
| **4 Themed Starter Sites (`templates.ts`)** | **REBUILD FROM SCRATCH** | Retire `renderStarterBase()`. Rebuild *Sunday Table*, *PeNtA Studio*, *Good Trade*, and *The Desk* as real, multi-page Astro projects in `catalogue/starters/<id>/` with real photography, bespoke rhythm, choreographed motion, and composed `.astro` components. |

---

## 6. Operational Guardrails: GitHub Actions Budget, Antigravity Quota & Remote/Mac Split

### A. Strict GitHub Actions macOS Budget Protection (Never Another 3.5-Hour Burn)
GitHub bills `macos-latest` minutes at **10x** the Linux rate, and without strict step timeouts a single hung UI process can burn an entire month's Pro allowance. Our hard rules:
1. **Zero Automatic macOS Runs:** Pushing to `rusty-cauldron` or any sub-branch **never** triggers a macOS runner. Everyday automated checks run inside this Antigravity Linux environment (free of GitHub Actions minutes) or on `ubuntu-latest` only.
2. **Maximum 2 Manual macOS Runs Total (1 at Milestone 3, 1 at Milestone 6) — Human-Approved Only:** The agent will **never** trigger `workflow_dispatch` on a macOS runner without asking you in chat first and getting your explicit "go ahead".
3. **Hard 12-Minute Kill Switch (`timeout-minutes: 12`):** Before any macOS job ever runs, we enforce `timeout-minutes: 12` on the job and `timeout-minutes: 3` on the smoke launch step, plus zero artifact uploads — making a multi-hour runaway physically impossible. And when I kick one off with your approval, I watch it to completion and report the exact runtime immediately.

### B. Antigravity Google AI Pro Pacing (5-Hour Windows & Model Pairing)
- **Model Naming Note:** Google's fast, low-cost companion model in Antigravity is **Gemini 4 Hydrogen** ("Hydrogen" — mapped to `flash` tier for subagents), paired with **Gemini 4 Neon** ("Neon") as the primary engineering worker (saving **Carbon** from further planning burn).
- **Strict Subagent Cap (Max 2–3 Subagents, Never `/swarm`):** We will **not** spawn 20–30 parallel swarm agents. Each milestone runs sequentially on **Neon**, delegating at most **2–3 bounded subagents** (using lighter tasks for file extraction/research) so you stay comfortably inside your 5-hour Google AI Pro quota windows.

### C. Git Sub-Branch Workflow (Handled 100% by Antigravity)
You don't need to manage any git branching commands yourself — I will set up and maintain the entire tree cleanly:
```text
main                                    (Untouched production Electron app)
 └── rusty-cauldron                     (Our integration branch — holds this blueprint)
      ├── rusty-cauldron-m1-foundation  (Merged into rusty-cauldron when M1 tests pass)
      ├── rusty-cauldron-m2-core-engine (Merged into rusty-cauldron when M2 tests pass)
      ├── rusty-cauldron-m3-tauri-shell (Merged into rusty-cauldron when M3 Linux smoke passes)
      ├── rusty-cauldron-m4-agents      (Merged into rusty-cauldron when M4 CLI fixtures pass)
      ├── rusty-cauldron-m5-starters    (Merged into rusty-cauldron when M5 render audits pass)
      └── rusty-cauldron-m6-chat-polish (Merged into rusty-cauldron before final Mac test)
```

### D. Remote Build vs. When We Actually Need Your Mac
Because you are currently away from your Mac, the roadmap is ordered so **you do not need your Mac at all during Milestones 1, 2, 4, and 5**:
- **100% Verifiable Remotely Here in Antigravity (Linux):** All Rust crates (`cargo test` / `clippy`), AST parsers, all CLI protocol fixtures (Codex, Hermes, Claude, `agy`), OpenRouter streaming against mock/live endpoints, all 4 rebuilt Astro starter templates + 10-direction headless Chrome contrast/pixel audits, and Linux Tauri (`WebKitGTK`) app launch + UI tests.
- **When We Flag You for Mac Validation:**
  - *Optional Remote Check (End of M3 & End of M6):* Ask your permission for **1 capped 12-minute GitHub Actions macOS build** to confirm Apple Silicon `.app` compilation & hidden smoke launch.
  - *Final Real-Hardware Sign-Off (Once You're Back at Your Mac):* Pull `rusty-cauldron` on your Mac to test live macOS Keychain prompts, `WKWebView` feel, and real signed-in `agy` / `codex` / `hermes` / `claude` sessions before anything merges to `main`.

---

## 7. Phased Roadmap (~6 Focused Sessions / Milestones, No Rush)

1. **Milestone 1 (`rusty-cauldron-m1-foundation` — 100% Remote):** Scaffold Cargo workspace with strict safety lints; extract all 10 directions and 33 library components out of TS strings into real `catalogue/` `.astro` and `.json` files with parity tests.
2. **Milestone 2 (`rusty-cauldron-m2-core-engine` — 100% Remote):** Build `cauldron-core` & `cauldron-edit` (`lightningcss` + span HTML/Astro editing, atomic hash-checked writes, undo history, runs) backed by native `cargo test`.
3. **Milestone 3 (`rusty-cauldron-m3-tauri-shell` — Remote Linux Smoke + Max 1 Approved 12-Min Mac CI Run):** Boot Cauldron UI inside Tauri v2 (`~15 MB`), wire `astro dev` lifecycle + isolated child webviews + quality checks; verify on Linux WebKitGTK first.
4. **Milestone 4 (`rusty-cauldron-m4-agents` — 100% Remote):** Loopback `axum` MCP server, 1:1 port of all signed-off Codex/Hermes/Claude protocol fixtures + first-class `agy acp` / `stream-json` driver, native Rust OpenRouter client + OS Keychain, and complete removal of the Vercel AI SDK.
5. **Milestone 5 (`rusty-cauldron-m5-starters` — 100% Remote):** Rebuild *Sunday Table*, *PeNtA Studio*, *Good Trade*, and *The Desk* from scratch as living, motion-rich multi-page Astro starter projects; upgrade flat legacy pieces; prove across all 10 directions in headless Chrome.
6. **Milestone 6 (`rusty-cauldron-m6-chat-polish` — Remote + Max 1 Approved 12-Min Mac CI Run → Local Mac Sign-Off Later):** Upgrade `AgentPanel.tsx` transcript to clean **shadcn streaming chat** primitives (`src/components/ui/chat.tsx`) while preserving Run/Undo cards, split `App.tsx` / `index.css`, delete Electron completely, and prepare final Mac hardware sign-off for when you're back at your desk.

---

## 8. Approved Decisions & Hard Design Rules (Locked Before Milestone 1)

1. **Agent Picker Order & Default:** `Antigravity (agy)` (default) → `Codex` → `Hermes` → `OpenRouter Key` → `Claude Code` (bottom).
2. **Starter Themes & Directions:** Any starter site must allow the user to select **any** of the 10 design directions from the library (not locked to a single hardcoded pairing). Rebuild priority: **PeNtA Studio** and **Sunday Table (Café)** first, followed by **Good Trade**, **The Desk**, and **Blank Canvas**.
3. **Hard Visual Bans (Non-Negotiable):**
   - **NO side stripes on cards** (zero coloured 2px+ left/right accent bars — permanently banned).
   - **NO busy chips, redundant tags, or unnecessary buttons** that clutter layouts or add visual bloat. Every control and badge must earn its place.
4. **Git & Quota Workflow:** Merge each passing milestone sub-branch (`rusty-cauldron-m1-foundation` … `m6-chat-polish`) straight into `rusty-cauldron`; keep `main` untouched until final local Mac sign-off. Run with **Gemini 4 Neon** + max **2–3 subagents** (Hydrogen/flash tier) and **0 automatic macOS CI runs**.
