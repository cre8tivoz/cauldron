# Building a component

The component library is where a contribution lands deepest. This page is the whole job: what a piece is, the four rules it has to meet, a worked example, and how to prove it before you send it.

If you'd rather not write code, you don't have to — open a **Component suggestion** issue with a screenshot or a link to a real site and it can still happen. This page is for when you want to do the build yourself.

## What a piece is

Each piece lives as a standalone `.astro` file under `catalogue/pieces/<category-slug>/<id>.astro`, registered in `catalogue/pieces/index.json`, and embedded at compile time by `crates/cauldron-catalogue/src/pieces.rs`:

1. Create `catalogue/pieces/<category-slug>/<id>.astro` containing a `<section class="cauldron-<id>">` block, a scoped `<style>` block, and an optional plain-DOM `<script>` block (no imports).
2. Add a metadata entry to `pieces` in `catalogue/pieces/index.json` with `id`, `name`, `category`, `categorySlug`, `description`, `tier` (`"catalogue"`), `source`, `licence`, `needsScript`, `styleRevision`, and `path`.
3. Add an `include_str!` entry in `EMBEDDED_PIECES` in `crates/cauldron-catalogue/src/pieces.rs` so the compiled binary includes it with zero runtime disk reads.
4. Add a row to `docs/reference/library-catalogue.md`.

During assembly, `crates/cauldron-catalogue/src/pieces.rs` merges the shared primitives CSS (`catalogue/shared/primitives.css`), scopes rules under `.cauldron-<id>`, expands any `{{lookbook:<key>}}` placeholders to `data:image/webp;base64,...` data URIs, and emits the finished standalone `.astro` file. That file is copied into the person's site with no Cauldron runtime dependency.

Use `<h2>` (or `<h3>` for nested card items) rather than `<h1>` for non-hero pieces so pages keep a single primary heading. If you later change the markup or heading selector shape of an already-shipped inline piece, bump its `styleRevision` in `catalogue/pieces/index.json` so new copies bring their own revisioned stylesheet alongside older copies.

## Shared parts: helpful defaults, not handcuffs

Every piece gets a small set of shared parts from `catalogue/shared/primitives.css`, scoped per piece at assembly time. Use them when you want a standard site button or kicker, or build custom expressive controls (glowing CTAs, specular sweeps, glass pills, dock items) when the piece's own visual idea calls for it:

| Class                   | What it is                                                            |
| ----------------------- | --------------------------------------------------------------------- |
| `c-btn c-btn-primary`   | The main action: the site's primary fill, with text that reads on it. |
| `c-btn c-btn-secondary` | A second action: an outlined button in ink.                           |
| `c-btn-lg`              | Add to either for a large call to action.                             |
| `c-kicker`              | The small uppercase label above a heading.                            |

The shared parts inherit `--cauldron-radius-control`, and cards/panels can use `border-radius: var(--cauldron-radius-card, <your px>)` so they adapt smoothly to each site's direction.

To tune a shared part without redrawing it, set a variable on it: `--btn-fill`, `--btn-text` and `--btn-hover` for the primary button, `--btn-ink` for the secondary one (use the surface colour on a dark field), and `--kicker-ink` for the kicker.

## Ground rules

Library pieces should feel alive, vivid, tactile, and inspiring — not like flat wireframes. Expressive motion, layered depth, colour-rich treatments, and self-contained interactivity are encouraged. Keep these four fundamentals intact:

**1. Portable Astro, with content present in the HTML.** Use markup, scoped CSS, and clean self-contained vanilla `<script>` wherever interactivity makes the piece shine (cursor spotlights, 3D hover tilt, clickable steppers, interactive nav, carousels). No external imports, no framework runtimes, and no `type="module"` CDN scripts. Content should remain usable if JavaScript is disabled.

**2. Readable text and visible focus.** Body text should hit 4.5:1 (3:1 for large display text, 24px+ or 700 weight at 18.66px+), with clear `:focus-visible` states. Pull base tokens from `--cauldron-*` (`--cauldron-c-bg`, `--cauldron-c-surface`, `--cauldron-c-ink`, `--cauldron-c-muted`, `--cauldron-c-primary`, `--cauldron-c-primary-text`, `--cauldron-c-accent`) with fallbacks so the piece adapts across directions.

**3. No one-sided coloured accent bars.** Avoid a solid 2px+ bar down one edge of a card, callout or row — use even borders, glows, gradients, or tinted surfaces instead.

**4. Responsive and motion-aware.** Collapse multi-column layouts cleanly on phones, and honour `@media (prefers-reduced-motion: reduce)` so continuous motion calms down to a clean settled state.

Also avoid placeholder lorem ipsum and emoji standing in for crisp SVG icons.

## A worked example

Here is a trimmed version of `catalogue/pieces/sections/pull-quote.astro` — a framed client note with no script and no accent-bar edges:

```astro
---
// Pull Quote — Cauldron catalogue piece.
---

<section class="cauldron-pull-quote">
  <figure class="pq-wrap">
    <blockquote class="pq-quote">
      <p>They rebuilt our booking page in an afternoon, and Saturday lunch has been full ever since.</p>
    </blockquote>
    <figcaption class="pq-caption">
      <span class="pq-name">Marco Dell'Aqua</span>
      <span class="pq-role">Owner, Sunday Table, Fitzroy</span>
    </figcaption>
  </figure>
</section>

<style>
.cauldron-pull-quote {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-pull-quote .pq-wrap {
  max-width: 820px;
  margin: 0 auto;
  padding: var(--cauldron-space-7);
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 16px);
}
.cauldron-pull-quote .pq-quote p {
  margin: 0;
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.5rem, 3.6vw, var(--cauldron-size-7));
  line-height: 1.2;
}
.cauldron-pull-quote .pq-caption {
  margin-top: var(--cauldron-space-4);
  padding-top: var(--cauldron-space-4);
  border-top: 1px solid var(--cauldron-c-line);
  color: var(--cauldron-c-muted);
}
</style>
```

And its metadata entry in `catalogue/pieces/index.json`:

```json
{
  "id": "pull-quote",
  "name": "Pull Quote",
  "category": "Sections",
  "categorySlug": "sections",
  "description": "One sentence from a client in a framed editorial card with an author medallion and fine top rule.",
  "tier": "catalogue",
  "source": "Cauldron Section Catalogue",
  "licence": "MIT (Plain Astro). Cauldron starter set, MIT.",
  "needsScript": false,
  "styleRevision": 2,
  "path": "pieces/sections/pull-quote.astro"
}
```

It works across directions because it pulls `--cauldron-c-bg`, `--cauldron-c-surface`, `--cauldron-c-ink`, `--cauldron-c-muted`, and `--cauldron-c-line`. When reaching for `--cauldron-c-primary` as a text colour, use `--cauldron-c-primary-text` with the primary as a fallback: `var(--cauldron-c-primary-text, var(--cauldron-c-primary))`. That keeps text readable on directions whose primary fill is too pale for small copy.

## Proving it

The old Electron pixel-audit scripts (`npm run test:library:render` and `npm run test:library:ui`) were removed with the Electron shell. Today, verify a piece in two steps:

1. Run `npm run check` (`cargo test --workspace` runs the `crates/cauldron-catalogue` tests that load every piece, expand lookbook media, check starter compatibility, and enforce the side-stripe ban). If you changed the total number of bundled pieces, update the count assertions in `crates/cauldron-catalogue/src/lib.rs` and `src-tauri/src/lib.rs` (`CAULDRON_SMOKE`).
2. Run the app on a Mac (`npm start`) and inspect the piece in the **Components** browser at both desktop and phone widths across several directions, verifying contrast, `:focus-visible`, `prefers-reduced-motion: reduce`, 375px layout, and the JavaScript-off fallback.

State plainly in your PR which checks you ran.

## Licensing and credit

Everything in the catalogue today is Cauldron's own HTML/CSS/vanilla JS (plus the five credited ThreeUI Community starters). If you take code from somewhere, it must be MIT or equally permissive: read the licence first, never take names, logos or assets, and record it in `THIRD_PARTY_NOTICES.md`. If you're adapting a _look_ you saw somewhere, credit it as a reference in the piece's description rather than pretending it's original.

## Common pitfalls to avoid

- scripts or external framework imports that prevent the component from working as a standalone `.astro` file;
- unreadable contrast against the site's background or missing `:focus-visible` outlines;
- a 2px+ coloured bar down one edge;
- looping animation with no `prefers-reduced-motion: reduce` fallback;
- placeholder imagery, lorem ipsum, or an emoji standing in for an icon;
- multi-column grids that overflow on a 375px phone.
