# Design directions board

Evidence for the direction cards on **Design directions**, captured from the real
component and the real direction data — not a mock-up drawn alongside them.

## What the cards are

Each card renders a small page in the direction's own tokens: browser chrome,
navigation with the business's hours and utility icons, hero (photograph beside
the copy, or full-bleed behind it), the call to action, and the start of the next
section running past the card's bottom edge the way a real page runs past the
fold. Ten directions, ten businesses, so the choice is made by looking at a site
rather than a palette.

- `src/components/DirectionMiniSite.tsx` — the preview. Content, shape language
  (control radius, hero type, caps, alignment) and the fictional businesses are
  data in this file, keyed by the app's direction ids.
- `catalogue/assets/directions/` — one generated photograph per direction,
  matched to the business each direction was designed for (embedded by
  `crates/cauldron-catalogue`).
- `catalogue/directions/*.json` and `crates/cauldron-catalogue/src/directions.rs`
  — the ten direction definitions and token tables.
- `crates/cauldron-quality/src/fonts.rs` — `direction_font_uses()`,
  `direction_fonts_href()`, and `missing_direction_families()`, ensuring every
  family named by the catalogue is requested.

## Historical measurements (pre-Rust Electron build)

The table and screenshots below are **historical audit captures** from the
22 November 2026 pre-Rust Electron build (`cauldron#40`), read over CDP rather
than by eye:

| Check                                   | Result                                                       |
| --------------------------------------- | ------------------------------------------------------------ |
| Cards rendering                         | 10, each with its own preview                                |
| Photographs decoded                     | 10 / 10 (`naturalWidth > 0`)                                 |
| Next section running past the card edge | 10 / 10 (39–42px visible, 11–15px past the edge)             |
| Button label contrast against its fill  | 4.98:1 – 21:1; Niki Studio's white fill now takes black text |
| Catalogue typefaces loaded              | 21 / 21 (`document.fonts.check`)                             |
| Font caption contrast                   | 6.61:1 on the light card (was 3.42:1 on `--faint`)           |

`document.fonts.check()` is not usable as proof here: it returns true for a
family that was never requested, because the browser silently falls back. The
faces are enumerated from `document.fonts` instead.

Active Rust tests guarding directions, contrast math, and font coverage live in
`crates/cauldron-catalogue/src/lib.rs`, `crates/cauldron-catalogue/src/contrast.rs`,
and `crates/cauldron-quality/src/fonts.rs` (run via `npm test` /
`cargo test --workspace`).

## Files

| File                                                   | What it shows                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------------- |
| `shot-1440.png`                                        | the full board, five cards across                                       |
| `card-0.png`, `card-2.png`, `card-4.png`, `card-9.png` | single cards: side-photo and overlay heroes, caps and loud display type |
| `app-design-screen.png`                                | historical Design directions screen from the pre-Rust Electron build    |

Captured on 22 November 2026 from the revision that merged as `cauldron#40`,
using that build's packaged app and headless Chromium. The photographs were
generated with the FAL API; image work goes through the approved image tool from
here.
