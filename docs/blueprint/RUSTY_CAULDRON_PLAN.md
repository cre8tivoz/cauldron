# Rusty Cauldron — Ground-Up Rust Migration, De-Clauding & Living Starters Plan

> **Branch:** `rusty-cauldron`  
> **Baseline:** Cauldron `v0.153.0` (Electron + Node.js + React/TypeScript, ~68,750 LOC)  
> **Target:** Native **Rust + Tauri v2** Desktop Engine, **Ban-Proof Official Agent Integrations**, **Zero Vendor AI SDKs**, and **Rebuilt Living Astro Starter Sites**  
> **Companion Visual PDF:** [`docs/blueprint/Rusty-Cauldron-Blueprint.pdf`](./Rusty-Cauldron-Blueprint.pdf)

---

## 1. Plain-English Summary: What We Are Doing and Why

Cauldron's core idea is right: a desktop app where anyone can open or create a real Astro website, ask an agent to build or refine it, click elements to edit them visually, check design quality, and publish — while the website itself stays ordinary `.astro` files in the user's folder.

What needs fixing is **everything underneath the hood** and **the starter templates a person lands on first**:

1. **Ditch Electron & Node.js for Rust (Tauri v2):** Today, Cauldron ships an entire ~250 MB copy of Google Chrome and Node.js inside every download. Moving to **Tauri v2** makes the entire backend **100% compiled native Rust** while using the browser engine already built into the user's operating system (`WKWebView` on Mac, `WebView2` on Windows, `WebKitGTK` on Linux) to display the UI and the live Astro preview. App downloads drop to **~15 MB**, idle memory drops ~65%, and **Windows and Linux builds work from the exact same Rust codebase**.
2. **"De-Claude" the Repository:** Strip out the unrequested Vercel AI SDK (`ai`, `@ai-sdk/anthropic`, `@ai-sdk/openai`), break apart 4,000+ line LLM-generated god-files into small, auditable 200–400 line Rust modules, replace fragile regex HTML/CSS scanners with real Rust parsers, and enforce strict Rust compiler rules so silent failures and hidden supply-chain timebombs cannot exist.
3. **100% Ban-Proof Agent Support:** Never touch, scrape, or spoof a user's hidden OAuth login tokens. Support **Antigravity (`agy`)**, **Codex**, **Hermes**, and **Claude Code** strictly through their official CLI / Editor protocols over a local loopback MCP tool server — plus a clean, zero-SDK **OpenRouter** API key integration stored in the OS Keychain (with swappable local URLs ready for **Ollama / vLLM / Unsloth** later).
4. **Liberate the Component Library & Rebuild the Starter Sites:** Our audit of `src/main/templates.ts` found why the starter sites feel flat: all four themed starters currently share **one single wireframe stylesheet**, use **zero photography**, have **zero motion**, and use **none** of the 33 pieces from the component library. Meanwhile, all 33 library pieces are trapped inside 6,250+ lines of escaped TypeScript strings. We will extract every piece into real `.astro` files on disk and **rebuild the starter templates from scratch** into lively, art-directed sites with expressive motion and real interactivity.

---

## 2. Before vs. After at a Glance

| Layer | Today (`v0.153.0` — Electron) | Rusty Cauldron (Rust + Tauri v2) |
| :--- | :--- | :--- |
| **App Engine** | Node.js inside Electron (`src/main/*.ts`, ~32k LOC) | **100% Native Rust** workspace crates (`cauldron-*`) |
| **Browser & Preview** | Bundled Chromium (`~250 MB` app download) | **OS Native Webview** (`~15 MB` app download) |
| **OS Support** | macOS only today | **macOS, Windows & Linux** from one Rust codebase |
| **HTML & CSS Editing** | Hand-rolled regex/character scanners (`edit.ts`) | **Real Rust Parsers** (`lightningcss` + span-accurate HTML/Astro) |
| **Built-in Key Chat** | Vercel `ai` + `@ai-sdk/anthropic` + `@ai-sdk/openai` | **~200 lines of plain Rust HTTPS** (`reqwest`) straight to OpenRouter |
| **CLI Agents** | Claude Code, Codex, Hermes (`agent.ts`) | **Antigravity (`agy`)**, **Codex**, **Hermes**, **Claude Code** (100% official flags) |
| **Library & Starters** | Trapped in 7,500+ lines of escaped `.ts` strings; flat wireframe starters | **Real `.astro` files** in `catalogue/`; rebuilt art-directed, motion-rich starters |
| **Safety & Code Quality** | 4,302-line `index.ts` & 12,252-line `test-core.mjs`; loose `as unknown as` casts | Small `<400 LOC` Rust modules, `#![forbid(unsafe_code)]`, zero `.unwrap()` |

---

## 3. System Architecture (How Tauri v2 Fits Together)

```mermaid
flowchart LR
  subgraph UI["App Interface (Cleaned React + Shared UI Kit)"]
    Panels["Agent Panel · TopBar · Inspector · Library · Quality"]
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

### Why keep the React UI inside Tauri instead of a low-level Rust graphics library?
- Cauldron's visual look (Geist + Plus Jakarta Sans, system light/dark themes, accessible Radix menus/dialogs/tooltips) is already settled and sharp.
- A website builder **must** embed a real browser engine in the middle of the window to show the live Astro site anyway. Tauri v2 lets one native window host both the UI and the isolated website preview webviews cleanly across **Mac, Windows, and Linux**, saving 3–4 weeks of reinventing buttons and dropdowns while delivering full Rust speed and binary size.

---

## 4. Ban-Proof Agent Strategy & De-Clauding Rules

### Why accounts get banned in third-party tools (and our hard rule against it)
Providers ban users when third-party apps dig private OAuth/session tokens out of `~/.claude` or `~/.gemini` or spoof official CLI HTTP headers to call subscription APIs directly.

**Hard Rule in Rusty Cauldron:** Cauldron **never** reads, copies, proxies, or touches any CLI agent's credentials. Every agent runs through one of two strictly official lanes:

```mermaid
flowchart TD
  Prompt["User Prompt + Site Design Direction + Selected Element"] --> Router{"Which Agent Mode?"}

  Router -->|"User's Installed CLI"| CLI["Lane 1: Official CLI Subprocess"]
  Router -->|"User's API Key"| BYOK["Lane 2: Native Rust OpenRouter Client"]

  CLI --> AGY["Antigravity (agy)\nOfficial 'agy acp' JSON-RPC stdio\nor 'agy' headless stream-json"]
  CLI --> CDX["Codex (codex exec)\nOfficial --json + per-run MCP flag"]
  CLI --> HRM["Hermes (hermes chat)\nOfficial profile + loopback MCP env"]
  CLI --> CLD["Claude Code (claude -p)\nExternal binary only via --mcp-config\n(Zero Anthropic code in Cauldron)"]

  BYOK --> OR["OpenRouter HTTPS (/v1/chat/completions)\nKey encrypted in macOS Keychain / Win Creds"]
  BYOK -.->|"Later: same HTTP format"| LOCAL["Local Models (Ollama / vLLM / Unsloth)\nSwappable localhost base_url"]

  AGY & CDX & HRM & CLD & OR -->|"Checked Tool Calls Only"| Guard["Loopback MCP / Action Guard\nHash-checked .astro & .css edits + Full Undo"]
```

### The "De-Claude" Checklist
1. **Delete Vercel & Vendor AI SDKs:** Remove `ai`, `@ai-sdk/anthropic`, and `@ai-sdk/openai` entirely.
2. **Eliminate Monolith God-Files:** Break up [`src/main/index.ts`](../../src/main/index.ts) (4,302 lines), [`src/main/library-pieces.ts`](../../src/main/library-pieces.ts) (4,678 lines), [`src/App.tsx`](../../src/App.tsx) (1,892 lines), [`src/index.css`](../../src/index.css) (3,904 lines), and [`scripts/test-core.mjs`](../../src/test-core.mjs) (12,252 lines). No Rust module exceeds ~400 lines without a clear reason.
3. **Compiler-Enforced Honesty:** `#![forbid(unsafe_code)]`, Clippy `pedantic` lints enabled, `.unwrap()` / `.expect()` banned in runtime paths, every error surfaced visibly to both UI and console (zero silent fallbacks).
4. **Zero Hidden Network Calls:** Cauldron makes zero outbound requests on its own. Network traffic only happens when the user explicitly tests/uses their OpenRouter key or triggers a publish/deploy command.

---

## 5. Component Library & Starter Templates: Audit Findings & Rebuild Plan

### What we found when auditing the current code
- **Starter Templates (`src/main/templates.ts`, 1,253 lines) are currently one flat wireframe in disguise:**
  All four themed starters — *Sunday Table* (Hospitality), *PeNtA Studio* (Architecture), *Good Trade* (Trades), and *The Desk* (Editorial) — call the exact same `renderStarterBase()` helper. They have **zero images**, **zero client scripts or motion**, **zero custom SVG details**, and **do not use a single component from Cauldron's 33-piece library**. Only the token colours, fonts, and border radius change.
- **The Component Library (`library-pieces.ts` + `library.ts`, 6,259 lines) is trapped inside TypeScript strings:**
  Your recent Mac Antigravity upgrades (`#180` and `#190`) gave pieces like *Coverflow*, *Command Palette*, *Spotlight Card*, *Holo Card*, *Aurora Field*, and *Marquee Strip* real life and pointer motion. However, because every component is written inside giant escaped backtick strings inside `.ts` files, you get no `.astro` editor tooling, starter templates cannot import or compose them, the 5 old ThreeUI `_starter_` pieces in `library.ts` remain static and dated, and key categories (*Cards*, *Galleries*, *Navigation*) only have 3 pieces each.

### What we Reuse vs. What we Rebuild

| Asset | Verdict | What Happens in Rusty Cauldron |
| :--- | :--- | :--- |
| **10 Design Directions & Token Maths** | **REUSE** | Keep all 10 directions (including *Componine*, *Niki Studio*, *Henry From Online*), contrast-safe `--cauldron-c-primary-text` tokens, and FLUX `.webp` photography; move data into clean `catalogue/directions/*.json`. |
| **28 Upgraded Library Catalogue Pieces** | **EXTRACT & REFINE** | Extract out of `library-pieces.ts` strings into real, standalone `.astro` files under `catalogue/pieces/<category>/<id>.astro`. Easy to open, preview, and polish directly in Antigravity. |
| **5 Legacy `_starter_` Pieces (`library.ts`)** | **UPGRADE / REPLACE** | Upgrade or replace the 5 flat early starters (*Editorial intro*, *Newsletter footer*, *Heading reveal*, *Woven cloth*, *Soft-light button*) so there is no second-tier quality gap in the browser. |
| **Thin Library Categories** | **EXPAND** | Add high-impact interactive business blocks: filterable work/menu tabs, before/after comparison slider, scroll-choreographed feature showcase, and responsive drawer/header navs. |
| **4 Themed Starter Sites (`templates.ts`)** | **REBUILD FROM SCRATCH** | Retire `renderStarterBase()`. Rebuild each starter as a **real, multi-page Astro project** in `catalogue/starters/<id>/` with real photography, bespoke layout rhythm, choreographed entrance/hover/scroll motion, and actual `.astro` components under `src/components/`. |
| **10-Direction Render & Contrast Audit** | **REUSE & SPEED UP** | Keep the strict 4.5:1 / 3:1 pixel contrast, 375px zero-overflow, keyboard focus, `prefers-reduced-motion`, and JS-off checks — pointed directly at the real `.astro` files in `catalogue/`. |

### Vision for the 4 Rebuilt Starter Templates
1. **Sunday Table (*Long Lunch* direction — Café, Bakery & Dining):** Warm editorial photography, interactive Morning / Long Lunch / Cellar menu switcher, tactile reservation & hours card, subtle steam/grain warmth, and gentle staggered arrival motion.
2. **PeNtA Studio (*The Edit* direction — Architecture & Design):** Stark architectural grid, hover-preview project index with live image reveal, full-bleed diptych photography, crisp typographic scale transitions, and keyboard-friendly gallery navigation.
3. **Good Trade (*Solid Ground* direction — Trades, Builders & Joinery):** Tactile job-sheet aesthetic, before/after craftsmanship slider, interactive scope-of-work quote builder, verified licence/guarantee badges with crisp inline SVGs, and sturdy mechanical micro-interactions.
4. **The Desk (*Henry From Online* direction — Writers & Creators):** Magazine-grade typography, subtle reading-time & scroll-progress indicator, interactive topic filter on the essay archive, pull-quote callouts, and a tactile newsletter dispatch card.

---

## 6. Phased Execution Roadmap (~8–11 Days in Antigravity)

Every milestone leaves the branch compiling and testable so you can see real progress every couple of days instead of waiting for a big-bang reveal.

### Milestone 1 — Rust Workspace & Liberated `catalogue/` (~Day 1)
- Create the Cargo workspace (`crates/cauldron-core`, `cauldron-edit`, `cauldron-mcp`, `cauldron-agent`, `cauldron-quality`, `src-tauri`) with strict Clippy & safety rules.
- Extract all 10 design directions and all 33 component library pieces out of TypeScript strings into real files under `catalogue/directions/` and `catalogue/pieces/`, verified by automated tests so zero pieces regress.

### Milestone 2 — Core Rust Engine, Real Parsers & Undo Safety (~Days 2–3)
- Port project detection, atomic file operations, content-addressed undo `History`, and `Runs` tracking into `cauldron-core`.
- Replace hand-rolled regex tag/CSS editing with `cauldron-edit` (`lightningcss` for CSS rules/media queries + span-accurate Astro HTML/frontmatter editing) and port the core test suite to fast native `cargo test`.

### Milestone 3 — Tauri v2 Shell, Isolated Live Preview & Quality Engine (~Days 4–5)
- Boot the Cauldron interface inside Tauri v2 (`~15 MB` native app shell) with auto-generated TypeScript bindings (`tauri-specta`) replacing `preload.ts`.
- Wire `astro dev` lifecycle management + orphan process cleanup in Rust, attach isolated native child webviews (`wry`) for the main preview and 375px / 768px / 1280px compare columns, and wire the Rust contrast/taste/axe quality runner.

### Milestone 4 — Ban-Proof Agent Drivers & Native OpenRouter (~Days 5–6)
- Build the loopback `127.0.0.1` MCP HTTP server in Rust (`axum`) with per-session 24-byte timing-safe access codes.
- Implement official subprocess drivers for **Antigravity (`agy acp` / headless `stream-json`)**, **Codex**, **Hermes**, and **Claude Code** (external binary only).
- Implement the ~200-line native Rust **OpenRouter** streaming tool-call loop backed by OS Keychain encryption (with configurable `base_url` ready for Ollama / vLLM / Unsloth), and delete the Vercel AI SDK.

### Milestone 5 — Rebuilding the Starter Sites & Upgrading Library Pieces (~Days 7–9)
- Rebuild *Sunday Table*, *PeNtA Studio*, *Good Trade*, and *The Desk* as real, lively, multi-page Astro starter projects under `catalogue/starters/` using real photography, expressive CSS/JS motion (with `prefers-reduced-motion` and no-JS fallbacks), and composed `.astro` components.
- Upgrade the 5 legacy flat starter pieces and add missing interactive pieces to thin categories, proving every starter and piece across all 10 directions and 375px mobile width.

### Milestone 6 — Frontend De-Slopping & Cross-Platform Build Pipeline (~Days 9–11)
- Break apart `src/App.tsx` (1,892 lines) and prune dead Electron-era CSS from `src/index.css` (3,904 lines) while preserving Cauldron's settled visual design (`src/components/ui/`).
- Remove Electron Forge, Electron dependencies, and old Node main-process code; configure GitHub Actions CI for `cargo test`, `clippy`, Linux smoke, Apple Silicon `.app` zip packaging, and Windows/Linux Tauri build targets.

---

## 7. Practical Notes Before We Start Building

1. **Your `main` branch stays 100% safe:** All work happens on `rusty-cauldron` (or milestone sub-branches merged into `rusty-cauldron`) until the new Tauri v2 app passes every check on Mac.
2. **Developing in Antigravity + Mac Verification:** Rust crates, parsers, MCP server, agent drivers, Astro starter builds, and Linux WebKitGTK builds all compile and run tests directly inside Antigravity's cloud VM. Because Apple's `WKWebView` and macOS Keychain only exist on macOS, we pair Milestone 3 & 6 with GitHub Actions `macos-latest` test builds (and quick local Mac test runs) so there are zero surprises on your Mac.
3. **Astro sites still stay ordinary Astro:** Users' websites still run standard `astro dev` and `astro build` in their own folder with zero lock-in to Cauldron.
