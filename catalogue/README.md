# Cauldron Catalogue

Real, standalone source files for Cauldron's built-in design directions, showcase palettes, component library pieces, and (in Milestone 5) rebuilt Astro starter sites.

Embedded at compile time by [`crates/cauldron-catalogue`](../crates/cauldron-catalogue/) so the compiled desktop binary needs zero runtime file lookups while contributors can edit real `.astro`, `.css`, and `.json` files directly.

## Layout

- `directions/` — All 10 design directions (`*.json` + `index.json`), including *Componine*, *Niki Studio*, and *Henry From Online*.
- `showcase/palettes.json` — The 8 high-contrast showcase worlds used by the component browser stage.
- `pieces/<category>/<id>.astro` — All 33 standalone Astro component pieces (`index.json` holds metadata, licensing, and inline style revisions). Lookbook CC0 prints use `{{lookbook:<key>}}` placeholders expanded to self-contained `data:image/webp;base64,...` URIs on export.
- `shared/primitives.css` — Shared `.c-btn` / `.c-kicker` base rules scoped per piece at assembly time.
- `assets/directions/` & `assets/lookbook/` — Real `.webp` imagery embedded into the binary.
- `starters/` — *(Milestone 5)* Rebuilt, motion-rich multi-page Astro starter sites pairable with any of the 10 design directions.
