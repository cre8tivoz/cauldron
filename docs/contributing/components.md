# Building a component

The component library is where a contribution lands deepest. This page is the whole job: what a piece is, the four rules it has to meet, a worked example, and how to prove it before you send it.

If you'd rather not write code, you don't have to — open a **Component suggestion** issue with a screenshot or a link to a real site and it can still happen. This page is for when you want to do the build yourself.

## What a piece is

Every piece is one call in `src/main/library-pieces.ts`:

```ts
cataloguePiece(
  id, // kebab-case, unique: 'stat-row'
  name, // what the library shows: 'Stat Row'
  category, // one of the seven real categories
  description, // one sentence, sentence case, no full stop needed
  markup, // HTML as a template string
  styles, // CSS as a template string
  script, // optional, plain DOM, no imports
);
```

The function does the fiddly parts for you: it prefixes every class and rule with `.cauldron-<id>` so your piece cannot collide with another, doubles the prefix for specificity, adds the shared typography/motion/box-sizing base and a visible focus ring, and assembles the finished plain-Astro file (`<section>`, scoped `<style>`, optional `<script>`). You write markup and CSS; it writes the catalogue entry.

The result is copied into the person's site as an ordinary `.astro` file. It has no dependency on Cauldron and no build step of its own.

Put your piece in the block for its category, keeping the existing order, with a short `//` comment only where the CSS does something surprising. Use `<h2>` (or `<h3>` for nested card items) rather than `<h1>` for non-hero pieces so pages keep a single primary heading. If you later change the markup or heading selector shape of an already-shipped inline piece, bump its entry in `STYLE_REVISION` in `src/main/library.ts` so new copies bring their own revisioned stylesheet alongside older copies.

## Shared parts: helpful defaults, not handcuffs

Every piece gets a small set of shared parts, generated into its own file by `cataloguePiece` (see `src/main/library-primitives.ts`). Use them when you want a standard site button or kicker, or build custom expressive controls (glowing CTAs, specular sweeps, glass pills, dock items) when the piece's own visual idea calls for it:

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

A pull quote — one sentence, a name, a hairline rule. It needs no script, no accent colour and no motion, which makes it a good first piece. The catalogue's `pull-quote` grew from this sketch: it adds a decorative opening mark and a name-and-role line.

```ts
cataloguePiece(
  'pull-quote',
  'Pull Quote',
  'Sections',
  'One sentence from a client, with their name under it',
  `<figure class="pq-wrap">
  <blockquote class="pq-quote">They rebuilt the menu in an afternoon and the room has not been quiet since.</blockquote>
  <figcaption class="pq-caption">Marco Dell'Aqua, Sunday Table</figcaption>
</figure>`,
  `.cauldron-pull-quote { background: var(--cauldron-c-bg); color: var(--cauldron-c-ink); padding: var(--cauldron-space-8) var(--cauldron-space-6); }
.cauldron-pull-quote .pq-wrap { max-width: 760px; margin: 0 auto; padding-top: var(--cauldron-space-6); border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent); }
.cauldron-pull-quote .pq-quote { font-family: var(--cauldron-font-display); font-size: var(--cauldron-size-6); line-height: 1.2; margin: 0 0 var(--cauldron-space-4); }
.cauldron-pull-quote .pq-caption { font-size: var(--cauldron-size-2); letter-spacing: 0.06em; text-transform: uppercase; color: var(--cauldron-c-muted); }`,
);
```

It passes every direction because it uses `--cauldron-c-ink` for the quote and `--cauldron-c-muted` for the caption, both of which each direction has already balanced against its own background. The rule at the top is a `color-mix` of the ink so it follows the direction instead of being a fixed grey.

The moment you reach for `--cauldron-c-primary` as a text colour, use `--cauldron-c-primary-text` with the primary as a fallback — `var(--cauldron-c-primary-text, var(--cauldron-c-primary))`. That token exists because on a direction with a pale primary, painted primary text is unreadable; the fallback keeps the piece working on sites whose tokens predate it. This is the difference between a piece that passes in all ten directions and one that only looks right in three.

## Proving it

```bash
npm run test:library:render            # measures real pixels: contrast, overflow, keyboard, JS-off
npm run test:library:render -- --only=stat-row   # just yours, while you work
npm run package && npm run test:library:ui       # the real packaged app's component browser
```

`test:library:render` renders every piece, starters and catalogue, in its showcase palette and in all ten directions. It measures contrast on actual glyph pixels at eight frozen animation frames, checks for horizontal overflow at 375px, exercises interactive pieces with real keyboard and mouse input, and checks the JavaScript-off fallback. If your piece is wrong, this is the thing that says so.

Once it passes, refresh the evidence:

```bash
npm run test:library:render -- --write
```

That updates `docs/reference/library-audit/render-audit.json`, which is the record of the whole catalogue being held to the bar. Commit it with your piece.

## Licensing and credit

Everything in the catalogue today is Cauldron's own HTML/CSS/vanilla JS. If you take code from somewhere, it must be MIT or equally permissive: read the licence first, never take names, logos or assets, and record it in `THIRD_PARTY_NOTICES.md`. If you're adapting a _look_ you saw somewhere, credit it as a reference in the piece's description rather than pretending it's original.

## Common pitfalls to avoid

- scripts or external framework imports that prevent the component from working as a standalone `.astro` file;
- unreadable contrast against the site's background or missing `:focus-visible` outlines;
- a 2px+ coloured bar down one edge;
- looping animation with no `prefers-reduced-motion: reduce` fallback;
- placeholder imagery, lorem ipsum, or an emoji standing in for an icon;
- multi-column grids that overflow on a 375px phone.
