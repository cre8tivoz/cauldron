# Palette Journal — Cauldron

## 2026-12-08 - [DESIGN] Inspector ARIA Tablist Semantics & Tokenised Panel Chrome

**Pillar:** palette (design)
**Learning:** The Inspector's three-way Element / Outline / Photos tab bar used raw inline-styled `<button>` elements with legacy `#3182ce` fallbacks and no ARIA `tablist`/`tab`/`tabpanel` or arrow-key navigation, while companion `AssetTray` and `PageOutline` surfaces still carried dark-only `rgba(...)` washes, `#3182ce` fallbacks, a clickable non-keyboard `<div>` dropzone, and `--faint` label text.
**Action:** Migrated the Inspector tab bar to semantic WAI-ARIA `tablist`/`tab`/`tabpanel` markup using the shared `Button` primitive with `aria-controls`/`aria-labelledby` panel bindings, roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation, and a zero-shift `border-block-end` `::after` active indicator with Forced Colors `Highlight` support; promoted `Styles`/`Settings` headings to `<h3>`; converted `AssetTray`'s dropzone to the shared `Button` primitive with `var(--accent)`/`var(--accent-soft)` drag states and theme-aware `color-mix` overlay tokens; replaced dark-only fills in `PageOutline`, added scroll-triggered drag cancellation, and updated `--faint` on `.inspector-token-group-title` to `--muted`; added regression assertions in `scripts/test-core.mjs`.
