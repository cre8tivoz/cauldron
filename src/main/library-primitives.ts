/**
 * The small set of parts every library piece shares: a button and a kicker
 * (the small uppercase label above a heading). Before these, each piece drew
 * its own, so one page could carry four different buttons.
 *
 * They are generated into each piece's own `.astro` file, scoped to the piece
 * like the rest of its CSS, so a copied piece still has no dependency on
 * Cauldron (ADR 0007). Shape comes from the site's direction:
 * `--cauldron-radius-control` for buttons, with a plain radius-step fallback for
 * sites whose tokens predate it.
 *
 * A piece can tune a part without redrawing it, by setting these on the part
 * or an ancestor:
 * - `--btn-fill` / `--btn-text`: the primary button's fill and label colours
 *   (default: the site's primary and the text that reads on it).
 * - `--btn-hover`: the primary button's hover fill.
 * - `--btn-ink`: the secondary button's colour (default: ink; use the surface
 *   colour on a dark field).
 * - `--kicker-ink`: the kicker colour (default: muted).
 */
export function sharedParts(id: string): string {
  const p = `.cauldron-${id}`;
  return `
${p} .c-kicker {
  display: inline-block;
  margin: 0 0 var(--cauldron-space-3);
  font-size: var(--cauldron-size-1);
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--kicker-ink, var(--cauldron-c-muted));
}
${p} .c-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--cauldron-space-2);
  min-height: 44px;
  padding: var(--cauldron-space-3) var(--cauldron-space-6);
  border: 1px solid transparent;
  border-radius: var(--cauldron-radius-control, var(--cauldron-radius-1, 4px));
  font: inherit;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
  transition: background-color var(--cauldron-motion-quick, 180ms) ease, border-color var(--cauldron-motion-quick, 180ms) ease, color var(--cauldron-motion-quick, 180ms) ease;
}
${p} .c-btn-lg {
  min-height: 56px;
  padding: var(--cauldron-space-5) var(--cauldron-space-8);
  font-size: var(--cauldron-size-4);
  font-weight: 700;
}
${p} .c-btn-primary {
  background: var(--btn-fill, var(--cauldron-c-primary));
  border-color: var(--btn-fill, var(--cauldron-c-primary));
  color: var(--btn-text, var(--on-primary));
}
/* Hover moves the fill away from the label: towards the label's opposite
   lightness (black text pushes the fill lighter, white text darker), so the
   label only ever gains contrast. */
${p} .c-btn-primary:hover {
  --btn-away: oklch(from var(--btn-text, var(--on-primary)) calc(1 - l) 0 0);
  background: var(--btn-hover, color-mix(in oklab, var(--btn-fill, var(--cauldron-c-primary)) 84%, var(--btn-away)));
  border-color: var(--btn-hover, color-mix(in oklab, var(--btn-fill, var(--cauldron-c-primary)) 84%, var(--btn-away)));
}
${p} .c-btn-secondary {
  background: transparent;
  border-color: color-mix(in srgb, var(--btn-ink, var(--cauldron-c-ink)) 55%, transparent);
  color: var(--btn-ink, var(--cauldron-c-ink));
}
${p} .c-btn-secondary:hover {
  border-color: var(--btn-ink, var(--cauldron-c-ink));
}
${p} .c-btn:active {
  transform: translateY(1px);
}
${p} .c-btn:disabled, ${p} .c-btn[aria-disabled="true"] {
  background: var(--cauldron-c-surface);
  border-color: var(--cauldron-c-line, var(--cauldron-c-muted));
  color: var(--cauldron-c-muted);
  cursor: not-allowed;
  transform: none;
}
@media (prefers-reduced-motion: reduce) {
  ${p} .c-btn {
    transition: none;
  }
  ${p} .c-btn:active {
    transform: none;
  }
}
`;
}
