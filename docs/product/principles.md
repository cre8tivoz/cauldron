# What Cauldron believes

Cauldron is a Mac app for making real Astro websites. This document says what counts as good here, and why the app is built the way it is. It is for someone deciding whether the project is worth their time and for someone deciding what to work on.

If a change cuts against something below, open an issue and argue it. Don't quietly work around it.

## The site is ordinary Astro

A site made in Cauldron is a folder of Astro files. It builds with `astro build` and exports a plain `dist/` folder. Cauldron is a tool for getting there, not a runtime the site needs afterwards.

The strongest version of this rule is in the component library. Pieces live as standalone `.astro` files under `catalogue/pieces/` (embedded at compile time by `crates/cauldron-catalogue/src/pieces.rs`) with their own markup, scoped CSS, and optional self-contained vanilla `<script>` for interactivity and tactile motion — keeping core content in the HTML without shipping unnecessary framework runtimes into every site.

Design choices live in the site too. `write_direction()` in `crates/cauldron-catalogue/src/directions.rs` writes `cauldron/tokens.css`, `cauldron/DESIGN.md` and `cauldron/design.json` inside the site folder. Library pieces are copied into the site, not linked from a shared package. A person can close Cauldron, open the folder in any editor, and carry on.

So: no feature that makes a generated site depend on Cauldron at runtime. If an idea needs a wrapper around Astro, it is the wrong idea.

## Taste has guardrails, not handcuffs

Cauldron's taste layer checks real usability fundamentals rather than forcing every site or component to look the same.

The thresholds are in `crates/cauldron-catalogue/src/contrast.rs`: body text needs 4.5:1, large text needs 3:1, button labels need 4.5:1, and a focus indicator needs 3:1 against what sits behind it. Large text starts at 24px, or 18.66px when bold. `judge_focus()` in `crates/cauldron-quality/src/tastes.rs` reads a ring's actual colour against its surroundings; a ring that exists but can't be seen fails.

Colour decisions are computed the same way. `on_primary()` in `crates/cauldron-catalogue/src/directions.rs` picks black or white by measured contrast, not by a lightness guess. `solid_primary()` moves a mid-tone primary away from the text colour until small labels clear 4.6:1. `design_document()` writes the measured pairs into `DESIGN.md` — ink on surface, with the ratio and what the pair may be used for — so the agent reads a limit, not a mood. The threshold is decided before rounding, so 4.46 does not print as 4.5 and get allowed for small text.

There are ten curated directions — Long Lunch, Clear Ground, Solid Ground, Silver Screen, The Edit, After Hours, Open House, Componine, Niki Studio and Henry From Online — each learned from a real site. Their type, spacing, and radius scales are defined in `catalogue/directions/*.json`; a chosen direction is a system, not just a palette.

Quality findings say honestly what was checked and what was not. `run_static_quality_audit()` in `crates/cauldron-quality/src/lib.rs` runs `build_site()` (`crates/cauldron-quality/src/build.rs`), checks built HTML/SEO fields (`<html lang>`, `<main>`, `<title>`, meta description length, `og:image:alt`), and checks inline `<style>` rules against the active direction and `TASTE_RULES` (`crates/cauldron-quality/src/taste_change.rs`). Live browser checks (375px, 768px, and 1280px horizontal overflow, rendered contrast, keyboard focus) are **not** run in this static audit and are always surfaced as `browser-checks-unverified` (`status: "unknown"`, `kind: "failure"`).

A finding marked "opinion" is a judgement and says so; it is never counted as a pass or a fail. `run_static_quality_audit()` always adds `opinion-ai-look` on purpose: the overall "AI look" is a person's call. No automatic measurement can decide whether a page feels generic. The report tells you to look at the built page yourself. That line matters more than it sounds: a green report is not a claim that the site is good.

## A site must look like someone made choices

The default is not "clean modern SaaS". The 15 `TASTE_RULES` in `crates/cauldron-quality/src/tastes.rs` carry the tells of a template into both agent prompts and Rust checks:

- Pure black, when the direction hasn't named it.
- Cards inside cards, and a solid bar of 2px or more down one side of a box (`has_side_stripe()`).
- Blue-purple gradients and the stock accents (`#2563eb`, `#3b82f6`, `#7c3aed`, `#6366f1`, `#4f46e5`) when they aren't in the direction.
- Fonts, colours, spacing and radii that aren't on the direction's scales.
- More than five percent of colour and spacing declarations written as hard-coded values rather than `var(--cauldron-*)` tokens.
- Emoji standing in for interface icons (`uses_emoji_as_icon()`). Typographic arrows such as `→` and `↗` count as punctuation, not emoji.
- Truncated button and nav labels.
- Controls that can't be reached with Tab, that don't change on hover, or whose disabled state looks the same as resting.
- Motion that keeps running under `prefers-reduced-motion: reduce`.

When a direction deliberately breaks a rule, the rule stays visible and the person decides.

There are standards too, carried into the agent prompt and `DESIGN.md`: no unintended overlaps at any width; a real disclosure menu when the nav collapses on mobile, with a visible toggle, a 44px touch target and Escape to close; interaction states that stay distinct. These are defaults, not a layout to stamp onto every site.

## The person stays in charge

Every agent job is an `Agent run`: one job and every change it made, reviewed and undone as a whole. `crates/cauldron-core/src/runs.rs` keeps a snapshot per changed file and records who wrote it. Undo refuses to touch a file when ownership can't be established and leaves files changed by hand alone. The app does not quietly overwrite work it doesn't own.

Files are the person's files. A library piece is copied into the site, so editing it in any editor is normal. Adding a piece the catalogue doesn't have is refused with a message naming the piece, not swapped for something similar (`src/components/LibraryPanel.tsx`).

A run records what it changed, including files it touched outside Cauldron's checked actions, and shows the changed parts with a Before/After toggle. The person can see what a job did before deciding whether to keep it. Undo is per run, not a mysterious global stack.

Nothing hidden means nothing hidden. There is no telemetry, analytics or tracking. The app goes online only when asked: to load fonts for previews, install site packages, send a request to the chosen AI provider, or deploy to a host the person picked. Keys go into the Mac keychain (`keyring`) and only to the chosen provider. A site shown in the preview gets no editing powers (`AGENTS.md`).

## No silent failures

A failure that reaches nobody is a bug. That rule in `AGENTS.md` shows up all over the code, and a contributor should keep it that way.

- Unrun live-browser checks are reported as `browser-checks-unverified` (`unknown`/`failure`), never silently omitted or marked as passes.
- If the site doesn't build, the Quality panel says there is nothing to measure and shows the build log. It does not show a report full of passes.
- If the component library can't be read, the Library panel shows the error and logs it to the console.
- Publishing code names the usual causes instead of a bare failure: a timed-out deploy, a missing Wrangler/Vercel/`gh` login or token, a static build that failed before deployment.
- An agent run has a status of `running`, `finished` or `failed`, and records paths it could not read under `problems` (`crates/cauldron-core/src/runs.rs`). A failed job is shown as a failed job, not folded into a clean result.

Keep results honest in new code too. Say what was run, on what, and what wasn't. An empty list, a hidden error or a "verified" badge with nothing behind it is worse than a visible problem.

## What done means

Done means it works through the delivered app. Tests passing, a tidy document or a good-looking demo is not the same thing. `AGENTS.md` sets the bar: run `npm run check` before a commit, and `npm run verify:mac` (or `npm run smoke`) before opening or merging a pull request that touches app code. `npm run package` runs Vite and `cargo tauri build` without `tsc` or `clippy`, so `PACKAGE=0` is not proof that the code compiles or passes lints.

If you can't run the Mac checks, say so plainly in the report. That is the same rule as the rest of this document: visible state beats a claim that can't be checked.

Work lands through pull requests, one idea each, with CI green before merge. The maintainer reviews and merges; the one exception is a documentation-only correction made straight to `main`.
