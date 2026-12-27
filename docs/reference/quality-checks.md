# Quality checks on a generated site

This is what Cauldron checks when you run Quality on a site. The code lives in `crates/cauldron-quality/src/lib.rs` (static quality audit orchestration), `crates/cauldron-quality/src/build.rs` (Astro build), `crates/cauldron-quality/src/tastes.rs` (taste rules and evaluators), `crates/cauldron-quality/src/taste_change.rs` (static CSS taste checks), `crates/cauldron-catalogue/src/contrast.rs` (contrast maths), and `crates/cauldron-edit/src/seo.rs` (SEO constants).

Findings carry a status — `pass`, `fail`, `unknown` (could not run / not executed), or `info` (an opinion) — and a kind (`measured`, `failure`, or `opinion`).

## The contrast bars

`crates/cauldron-catalogue/src/contrast.rs` defines four constants. A large text node is one with `fontSize >= 24`, or `fontWeight >= 700` and `fontSize >= 18.66`.

| Constant              | Value | Applies to                                        |
| --------------------- | ----- | ------------------------------------------------- |
| `TEXT_CONTRAST`       | 4.5:1 | Body text                                         |
| `LARGE_TEXT_CONTRAST` | 3.0:1 | Large text                                        |
| `BUTTON_CONTRAST`     | 4.5:1 | Button labels                                     |
| `FOCUS_CONTRAST`      | 3.0:1 | Keyboard focus indicator against its surroundings |

These thresholds are used when computing direction contrast tables in `cauldron/DESIGN.md` and in Rust contrast/focus evaluators (`summarise_text_contrast`, `summarise_button_contrast`, `judge_focus`).

## What `run_static_quality_audit` runs today

`cauldron_quality_run` (and the MCP `run_quality` tool) call `run_static_quality_audit(root, direction)`. It performs a static build-output scan without launching a headless browser:

| Finding / Metric             | What it measures                                                             | Pass condition or status                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `build`                      | Production build via `build_site()` (`<pm> run build`, 300s timeout)         | Build exits `0` and outputs `dist/`; otherwise `fail` with log tail                                          |
| HTML size (`<route>`)        | Built file size of each `.html` file in `dist/` (KB)                         | Recorded metric (no pass/fail threshold)                                                                     |
| `lang-<route>`               | Presence of `<html ... lang=...>` and `<main` in each built HTML file        | Both present                                                                                                 |
| `seo-title`                  | Non-empty `<title>` across built pages                                       | Every built page has a non-empty title                                                                       |
| `seo-description`            | `<meta name="description">` length (`SEO_DESCRIPTION_MAX = 160`)             | Every built page has a description of 1–160 characters                                                       |
| `seo-share-image-alt`        | `og:image:alt` when `og:image` is set                                        | Every page with a share image includes alt text                                                              |
| `taste-side-stripes-<route>` | Inline `<style>` solid left/right/inline-start/inline-end borders of 2px+    | Zero violations (runs when a direction is active)                                                            |
| `taste-accents-<route>`      | Generic SaaS accents (`#2563eb`, `#3b82f6`, `#7c3aed`, `#6366f1`, `#4f46e5`) | Zero when not in the direction palette (runs when a direction is active)                                     |
| `taste-spacing-<route>`      | Off-scale `margin`, `padding`, or `gap` declarations vs `direction.spacing`  | Matches direction scale (runs when a direction is active)                                                    |
| `taste-type-<route>`         | Off-scale `font-size` declarations vs `direction.type_scale`                 | Matches direction scale (runs when a direction is active)                                                    |
| `taste-radius-<route>`       | Off-scale `border-*-radius` values below 900px vs `direction.radii`          | Matches direction scale (runs when a direction is active)                                                    |
| `taste-tokens-<route>`       | Hard-coded tokenizable declarations vs `var(--cauldron-*)`                   | At most 5% hard-coded (runs when a direction is active)                                                      |
| `browser-checks-unverified`  | Live browser checks at 375px, 768px, and 1280px                              | Always `unknown` (`kind: "failure"`): horizontal overflow, rendered contrast, and keyboard focus are not run |
| `opinion-ai-look`            | Reminder that overall visual taste is a person's call                        | Always `info` (`kind: "opinion"`)                                                                            |

## The 15 `TASTE_RULES`

`crates/cauldron-quality/src/tastes.rs` defines the 15 named taste rules carried into agent prompts and backed by static CSS checks and Rust evaluator helpers:

1. `no-side-stripes` — No coloured side stripes on cards
2. `no-busy-chips` — No busy chips or unnecessary button clutter
3. `no-nested-cards` — No cards inside cards
4. `use-direction-tokens` — Use design direction tokens
5. `no-default-fonts` — No unchosen system/default fonts
6. `no-pure-black` — No raw pure black unless named
7. `no-saas-gradients` — No tired blue-purple gradients
8. `no-generic-saas-accents` — No generic SaaS blue/indigo accents
9. `contrast-text-and-buttons` — Readable text and button contrast
10. `clear-heading-hierarchy` — Clear heading hierarchy
11. `keyboard-and-focus` — Keyboard reachability and 3:1 focus rings
12. `hover-and-disabled-states` — Distinct hover and disabled states
13. `respect-reduced-motion` — Respect `prefers-reduced-motion`
14. `no-emoji-icons` — No emoji as interface icons
15. `no-truncated-labels` — No truncated navigation or button labels

## Reading a report

- `info` rows are opinions, not failures. Read them; do not count them as defects.
- `unknown` means the check did not run. It is **not** a pass.
- `browser-checks-unverified` stays visible on every static audit so live browser checks are never falsely reported as passing. Use **Compare widths** in the Editor to inspect 375px, 768px, and 1280px layouts yourself.

## What the static audit cannot catch

- **No live browser or `axe-core` pass runs today.** Horizontal overflow, rendered glyph contrast, font-load readiness, automated `axe` WCAG rules, DOM Tab order, forced `:hover`/`disabled` states, and `prefers-reduced-motion` runtime durations are not measured automatically in `run_static_quality_audit()`.
- **No internal link HTTP check runs in the static audit.**
- **External stylesheets and JS-rendered markup** outside inline `<style>` tags in built HTML are not scanned by `check_taste_of_css()`.
- **SEO checks cover three fields only:** `<title>`, meta description length, and `og:image:alt`. Canonical tags, structured data, and schema are not checked.
- **Overall "AI look" is a person's call.** Inspect the built pages directly.
