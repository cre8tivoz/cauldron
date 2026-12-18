import type { LibraryPiece } from './library';
import { lookbookImages } from './library-lookbook-images';
import { sharedParts } from './library-primitives';

function cataloguePiece(
  id: string,
  name: string,
  category: string,
  description: string,
  markup: string,
  styles: string,
  // Optional plain DOM script for interactive effects and controls (no external
  // imports; core content stays present in the markup).
  script?: string,
): LibraryPiece {
  const doubled = `.cauldron-${id}.cauldron-${id}`;
  const common = `
.cauldron-${id} {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-3);
  /* Text that reads on the site's own primary: black on a light primary, white on a dark one. */
  /* Exact from the direction's own contrast maths; the formula is only a fallback
     for a site whose tokens predate --cauldron-c-on-primary. */
  --on-primary: var(--cauldron-c-on-primary, oklch(from var(--cauldron-c-primary) clamp(0, (0.56 - l) * 1000, 1) 0 0));
  --off-primary: oklch(from var(--cauldron-c-primary) clamp(0, (l - 0.58) * 1000, 1) 0 0);
}
.cauldron-${id}, .cauldron-${id} *, .cauldron-${id} *::before, .cauldron-${id} *::after {
  box-sizing: border-box;
}
.cauldron-${id} p, .cauldron-${id} label, .cauldron-${id} input, .cauldron-${id} button, .cauldron-${id} a {
  font-family: var(--cauldron-font-body);
}
.cauldron-${id} a:focus-visible, .cauldron-${id} button:focus-visible, .cauldron-${id} input:focus-visible {
  outline: 2px solid var(--cauldron-c-primary);
  outline-offset: 2px;
}
${sharedParts(id)}`;
  const strongStyles = (common + styles).split(`.cauldron-${id}`).join(doubled);

  const astro = `---
// ${name} — Cauldron catalogue piece.
// ${script ? 'Plain Astro with a small script for its interaction; it still works without JavaScript.' : 'Plain Astro, pure HTML/CSS.'} Edit freely in your site.
---

<section class="cauldron-${id}">
${markup
  .split('\n')
  .map((line) => (line.trim() === '' ? '' : `  ${line}`))
  .join('\n')}
</section>

<style>
${strongStyles}
</style>
${script ? `\n<script>\n${script.trim()}\n</script>\n` : ''}`;

  return {
    id,
    name,
    category,
    description,
    licence:
      id === 'masonry-gallery' || id === 'editorial-hero'
        ? 'Astro code MIT; imagery CC0, Cleveland Museum of Art Open Access.'
        : 'MIT (Plain Astro). Cauldron starter set, MIT.',
    source: 'Cauldron Section Catalogue',
    needsScript: Boolean(script),
    codeAllowed: true,
    astro,
    code: astro,
    plainAstro: true,
    styles: common + styles,
    markup,
    script: script?.trim() || undefined,
  };
}

/**
 * A catalogue of genuinely distinct components, inspired by the structure of
 * the researched libraries (react-bits' categories, originkit's component
 * index, design-bites' real-site design worlds). Each piece is its own visual
 * idea — a text effect, a background, a card, a gallery, a navigation, a button
 * — not a recoloured clone of one template. All are original plain HTML/CSS
 * written for Cauldron (studied for understanding, rewritten cleanly). Token
 * fallbacks keep every piece readable in any design direction.
 */
export const EXTENDED_LIBRARY: LibraryPiece[] = [
  // ── Text effects ──────────────────────────────────────────────────────────
  cataloguePiece(
    'gradient-headline',
    'Gradient Headline',
    'Text effects',
    'A display headline filled with a slowly drifting multi-colour gradient and an ambient pointer-tracked aura.',
    `<div class="gh-stage" data-gh>
  <div class="gh-glow" aria-hidden="true"></div>
  <div class="gh-wrap">
    <span class="c-kicker gh-kicker"><span class="gh-dot" aria-hidden="true"></span>Introducing</span>
    <h2 class="gh-title">Colour that moves<br />with the light.</h2>
    <p class="gh-sub">A living gradient fill, clipped to the letterforms.</p>
  </div>
</div>`,
    `.cauldron-gradient-headline {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
  padding: 0;
  background: var(--cauldron-c-bg);
}
.cauldron-gradient-headline .gh-stage {
  --gx: 50%;
  --gy: 45%;
  position: relative;
  overflow: hidden;
  flex: 1 0 auto;
  display: grid;
  place-items: center;
  padding: var(--cauldron-space-9) var(--cauldron-space-6);
  text-align: center;
  background: var(--cauldron-c-bg);
}
.cauldron-gradient-headline .gh-glow {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(360px circle at var(--gx) var(--gy), color-mix(in srgb, var(--cauldron-c-primary) 9%, transparent), transparent 68%);
  transition: opacity 0.25s ease;
}
.cauldron-gradient-headline .gh-wrap {
  position: relative;
  max-width: 820px;
  margin: 0 auto;
}
.cauldron-gradient-headline .gh-kicker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px;
  border-radius: 999px;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  margin-bottom: var(--cauldron-space-5);
}
.cauldron-gradient-headline .gh-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
  box-shadow: 0 0 8px color-mix(in srgb, var(--cauldron-c-primary) 70%, transparent);
}
.cauldron-gradient-headline .gh-title {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2.4rem, 6vw, var(--cauldron-size-9));
  line-height: 1.04;
  margin: 0 0 calc(var(--cauldron-space-4) - 0.18em);
  padding-bottom: 0.18em;
  /* descenders sit inside the clipped paint box */
  font-weight: 700;
  /* Every stop clears 3:1 for large text on the field: the accent is pulled towards ink, and primary-text is used where a direction has one. */
  background-image: linear-gradient(110deg, var(--cauldron-c-primary-text, var(--cauldron-c-primary)), color-mix(in srgb, var(--cauldron-c-accent, var(--cauldron-c-primary)) 40%, var(--cauldron-c-ink)), var(--cauldron-c-primary-deep, var(--cauldron-c-primary-text, var(--cauldron-c-primary))), var(--cauldron-c-primary-text, var(--cauldron-c-primary)));
  background-size: 280% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
  animation: gh-drift 9s ease-in-out infinite;
  filter: drop-shadow(0 0 22px color-mix(in srgb, var(--cauldron-c-primary) 30%, transparent));
}
.cauldron-gradient-headline .gh-sub {
  color: color-mix(in srgb, var(--cauldron-c-ink) 76%, var(--cauldron-c-muted));
  font-size: var(--cauldron-size-3);
  margin: 0;
}
@keyframes gh-drift {
  0%, 100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-gradient-headline .gh-title {
    animation: none;
  }
  .cauldron-gradient-headline .gh-glow {
    transition: none;
  }
}`,
    `const reduceGh = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reduceGh) {
  for (const stage of document.querySelectorAll('.cauldron-gradient-headline [data-gh]')) {
    if (stage.dataset.ghBound) continue;
    stage.dataset.ghBound = '1';
    stage.addEventListener('pointermove', (e) => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      stage.style.setProperty('--gx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
      stage.style.setProperty('--gy', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
    });
    stage.addEventListener('pointerleave', () => {
      stage.style.setProperty('--gx', '50%');
      stage.style.setProperty('--gy', '45%');
    });
  }
}`,
  ),

  cataloguePiece(
    'shiny-sweep',
    'Shiny Sweep',
    'Text effects',
    'A bright sheen sweeps across a headline and rule on a deep studio stage.',
    `<div class="ss-wrap">
  <span class="ss-kicker">Specular Type</span>
  <h2 class="ss-title">Made to catch the eye.</h2>
  <span class="ss-rule" aria-hidden="true"></span>
  <p class="ss-sub">A moving highlight, clipped to the text.</p>
</div>`,
    `.cauldron-shiny-sweep {
  display: grid;
  place-items: center;
  flex: 1 0 auto;
  background: radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--cauldron-c-primary) 26%, #0b0c14), #08090f 75%);
  padding: var(--cauldron-space-9) var(--cauldron-space-6);
  text-align: center;
}
.cauldron-shiny-sweep .ss-wrap {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.cauldron-shiny-sweep .ss-kicker {
  display: inline-flex;
  align-items: center;
  padding: 5px 14px;
  margin-bottom: var(--cauldron-space-5);
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.06);
  color: #e6eaf6;
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}
.cauldron-shiny-sweep .ss-title {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2.2rem, 5.5vw, var(--cauldron-size-8));
  line-height: 1.06;
  margin: 0 0 calc(var(--cauldron-space-4) - 0.18em);
  padding-bottom: 0.18em;
  /* descenders sit inside the clipped paint box */
  font-weight: 700;
  color: transparent;
  -webkit-text-fill-color: transparent;
  background-image: linear-gradient(100deg, transparent 38%, #ffffff 48%, #ffffff 52%, transparent 62%), linear-gradient(#d8dfef, #d8dfef);
  background-size: 240% 100%, 100% 100%;
  background-repeat: no-repeat;
  background-position: 120% 0, 0 0;
  -webkit-background-clip: text;
  background-clip: text;
  animation: ss-sweep 3.4s linear infinite;
}
.cauldron-shiny-sweep .ss-rule {
  display: block;
  width: 140px;
  height: 2px;
  margin-bottom: var(--cauldron-space-4);
  border-radius: 999px;
  background-image: linear-gradient(100deg, transparent 35%, #ffffff 50%, transparent 65%), linear-gradient(rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0.22));
  background-size: 240% 100%, 100% 100%;
  background-repeat: no-repeat;
  background-position: 120% 0, 0 0;
  animation: ss-sweep 3.4s linear infinite;
}
.cauldron-shiny-sweep .ss-sub {
  color: #c7cde0;
  font-size: var(--cauldron-size-3);
  margin: 0;
}
@keyframes ss-sweep {
  0% {
    background-position: 120% 0, 0 0;
  }
  100% {
    background-position: -20% 0, 0 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-shiny-sweep .ss-title,
  .cauldron-shiny-sweep .ss-rule {
    animation: none;
    background-position: 120% 0, 0 0;
  }
}`,
  ),

  cataloguePiece(
    'command-palette',
    'Command Palette',
    'Navigation',
    'A keyboard command menu: type to filter, arrow keys to move, Enter to go, "/" to open it from anywhere.',
    `<div class="cp-panel" data-cp>
  <div class="cp-search">
    <span class="cp-glass" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.25"/><path d="m15.4 15.4 4.6 4.6"/></svg></span>
    <input type="search" placeholder="Search pages and actions" aria-label="Search pages and actions" autocomplete="off" spellcheck="false" />
    <kbd class="cp-hint" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M15 4 9 20"/></svg></kbd>
  </div>
  <div class="cp-list" role="listbox" aria-label="Pages and actions">
    <p class="cp-group" role="presentation">Go to</p>
    <a class="cp-item cp-active" role="option" aria-selected="true" href="/" data-keywords="home start front"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.6 12 4l8 6.6V20H4z"/></svg></span>Home</a>
    <a class="cp-item" role="option" aria-selected="false" href="/work" data-keywords="portfolio projects case studies"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="4" y="4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.4"/><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.4"/></svg></span>Our work</a>
    <a class="cp-item" role="option" aria-selected="false" href="/services" data-keywords="what we do offer"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.6 13.8 10.2 20.4 12 13.8 13.8 12 20.4 10.2 13.8 3.6 12 10.2 10.2Z"/></svg></span>Services</a>
    <a class="cp-item" role="option" aria-selected="false" href="/pricing" data-keywords="cost price quote rates"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 11.3V5.6A1.6 1.6 0 0 1 5.6 4h5.7a1.6 1.6 0 0 1 1.13.47l7.1 7.1a1.6 1.6 0 0 1 0 2.26l-5.7 5.7a1.6 1.6 0 0 1-2.26 0l-7.1-7.1A1.6 1.6 0 0 1 4 11.3Z"/><circle cx="8.5" cy="8.5" r="1.35"/></svg></span>Pricing</a>
    <p class="cp-group" role="presentation">Get in touch</p>
    <a class="cp-item" role="option" aria-selected="false" href="/contact" data-keywords="email phone message enquiry"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="5.6" width="17" height="12.8" rx="2"/><path d="m4.6 7.2 7.4 5.4 7.4-5.4" stroke-linecap="round"/></svg></span>Contact us</a>
    <a class="cp-item" role="option" aria-selected="false" href="/contact#book" data-keywords="booking appointment call consult"><span class="cp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 7.4V12l3 1.9"/></svg></span>Book a call</a>
  </div>
  <p class="cp-empty" role="status" aria-live="polite"></p>
  <p class="cp-keys" hidden aria-hidden="true"><kbd>Up</kbd><kbd>Down</kbd> move <kbd>Enter</kbd> open <kbd>Esc</kbd> clear</p>
</div>`,
    `.cauldron-command-palette {
  background: linear-gradient(160deg, var(--cauldron-c-bg), color-mix(in srgb, var(--cauldron-c-bg) 70%, var(--cauldron-c-primary)));
  padding: var(--cauldron-space-6) var(--cauldron-space-6);
  display: grid;
  /* One definite column, not an auto one: an auto column takes the panel's
     max-content width and pushes a 375px phone sideways. */
  grid-template-columns: minmax(0, 100%);
  place-items: center;
}
.cauldron-command-palette .cp-panel {
  width: min(520px, 100%);
  border-radius: var(--cauldron-radius-card, 16px);
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  box-shadow: 0 30px 80px color-mix(in srgb, var(--cauldron-c-ink) 28%, transparent);
  padding: 8px;
}
.cauldron-command-palette .cp-search {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--cauldron-c-line);
  margin-bottom: 6px;
  color: var(--cauldron-c-muted);
}
/* Drawn icons, one weight and one optical size: 1em-scaled SVG, never a font
   glyph whose fallback is a thin outline on Linux. */
.cauldron-command-palette .cp-glass svg,
.cauldron-command-palette .cp-ico svg {
  width: 1.15em;
  height: 1.15em;
  display: block;
}
.cauldron-command-palette .cp-glass {
  display: grid;
  place-items: center;
  color: var(--cauldron-c-ink);
}
.cauldron-command-palette .cp-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: var(--cauldron-size-4);
  color: var(--cauldron-c-ink);
}
.cauldron-command-palette .cp-search input::placeholder {
  color: var(--cauldron-c-muted);
  opacity: 1;
}
.cauldron-command-palette .cp-search input:focus-visible {
  outline: none;
}
.cauldron-command-palette .cp-search:focus-within {
  box-shadow: inset 0 -2px 0 var(--cauldron-c-primary);
}
.cauldron-command-palette kbd {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-1);
  color: var(--cauldron-c-ink);
  border: 1px solid var(--cauldron-c-line);
  border-radius: 6px;
  padding: 2px 7px;
}
.cauldron-command-palette .cp-group {
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--cauldron-c-ink);
  margin: 10px 12px 4px;
}
.cauldron-command-palette .cp-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 12px;
  /* Nested inside the panel's card radius, so square directions stay square. */
  border-radius: max(0px, calc(var(--cauldron-radius-card, 16px) - 6px));
  color: var(--cauldron-c-ink);
  text-decoration: none;
  font-size: var(--cauldron-size-3);
}
.cauldron-command-palette .cp-item:hover {
  background: color-mix(in srgb, var(--cauldron-c-primary) 10%, transparent);
}
.cauldron-command-palette .cp-item.cp-active {
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
}
.cauldron-command-palette .cp-ico {
  width: 26px;
  height: 26px;
  border-radius: max(0px, calc(var(--cauldron-radius-card, 16px) - 9px));
  display: grid;
  place-items: center;
  flex: none;
  background: color-mix(in srgb, var(--cauldron-c-primary) 14%, transparent);
}
/* A ring, not a tinted fill: tinting the icon square lifts the primary under a white
   glyph and drops it below 4.5:1. */
.cauldron-command-palette .cp-item.cp-active .cp-ico {
  background: transparent;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--on-primary) 45%, transparent);
}
.cauldron-command-palette .cp-empty {
  margin: 14px 12px;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
}
.cauldron-command-palette .cp-empty:empty {
  margin: 0;
}
.cauldron-command-palette .cp-keys {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 8px 12px 4px;
  font-size: var(--cauldron-size-1);
  color: var(--cauldron-c-ink);
}
.cauldron-command-palette .cp-keys kbd {
  margin-left: 6px;
}
.cauldron-command-palette .cp-keys kbd:first-child {
  margin-left: 0;
}
/* The "/" key cap is drawn, not typed: a lone slash is a single thin glyph
   that reads as a smudge at keycap size. */
.cauldron-command-palette .cp-hint {
  display: inline-grid;
  place-items: center;
  padding: 3px 6px;
}
.cauldron-command-palette .cp-hint svg {
  width: 0.8em;
  height: 0.8em;
  display: block;
}
.cauldron-command-palette [hidden] {
  display: none !important;
}`,
    `
// Filters the list as you type, moves with the arrow keys, opens with Enter,
// clears with Escape, and "/" jumps to the search from anywhere on the page.
for (const panel of document.querySelectorAll('[data-cp]')) {
  const input = panel.querySelector('input');
  const list = panel.querySelector('[role="listbox"]');
  const items = [...panel.querySelectorAll('.cp-item')];
  const groups = [...panel.querySelectorAll('.cp-group')];
  const empty = panel.querySelector('.cp-empty');
  const uid = Math.random().toString(36).slice(2, 8);
  list.id = 'cp-list-' + uid;
  items.forEach((item, i) => (item.id = 'cp-' + uid + '-' + i));
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'true');
  panel.querySelector('.cp-hint').hidden = false;
  panel.querySelector('.cp-keys').hidden = false;
  let active = 0;
  const visible = () => items.filter((item) => !item.hidden);
  // Scrolling the active item into view is a response to a person moving the
  // selection. Doing it during setup yanked the page down to a palette inserted
  // below the fold, before anyone had touched it.
  const mark = (followActive = false) => {
    const shown = visible();
    active = Math.max(0, Math.min(active, shown.length - 1));
    items.forEach((item) => {
      const on = item === shown[active];
      item.classList.toggle('cp-active', on);
      item.setAttribute('aria-selected', String(on));
    });
    if (shown[active]) {
      input.setAttribute('aria-activedescendant', shown[active].id);
      if (followActive) shown[active].scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const filter = () => {
    const words = input.value.toLowerCase().trim().split(/\\s+/).filter(Boolean);
    for (const item of items) {
      const text = (item.textContent + ' ' + (item.dataset.keywords || '')).toLowerCase();
      item.hidden = !words.every((word) => text.includes(word));
    }
    for (const group of groups) {
      let next = group.nextElementSibling;
      let any = false;
      while (next && !next.classList.contains('cp-group')) {
        if (next.classList.contains('cp-item') && !next.hidden) any = true;
        next = next.nextElementSibling;
      }
      group.hidden = !any;
    }
    const message = visible().length ? '' : 'No matches. Try “pricing” or “contact”.';
    if (empty.textContent !== message) empty.textContent = message;
    active = 0;
    mark(true);
  };
  input.addEventListener('input', filter);
  input.addEventListener('keydown', (event) => {
    const shown = visible();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!shown.length) return;
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      mark(true);
    } else if (event.key === 'Enter') {
      if (shown[active]) {
        event.preventDefault();
        shown[active].click();
      }
    } else if (event.key === 'Escape') {
      input.value = '';
      filter();
    }
  });
  items.forEach((item) =>
    item.addEventListener('mousemove', () => {
      const index = visible().indexOf(item);
      if (index !== active) {
        active = index;
        mark();
      }
    }),
  );
  document.addEventListener('keydown', (event) => {
    const typing = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
    if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      input.focus();
    }
  });
  mark(); // selection and ARIA only: a palette inserted below the fold must not
  // scroll the page before anyone has used it.
}
`,
  ),

  cataloguePiece(
    'stepper',
    'Process Stepper',
    'Sections',
    'An interactive four-stage process with a live progress track and keyboard navigation.',
    `<div class="sp-wrap" data-sp>
  <h2 class="sp-head">How a project runs</h2>
  <ol class="sp-track">
    <li class="sp-step sp-done">
      <button type="button" class="sp-trigger" data-step="0" data-detail="Align on goals, target audience, page map, and project scope.">
        <span class="sp-dot" aria-hidden="true">✓</span>
        <b>Discovery</b>
        <small>Goals, audience, scope</small>
      </button>
    </li>
    <li class="sp-step sp-done">
      <button type="button" class="sp-trigger" data-step="1" data-detail="Set typography, colour contrast tokens, surface depth, and layout rules.">
        <span class="sp-dot" aria-hidden="true">✓</span>
        <b>Direction</b>
        <small>Type, colour, layout</small>
      </button>
    </li>
    <li class="sp-step sp-now">
      <button type="button" class="sp-trigger" data-step="2" aria-current="step" data-detail="Assemble portable Astro components, responsive grids, and clean markup.">
        <span class="sp-dot" aria-hidden="true">3</span>
        <b>Build</b>
        <small>Real pages in Astro</small>
      </button>
    </li>
    <li class="sp-step">
      <button type="button" class="sp-trigger" data-step="3" data-detail="Audit accessibility, contrast, mobile overflow, and publish to production.">
        <span class="sp-dot" aria-hidden="true">4</span>
        <b>Launch</b>
        <small>Checks, then live</small>
      </button>
    </li>
  </ol>
  <p class="sp-detail" aria-live="polite">Assemble portable Astro components, responsive grids, and clean markup.</p>
</div>`,
    `.cauldron-stepper {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-stepper .sp-wrap {
  max-width: 920px;
  margin: 0 auto;
}
.cauldron-stepper .sp-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.8rem, 4vw, var(--cauldron-size-7));
  color: var(--cauldron-c-ink);
  margin: 0 0 var(--cauldron-space-7);
  font-weight: 700;
  text-align: center;
}
.cauldron-stepper .sp-track {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--cauldron-space-4);
  position: relative;
}
.cauldron-stepper .sp-track::before {
  content: '';
  position: absolute;
  top: 22px;
  left: 12%;
  right: 12%;
  height: 3px;
  background: linear-gradient(90deg, var(--cauldron-c-primary) 0 var(--sp-progress, 66%), var(--cauldron-c-line) var(--sp-progress, 66%) 100%);
  border-radius: 3px;
}
.cauldron-stepper .sp-step {
  position: relative;
  display: flex;
  justify-content: center;
}
.cauldron-stepper .sp-trigger {
  appearance: none;
  background: transparent;
  border: 0;
  padding: 0 4px 6px;
  border-radius: var(--cauldron-radius-control, 10px);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  cursor: pointer;
  color: inherit;
  font: inherit;
  transition: transform var(--cauldron-motion-quick, 180ms) ease;
}
.cauldron-stepper .sp-trigger:hover {
  transform: translateY(-2px);
}
.cauldron-stepper .sp-trigger:focus-visible {
  outline: 2px solid var(--cauldron-c-primary);
  outline-offset: 4px;
}
.cauldron-stepper .sp-dot {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--cauldron-c-surface);
  border: 3px solid var(--cauldron-c-line);
  color: var(--cauldron-c-muted);
  font-weight: 700;
  z-index: 1;
  transition:
    background-color var(--cauldron-motion-quick, 180ms) ease,
    border-color var(--cauldron-motion-quick, 180ms) ease,
    box-shadow var(--cauldron-motion-quick, 180ms) ease,
    color var(--cauldron-motion-quick, 180ms) ease;
}
.cauldron-stepper .sp-done .sp-dot {
  background: var(--cauldron-c-primary);
  border-color: var(--cauldron-c-primary);
  color: var(--on-primary);
}
.cauldron-stepper .sp-now .sp-dot {
  background: var(--cauldron-c-surface);
  border-color: var(--cauldron-c-primary);
  color: var(--cauldron-c-primary-deep, var(--cauldron-c-ink));
  box-shadow: 0 0 0 6px color-mix(in srgb, var(--cauldron-c-primary) 18%, transparent);
}
.cauldron-stepper .sp-trigger b {
  font-family: var(--cauldron-font-display);
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-4);
  margin-top: var(--cauldron-space-2);
}
.cauldron-stepper .sp-trigger small {
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
}
.cauldron-stepper .sp-detail {
  margin: var(--cauldron-space-6) auto 0;
  max-width: 560px;
  padding: var(--cauldron-space-3) var(--cauldron-space-4);
  border-radius: var(--cauldron-radius-card, 12px);
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-2);
  text-align: center;
  line-height: 1.5;
}
@media (max-width: 768px) {
  .cauldron-stepper .sp-track {
    grid-template-columns: 1fr 1fr;
    row-gap: var(--cauldron-space-6);
  }
  .cauldron-stepper .sp-track::before {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-stepper .sp-trigger,
  .cauldron-stepper .sp-dot {
    transition: none;
  }
  .cauldron-stepper .sp-trigger:hover {
    transform: none;
  }
}`,
    `
// Switches active stage on click or Left/Right arrows and syncs the progress line.
for (const wrap of document.querySelectorAll('.cauldron-stepper [data-sp]')) {
  if (wrap.dataset.ready) continue;
  wrap.dataset.ready = '1';
  const track = wrap.querySelector('.sp-track');
  const steps = [...wrap.querySelectorAll('.sp-step')];
  const triggers = [...wrap.querySelectorAll('.sp-trigger')];
  const detail = wrap.querySelector('.sp-detail');
  const select = (index) => {
    const active = Math.max(0, Math.min(steps.length - 1, index));
    const pct = Math.round((active / Math.max(1, steps.length - 1)) * 100);
    if (track) track.style.setProperty('--sp-progress', pct + '%');
    steps.forEach((step, i) => {
      step.classList.toggle('sp-done', i < active);
      step.classList.toggle('sp-now', i === active);
      const btn = triggers[i];
      const dot = step.querySelector('.sp-dot');
      if (btn) {
        if (i === active) btn.setAttribute('aria-current', 'step');
        else btn.removeAttribute('aria-current');
      }
      if (dot) dot.textContent = i < active ? '✓' : String(i + 1);
    });
    const text = triggers[active]?.dataset.detail || '';
    if (detail && text) detail.textContent = text;
  };
  triggers.forEach((btn, i) => {
    btn.addEventListener('click', () => select(i));
    btn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const next = (i + (event.key === 'ArrowRight' ? 1 : -1) + triggers.length) % triggers.length;
        select(next);
        triggers[next]?.focus();
      }
    });
  });
}
`,
  ),

  cataloguePiece(
    'marquee-strip',
    'Marquee Strip',
    'Text effects',
    'Two counter-scrolling rows — client wordmarks and discipline pills, with hover pause and a keyboard pause toggle.',
    `<div class="mq-wrap" data-mq aria-label="Clients and disciplines">
  <div class="mq-bar">
    <span class="mq-label">Selected clients &amp; disciplines</span>
    <button type="button" class="mq-toggle" data-mq-toggle>Pause motion</button>
  </div>
  <div class="mq-row"><div class="mq-track mq-left">
    <span class="mq-group"><span class="mq-mark">Harbour&amp;Co</span><span class="mq-mark mq-serif">Solstice</span><span class="mq-mark">NORTHPIER</span><span class="mq-mark mq-serif">Kestrel</span><span class="mq-mark">Loom/Kiln</span><span class="mq-mark mq-serif">Meridian</span></span>
    <span class="mq-group" aria-hidden="true"><span class="mq-mark">Harbour&amp;Co</span><span class="mq-mark mq-serif">Solstice</span><span class="mq-mark">NORTHPIER</span><span class="mq-mark mq-serif">Kestrel</span><span class="mq-mark">Loom/Kiln</span><span class="mq-mark mq-serif">Meridian</span></span>
  </div></div>
  <div class="mq-row"><div class="mq-track mq-right">
    <span class="mq-group"><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Identity</span><span class="mq-pill">Web</span><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Editorial</span><span class="mq-pill">Motion</span><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Packaging</span><span class="mq-pill">Type</span></span>
    <span class="mq-group" aria-hidden="true"><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Identity</span><span class="mq-pill">Web</span><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Editorial</span><span class="mq-pill">Motion</span><span class="mq-pill"><span class="mq-star" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 3.4 13.9 10.1 20.6 12 13.9 13.9 12 20.6 10.1 13.9 3.4 12 10.1 10.1Z"/></svg></span>Packaging</span><span class="mq-pill">Type</span></span>
  </div></div>
</div>`,
    `.cauldron-marquee-strip {
  background: var(--cauldron-c-primary);
  padding: var(--cauldron-space-7) 0 var(--cauldron-space-8);
  overflow: hidden;
}
.cauldron-marquee-strip .mq-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--cauldron-space-5);
}
.cauldron-marquee-strip .mq-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--cauldron-space-3);
  padding: 0 var(--cauldron-space-6);
}
.cauldron-marquee-strip .mq-label {
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--on-primary);
}
.cauldron-marquee-strip .mq-toggle {
  appearance: none;
  border: 1px solid color-mix(in srgb, var(--on-primary) 35%, transparent);
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border-radius: 999px;
  padding: 5px 14px;
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.16s ease, box-shadow 0.16s ease;
}
.cauldron-marquee-strip .mq-toggle:hover {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.16);
}
.cauldron-marquee-strip .mq-toggle:focus-visible {
  outline: 2px solid var(--on-primary);
  outline-offset: 2px;
}
.cauldron-marquee-strip .mq-row {
  overflow: hidden;
  /* Hard-clipped, not faded: a vignette washes out both a word and a pill's own
     background as they leave, which drops the pair to 4:1 at the edges. */
}
.cauldron-marquee-strip .mq-track {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  will-change: transform;
}
.cauldron-marquee-strip .mq-group {
  display: inline-flex;
  align-items: center;
  gap: var(--cauldron-space-6);
  padding-right: var(--cauldron-space-6);
}
.cauldron-marquee-strip .mq-left {
  animation: mq-left 26s linear infinite;
}
.cauldron-marquee-strip .mq-right {
  animation: mq-right 30s linear infinite;
}
.cauldron-marquee-strip .mq-row:hover .mq-track,
.cauldron-marquee-strip .mq-wrap.is-paused .mq-track {
  animation-play-state: paused;
}
.cauldron-marquee-strip .mq-mark {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-6);
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--on-primary);
}
.cauldron-marquee-strip .mq-mark.mq-serif {
  font-family: var(--cauldron-font-display);
  font-style: italic;
  font-weight: 600;
}
.cauldron-marquee-strip .mq-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  font-size: var(--cauldron-size-3);
  font-weight: 700;
  color: var(--cauldron-c-ink);
  background: var(--cauldron-c-surface);
  padding: 10px 20px;
  border-radius: 999px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  transition: transform 0.2s ease;
}
.cauldron-marquee-strip .mq-pill:hover {
  transform: translateY(-2px);
}
.cauldron-marquee-strip .mq-star svg {
  width: 0.8em;
  height: 0.8em;
  display: block;
}
@keyframes mq-left {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-50%);
  }
}
@keyframes mq-right {
  from {
    transform: translateX(-50%);
  }
  to {
    transform: translateX(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-marquee-strip .mq-left, .cauldron-marquee-strip .mq-right {
    animation: none;
  }
  .cauldron-marquee-strip .mq-toggle, .cauldron-marquee-strip .mq-pill {
    transition: none;
  }
}`,
    `for (const root of document.querySelectorAll('.cauldron-marquee-strip [data-mq]')) {
  const btn = root.querySelector('[data-mq-toggle]');
  if (!btn || btn.dataset.mqBound) continue;
  btn.dataset.mqBound = '1';
  btn.addEventListener('click', () => {
    const paused = root.classList.toggle('is-paused');
    btn.textContent = paused ? 'Resume motion' : 'Pause motion';
  });
}`,
  ),

  cataloguePiece(
    'aurora-field',
    'Aurora Field',
    'Backgrounds',
    'A dark field with drifting, cursor-responsive aurora light and a crisp headline.',
    `<div class="af-stage">
  <div class="af-parallax" aria-hidden="true"><div class="af-aurora"></div></div>
  <div class="af-content">
    <h2>Light, moving softly.</h2>
    <p>Layered gradients drift behind the type.</p>
  </div>
</div>`,
    `.cauldron-aurora-field {
  background: #07080c;
  padding: 0;
}
.cauldron-aurora-field .af-stage {
  --ax: 0px;
  --ay: 0px;
  position: relative;
  overflow: hidden;
  flex: 1 0 auto;
  padding: var(--cauldron-space-10) var(--cauldron-space-6);
  min-height: 340px;
  display: grid;
  place-items: center;
}
.cauldron-aurora-field .af-parallax {
  position: absolute;
  inset: 0;
  transform: translate3d(var(--ax), var(--ay), 0);
  transition: transform 280ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-aurora-field .af-aurora {
  position: absolute;
  inset: -40%;
  background: radial-gradient(40% 55% at 30% 35%, color-mix(in srgb, var(--cauldron-c-primary) 55%, transparent) 0%, transparent 70%), radial-gradient(45% 60% at 72% 60%, color-mix(in srgb, var(--cauldron-c-accent, var(--cauldron-c-primary)) 42%, transparent) 0%, transparent 72%), radial-gradient(35% 45% at 55% 25%, color-mix(in srgb, var(--cauldron-c-primary-deep, var(--cauldron-c-primary)) 45%, transparent) 0%, transparent 70%);
  filter: blur(46px);
  animation: af-drift 16s ease-in-out infinite alternate;
}
/* Scrim: the aurora drifts bright behind the type, so the copy sits on its own
   dark wash rather than on whatever phase the light happens to be in. */
.cauldron-aurora-field .af-content {
  position: relative;
  text-align: center;
  max-width: 700px;
  padding: var(--cauldron-space-7) var(--cauldron-space-6);
  border-radius: 50% / 40%;
  /* Soft, multi-stop scrim: a single hard stop reads as a grey box over the light. */
  background: radial-gradient(58% 58% at 50% 50%, rgba(7, 8, 12, 0.82) 0%, rgba(7, 8, 12, 0.66) 38%, rgba(7, 8, 12, 0.32) 66%, rgba(7, 8, 12, 0) 88%);
}
.cauldron-aurora-field .af-content h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2.2rem, 5.5vw, var(--cauldron-size-8));
  color: #f4f5f8;
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
}
.cauldron-aurora-field .af-content p {
  color: #b9bdc9;
  font-size: var(--cauldron-size-3);
  margin: 0;
}
@keyframes af-drift {
  from {
    transform: translate3d(-4%, -2%, 0) rotate(-3deg);
  }
  to {
    transform: translate3d(4%, 3%, 0) rotate(3deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-aurora-field .af-aurora {
    animation: none;
  }
  .cauldron-aurora-field .af-parallax {
    transition: none;
    transform: none;
  }
}`,
    `
// Subtle cursor parallax across the aurora field when reduced-motion is off.
const afReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const stage of document.querySelectorAll('.cauldron-aurora-field .af-stage')) {
  if (stage.dataset.ready || afReduced) continue;
  stage.dataset.ready = '1';
  stage.addEventListener('pointermove', (event) => {
    const r = stage.getBoundingClientRect();
    const nx = (event.clientX - r.left) / Math.max(1, r.width) - 0.5;
    const ny = (event.clientY - r.top) / Math.max(1, r.height) - 0.5;
    stage.style.setProperty('--ax', (nx * -26).toFixed(1) + 'px');
    stage.style.setProperty('--ay', (ny * -18).toFixed(1) + 'px');
  });
  stage.addEventListener('pointerleave', () => {
    stage.style.setProperty('--ax', '0px');
    stage.style.setProperty('--ay', '0px');
  });
}
`,
  ),

  cataloguePiece(
    'dot-matrix',
    'Dot Matrix',
    'Backgrounds',
    'A fading dot grid with a cursor-tracked glow and a centred statement.',
    `<div class="dm-stage">
  <div class="dm-dots" aria-hidden="true"></div>
  <div class="dm-glow" aria-hidden="true"></div>
  <div class="dm-content">
    <h2>Precision, dot by dot.</h2>
    <p>A radial dot field that fades to the edges.</p>
  </div>
</div>`,
    `.cauldron-dot-matrix {
  background: var(--cauldron-c-bg);
  padding: 0;
}
.cauldron-dot-matrix .dm-stage {
  --dx: 50%;
  --dy: 42%;
  position: relative;
  overflow: hidden;
  padding: var(--cauldron-space-10) var(--cauldron-space-6);
  min-height: 320px;
  display: grid;
  place-items: center;
}
.cauldron-dot-matrix .dm-dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(color-mix(in srgb, var(--cauldron-c-ink) 34%, transparent) 1.4px, transparent 1.5px);
  background-size: 22px 22px;
  -webkit-mask-image: radial-gradient(70% 70% at var(--dx) var(--dy), #000 30%, transparent 78%);
  mask-image: radial-gradient(70% 70% at var(--dx) var(--dy), #000 30%, transparent 78%);
}
.cauldron-dot-matrix .dm-glow {
  position: absolute;
  left: var(--dx);
  top: var(--dy);
  width: 440px;
  height: 300px;
  transform: translate(-50%, -50%);
  background: radial-gradient(closest-side, color-mix(in srgb, var(--cauldron-c-primary) 28%, transparent), transparent);
  filter: blur(10px);
  transition: left 220ms ease-out, top 220ms ease-out;
}
.cauldron-dot-matrix .dm-content {
  position: relative;
  text-align: center;
  max-width: 640px;
}
.cauldron-dot-matrix .dm-content h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 5vw, var(--cauldron-size-7));
  color: var(--cauldron-c-ink);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
}
.cauldron-dot-matrix .dm-content p {
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-3);
  margin: 0;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-dot-matrix .dm-glow {
    transition: none;
  }
}`,
    `
// Moves the dot-field spotlight toward the pointer and recentres on leave.
const dmReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const stage of document.querySelectorAll('.cauldron-dot-matrix .dm-stage')) {
  if (stage.dataset.ready || dmReduced) continue;
  stage.dataset.ready = '1';
  stage.addEventListener('pointermove', (event) => {
    const r = stage.getBoundingClientRect();
    const x = ((event.clientX - r.left) / Math.max(1, r.width)) * 100;
    const y = ((event.clientY - r.top) / Math.max(1, r.height)) * 100;
    stage.style.setProperty('--dx', x.toFixed(1) + '%');
    stage.style.setProperty('--dy', y.toFixed(1) + '%');
  });
  stage.addEventListener('pointerleave', () => {
    stage.style.setProperty('--dx', '50%');
    stage.style.setProperty('--dy', '42%');
  });
}
`,
  ),

  cataloguePiece(
    'grain-gradient',
    'Grain Gradient',
    'Backgrounds',
    'A rich gradient wash with drifting orbs, subtle pointer parallax, and a fine film-grain texture.',
    `<div class="gg-stage" data-gg>
  <div class="gg-orb gg-orb-a" aria-hidden="true"></div>
  <div class="gg-orb gg-orb-b" aria-hidden="true"></div>
  <div class="gg-grain" aria-hidden="true"></div>
  <div class="gg-content">
    <span class="gg-tag">New collection</span>
    <h2>Warmth you can feel.</h2>
    <p>A gradient wash with a tactile grain.</p>
  </div>
</div>`,
    `.cauldron-grain-gradient {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
  padding: 0;
  background: var(--cauldron-c-bg);
}
.cauldron-grain-gradient .gg-stage {
  --gx: 0px;
  --gy: 0px;
  position: relative;
  overflow: hidden;
  flex: 1 0 auto;
  padding: var(--cauldron-space-10) var(--cauldron-space-6);
  min-height: 320px;
  display: grid;
  place-items: center;
  background: linear-gradient(155deg, var(--cauldron-c-primary), color-mix(in srgb, var(--cauldron-c-primary) 80%, var(--cauldron-c-primary-deep, var(--cauldron-c-primary))));
}
.cauldron-grain-gradient .gg-orb {
  position: absolute;
  border-radius: 50%;
  pointer-events: none;
  filter: blur(48px);
}
.cauldron-grain-gradient .gg-orb-a {
  width: 320px;
  height: 320px;
  top: -90px;
  left: -40px;
  background: color-mix(in srgb, var(--cauldron-c-primary) 75%, var(--cauldron-c-primary-deep, var(--cauldron-c-primary)));
  opacity: 0.22;
  transform: translate(var(--gx), var(--gy));
  transition: transform 0.35s ease-out;
}
.cauldron-grain-gradient .gg-orb-b {
  width: 340px;
  height: 340px;
  right: -60px;
  bottom: -100px;
  background: color-mix(in srgb, var(--cauldron-c-primary) 75%, var(--cauldron-c-primary-deep, var(--cauldron-c-primary)));
  opacity: 0.2;
  transform: translate(calc(var(--gx) * -0.7), calc(var(--gy) * -0.7));
  transition: transform 0.35s ease-out;
}
.cauldron-grain-gradient .gg-grain {
  position: absolute;
  inset: 0;
  opacity: 0.16;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
.cauldron-grain-gradient .gg-content {
  position: relative;
  text-align: center;
  max-width: 640px;
}
.cauldron-grain-gradient .gg-tag {
  display: inline-block;
  padding: 5px 14px;
  border-radius: 999px;
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  margin-bottom: var(--cauldron-space-4);
  font-weight: 700;
}
.cauldron-grain-gradient .gg-content h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 5vw, var(--cauldron-size-8));
  color: var(--on-primary);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
}
.cauldron-grain-gradient .gg-content p {
  color: var(--on-primary);
  font-size: var(--cauldron-size-3);
  margin: 0;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-grain-gradient .gg-orb-a,
  .cauldron-grain-gradient .gg-orb-b {
    transform: none;
    transition: none;
  }
}`,
    `const reduceGg = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reduceGg) {
  for (const stage of document.querySelectorAll('.cauldron-grain-gradient [data-gg]')) {
    if (stage.dataset.ggBound) continue;
    stage.dataset.ggBound = '1';
    stage.addEventListener('pointermove', (e) => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dx = ((e.clientX - r.left) / r.width - 0.5) * 28;
      const dy = ((e.clientY - r.top) / r.height - 0.5) * 22;
      stage.style.setProperty('--gx', dx.toFixed(1) + 'px');
      stage.style.setProperty('--gy', dy.toFixed(1) + 'px');
    });
    stage.addEventListener('pointerleave', () => {
      stage.style.setProperty('--gx', '0px');
      stage.style.setProperty('--gy', '0px');
    });
  }
}`,
  ),

  // ── Cards ─────────────────────────────────────────────────────────────────
  cataloguePiece(
    'spotlight-card',
    'Spotlight Card',
    'Cards',
    'A card lit by a live cursor spotlight and a gleaming gradient rim.',
    `<div class="sc-card">
  <div class="sc-light" aria-hidden="true"></div>
  <div class="sc-border" aria-hidden="true"></div>
  <span class="sc-tag">Featured</span>
  <h3>Everything in its place.</h3>
  <p>A radial highlight, a responsive rim glow, and smooth micro-elevation.</p>
  <a class="sc-link" href="/about/">Learn more<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg></a>
</div>`,
    `.cauldron-spotlight-card {
  background: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  display: grid;
  place-items: center;
}
.cauldron-spotlight-card .sc-card {
  --mx: 22%;
  --my: 0%;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  width: min(420px, 100%);
  padding: var(--cauldron-space-7);
  border-radius: var(--cauldron-radius-card, 20px);
  background: var(--cauldron-c-surface);
  box-shadow: 0 18px 50px color-mix(in srgb, var(--cauldron-c-ink) 16%, transparent);
  transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms ease;
}
.cauldron-spotlight-card .sc-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 26px 64px color-mix(in srgb, var(--cauldron-c-ink) 24%, transparent);
}
.cauldron-spotlight-card .sc-light {
  position: absolute;
  inset: 0;
  z-index: -1;
  background: radial-gradient(420px 300px at var(--mx) var(--my), color-mix(in srgb, var(--cauldron-c-primary) 28%, transparent), transparent 64%);
}
.cauldron-spotlight-card .sc-border {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1.5px;
  background: radial-gradient(280px 280px at var(--mx) var(--my), var(--cauldron-c-accent, var(--cauldron-c-primary)), color-mix(in srgb, var(--cauldron-c-primary) 45%, transparent) 48%, transparent 80%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0);
  pointer-events: none;
}
.cauldron-spotlight-card .sc-tag {
  display: inline-block;
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  font-weight: 700;
  color: var(--cauldron-c-primary-deep, var(--cauldron-c-ink));
  margin-bottom: var(--cauldron-space-3);
}
.cauldron-spotlight-card .sc-card h3 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-6);
  color: var(--cauldron-c-ink);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
}
.cauldron-spotlight-card .sc-card p {
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
  margin: 0 0 var(--cauldron-space-5);
}
.cauldron-spotlight-card .sc-link {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  font-weight: 600;
  text-decoration: none;
  font-size: var(--cauldron-size-2);
}
.cauldron-spotlight-card .sc-link svg {
  width: 1em;
  height: 1em;
  display: block;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-spotlight-card .sc-link:hover svg {
  transform: translateX(4px);
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-spotlight-card .sc-card,
  .cauldron-spotlight-card .sc-link svg {
    transition: none;
  }
  .cauldron-spotlight-card .sc-card:hover,
  .cauldron-spotlight-card .sc-link:hover svg {
    transform: none;
  }
}`,
    `
// Tracks the pointer inside each card so the radial spotlight and rim glow follow smoothly.
const scReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const card of document.querySelectorAll('.cauldron-spotlight-card .sc-card')) {
  if (card.dataset.ready || scReduced) continue;
  card.dataset.ready = '1';
  card.addEventListener('pointermove', (event) => {
    const r = card.getBoundingClientRect();
    const x = ((event.clientX - r.left) / Math.max(1, r.width)) * 100;
    const y = ((event.clientY - r.top) / Math.max(1, r.height)) * 100;
    card.style.setProperty('--mx', x.toFixed(1) + '%');
    card.style.setProperty('--my', y.toFixed(1) + '%');
  });
  card.addEventListener('pointerleave', () => {
    card.style.setProperty('--mx', '22%');
    card.style.setProperty('--my', '0%');
  });
}
`,
  ),

  cataloguePiece(
    'bento-grid',
    'Bento Grid',
    'Cards',
    'An interactive bento of mixed-size cells — hover glows, animated metric bars, and clean hierarchy.',
    `<div class="bg-grid">
  <div class="bg-cell bg-stat"><span class="bg-num">98%</span><span class="bg-lab">On-time delivery</span></div>
  <div class="bg-cell bg-quote"><p>“The calmest launch we've ever had.”</p><span>— Ada, Northcote</span></div>
  <div class="bg-cell bg-glow"><div class="bg-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><span class="bg-up">▲ 3× faster pages</span><h3>One system, every screen.</h3></div>
  <div class="bg-cell bg-list"><span class="bg-lab">Included</span><ul><li>Design tokens</li><li>Responsive layout</li><li>Accessible by default</li></ul></div>
</div>`,
    `.cauldron-bento-grid {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-6) var(--cauldron-space-6);
}
.cauldron-bento-grid .bg-grid {
  max-width: 900px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-auto-rows: 150px;
  gap: var(--cauldron-space-4);
  grid-template-areas: "glow quote quote" "glow stat list";
}
.cauldron-bento-grid .bg-stat {
  grid-area: stat;
}
.cauldron-bento-grid .bg-quote {
  grid-area: quote;
}
.cauldron-bento-grid .bg-glow {
  grid-area: glow;
}
.cauldron-bento-grid .bg-list {
  grid-area: list;
}
.cauldron-bento-grid .bg-cell {
  --bx: 50%;
  --by: 50%;
  position: relative;
  border-radius: var(--cauldron-radius-card, 18px);
  padding: var(--cauldron-space-5);
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-surface);
  overflow: hidden;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), border-color 200ms ease;
}
.cauldron-bento-grid .bg-cell::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(240px 180px at var(--bx) var(--by), color-mix(in srgb, var(--cauldron-c-primary) 16%, transparent), transparent 70%);
  transition: opacity 200ms ease;
}
.cauldron-bento-grid .bg-cell:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 45%, var(--cauldron-c-line));
}
.cauldron-bento-grid .bg-cell:hover::after {
  opacity: 1;
}
.cauldron-bento-grid .bg-stat {
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.cauldron-bento-grid .bg-num {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-8);
  font-weight: 700;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  line-height: 1;
}
.cauldron-bento-grid .bg-lab {
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--cauldron-c-muted);
  margin-top: var(--cauldron-space-2);
}
.cauldron-bento-grid .bg-quote {
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.cauldron-bento-grid .bg-quote p {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-5);
  color: var(--cauldron-c-ink);
  margin: 0 0 var(--cauldron-space-2);
  font-style: italic;
}
.cauldron-bento-grid .bg-quote span {
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
}
.cauldron-bento-grid .bg-bars {
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 64px;
  margin-bottom: auto;
}
.cauldron-bento-grid .bg-bars i {
  flex: 1;
  border-radius: 4px 4px 0 0;
  background: color-mix(in srgb, var(--on-primary) 32%, transparent);
  transform-origin: bottom;
  animation: bg-rise 700ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.cauldron-bento-grid .bg-bars i:nth-child(1) {
  height: 30%;
  animation-delay: 0ms;
}
.cauldron-bento-grid .bg-bars i:nth-child(2) {
  height: 48%;
  animation-delay: 80ms;
}
.cauldron-bento-grid .bg-bars i:nth-child(3) {
  height: 40%;
  animation-delay: 160ms;
}
.cauldron-bento-grid .bg-bars i:nth-child(4) {
  height: 70%;
  animation-delay: 240ms;
}
.cauldron-bento-grid .bg-bars i:nth-child(5) {
  height: 100%;
  background: var(--on-primary);
  animation-delay: 320ms;
}
@keyframes bg-rise {
  from {
    transform: scaleY(0.15);
  }
  to {
    transform: scaleY(1);
  }
}
.cauldron-bento-grid .bg-up {
  display: inline-block;
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  color: var(--on-primary);
  background: color-mix(in srgb, var(--off-primary) 22%, transparent);
  padding: 4px 10px;
  border-radius: 999px;
  margin: var(--cauldron-space-3) 0 var(--cauldron-space-2);
  align-self: flex-start;
}
.cauldron-bento-grid .bg-glow {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  background: linear-gradient(160deg, var(--cauldron-c-primary), color-mix(in srgb, var(--cauldron-c-primary) 80%, var(--cauldron-c-primary-deep, var(--cauldron-c-primary))));
  border: none;
}
.cauldron-bento-grid .bg-glow::after {
  background: radial-gradient(240px 180px at var(--bx) var(--by), color-mix(in srgb, var(--on-primary) 20%, transparent), transparent 70%);
}
.cauldron-bento-grid .bg-glow h3 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-6);
  color: var(--on-primary);
  margin: 0;
  font-weight: 700;
}
.cauldron-bento-grid .bg-list ul {
  margin: var(--cauldron-space-2) 0 0;
  padding-left: 1.1em;
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-2);
  line-height: 1.7;
}
@media (max-width: 768px) {
  .cauldron-bento-grid .bg-grid {
    grid-template-columns: 1fr;
    grid-auto-rows: auto;
    grid-template-areas: none;
  }
  .cauldron-bento-grid .bg-cell {
    grid-area: auto;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-bento-grid .bg-bars i {
    animation: none;
  }
  .cauldron-bento-grid .bg-cell,
  .cauldron-bento-grid .bg-cell::after {
    transition: none;
  }
  .cauldron-bento-grid .bg-cell:hover {
    transform: none;
  }
}`,
    `
// Paints a subtle cursor spotlight inside each hovered bento cell.
const bgReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const cell of document.querySelectorAll('.cauldron-bento-grid .bg-cell')) {
  if (cell.dataset.ready || bgReduced) continue;
  cell.dataset.ready = '1';
  cell.addEventListener('pointermove', (event) => {
    const r = cell.getBoundingClientRect();
    const x = ((event.clientX - r.left) / Math.max(1, r.width)) * 100;
    const y = ((event.clientY - r.top) / Math.max(1, r.height)) * 100;
    cell.style.setProperty('--bx', x.toFixed(1) + '%');
    cell.style.setProperty('--by', y.toFixed(1) + '%');
  });
}
`,
  ),

  cataloguePiece(
    'holo-card',
    'Holo Card',
    'Cards',
    'An iridescent 3D holographic card with pointer tilt and an interactive foil glint.',
    `<div class="hc-wrap">
  <div class="hc-card">
    <div class="hc-shine" aria-hidden="true"></div>
    <span class="hc-chip">MEMBER</span>
    <h3>The Studio Pass</h3>
    <p>Early access, source files, and the monthly critique.</p>
  </div>
</div>`,
    `.cauldron-holo-card {
  background: color-mix(in srgb, var(--cauldron-c-primary) 12%, #0a0b12);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  display: grid;
  place-items: center;
}
.cauldron-holo-card .hc-wrap {
  perspective: 900px;
  width: min(420px, 100%);
}
.cauldron-holo-card .hc-card {
  --rx: 0deg;
  --ry: 0deg;
  --hx: 50%;
  --hy: 50%;
  position: relative;
  overflow: hidden;
  width: 100%;
  padding: var(--cauldron-space-7);
  border-radius: var(--cauldron-radius-card, 22px);
  color: #fff;
  background: conic-gradient(from 210deg at 30% 30%, #ff6ad5, #c774e8, #ad8cff, #8795e8, #94d0ff, #8af5c8, #ffe58a, #ff9a8a, #ff6ad5);
  box-shadow: 0 0 0 1.5px rgba(255,255,255,0.55) inset, 0 26px 70px rgba(120, 80, 255, 0.45);
  transform: rotateX(var(--rx)) rotateY(var(--ry));
  transform-style: preserve-3d;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 240ms ease;
}
.cauldron-holo-card .hc-card::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(20,16,40,0.64) 0%, rgba(20,16,40,0.68) 45%, rgba(20,16,40,0.82) 100%);
}
.cauldron-holo-card .hc-shine {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(280px 220px at var(--hx) var(--hy), rgba(255,255,255,0.34), transparent 62%),
    linear-gradient(115deg, transparent 32%, rgba(255,255,255,0.24) 46%, rgba(255,255,255,0.06) 54%, transparent 68%);
  background-size: 100% 100%, 260% 100%;
  mix-blend-mode: overlay;
  animation: hc-sheen 5s ease-in-out infinite;
  pointer-events: none;
}
.cauldron-holo-card .hc-chip {
  position: relative;
  display: inline-block;
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.24em;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.4);
  margin-bottom: var(--cauldron-space-5);
}
.cauldron-holo-card .hc-card h3 {
  position: relative;
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-6);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
}
.cauldron-holo-card .hc-card p {
  position: relative;
  color: #ffffff;
  font-size: var(--cauldron-size-3);
  line-height: 1.5;
  margin: 0;
}
@keyframes hc-sheen {
  0%, 100% {
    background-position: 50% 50%, 0% 50%;
  }
  50% {
    background-position: 50% 50%, 100% 50%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-holo-card .hc-shine {
    animation: none;
  }
  .cauldron-holo-card .hc-card {
    transition: none;
    transform: none;
  }
}`,
    `
// Applies smooth 3D pointer tilt and foil glint tracking across each holo card.
const hcReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const card of document.querySelectorAll('.cauldron-holo-card .hc-card')) {
  if (card.dataset.ready || hcReduced) continue;
  card.dataset.ready = '1';
  card.addEventListener('pointermove', (event) => {
    const r = card.getBoundingClientRect();
    const px = (event.clientX - r.left) / Math.max(1, r.width);
    const py = (event.clientY - r.top) / Math.max(1, r.height);
    const ry = (px - 0.5) * 18;
    const rx = (0.5 - py) * 14;
    card.style.setProperty('--rx', Math.max(-11, Math.min(11, rx)).toFixed(2) + 'deg');
    card.style.setProperty('--ry', Math.max(-11, Math.min(11, ry)).toFixed(2) + 'deg');
    card.style.setProperty('--hx', (px * 100).toFixed(1) + '%');
    card.style.setProperty('--hy', (py * 100).toFixed(1) + '%');
  });
  card.addEventListener('pointerleave', () => {
    card.style.setProperty('--rx', '0deg');
    card.style.setProperty('--ry', '0deg');
    card.style.setProperty('--hx', '50%');
    card.style.setProperty('--hy', '50%');
  });
}
`,
  ),

  // ── Galleries ─────────────────────────────────────────────────────────────
  cataloguePiece(
    'masonry-gallery',
    'Masonry Gallery',
    'Galleries',
    'Staggered columns of real prints with numbered captions and a click-to-inspect lightbox dialog.',
    `<div class="mg-wrap" data-mg>
  <div class="mg-head">
    <span class="c-kicker">Reference archive</span>
    <h2 class="mg-heading">Four woodblock studies</h2>
  </div>
  <div class="mg-grid">
    <figure class="mg-item"><button type="button" class="mg-trigger" data-mg-item data-mg-num="01" data-mg-title="South Wind, Clear Sky" data-mg-src="${lookbookImages.clear}" data-mg-alt="A snow-streaked red Mount Fuji beneath a blue sky of banded white clouds" aria-label="Open South Wind, Clear Sky"><img src="${lookbookImages.clear}" alt="A snow-streaked red Mount Fuji beneath a blue sky of banded white clouds" /></button><figcaption><span class="mg-num">01</span><span>South Wind, Clear Sky</span></figcaption></figure>
    <figure class="mg-item"><button type="button" class="mg-trigger" data-mg-item data-mg-num="02" data-mg-title="Rain Below the Mountain" data-mg-src="${lookbookImages.rain}" data-mg-alt="Mount Fuji rising above dark storm clouds and a jagged streak of lightning" aria-label="Open Rain Below the Mountain"><img src="${lookbookImages.rain}" alt="Mount Fuji rising above dark storm clouds and a jagged streak of lightning" /></button><figcaption><span class="mg-num">02</span><span>Rain Below the Mountain</span></figcaption></figure>
    <figure class="mg-item"><button type="button" class="mg-trigger" data-mg-item data-mg-num="03" data-mg-title="Poem by Emperor Sanjo" data-mg-src="${lookbookImages.sanjo}" data-mg-alt="Robed courtiers gathered on an open palace veranda at night beneath a full moon" aria-label="Open Poem by Emperor Sanjo"><img src="${lookbookImages.sanjo}" alt="Robed courtiers gathered on an open palace veranda at night beneath a full moon" /></button><figcaption><span class="mg-num">03</span><span>Poem by Emperor Sanjo</span></figcaption></figure>
    <figure class="mg-item"><button type="button" class="mg-trigger" data-mg-item data-mg-num="04" data-mg-title="Poem by Minamoto no Muneyuki" data-mg-src="${lookbookImages.muneyuki}" data-mg-alt="Travellers warming themselves around a smoky fire outside a shelter in the snow" aria-label="Open Poem by Minamoto no Muneyuki"><img src="${lookbookImages.muneyuki}" alt="Travellers warming themselves around a smoky fire outside a shelter in the snow" /></button><figcaption><span class="mg-num">04</span><span>Poem by Minamoto no Muneyuki</span></figcaption></figure>
  </div>
  <dialog class="mg-lightbox" data-mg-dialog aria-label="Plate preview">
    <div class="mg-dialog-card">
      <div class="mg-dialog-bar">
        <span class="mg-dialog-num" data-mg-dnum></span>
        <h3 class="mg-dialog-title" data-mg-dtitle></h3>
        <button type="button" class="mg-close" data-mg-close>Close</button>
      </div>
      <img class="mg-dialog-img" data-mg-dimg alt="" />
    </div>
  </dialog>
</div>`,
    `.cauldron-masonry-gallery {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-7) var(--cauldron-space-6);
}
.cauldron-masonry-gallery .mg-wrap {
  max-width: 920px;
  margin: 0 auto;
}
.cauldron-masonry-gallery .mg-head {
  display: flex;
  flex-direction: column;
  gap: var(--cauldron-space-2);
  margin-bottom: var(--cauldron-space-5);
}
.cauldron-masonry-gallery .mg-heading {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.5rem, 3vw, var(--cauldron-size-6));
  line-height: 1.1;
  margin: 0;
  color: var(--cauldron-c-ink);
}
.cauldron-masonry-gallery .mg-grid {
  columns: 3;
  column-gap: var(--cauldron-space-4);
}
.cauldron-masonry-gallery .mg-item {
  break-inside: avoid;
  margin: 0 0 var(--cauldron-space-4);
  border-radius: var(--cauldron-radius-card, 14px);
  overflow: hidden;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease, box-shadow 0.25s ease;
}
.cauldron-masonry-gallery .mg-item:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 45%, var(--cauldron-c-line));
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.12);
}
.cauldron-masonry-gallery .mg-trigger {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  overflow: hidden;
}
.cauldron-masonry-gallery .mg-trigger:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: -2px;
}
.cauldron-masonry-gallery .mg-item img {
  display: block;
  width: 100%;
  height: auto;
  transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-masonry-gallery .mg-item:hover img {
  transform: scale(1.04);
}
.cauldron-masonry-gallery .mg-item figcaption {
  display: flex;
  align-items: baseline;
  gap: var(--cauldron-space-2);
  padding: var(--cauldron-space-3);
  font-size: var(--cauldron-size-1);
  color: var(--cauldron-c-muted);
  border-top: 1px solid var(--cauldron-c-line);
}
.cauldron-masonry-gallery .mg-num {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-masonry-gallery .mg-lightbox {
  max-width: min(92vw, 720px);
  width: 100%;
  padding: 0;
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 16px);
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.32);
}
.cauldron-masonry-gallery .mg-lightbox::backdrop {
  background: rgba(10, 11, 18, 0.72);
  backdrop-filter: blur(4px);
}
.cauldron-masonry-gallery .mg-dialog-card {
  display: flex;
  flex-direction: column;
}
.cauldron-masonry-gallery .mg-dialog-bar {
  display: flex;
  align-items: center;
  gap: var(--cauldron-space-3);
  padding: var(--cauldron-space-3) var(--cauldron-space-4);
  border-bottom: 1px solid var(--cauldron-c-line);
}
.cauldron-masonry-gallery .mg-dialog-num {
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-masonry-gallery .mg-dialog-title {
  flex: 1;
  margin: 0;
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  line-height: 1.2;
}
.cauldron-masonry-gallery .mg-close {
  appearance: none;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  border-radius: 999px;
  padding: 4px 12px;
  font-size: var(--cauldron-size-1);
  font-weight: 600;
  cursor: pointer;
}
.cauldron-masonry-gallery .mg-close:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-masonry-gallery .mg-dialog-img {
  display: block;
  width: 100%;
  max-height: 70vh;
  object-fit: contain;
  background: var(--cauldron-c-bg);
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-masonry-gallery .mg-item,
  .cauldron-masonry-gallery .mg-item img {
    transition: none;
  }
  .cauldron-masonry-gallery .mg-item:hover,
  .cauldron-masonry-gallery .mg-item:hover img {
    transform: none;
  }
}
@media (max-width: 768px) {
  .cauldron-masonry-gallery .mg-grid {
    columns: 1;
  }
}`,
    `for (const root of document.querySelectorAll('.cauldron-masonry-gallery [data-mg]')) {
  const dialog = root.querySelector('[data-mg-dialog]');
  if (!dialog || root.dataset.mgBound) continue;
  root.dataset.mgBound = '1';
  const dImg = dialog.querySelector('[data-mg-dimg]');
  const dTitle = dialog.querySelector('[data-mg-dtitle]');
  const dNum = dialog.querySelector('[data-mg-dnum]');
  const closeBtn = dialog.querySelector('[data-mg-close]');
  for (const btn of root.querySelectorAll('[data-mg-item]')) {
    btn.addEventListener('click', () => {
      if (dImg) {
        dImg.src = btn.dataset.mgSrc || '';
        dImg.alt = btn.dataset.mgAlt || '';
      }
      if (dTitle) dTitle.textContent = btn.dataset.mgTitle || '';
      if (dNum) dNum.textContent = btn.dataset.mgNum || '';
      if (!dialog.open) dialog.showModal();
    });
  }
  closeBtn?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}`,
  ),

  cataloguePiece(
    'coverflow',
    'Coverflow',
    'Galleries',
    'A 3D carousel with perspective tilt and a floor reflection: arrows, swipe or click a side card to bring it forward.',
    `<div class="cf-wrap" data-cf role="region" aria-roledescription="carousel" aria-label="Featured projects">
  <div class="cf-stage">
    <a class="cf-card" draggable="false" data-pos="-2" href="/work/identity"><span>01</span><h3>Identity</h3><p>Brand system</p></a>
    <a class="cf-card" draggable="false" data-pos="-1" href="/work/packaging"><span>02</span><h3>Packaging</h3><p>Retail range</p></a>
    <a class="cf-card" draggable="false" data-pos="0" href="/work/editorial" aria-current="true"><span>03</span><h3>Editorial</h3><p>Featured project</p></a>
    <a class="cf-card" draggable="false" data-pos="1" href="/work/motion"><span>04</span><h3>Motion</h3><p>Launch film</p></a>
    <a class="cf-card" draggable="false" data-pos="2" href="/work/web"><span>05</span><h3>Web</h3><p>Studio site</p></a>
  </div>
  <div class="cf-controls" hidden>
    <button type="button" class="cf-prev" aria-label="Previous project"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H5"/><path d="m11 6-6 6 6 6"/></svg></button>
    <p class="cf-status" aria-live="polite">3 of 5: Editorial</p>
    <button type="button" class="cf-next" aria-label="Next project"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg></button>
  </div>
</div>`,
    `.cauldron-coverflow {
  background: radial-gradient(90% 70% at 50% 30%, color-mix(in srgb, var(--cauldron-c-primary) 26%, var(--cauldron-c-ink)) 0%, var(--cauldron-c-ink) 72%);
  padding: var(--cauldron-space-8) var(--cauldron-space-4);
  overflow: hidden;
}
.cauldron-coverflow .cf-stage {
  position: relative;
  height: 340px;
  perspective: 1000px;
  transform-style: preserve-3d;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}
.cauldron-coverflow .cf-card {
  position: absolute;
  width: 200px;
  height: 260px;
  border-radius: var(--cauldron-radius-card, 16px);
  padding: var(--cauldron-space-5);
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  text-decoration: none;
  -webkit-user-drag: none;
  color: var(--cauldron-c-surface);
  background: linear-gradient(155deg, color-mix(in srgb, var(--cauldron-c-surface) 6%, var(--cauldron-c-ink)), color-mix(in srgb, var(--cauldron-c-primary) 12%, var(--cauldron-c-ink)));
  border: 1px solid color-mix(in srgb, var(--cauldron-c-surface) 22%, transparent);
  box-shadow: 0 30px 60px rgba(0, 0, 0, 0.5);
  -webkit-box-reflect: below 10px linear-gradient(transparent 60%, rgba(255, 255, 255, 0.22));
  transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.4s ease, width 0.55s, height 0.55s;
}
.cauldron-coverflow .cf-card::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(120deg, rgba(255, 255, 255, 0.28), transparent 42%);
  pointer-events: none;
}
.cauldron-coverflow .cf-card span {
  position: relative;
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.2em;
  font-weight: 700;
  color: var(--cauldron-c-surface);
}
.cauldron-coverflow .cf-card h3 {
  position: relative;
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-5);
  margin: var(--cauldron-space-2) 0 0;
  font-weight: 700;
  color: var(--cauldron-c-surface);
}
.cauldron-coverflow .cf-card p {
  position: relative;
  margin: 6px 0 0;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  color: color-mix(in srgb, var(--cauldron-c-surface) 86%, var(--cauldron-c-ink));
}
.cauldron-coverflow .cf-card[data-pos="0"] {
  z-index: 5;
  transform: translateZ(60px);
  width: 230px;
  height: 290px;
  /* A fill small text can pass on, not the raw primary. */
  background: var(--cauldron-c-primary-solid, var(--cauldron-c-primary));
  border-color: transparent;
  box-shadow: 0 40px 90px color-mix(in srgb, var(--cauldron-c-primary) 45%, transparent), 0 30px 60px rgba(0, 0, 0, 0.5);
}
/* No opacity dimming on the back cards: it painted their text at 3.7-4.4:1. The
   transform already reads as depth. */
.cauldron-coverflow .cf-card[data-pos="0"] span, .cauldron-coverflow .cf-card[data-pos="0"] h3, .cauldron-coverflow .cf-card[data-pos="0"] p {
  color: var(--on-primary);
}
.cauldron-coverflow .cf-card[data-pos="-1"] {
  z-index: 4;
  transform: translateX(-214px) translateZ(-40px) rotateY(48deg);
}
.cauldron-coverflow .cf-card[data-pos="1"] {
  z-index: 4;
  transform: translateX(214px) translateZ(-40px) rotateY(-48deg);
}
.cauldron-coverflow .cf-card[data-pos="-2"] {
  z-index: 3;
  transform: translateX(-350px) translateZ(-140px) rotateY(58deg);
}
.cauldron-coverflow .cf-card[data-pos="2"] {
  z-index: 3;
  transform: translateX(350px) translateZ(-140px) rotateY(-58deg);
}
.cauldron-coverflow .cf-card.cf-wrapping {
  transition: none;
  opacity: 0;
}
.cauldron-coverflow .cf-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--cauldron-space-4);
  margin-top: var(--cauldron-space-6);
}
.cauldron-coverflow .cf-controls[hidden] {
  display: none;
}
.cauldron-coverflow .cf-controls button {
  width: 44px;
  height: 44px;
  padding: 0;
  display: grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--cauldron-c-surface) 40%, transparent);
  background: color-mix(in srgb, var(--cauldron-c-surface) 10%, transparent);
  color: var(--cauldron-c-surface);
  font-size: var(--cauldron-size-4);
  cursor: pointer;
}
.cauldron-coverflow .cf-controls button svg {
  width: 1.1em;
  height: 1.1em;
  display: block;
}
.cauldron-coverflow .cf-controls button:hover {
  background: color-mix(in srgb, var(--cauldron-c-surface) 20%, transparent);
}
.cauldron-coverflow .cf-status {
  margin: 0;
  min-width: 11ch;
  text-align: center;
  font-size: var(--cauldron-size-2);
  color: color-mix(in srgb, var(--cauldron-c-surface) 86%, var(--cauldron-c-ink));
}
.cauldron-coverflow a.cf-card:focus-visible, .cauldron-coverflow .cf-controls button:focus-visible {
  outline: 2px solid var(--cauldron-c-surface);
  outline-offset: 3px;
}
@media (max-width: 768px) {
  .cauldron-coverflow .cf-card[data-pos="-2"], .cauldron-coverflow .cf-card[data-pos="2"] {
    opacity: 0;
    pointer-events: none;
  }
  .cauldron-coverflow .cf-card[data-pos="-1"] {
    transform: translateX(-110px) translateZ(-40px) rotateY(48deg) scale(0.85);
  }
  .cauldron-coverflow .cf-card[data-pos="1"] {
    transform: translateX(110px) translateZ(-40px) rotateY(-48deg) scale(0.85);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-coverflow .cf-card {
    transition: none;
  }
}`,
    `
// Turns the static stage into a carousel: the arrow buttons, the keyboard
// arrows, a swipe, or a click on a side card brings that project forward.
for (const root of document.querySelectorAll('[data-cf]')) {
  const cards = [...root.querySelectorAll('.cf-card')];
  const status = root.querySelector('.cf-status');
  const controls = root.querySelector('.cf-controls');
  const count = cards.length;
  let current = cards.findIndex((card) => card.dataset.pos === '0');
  if (current < 0) current = 0;
  const half = Math.floor(count / 2);
  const offset = (i) => ((((i - current) % count) + count + half) % count) - half;
  const show = (next) => {
    const before = cards.map((_, i) => offset(i));
    current = (next + count) % count;
    cards.forEach((card, i) => {
      const pos = offset(i);
      // A card that wraps from one end to the other fades instead of flying across.
      card.classList.toggle('cf-wrapping', Math.abs(pos - before[i]) > 1);
      card.dataset.pos = String(pos);
      if (pos === 0) card.setAttribute('aria-current', 'true');
      else card.removeAttribute('aria-current');
      card.tabIndex = pos === 0 ? 0 : -1;
    });
    requestAnimationFrame(() => cards.forEach((card) => card.classList.remove('cf-wrapping')));
    const title = cards[current].querySelector('h3')?.textContent ?? '';
    status.textContent = current + 1 + ' of ' + count + ': ' + title;
  };
  controls.hidden = false;
  root.tabIndex = 0;
  root.querySelector('.cf-prev').addEventListener('click', () => show(current - 1));
  root.querySelector('.cf-next').addEventListener('click', () => show(current + 1));
  root.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); show(current - 1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); show(current + 1); }
  });
  cards.forEach((card, i) =>
    card.addEventListener('click', (event) => {
      if (swiped) { event.preventDefault(); swiped = false; return; }
      if (i !== current) { event.preventDefault(); show(i); }
    }),
  );
  let startX = null;
  let swiped = false;
  const stage = root.querySelector('.cf-stage');
  stage.addEventListener('pointerdown', (event) => (startX = event.clientX));
  stage.addEventListener('pointercancel', () => (startX = null));
  stage.addEventListener('pointerup', (event) => {
    if (startX === null) return;
    const dx = event.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 40) {
      swiped = true;
      setTimeout(() => (swiped = false), 0);
      show(current + (dx < 0 ? 1 : -1));
    }
  });
  show(current);
}
`,
  ),

  cataloguePiece(
    'editorial-diptych',
    'Editorial Diptych',
    'Galleries',
    'A two-up gallery strip pairing tall and wide prints with plate metadata, hover zoom, and series notes.',
    `<div class="ed-wrap">
  <div class="ed-header">
    <span class="c-kicker">Archive selection</span>
    <h2 class="ed-head">Two studies in form and pigment</h2>
  </div>
  <div class="ed-grid">
    <figure class="ed-frame">
      <div class="ed-media">
        <img src="${lookbookImages.pavilion}" alt="Carved granite pilasters, cornices and the tiered tower of a temple at Madurai, photographed in the 1860s" />
      </div>
      <figcaption class="ed-meta">
        <div class="ed-eyebrow"><span>Plate 01</span><span>c. 1868</span></div>
        <h3 class="ed-title">Madurai Granite Study</h3>
        <p class="ed-caption">South India — silver albumen print from the reference archive.</p>
        <a class="ed-link" href="/archive/madurai/">View plate<span class="ed-arrow" aria-hidden="true">→</span></a>
      </figcaption>
    </figure>
    <figure class="ed-frame">
      <div class="ed-media">
        <img src="${lookbookImages.clear}" alt="A snow-streaked red Mount Fuji beneath a blue sky of banded white clouds" />
      </div>
      <figcaption class="ed-meta">
        <div class="ed-eyebrow"><span>Plate 02</span><span>c. 1831</span></div>
        <h3 class="ed-title">South Wind, Clear Sky</h3>
        <p class="ed-caption">Edo woodblock impression — banded cloud study in mineral pigment.</p>
        <a class="ed-link" href="/archive/fuji/">View plate<span class="ed-arrow" aria-hidden="true">→</span></a>
      </figcaption>
    </figure>
  </div>
</div>`,
    `.cauldron-editorial-diptych {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-editorial-diptych .ed-wrap {
  max-width: 980px;
  margin: 0 auto;
}
.cauldron-editorial-diptych .ed-header {
  margin: 0 0 var(--cauldron-space-5);
  display: flex;
  flex-direction: column;
  gap: var(--cauldron-space-2);
}
.cauldron-editorial-diptych .ed-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.6rem, 3.2vw, var(--cauldron-size-7));
  line-height: 1.12;
  margin: 0;
  color: var(--cauldron-c-ink);
}
.cauldron-editorial-diptych .ed-grid {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: var(--cauldron-space-5);
  align-items: start;
}
.cauldron-editorial-diptych .ed-frame {
  margin: 0;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 14px);
  overflow: hidden;
  transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease, box-shadow 0.28s ease;
}
.cauldron-editorial-diptych .ed-frame:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 45%, var(--cauldron-c-line));
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.12);
}
.cauldron-editorial-diptych .ed-media {
  overflow: hidden;
  aspect-ratio: 4 / 3;
}
.cauldron-editorial-diptych .ed-media img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-editorial-diptych .ed-frame:hover .ed-media img {
  transform: scale(1.04);
}
.cauldron-editorial-diptych .ed-meta {
  padding: var(--cauldron-space-4);
  display: flex;
  flex-direction: column;
  gap: var(--cauldron-space-2);
}
.cauldron-editorial-diptych .ed-eyebrow {
  display: flex;
  justify-content: space-between;
  gap: var(--cauldron-space-2);
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-editorial-diptych .ed-title {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  line-height: 1.25;
  margin: 0;
  color: var(--cauldron-c-ink);
}
.cauldron-editorial-diptych .ed-caption {
  margin: 0;
  font-size: var(--cauldron-size-2);
  line-height: 1.5;
  color: var(--cauldron-c-muted);
}
.cauldron-editorial-diptych .ed-link {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  align-self: flex-start;
  margin-top: var(--cauldron-space-1);
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  text-decoration: underline;
  text-underline-offset: 0.22em;
}
.cauldron-editorial-diptych .ed-arrow {
  display: inline-block;
  transition: transform 0.2s ease;
}
.cauldron-editorial-diptych .ed-frame:hover .ed-arrow,
.cauldron-editorial-diptych .ed-link:focus-visible .ed-arrow {
  transform: translateX(4px);
}
.cauldron-editorial-diptych .ed-link:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
  border-radius: 4px;
}
@media (max-width: 768px) {
  .cauldron-editorial-diptych .ed-grid {
    grid-template-columns: 1fr;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-editorial-diptych .ed-frame,
  .cauldron-editorial-diptych .ed-media img,
  .cauldron-editorial-diptych .ed-arrow {
    transition: none;
  }
  .cauldron-editorial-diptych .ed-frame:hover,
  .cauldron-editorial-diptych .ed-frame:hover .ed-media img,
  .cauldron-editorial-diptych .ed-frame:hover .ed-arrow,
  .cauldron-editorial-diptych .ed-link:focus-visible .ed-arrow {
    transform: none;
  }
}`,
  ),

  // ── Navigation ────────────────────────────────────────────────────────────
  cataloguePiece(
    'dock-nav',
    'Dock Navigation',
    'Navigation',
    'A floating dock with proximity wave magnification over the page it sits on.',
    `<div class="dk-scene">
  <article class="dk-page">
    <p class="dk-meta">Journal — 07</p>
    <h2 class="dk-title">A kitchen that gave the terrace its light back</h2>
    <p class="dk-text">Two metres of north wall opened, the 1890s floorboards lifted and relaid, and a bench four people can work at.</p>
    <p class="dk-read">6 min read</p>
  </article>
  <nav class="dk-dock" aria-label="Primary">
    <a class="dk-item" href="/">
      <svg class="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 10.4 12 3.6l8 6.8" /><path d="M6 9.2V19a1.4 1.4 0 0 0 1.4 1.4h9.2A1.4 1.4 0 0 0 18 19V9.2" /><path d="M10 20.4v-5.2h4v5.2" /></svg>
      <span>Home</span>
    </a>
    <a class="dk-item" href="/work/">
      <svg class="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.8" y="3.8" width="6.6" height="6.6" rx="1" /><rect x="13.6" y="3.8" width="6.6" height="6.6" rx="1" /><rect x="3.8" y="13.6" width="6.6" height="6.6" rx="1" /><rect x="13.6" y="13.6" width="6.6" height="6.6" rx="1" /></svg>
      <span>Work</span>
    </a>
    <a class="dk-item" href="/studio/">
      <svg class="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="8.2" r="3.4" /><path d="M5.4 20c.7-3.7 3.3-5.6 6.6-5.6s5.9 1.9 6.6 5.6" /></svg>
      <span>Studio</span>
    </a>
    <a class="dk-item" href="/journal/" aria-current="page">
      <svg class="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6.2 3.8h8.3l3.9 4v12.4H6.2z" /><path d="M14.4 3.8v4.1h4" /><path d="M9 12h6.2" /><path d="M9 15.4h4.3" /></svg>
      <span>Journal</span>
    </a>
    <a class="dk-item" href="/contact/">
      <svg class="dk-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.4" y="5.6" width="17.2" height="12.8" rx="1.4" /><path d="m4.6 7.2 7.4 5.8 7.4-5.8" /></svg>
      <span>Contact</span>
    </a>
  </nav>
</div>`,
    `.cauldron-dock-nav {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  display: grid;
  place-items: center;
}
.cauldron-dock-nav .dk-scene {
  width: 100%;
  max-width: 600px;
}
/* The page the dock belongs to: a masthead rule and an article opening, not a
   second card around the card. */
.cauldron-dock-nav .dk-page {
  padding-top: var(--cauldron-space-4);
  border-top: 1px solid var(--cauldron-c-line);
}
.cauldron-dock-nav .dk-meta {
  margin: 0 0 var(--cauldron-space-3);
  font-size: var(--cauldron-size-1);
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--cauldron-c-muted);
}
.cauldron-dock-nav .dk-title {
  margin: 0 0 var(--cauldron-space-3);
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-5);
  line-height: 1.25;
  color: var(--cauldron-c-ink);
}
.cauldron-dock-nav .dk-text {
  margin: 0 0 var(--cauldron-space-3);
  font-size: var(--cauldron-size-2);
  line-height: 1.6;
  color: var(--cauldron-c-muted);
}
.cauldron-dock-nav .dk-read {
  margin: 0;
  font-size: var(--cauldron-size-1);
  color: var(--cauldron-c-muted);
}
.cauldron-dock-nav .dk-dock {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: var(--cauldron-space-1);
  width: min(420px, 100%);
  margin: var(--cauldron-space-7) auto 0;
  padding: var(--cauldron-space-3);
  border: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 16%, transparent);
  border-radius: var(--cauldron-radius-card, 16px);
  background: var(--cauldron-c-surface);
  box-shadow: 0 10px 24px color-mix(in srgb, var(--cauldron-c-ink) 12%, transparent);
}
.cauldron-dock-nav .dk-item {
  --dk-scale: 1;
  --dk-lift: 0px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cauldron-space-2);
  padding: var(--cauldron-space-2) var(--cauldron-space-1) var(--cauldron-space-2);
  border-radius: var(--cauldron-radius-card, 12px);
  color: var(--cauldron-c-muted);
  text-decoration: none;
  font-size: var(--cauldron-size-1);
  font-weight: 500;
  line-height: 1.15;
  transform-origin: bottom center;
  transform: translateY(var(--dk-lift));
  transition:
    transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
    color var(--cauldron-motion-quick, 180ms) ease,
    background-color var(--cauldron-motion-quick, 180ms) ease;
}
.cauldron-dock-nav .dk-icon {
  display: block;
  width: 24px;
  height: 24px;
  transform: scale(var(--dk-scale));
  transform-origin: bottom center;
  transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-dock-nav .dk-item:hover,
.cauldron-dock-nav .dk-item:focus-visible {
  color: var(--cauldron-c-ink);
  background: color-mix(in srgb, var(--cauldron-c-ink) 6%, transparent);
}
/* One signal for the current page: the icon takes the accent, the label takes ink. */
.cauldron-dock-nav .dk-item[aria-current="page"] {
  color: var(--cauldron-c-ink);
  background: color-mix(in srgb, var(--cauldron-c-primary) 12%, transparent);
  font-weight: 600;
}
.cauldron-dock-nav .dk-item[aria-current="page"] .dk-icon {
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
@media (max-width: 480px) {
  .cauldron-dock-nav {
    padding: var(--cauldron-space-7) var(--cauldron-space-4);
  }
  .cauldron-dock-nav .dk-dock {
    margin-top: var(--cauldron-space-6);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-dock-nav .dk-item,
  .cauldron-dock-nav .dk-icon {
    transition: none;
    transform: none;
  }
}`,
    `
// Applies smooth macOS-style proximity wave magnification across dock items.
const dkReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const dock of document.querySelectorAll('.cauldron-dock-nav .dk-dock')) {
  if (dock.dataset.ready || dkReduced) continue;
  dock.dataset.ready = '1';
  const items = [...dock.querySelectorAll('.dk-item')];
  const reset = () => {
    for (const item of items) {
      item.style.setProperty('--dk-scale', '1');
      item.style.setProperty('--dk-lift', '0px');
    }
  };
  dock.addEventListener('pointermove', (event) => {
    for (const item of items) {
      const r = item.getBoundingClientRect();
      const dist = Math.abs(event.clientX - (r.left + r.width / 2));
      const t = Math.max(0, 1 - dist / 140);
      const ease = t * t * (3 - 2 * t);
      item.style.setProperty('--dk-scale', (1 + ease * 0.34).toFixed(3));
      item.style.setProperty('--dk-lift', (-ease * 7).toFixed(2) + 'px');
    }
  });
  dock.addEventListener('pointerleave', reset);
}
`,
  ),

  cataloguePiece(
    'pill-nav',
    'Pill Navigation',
    'Navigation',
    'A floating glass pill with a gliding hover indicator and crisp active badge.',
    `<div class="pn-wrap">
  <nav class="pn-pill" aria-label="Primary">
    <span class="pn-indicator" aria-hidden="true"></span>
    <a class="pn-brand" href="/">Atelier</a>
    <a href="/work/" aria-current="page">Work</a>
    <a href="/studio/">Studio</a>
    <a href="/journal/">Journal</a>
    <a class="pn-cta" href="/contact/">Contact</a>
  </nav>
  <h2 class="pn-head">Quiet work, made with care.</h2>
</div>`,
    `.cauldron-pill-nav {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-7) var(--cauldron-space-6);
}
.cauldron-pill-nav .pn-wrap {
  max-width: 900px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cauldron-space-9);
}
.cauldron-pill-nav .pn-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2.2rem, 6vw, var(--cauldron-size-9));
  color: var(--cauldron-c-ink);
  margin: 0;
  font-weight: 700;
  line-height: 1.04;
  text-align: center;
}
.cauldron-pill-nav .pn-pill {
  position: relative;
  display: inline-flex;
  gap: 4px;
  padding: 6px;
  border-radius: 999px;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  box-shadow: 0 14px 40px color-mix(in srgb, var(--cauldron-c-ink) 14%, transparent);
}
.cauldron-pill-nav .pn-indicator {
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 0;
  width: 0;
  opacity: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--cauldron-c-primary) 14%, transparent);
  pointer-events: none;
  transition:
    transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
    width 220ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 160ms ease;
}
.cauldron-pill-nav .pn-pill a {
  position: relative;
  z-index: 1;
  padding: 9px 18px;
  border-radius: 999px;
  color: var(--cauldron-c-muted);
  text-decoration: none;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  transition: color 160ms ease;
}
.cauldron-pill-nav .pn-pill a:hover {
  color: var(--cauldron-c-ink);
}
.cauldron-pill-nav .pn-pill a[aria-current="page"] {
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
}
/* The brand mark is drawn, not typed: a bullet character is a font glyph and
   lands as a thin dot in fallback fonts. */
.cauldron-pill-nav .pn-pill a.pn-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--cauldron-c-ink);
  font-weight: 700;
}
.cauldron-pill-nav .pn-pill a.pn-brand::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
  flex: none;
}
.cauldron-pill-nav .pn-pill a.pn-cta {
  background: var(--cauldron-c-ink);
  color: var(--cauldron-c-surface);
}
@media (max-width: 640px) {
  .cauldron-pill-nav .pn-wrap {
    gap: var(--cauldron-space-7);
  }
  .cauldron-pill-nav .pn-pill {
    max-width: 100%;
  }
  .cauldron-pill-nav .pn-pill a {
    padding: 9px 14px;
  }
  .cauldron-pill-nav .pn-pill a:not(.pn-brand):not([aria-current="page"]):not(.pn-cta) {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-pill-nav .pn-indicator,
  .cauldron-pill-nav .pn-pill a {
    transition: none;
  }
}`,
    `
// Slides a soft highlight pill under whichever link is hovered or focused.
for (const pill of document.querySelectorAll('.cauldron-pill-nav .pn-pill')) {
  if (pill.dataset.ready) continue;
  pill.dataset.ready = '1';
  const indicator = pill.querySelector('.pn-indicator');
  const links = [...pill.querySelectorAll('a')];
  const current = pill.querySelector('a[aria-current="page"]') || links[0];
  if (!indicator) continue;
  const moveTo = (el, visible = true) => {
    if (!el || el.offsetWidth === 0) return;
    indicator.style.width = el.offsetWidth + 'px';
    indicator.style.transform = 'translateX(' + el.offsetLeft + 'px)';
    indicator.style.opacity = visible ? '1' : '0';
  };
  const snapBack = () => moveTo(current, false);
  links.forEach((link) => {
    link.addEventListener('pointerenter', () => moveTo(link, link !== current && !link.classList.contains('pn-cta')));
    link.addEventListener('focus', () => moveTo(link, link !== current && !link.classList.contains('pn-cta')));
  });
  pill.addEventListener('pointerleave', snapBack);
  pill.addEventListener('focusout', (event) => {
    if (!pill.contains(event.relatedTarget)) snapBack();
  });
}
`,
  ),

  // ── Buttons ───────────────────────────────────────────────────────────────
  cataloguePiece(
    'specular-button',
    'Specular Button',
    'Buttons',
    'A magnetic button with a gradient edge and a specular shine sweep.',
    `<div class="sb-wrap">
  <h2 class="sb-head">Ready when you are.</h2>
  <p class="sb-lede">Two actions, one with a magnetic pull and specular sheen.</p>
  <div class="sb-row">
    <a class="c-btn c-btn-primary c-btn-lg sb-btn" href="/contact/"><span>Start a project</span></a>
    <a class="sb-ghost" href="/work/">See the work<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg></a>
  </div>
</div>`,
    `.cauldron-specular-button {
  background: radial-gradient(90% 90% at 50% 20%, color-mix(in srgb, var(--cauldron-c-primary) 30%, var(--cauldron-c-ink)) 0%, var(--cauldron-c-ink) 75%);
  padding: var(--cauldron-space-9) var(--cauldron-space-6);
  text-align: center;
}
.cauldron-specular-button .sb-wrap {
  max-width: 680px;
  margin: 0 auto;
}
.cauldron-specular-button .sb-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 5vw, var(--cauldron-size-8));
  color: var(--cauldron-c-surface);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
  line-height: 1.05;
}
.cauldron-specular-button .sb-lede {
  color: color-mix(in srgb, var(--cauldron-c-surface) 74%, var(--cauldron-c-ink));
  font-size: var(--cauldron-size-4);
  margin: 0 0 var(--cauldron-space-6);
}
.cauldron-specular-button .sb-row {
  display: flex;
  gap: var(--cauldron-space-4);
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
}
.cauldron-specular-button .sb-ghost {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  color: var(--cauldron-c-surface);
  text-decoration: none;
  font-weight: 600;
  font-size: var(--cauldron-size-3);
}
.cauldron-specular-button .sb-ghost svg {
  width: 1em;
  height: 1em;
  display: block;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-specular-button .sb-ghost:hover svg {
  transform: translateX(4px);
}
.cauldron-specular-button .sb-btn {
  --tx: 0px;
  --ty: 0px;
  position: relative;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--on-primary) 35%, transparent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--cauldron-c-primary) 30%, transparent), 0 14px 40px color-mix(in srgb, var(--cauldron-c-primary) 45%, transparent);
  transform: translate3d(var(--tx), var(--ty), 0);
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease;
}
.cauldron-specular-button .sb-btn:active {
  transform: translate3d(var(--tx), var(--ty), 0) scale(0.98);
}
.cauldron-specular-button .sb-btn span {
  position: relative;
}
/* The sweep stays off the label: a white soft-light sheen under the text lifts the
   fill until white-on-primary drops to 2.8:1, so the shine rides the rim instead. */
.cauldron-specular-button .sb-btn::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(110deg, transparent 35%, rgba(255,255,255,0.95) 50%, transparent 65%);
  mix-blend-mode: soft-light;
  background-size: 240% 100%;
  animation: sb-sweep 3.2s linear infinite;
  -webkit-mask-image: radial-gradient(130% 130% at 50% 50%, transparent 46%, #000 66%);
  mask-image: radial-gradient(130% 130% at 50% 50%, transparent 46%, #000 66%);
}
@keyframes sb-sweep {
  0% {
    background-position: 130% 0;
  }
  100% {
    background-position: -130% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-specular-button .sb-btn::after {
    animation: none;
  }
  .cauldron-specular-button .sb-btn,
  .cauldron-specular-button .sb-ghost svg {
    transition: none;
    transform: none;
  }
}`,
    `
// Adds subtle magnetic micro-pull on pointer movement across the primary button.
const sbReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const btn of document.querySelectorAll('.cauldron-specular-button .sb-btn')) {
  if (btn.dataset.ready || sbReduced) continue;
  btn.dataset.ready = '1';
  btn.addEventListener('pointermove', (event) => {
    const r = btn.getBoundingClientRect();
    const dx = ((event.clientX - (r.left + r.width / 2)) / Math.max(1, r.width)) * 12;
    const dy = ((event.clientY - (r.top + r.height / 2)) / Math.max(1, r.height)) * 8;
    btn.style.setProperty('--tx', Math.max(-6, Math.min(6, dx)).toFixed(1) + 'px');
    btn.style.setProperty('--ty', Math.max(-5, Math.min(5, dy)).toFixed(1) + 'px');
  });
  btn.addEventListener('pointerleave', () => {
    btn.style.setProperty('--tx', '0px');
    btn.style.setProperty('--ty', '0px');
  });
}
`,
  ),

  cataloguePiece(
    'glow-cta',
    'Glow Call to Action',
    'Buttons',
    'A pulsing glow around a single decisive button with a pointer-reactive backdrop halo.',
    `<div class="gc-aura" aria-hidden="true"></div>
<div class="gc-wrap">
  <span class="c-kicker gc-kicker">Limited spots this season</span>
  <h2 class="gc-head">Let's make something good.</h2>
  <a class="c-btn c-btn-primary c-btn-lg gc-btn" href="/contact/">Book a chat</a>
  <p class="gc-note">Free 20-minute call. No obligation.</p>
</div>`,
    `.cauldron-glow-cta {
  --gx: 50%;
  --gy: 48%;
  position: relative;
  overflow: hidden;
  background: var(--cauldron-c-ink);
  padding: var(--cauldron-space-10) var(--cauldron-space-6);
  display: grid;
  place-items: center;
  text-align: center;
}
.cauldron-glow-cta .gc-aura {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(400px 280px at var(--gx) var(--gy), color-mix(in srgb, var(--cauldron-c-primary) 34%, transparent), transparent 68%);
}
.cauldron-glow-cta .gc-wrap {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cauldron-space-4);
}
.cauldron-glow-cta .gc-kicker {
  --kicker-ink: color-mix(in srgb, var(--cauldron-c-surface) 82%, var(--cauldron-c-accent, var(--cauldron-c-primary)));
}
.cauldron-glow-cta .gc-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 5vw, var(--cauldron-size-8));
  color: var(--cauldron-c-surface);
  margin: 0 0 var(--cauldron-space-3);
  font-weight: 700;
  line-height: 1.05;
}
.cauldron-glow-cta .gc-note {
  color: color-mix(in srgb, var(--cauldron-c-surface) 70%, var(--cauldron-c-ink));
  font-size: var(--cauldron-size-2);
  margin: var(--cauldron-space-2) 0 0;
}
.cauldron-glow-cta .gc-btn {
  position: relative;
  outline: 1px solid color-mix(in srgb, var(--on-primary) 30%, transparent);
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--cauldron-c-primary) 55%, transparent);
  animation: gc-pulse 2.6s ease-out infinite;
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-glow-cta .gc-btn:hover {
  transform: translateY(-2px) scale(1.02);
}
.cauldron-glow-cta .gc-btn:active {
  transform: scale(0.98);
}
@keyframes gc-pulse {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--cauldron-c-primary) 55%, transparent);
  }
  70% {
    box-shadow: 0 0 0 26px transparent;
  }
  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-glow-cta .gc-btn {
    animation: none;
    transition: none;
  }
  .cauldron-glow-cta .gc-btn:hover,
  .cauldron-glow-cta .gc-btn:active {
    transform: none;
  }
}`,
    `
// Moves the atmospheric backdrop halo toward the pointer inside the CTA band.
const gcReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const root of document.querySelectorAll('.cauldron-glow-cta')) {
  if (root.dataset.ready || gcReduced) continue;
  root.dataset.ready = '1';
  root.addEventListener('pointermove', (event) => {
    const r = root.getBoundingClientRect();
    const x = ((event.clientX - r.left) / Math.max(1, r.width)) * 100;
    const y = ((event.clientY - r.top) / Math.max(1, r.height)) * 100;
    root.style.setProperty('--gx', x.toFixed(1) + '%');
    root.style.setProperty('--gy', y.toFixed(1) + '%');
  });
}
`,
  ),

  cataloguePiece(
    'split-cta-button',
    'Split Action Bar',
    'Buttons',
    'A framed booking call-to-action card with a live availability indicator, primary action with gliding arrow, and secondary outlined link.',
    `<div class="sa-wrap">
  <div class="sa-copy">
    <span class="sa-badge"><span class="sa-dot" aria-hidden="true"></span>Direct booking</span>
    <h2 class="sa-head">Reserve a table for this weekend.</h2>
    <p class="sa-note">Open Wednesday to Sunday. Instant confirmation, no deposit.</p>
  </div>
  <div class="sa-actions">
    <a class="c-btn c-btn-primary c-btn-lg sa-primary" href="/book/">Reserve a table<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></a>
    <a class="c-btn c-btn-secondary c-btn-lg sa-secondary" href="/menu/">Browse the menu</a>
  </div>
</div>`,
    `.cauldron-split-cta-button {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-split-cta-button .sa-wrap {
  max-width: 960px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) auto;
  align-items: center;
  gap: var(--cauldron-space-6);
  padding: var(--cauldron-space-7);
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 16px);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.06);
}
.cauldron-split-cta-button .sa-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--cauldron-space-3);
  min-width: 0;
}
.cauldron-split-cta-button .sa-badge {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-bg);
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-split-cta-button .sa-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
}
@media (prefers-reduced-motion: no-preference) {
  .cauldron-split-cta-button .sa-dot {
    animation: sa-pulse 2.2s ease-in-out infinite;
  }
}
@keyframes sa-pulse {
  0%, 100% {
    transform: scale(1);
    opacity: 1;
  }
  50% {
    transform: scale(1.25);
    opacity: 0.6;
  }
}
.cauldron-split-cta-button .sa-head {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.65rem, 3.4vw, var(--cauldron-size-7));
  line-height: 1.08;
  margin: 0;
  color: var(--cauldron-c-ink);
  text-wrap: balance;
}
.cauldron-split-cta-button .sa-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cauldron-space-3);
  align-items: center;
}
.cauldron-split-cta-button .sa-primary {
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, background-color 0.18s ease;
}
.cauldron-split-cta-button .sa-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 24px color-mix(in srgb, var(--cauldron-c-primary) 28%, transparent);
}
.cauldron-split-cta-button .sa-primary svg {
  width: 1em;
  height: 1em;
  margin-left: 0.45em;
  transition: transform 0.2s ease;
}
.cauldron-split-cta-button .sa-primary:hover svg {
  transform: translateX(4px);
}
.cauldron-split-cta-button .sa-secondary {
  transition: transform 0.2s ease, border-color 0.18s ease, background-color 0.18s ease;
}
.cauldron-split-cta-button .sa-secondary:hover {
  transform: translateY(-2px);
  background: color-mix(in srgb, var(--cauldron-c-ink) 6%, transparent);
}
.cauldron-split-cta-button .sa-primary:focus-visible,
.cauldron-split-cta-button .sa-secondary:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
.cauldron-split-cta-button .sa-note {
  margin: 0;
  font-size: var(--cauldron-size-2);
  color: var(--cauldron-c-muted);
}
@media (max-width: 768px) {
  .cauldron-split-cta-button {
    padding: var(--cauldron-space-7) var(--cauldron-space-4);
  }
  .cauldron-split-cta-button .sa-wrap {
    grid-template-columns: 1fr;
    padding: var(--cauldron-space-6);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-split-cta-button .sa-dot {
    animation: none;
  }
  .cauldron-split-cta-button .sa-primary,
  .cauldron-split-cta-button .sa-primary svg,
  .cauldron-split-cta-button .sa-secondary {
    transition: none;
  }
  .cauldron-split-cta-button .sa-primary:hover,
  .cauldron-split-cta-button .sa-primary:hover svg,
  .cauldron-split-cta-button .sa-secondary:hover {
    transform: none;
  }
}`,
  ),

  // ── Sections ──────────────────────────────────────────────────────────────
  cataloguePiece(
    'stat-band',
    'Stat Band',
    'Sections',
    'Oversized figures with viewport count-up, glowing gradient backdrop, and trend chips.',
    `<div class="st-band" data-st>
  <div class="st-item"><span class="st-chip">▲ 2 this year</span><span class="st-num"><span class="st-val" data-count="12">12</span></span><span class="st-lab">Years practising</span></div>
  <div class="st-item"><span class="st-chip">▲ 18%</span><span class="st-num"><span class="st-val" data-count="140">140</span><em>+</em></span><span class="st-lab">Sites shipped</span></div>
  <div class="st-item"><span class="st-chip">★ Awwwards</span><span class="st-num"><span class="st-val" data-count="9">9</span></span><span class="st-lab">Design awards</span></div>
</div>`,
    `.cauldron-stat-band {
  background: radial-gradient(120% 140% at 50% 0%, color-mix(in srgb, var(--cauldron-c-primary) 30%, var(--cauldron-c-ink)) 0%, var(--cauldron-c-ink) 70%);
  padding: var(--cauldron-space-9) var(--cauldron-space-6);
}
.cauldron-stat-band .st-band {
  max-width: 960px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  text-align: center;
  border-radius: var(--cauldron-radius-card, 22px);
  border: 1px solid color-mix(in srgb, var(--cauldron-c-surface) 18%, transparent);
  background: color-mix(in srgb, var(--cauldron-c-surface) 6%, transparent);
  overflow: hidden;
}
.cauldron-stat-band .st-item {
  padding: var(--cauldron-space-7) var(--cauldron-space-5);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cauldron-space-2);
  transition: background-color 180ms ease;
}
.cauldron-stat-band .st-item:hover {
  background: color-mix(in srgb, var(--cauldron-c-surface) 5%, transparent);
}
.cauldron-stat-band .st-item + .st-item {
  border-left: 1px solid color-mix(in srgb, var(--cauldron-c-surface) 16%, transparent);
}
.cauldron-stat-band .st-chip {
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  color: var(--cauldron-c-ink);
  background: var(--cauldron-c-surface);
  padding: 4px 10px;
  border-radius: 999px;
}
.cauldron-stat-band .st-num {
  font-family: var(--cauldron-font-display);
  font-size: clamp(3rem, 7vw, 5rem);
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--cauldron-c-surface);
}
.cauldron-stat-band .st-num em {
  font-style: normal;
  color: color-mix(in srgb, var(--cauldron-c-surface) 72%, var(--cauldron-c-primary));
}
.cauldron-stat-band .st-lab {
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: color-mix(in srgb, var(--cauldron-c-surface) 76%, var(--cauldron-c-ink));
}
@media (max-width: 768px) {
  .cauldron-stat-band .st-band {
    grid-template-columns: 1fr;
  }
  .cauldron-stat-band .st-item + .st-item {
    border-left: none;
    border-top: 1px solid color-mix(in srgb, var(--cauldron-c-surface) 16%, transparent);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-stat-band .st-item {
    transition: none;
  }
}`,
    `
// Counts figures smoothly from 0 to their target once the band enters view.
const stReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const band of document.querySelectorAll('.cauldron-stat-band [data-st]')) {
  if (band.dataset.ready || stReduced) continue;
  band.dataset.ready = '1';
  const vals = [...band.querySelectorAll('.st-val[data-count]')];
  let started = false;
  const run = () => {
    if (started) return;
    started = true;
    const t0 = performance.now();
    const dur = 750;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      for (const el of vals) {
        const target = Number(el.dataset.count) || 0;
        el.textContent = String(Math.round(target * ease));
      }
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        run();
        io.disconnect();
      }
    }, { threshold: 0.25 });
    io.observe(band);
  } else {
    run();
  }
}
`,
  ),

  cataloguePiece(
    'editorial-hero',
    'Editorial Hero',
    'Sections',
    'A split hero — kicker, display headline and two actions beside a reference photograph.',
    `<div class="eh-split">
  <div class="eh-copy">
    <span class="c-kicker eh-kicker">Stone conservation — Fitzroy, Melbourne</span>
    <h1>Old stone, given <br />another hundred years.</h1>
    <p>A four-person studio on Gertrude Street. We clean, repair and recarve bluestone, sandstone and granite, by hand, and add only what the building can carry.</p>
    <div class="eh-actions"><a class="c-btn c-btn-primary" href="/work/">See recent work</a><a class="c-btn c-btn-secondary" href="/contact/">Book a site visit</a></div>
    <p class="eh-note">Last completed: the bluestone plinth of the Hartley Street warehouse, Collingwood&nbsp;(2025).</p>
  </div>
  <figure class="eh-figure"><img src="${lookbookImages.pavilion}" width="560" height="700" loading="eager" decoding="async" alt="Carved granite pilasters, cornices and the tiered tower of a temple at Madurai, photographed in the 1860s" /><figcaption>From our reference shelf: carved granite at Madurai, c.&nbsp;1868. Cleveland Museum of Art (CC0).</figcaption></figure>
</div>`,
    `.cauldron-editorial-hero {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-6);
}
.cauldron-editorial-hero .eh-split {
  max-width: 1080px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: 1.1fr 0.9fr;
  gap: var(--cauldron-space-7);
  align-items: center;
}
.cauldron-editorial-hero .eh-kicker {
  --kicker-ink: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  margin-bottom: var(--cauldron-space-4);
  /* Breaks as two even lines on a phone, never one word on its own. */
  text-wrap: balance;
}
/* 400 is the display face's own weight; the size carries the headline. 1.14
   keeps Anton's caps and descenders apart in Silver Screen, and Instrument
   Serif's long descenders clear the next line in Componine. */
.cauldron-editorial-hero .eh-copy h1 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 4.4vw, var(--cauldron-size-8));
  font-weight: 400;
  line-height: 1.14;
  text-wrap: balance;
  color: var(--cauldron-c-ink);
  margin: 0 0 var(--cauldron-space-4);
}
.cauldron-editorial-hero .eh-copy p {
  max-width: 44ch;
  /* Softer than ink, firmer than muted: body copy still has to be read. */
  color: color-mix(in srgb, var(--cauldron-c-ink) 76%, var(--cauldron-c-muted));
  font-size: var(--cauldron-size-3);
  line-height: 1.6;
  margin: 0 0 var(--cauldron-space-6);
}
.cauldron-editorial-hero .eh-actions {
  display: flex;
  gap: var(--cauldron-space-3);
  flex-wrap: wrap;
}
/* Higher specificity than .eh-copy p, so the note keeps its size and spacing. */
.cauldron-editorial-hero .eh-copy .eh-note {
  max-width: none;
  margin: var(--cauldron-space-6) 0 0;
  padding-top: var(--cauldron-space-3);
  border-top: 1px solid var(--cauldron-c-line);
  font-size: var(--cauldron-size-1);
  line-height: 1.4;
  color: var(--cauldron-c-muted);
}
.cauldron-editorial-hero .eh-figure {
  width: 100%;
  margin: 0;
  border-radius: var(--cauldron-radius-card, 18px);
  overflow: hidden;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-surface);
}
/* Cropped into the carved wall, past the plate's pale scan edge and the empty
   sky; the stonework runs to the frame on every side. */
.cauldron-editorial-hero .eh-figure img {
  display: block;
  width: 150%;
  height: clamp(300px, 40vw, 380px);
  margin-left: -9%;
  object-fit: cover;
  object-position: 50% 72%;
}
.cauldron-editorial-hero .eh-figure figcaption {
  padding: var(--cauldron-space-3);
  font-size: var(--cauldron-size-1);
  line-height: 1.45;
  color: var(--cauldron-c-muted);
}
@media (max-width: 768px) {
  .cauldron-editorial-hero {
    padding: var(--cauldron-space-5) var(--cauldron-space-5);
  }
  .cauldron-editorial-hero .eh-split {
    grid-template-columns: 1fr;
    gap: var(--cauldron-space-6);
  }
  /* The desktop break is a considered two lines; on a phone the browser can
     balance better than a fixed br. */
  .cauldron-editorial-hero .eh-copy h1 br {
    display: none;
  }
  .cauldron-editorial-hero .eh-figure img {
    height: 300px;
  }
}
@media (max-width: 480px) {
  .cauldron-editorial-hero .eh-actions {
    flex-direction: column;
    align-items: stretch;
  }
}`,
  ),

  cataloguePiece(
    'pricing-ticket',
    'Pricing Ticket',
    'Sections',
    'A perforated ticket-stub price card with live Project / Retainer billing toggle.',
    `<div class="pt-wrap" data-pt>
  <div class="pt-toggle" role="group" aria-label="Billing cadence">
    <button type="button" class="pt-mode" data-mode="project" aria-pressed="true">Project</button>
    <button type="button" class="pt-mode" data-mode="retainer" aria-pressed="false">Retainer</button>
  </div>
  <div class="pt-ticket">
    <div class="pt-main">
      <span class="pt-tier">Studio</span>
      <span class="pt-price">$3,400</span>
      <span class="pt-per">per project</span>
    </div>
    <div class="pt-stub">
      <ul class="pt-list"><li>Full design system</li><li>Up to 8 pages</li><li>Handover &amp; support</li></ul>
      <a class="c-btn c-btn-primary pt-cta" href="/contact/">Choose Studio</a>
    </div>
  </div>
</div>`,
    `.cauldron-pricing-ticket {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  display: grid;
  place-items: center;
}
.cauldron-pricing-ticket .pt-wrap {
  width: min(560px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--cauldron-space-5);
}
.cauldron-pricing-ticket .pt-toggle {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
}
.cauldron-pricing-ticket .pt-mode {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--cauldron-c-ink);
  font: inherit;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  padding: 6px 14px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease;
}
.cauldron-pricing-ticket .pt-mode[aria-pressed="true"] {
  background: var(--cauldron-c-primary-solid, var(--cauldron-c-primary));
  color: var(--on-primary);
}
.cauldron-pricing-ticket .pt-ticket {
  position: relative;
  display: grid;
  grid-template-columns: 200px 1fr;
  width: 100%;
  border-radius: var(--cauldron-radius-card, 18px);
  overflow: hidden;
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  box-shadow: 0 18px 50px color-mix(in srgb, var(--cauldron-c-ink) 14%, transparent);
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}
.cauldron-pricing-ticket .pt-ticket:hover {
  transform: translateY(-2px);
}
.cauldron-pricing-ticket .pt-main {
  background: var(--cauldron-c-primary-solid, var(--cauldron-c-primary));
  color: var(--on-primary);
  padding: var(--cauldron-space-6);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
}
.cauldron-pricing-ticket .pt-tier {
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.2em;
  text-transform: uppercase;
  font-weight: 700;
  color: var(--on-primary);
}
.cauldron-pricing-ticket .pt-price {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-8);
  font-weight: 700;
  line-height: 1;
}
.cauldron-pricing-ticket .pt-per {
  font-size: var(--cauldron-size-1);
  color: var(--on-primary);
}
.cauldron-pricing-ticket .pt-stub {
  padding: var(--cauldron-space-6);
  border-left: 2px dashed var(--cauldron-c-line);
}
.cauldron-pricing-ticket .pt-stub ul {
  margin: 0 0 var(--cauldron-space-5);
  padding-left: 1.1em;
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-2);
  line-height: 1.8;
}
.cauldron-pricing-ticket .pt-cta {
  --btn-fill: var(--cauldron-c-ink);
  --btn-text: var(--cauldron-c-surface);
  --btn-hover: color-mix(in oklab, var(--cauldron-c-ink) 86%, var(--cauldron-c-surface));
}
@media (max-width: 640px) {
  .cauldron-pricing-ticket .pt-ticket {
    grid-template-columns: 1fr;
  }
  .cauldron-pricing-ticket .pt-stub {
    border-left: none;
    border-top: 2px dashed var(--cauldron-c-line);
  }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-pricing-ticket .pt-mode,
  .cauldron-pricing-ticket .pt-ticket {
    transition: none;
  }
  .cauldron-pricing-ticket .pt-ticket:hover {
    transform: none;
  }
}`,
    `
// Switches pricing details between one-off Project and ongoing Retainer tiers.
for (const wrap of document.querySelectorAll('.cauldron-pricing-ticket [data-pt]')) {
  if (wrap.dataset.ready) continue;
  wrap.dataset.ready = '1';
  const MODES = {
    project: {
      tier: 'Studio',
      price: '$3,400',
      per: 'per project',
      items: ['Full design system', 'Up to 8 pages', 'Handover & support'],
      cta: 'Choose Studio',
    },
    retainer: {
      tier: 'Partner',
      price: '$1,850',
      per: 'per month',
      items: ['Weekly design sprints', 'Component updates', 'Priority Astro care'],
      cta: 'Start Retainer',
    },
  };
  const buttons = [...wrap.querySelectorAll('.pt-mode')];
  const tierEl = wrap.querySelector('.pt-tier');
  const priceEl = wrap.querySelector('.pt-price');
  const perEl = wrap.querySelector('.pt-per');
  const itemsEl = [...wrap.querySelectorAll('.pt-list li')];
  const ctaEl = wrap.querySelector('.pt-cta');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = MODES[btn.dataset.mode];
      if (!mode) return;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (tierEl) tierEl.textContent = mode.tier;
      if (priceEl) priceEl.textContent = mode.price;
      if (perEl) perEl.textContent = mode.per;
      itemsEl.forEach((li, i) => {
        if (mode.items[i]) li.textContent = mode.items[i];
      });
      if (ctaEl) ctaEl.textContent = mode.cta;
    });
  });
}
`,
  ),

  cataloguePiece(
    'pull-quote',
    'Pull Quote',
    'Sections',
    'One sentence from a client in a framed editorial card with an author medallion and fine top rule.',
    `<figure class="pq-wrap">
  <div class="pq-top">
    <span class="pq-mark" aria-hidden="true">&ldquo;</span>
    <span class="pq-tag">Client note</span>
  </div>
  <blockquote class="pq-quote"><p>They rebuilt our booking page in an afternoon, and Saturday lunch has been full ever since.</p></blockquote>
  <figcaption class="pq-caption">
    <span class="pq-avatar" aria-hidden="true">MD</span>
    <span class="pq-author">
      <span class="pq-name">Marco Dell'Aqua</span>
      <span class="pq-role">Owner, Sunday Table, Fitzroy</span>
    </span>
  </figcaption>
</figure>`,
    `.cauldron-pull-quote {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-pull-quote .pq-wrap {
  position: relative;
  overflow: hidden;
  max-width: 820px;
  margin: 0 auto;
  padding: var(--cauldron-space-7);
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 16px);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.06);
  transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease, box-shadow 0.25s ease;
}
.cauldron-pull-quote .pq-wrap::before {
  content: '';
  position: absolute;
  inset: 0 0 auto;
  height: 3px;
  background: linear-gradient(90deg, var(--cauldron-c-primary), color-mix(in srgb, var(--cauldron-c-accent, var(--cauldron-c-primary)) 70%, var(--cauldron-c-primary)));
}
.cauldron-pull-quote .pq-wrap:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 40%, var(--cauldron-c-line));
  box-shadow: 0 16px 34px rgba(0, 0, 0, 0.1);
}
.cauldron-pull-quote .pq-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--cauldron-space-4);
}
/* The mark is decoration: a short line box keeps its tall glyph from pushing the quote down. */
.cauldron-pull-quote .pq-mark {
  display: block;
  font-family: var(--cauldron-font-display);
  font-size: clamp(3.5rem, 8vw, 5.2rem);
  line-height: 0.7;
  height: 0.45em;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-pull-quote .pq-tag {
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--cauldron-c-muted);
}
.cauldron-pull-quote .pq-quote {
  margin: 0 0 var(--cauldron-space-6);
}
.cauldron-pull-quote .pq-quote p {
  margin: 0;
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.5rem, 3.6vw, var(--cauldron-size-7));
  line-height: 1.2;
  text-wrap: balance;
}
.cauldron-pull-quote .pq-caption {
  display: flex;
  align-items: center;
  gap: var(--cauldron-space-3);
  padding-top: var(--cauldron-space-4);
  border-top: 1px solid var(--cauldron-c-line);
}
.cauldron-pull-quote .pq-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-2);
  font-weight: 700;
}
.cauldron-pull-quote .pq-author {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--cauldron-space-1) var(--cauldron-space-3);
}
.cauldron-pull-quote .pq-name {
  font-size: var(--cauldron-size-3);
  font-weight: 700;
}
.cauldron-pull-quote .pq-role {
  font-size: var(--cauldron-size-2);
  color: var(--cauldron-c-muted);
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-pull-quote .pq-wrap {
    transition: none;
  }
  .cauldron-pull-quote .pq-wrap:hover {
    transform: none;
  }
}`,
  ),

  cataloguePiece(
    'faq-list',
    'FAQ List',
    'Sections',
    'Smooth animated questions with an Expand all toggle and rotating badge indicators; works even without JavaScript.',
    `<div class="fq-wrap" data-fq>
  <div class="fq-intro">
    <span class="c-kicker">Questions</span>
    <h2>Before you book</h2>
    <p>Something else on your mind? <a href="/contact/">Ask us directly</a> and we reply within a working day.</p>
    <button type="button" class="fq-toggle-all" data-fq-all aria-expanded="false">Expand all</button>
  </div>
  <div class="fq-list">
    <details open>
      <summary>How long does a new site take?<span class="fq-icon" aria-hidden="true"></span></summary>
      <div class="fq-answer"><p>Most small sites go live three to four weeks after the first call, words and photos included.</p></div>
    </details>
    <details>
      <summary>Can I change it myself afterwards?<span class="fq-icon" aria-hidden="true"></span></summary>
      <div class="fq-answer"><p>Yes. Prices, hours and menus are plain text you can edit, and we show you how on handover day.</p></div>
    </details>
    <details>
      <summary>Do you write the words?<span class="fq-icon" aria-hidden="true"></span></summary>
      <div class="fq-answer"><p>We can. Most clients give us notes and we shape them, so it still sounds like you.</p></div>
    </details>
    <details>
      <summary>What does it cost to keep running?<span class="fq-icon" aria-hidden="true"></span></summary>
      <div class="fq-answer"><p>Hosting for a site this size is usually free or a few dollars a month. There is no licence fee.</p></div>
    </details>
  </div>
</div>`,
    `.cauldron-faq-list {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-faq-list .fq-wrap {
  max-width: 1040px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
  gap: var(--cauldron-space-8);
  align-items: start;
}
.cauldron-faq-list .fq-intro h2 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-7);
  line-height: 1.05;
  margin: var(--cauldron-space-2) 0 var(--cauldron-space-4);
}
.cauldron-faq-list .fq-intro p {
  margin: 0 0 var(--cauldron-space-5);
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
}
.cauldron-faq-list .fq-intro a {
  color: var(--cauldron-c-ink);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.cauldron-faq-list .fq-toggle-all {
  appearance: none;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border-radius: 999px;
  padding: 7px 16px;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.18s ease, transform 0.18s ease, background-color 0.18s ease;
}
.cauldron-faq-list .fq-toggle-all:hover {
  transform: translateY(-1px);
  border-color: var(--cauldron-c-primary);
}
.cauldron-faq-list .fq-toggle-all:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
.cauldron-faq-list .fq-list {
  display: flex;
  flex-direction: column;
  gap: var(--cauldron-space-3);
}
.cauldron-faq-list details {
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 12px);
  padding: 0 var(--cauldron-space-4);
  transition: border-color 0.2s ease;
}
.cauldron-faq-list details[open] {
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 42%, var(--cauldron-c-line));
}
.cauldron-faq-list details::details-content {
  interpolate-size: allow-keywords;
  overflow: clip;
  contain: layout;
}
.cauldron-faq-list details:not([open])::details-content {
  block-size: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .cauldron-faq-list details::details-content {
    transition: block-size 280ms ease, content-visibility 280ms allow-discrete;
  }
}
.cauldron-faq-list summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--cauldron-space-4);
  padding: var(--cauldron-space-4) 0;
  font-size: var(--cauldron-size-4);
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  list-style: none;
}
/* Safari still draws its own triangle unless told not to. */
.cauldron-faq-list summary::-webkit-details-marker {
  display: none;
}
.cauldron-faq-list summary:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 4px;
  border-radius: 4px;
}
/* A plus drawn from two bars inside a circular badge; turns to minus when open. */
.cauldron-faq-list .fq-icon {
  position: relative;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}
.cauldron-faq-list details[open] .fq-icon {
  background: var(--cauldron-c-primary);
  border-color: var(--cauldron-c-primary);
  color: var(--on-primary);
}
.cauldron-faq-list .fq-icon::before,
.cauldron-faq-list .fq-icon::after {
  content: '';
  position: absolute;
  left: 7px;
  top: 12px;
  width: 12px;
  height: 2px;
  border-radius: 1px;
  background: currentColor;
}
.cauldron-faq-list .fq-icon::after {
  transform: rotate(90deg);
  transition: transform 200ms ease;
}
.cauldron-faq-list details[open] .fq-icon::after {
  transform: rotate(0deg);
}
.cauldron-faq-list .fq-answer p {
  margin: 0 0 var(--cauldron-space-4);
  max-width: 56ch;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
  line-height: 1.6;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-faq-list .fq-icon,
  .cauldron-faq-list .fq-icon::after,
  .cauldron-faq-list .fq-toggle-all {
    transition: none;
  }
  .cauldron-faq-list .fq-toggle-all:hover {
    transform: none;
  }
}
@media (max-width: 768px) {
  .cauldron-faq-list .fq-wrap {
    grid-template-columns: 1fr;
    gap: var(--cauldron-space-6);
  }
}`,
    `for (const root of document.querySelectorAll('.cauldron-faq-list [data-fq]')) {
  const btn = root.querySelector('[data-fq-all]');
  if (!btn || root.dataset.fqBound) continue;
  root.dataset.fqBound = '1';
  const items = () => [...root.querySelectorAll('details')];
  const sync = () => {
    const allOpen = items().length > 0 && items().every((d) => d.open);
    btn.setAttribute('aria-expanded', String(allOpen));
    btn.textContent = allOpen ? 'Collapse all' : 'Expand all';
  };
  btn.addEventListener('click', () => {
    const openNext = btn.getAttribute('aria-expanded') !== 'true';
    for (const d of items()) d.open = openNext;
    sync();
  });
  root.addEventListener('toggle', (e) => {
    if (e.target && e.target.tagName === 'DETAILS') sync();
  }, { capture: true });
  sync();
}`,
  ),

  cataloguePiece(
    'comparison-table',
    'Comparison Table',
    'Sections',
    'Three interactive plans side by side in a sticky-header table — click any plan column to highlight and compare.',
    `<div class="ct-wrap" data-ct>
  <div class="ct-head">
    <h2>Pick the plan that fits</h2>
    <p>Every plan includes hosting setup and a handover call.</p>
  </div>
  <div class="ct-scroll" role="region" aria-label="Plan comparison" tabindex="0">
    <table>
      <caption class="ct-sr">Starter, Studio and Studio Plus compared by pages, design system, writing and support</caption>
      <thead>
        <tr>
          <td class="ct-corner"></td>
          <th scope="col" data-ct-col-cell="0"><button type="button" class="ct-col-btn" data-ct-col="0" aria-pressed="false"><span class="ct-plan">Starter</span><span class="ct-price">$900</span></button></th>
          <th scope="col" data-ct-col-cell="1" class="ct-pick"><button type="button" class="ct-col-btn" data-ct-col="1" aria-pressed="true"><span class="ct-badge">Most chosen</span><span class="ct-plan">Studio</span><span class="ct-price">$3,400</span></button></th>
          <th scope="col" data-ct-col-cell="2"><button type="button" class="ct-col-btn" data-ct-col="2" aria-pressed="false"><span class="ct-plan">Studio Plus</span><span class="ct-price">$6,200</span></button></th>
        </tr>
      </thead>
      <tbody>
        <tr><th scope="row">Pages</th><td data-ct-col-cell="0">One page</td><td data-ct-col-cell="1" class="ct-pick">Up to 8</td><td data-ct-col-cell="2">Up to 20</td></tr>
        <tr><th scope="row">Design system</th><td data-ct-col-cell="0"><span class="ct-no">Not included</span></td><td data-ct-col-cell="1" class="ct-pick"><span class="ct-check" aria-hidden="true"><svg class="ct-yes" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3L13 4.5"/></svg></span><span class="ct-sr">Included</span></td><td data-ct-col-cell="2"><span class="ct-check" aria-hidden="true"><svg class="ct-yes" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3L13 4.5"/></svg></span><span class="ct-sr">Included</span></td></tr>
        <tr><th scope="row">Writing help</th><td data-ct-col-cell="0">Light edit</td><td data-ct-col-cell="1" class="ct-pick">One round</td><td data-ct-col-cell="2">Full copy</td></tr>
        <tr><th scope="row">Support after launch</th><td data-ct-col-cell="0">2 weeks</td><td data-ct-col-cell="1" class="ct-pick">3 months</td><td data-ct-col-cell="2">12 months</td></tr>
      </tbody>
    </table>
  </div>
</div>`,
    `.cauldron-comparison-table {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-comparison-table .ct-wrap {
  /* Full width up to the cap: a centring flex parent would otherwise shrink-wrap
     the wrap to the table's min-width, and the page, not the table, would scroll. */
  width: 100%;
  max-width: 920px;
  min-width: 0;
  margin: 0 auto;
}
.cauldron-comparison-table .ct-head {
  margin-bottom: var(--cauldron-space-6);
}
.cauldron-comparison-table .ct-head h2 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-7);
  line-height: 1.05;
  margin: 0 0 var(--cauldron-space-2);
}
.cauldron-comparison-table .ct-head p {
  margin: 0;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
}
/* The table scrolls inside its own region on a phone, never the page. */
.cauldron-comparison-table .ct-scroll {
  position: relative;
  overflow-x: auto;
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 12px);
  background: var(--cauldron-c-surface);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.05);
}
.cauldron-comparison-table .ct-scroll:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-comparison-table table {
  width: 100%;
  min-width: 560px;
  border-collapse: collapse;
  font-size: var(--cauldron-size-2);
}
.cauldron-comparison-table th,
.cauldron-comparison-table td {
  padding: var(--cauldron-space-3) var(--cauldron-space-4);
  text-align: center;
  vertical-align: middle;
  border-bottom: 1px solid var(--cauldron-c-line);
  transition: background-color 0.18s ease;
}
.cauldron-comparison-table tbody tr:last-child > * {
  border-bottom: none;
}
.cauldron-comparison-table tbody tr:hover > * {
  background: color-mix(in srgb, var(--cauldron-c-ink) 3%, var(--cauldron-c-surface));
}
.cauldron-comparison-table tbody th {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: var(--cauldron-c-surface);
  text-align: left;
  font-weight: 600;
}
.cauldron-comparison-table thead th {
  vertical-align: bottom;
}
.cauldron-comparison-table .ct-col-btn {
  appearance: none;
  display: block;
  width: 100%;
  padding: var(--cauldron-space-2) var(--cauldron-space-1);
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--cauldron-c-ink);
  font: inherit;
  text-align: center;
  cursor: pointer;
}
.cauldron-comparison-table .ct-col-btn:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-comparison-table .ct-plan {
  display: block;
  font-size: var(--cauldron-size-2);
  font-weight: 700;
}
.cauldron-comparison-table .ct-price {
  display: block;
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-6);
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.cauldron-comparison-table .ct-badge {
  display: inline-block;
  margin-bottom: var(--cauldron-space-2);
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
/* The pick is a tint across the whole column, not a bar down one side. */
.cauldron-comparison-table .ct-pick,
.cauldron-comparison-table tbody tr:hover > .ct-pick {
  background: color-mix(in srgb, var(--cauldron-c-primary) 16%, var(--cauldron-c-surface));
}
.cauldron-comparison-table .ct-no {
  color: var(--cauldron-c-muted);
}
.cauldron-comparison-table .ct-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
}
.cauldron-comparison-table .ct-yes {
  width: 14px;
  height: 14px;
  display: block;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.cauldron-comparison-table .ct-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-comparison-table th,
  .cauldron-comparison-table td {
    transition: none;
  }
}
@media (max-width: 640px) {
  .cauldron-comparison-table {
    padding: var(--cauldron-space-7) var(--cauldron-space-4);
  }
}`,
    `for (const root of document.querySelectorAll('.cauldron-comparison-table [data-ct]')) {
  if (root.dataset.ctBound) continue;
  root.dataset.ctBound = '1';
  const buttons = [...root.querySelectorAll('[data-ct-col]')];
  const cells = [...root.querySelectorAll('[data-ct-col-cell]')];
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      const col = btn.dataset.ctCol;
      for (const b of buttons) {
        b.setAttribute('aria-pressed', String(b.dataset.ctCol === col));
      }
      for (const cell of cells) {
        cell.classList.toggle('ct-pick', cell.dataset.ctColCell === col);
      }
    });
  }
}`,
  ),

  cataloguePiece(
    'team-grid',
    'Team Grid',
    'Sections',
    'Three studio profile cards with primary monogram medallions, tabular numbering, roles, and hover lift.',
    `<div class="tg-wrap">
  <div class="tg-head">
    <div class="tg-title">
      <span class="c-kicker">The studio</span>
      <h2>Three of us, one long bench</h2>
    </div>
    <p>We are a three-person design studio on Gertrude Street in Fitzroy, building small, fast websites for people who care how a page reads and how quickly it opens.</p>
  </div>
  <ul class="tg-people">
    <li class="tg-person">
      <div class="tg-top">
        <span class="tg-monogram" aria-hidden="true">MO</span>
        <span class="tg-index">01</span>
      </div>
      <h3>Mira Okonkwo</h3>
      <p class="tg-role">Founder, design lead</p>
      <p class="tg-bio">Trained in editorial design, she still draws every grid on paper before it reaches a screen.</p>
    </li>
    <li class="tg-person">
      <div class="tg-top">
        <span class="tg-monogram" aria-hidden="true">TM</span>
        <span class="tg-index">02</span>
      </div>
      <h3>Theo Marchetti</h3>
      <p class="tg-role">Developer</p>
      <p class="tg-bio">Builds the Astro sites and the motion, and keeps each page under forty kilobytes of script.</p>
    </li>
    <li class="tg-person">
      <div class="tg-top">
        <span class="tg-monogram" aria-hidden="true">PR</span>
        <span class="tg-index">03</span>
      </div>
      <h3>Priya Raman</h3>
      <p class="tg-role">Words and content</p>
      <p class="tg-bio">Writes the copy, chases the photographs, and runs the handover call when a site goes live.</p>
    </li>
  </ul>
  <p class="tg-foot">We take on four projects a quarter. <a href="/contact/">Tell us what you are building</a>.</p>
</div>`,
    `.cauldron-team-grid {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-team-grid .tg-wrap {
  /* Full width up to the cap: the specimen frame is a centring flex column,
     so without this the wrap shrink-wraps instead of filling the frame. */
  width: 100%;
  max-width: 1040px;
  min-width: 0;
  margin: 0 auto;
}
.cauldron-team-grid .tg-head {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  align-items: end;
  gap: var(--cauldron-space-4) var(--cauldron-space-7);
  margin-bottom: var(--cauldron-space-6);
}
.cauldron-team-grid .tg-head h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.75rem, 3.4vw, var(--cauldron-size-7));
  line-height: 1.06;
  margin: 0;
  text-wrap: balance;
}
.cauldron-team-grid .tg-head p {
  margin: 0;
  max-width: 58ch;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
  text-wrap: pretty;
}
.cauldron-team-grid .tg-people {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--cauldron-space-5);
}
.cauldron-team-grid .tg-person {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 0;
  padding: var(--cauldron-space-5);
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 14px);
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.2s ease, box-shadow 0.24s ease;
}
.cauldron-team-grid .tg-person:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--cauldron-c-primary) 45%, var(--cauldron-c-line));
  box-shadow: 0 12px 26px rgba(0, 0, 0, 0.08);
}
.cauldron-team-grid .tg-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin-bottom: var(--cauldron-space-4);
}
/* The monogram is drawn from the person's initials; the name follows in text,
   so the initials are decoration and stay out of the accessibility tree. */
.cauldron-team-grid .tg-monogram {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  border-radius: 50%;
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1;
}
.cauldron-team-grid .tg-index {
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--cauldron-c-muted);
}
.cauldron-team-grid .tg-person h3 {
  margin: 0 0 var(--cauldron-space-1);
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  line-height: 1.2;
}
.cauldron-team-grid .tg-role {
  margin: 0 0 var(--cauldron-space-3);
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  font-size: var(--cauldron-size-1);
  font-weight: 700;
  letter-spacing: 0.12em;
  line-height: 1.4;
  text-transform: uppercase;
}
.cauldron-team-grid .tg-bio {
  margin: 0;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
  line-height: 1.6;
  text-wrap: pretty;
}
.cauldron-team-grid .tg-foot {
  margin: var(--cauldron-space-6) 0 0;
  padding-top: var(--cauldron-space-4);
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent);
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
  line-height: 1.6;
}
.cauldron-team-grid .tg-foot a {
  color: var(--cauldron-c-ink);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-team-grid .tg-person {
    transition: none;
  }
  .cauldron-team-grid .tg-person:hover {
    transform: none;
  }
}
@media (max-width: 720px) {
  .cauldron-team-grid {
    padding: var(--cauldron-space-7) var(--cauldron-space-5);
  }
  .cauldron-team-grid .tg-people {
    grid-template-columns: 1fr;
    gap: var(--cauldron-space-4);
  }
  .cauldron-team-grid .tg-head {
    grid-template-columns: 1fr;
    align-items: start;
    margin-bottom: var(--cauldron-space-5);
  }
}`,
  ),

  cataloguePiece(
    'location-hours',
    'Location & Opening Hours',
    'Sections',
    'Address, contact details, copy-address action, and opening hours that highlight today automatically.',
    `<div class="lh-wrap" data-lh>
  <div class="lh-intro">
    <span class="c-kicker">Visit us</span>
    <h2>On Gertrude Street, at the George corner</h2>
    <address class="lh-contact">
      <span class="lh-name">Gertrude &amp; George</span>
      <span class="lh-street">214 Gertrude Street<br />Fitzroy VIC 3065</span>
      <a class="lh-link" href="tel:+61394172840">(03) 9417 2840</a>
      <a class="lh-link" href="mailto:hello@gertrudeandgeorge.com.au">hello@gertrudeandgeorge.com.au</a>
    </address>
    <p class="lh-note">The 86 tram stops at the corner, and there are racks out front for bikes.</p>
    <div class="lh-actions">
      <a class="c-btn c-btn-secondary lh-directions" href="https://www.openstreetmap.org/search?query=214%20Gertrude%20Street%2C%20Fitzroy%20VIC%203065">Directions<span class="lh-arrow" aria-hidden="true">→</span></a>
      <button type="button" class="c-btn c-btn-secondary lh-copy" data-lh-copy="214 Gertrude Street, Fitzroy VIC 3065">Copy address</button>
    </div>
    <p class="lh-status" data-lh-status aria-live="polite"></p>
  </div>
  <div class="lh-hours">
    <h3>Opening hours</h3>
    <dl class="lh-schedule">
      <div class="lh-row" data-day="1"><dt>Monday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd>Closed</dd></div>
      <div class="lh-row" data-day="2"><dt>Tuesday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd>Closed</dd></div>
      <div class="lh-row" data-day="3"><dt>Wednesday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd><time datetime="07:00">7am</time> to <time datetime="15:00">3pm</time></dd></div>
      <div class="lh-row" data-day="4"><dt>Thursday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd><time datetime="07:00">7am</time> to <time datetime="15:00">3pm</time></dd></div>
      <div class="lh-row" data-day="5"><dt>Friday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd><time datetime="07:00">7am</time> to <time datetime="15:00">3pm</time></dd></div>
      <div class="lh-row" data-day="6"><dt>Saturday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd><time datetime="08:00">8am</time> to <time datetime="15:00">3pm</time></dd></div>
      <div class="lh-row" data-day="0"><dt>Sunday<span class="lh-today" data-lh-badge hidden>Today</span></dt><dd><time datetime="08:00">8am</time> to <time datetime="14:00">2pm</time></dd></div>
    </dl>
    <p class="lh-foot">Kitchen closes half an hour before the doors.</p>
  </div>
</div>`,
    `.cauldron-location-hours {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-location-hours .lh-wrap {
  width: 100%;
  max-width: 1000px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  gap: var(--cauldron-space-7);
  align-items: start;
}
.cauldron-location-hours .lh-intro h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.75rem, 3.4vw, var(--cauldron-size-7));
  line-height: 1.05;
  margin: var(--cauldron-space-2) 0 var(--cauldron-space-5);
  text-wrap: balance;
}
/* The browser italicises address by default; the street is set in the body face. */
.cauldron-location-hours .lh-contact {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--cauldron-space-1);
  padding-top: var(--cauldron-space-5);
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent);
  font-style: normal;
  font-size: var(--cauldron-size-3);
  line-height: 1.5;
}
.cauldron-location-hours .lh-name {
  font-weight: 700;
}
.cauldron-location-hours .lh-street {
  color: var(--cauldron-c-muted);
  margin-bottom: var(--cauldron-space-3);
}
.cauldron-location-hours .lh-link {
  color: var(--cauldron-c-ink);
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  overflow-wrap: anywhere;
}
.cauldron-location-hours .lh-link:hover {
  text-decoration-thickness: 2px;
}
.cauldron-location-hours .lh-link:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
.cauldron-location-hours .lh-note {
  margin: var(--cauldron-space-5) 0;
  max-width: 34ch;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-2);
  line-height: 1.55;
}
.cauldron-location-hours .lh-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cauldron-space-3);
}
.cauldron-location-hours .lh-arrow {
  display: inline-block;
  margin-left: 0.4em;
  transition: transform 0.2s ease;
}
.cauldron-location-hours .lh-directions:hover .lh-arrow {
  transform: translateX(3px);
}
.cauldron-location-hours .lh-status {
  margin: var(--cauldron-space-2) 0 0;
  min-height: 1.25em;
  font-size: var(--cauldron-size-1);
  font-weight: 600;
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
}
.cauldron-location-hours .lh-hours {
  background: var(--cauldron-c-surface);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-card, 14px);
  padding: var(--cauldron-space-6);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.05);
}
.cauldron-location-hours .lh-hours h3 {
  margin: 0 0 var(--cauldron-space-4);
  font-size: var(--cauldron-size-4);
  font-weight: 700;
  line-height: 1.2;
}
.cauldron-location-hours .lh-schedule {
  margin: 0;
}
/* Hairlines between rows keep the week one list, not seven little cards. */
.cauldron-location-hours .lh-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--cauldron-space-4);
  align-items: baseline;
  padding: var(--cauldron-space-3) var(--cauldron-space-2);
  border-radius: 8px;
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 12%, transparent);
}
.cauldron-location-hours .lh-row:first-child {
  border-top: none;
}
.cauldron-location-hours .lh-row.is-today {
  background: color-mix(in srgb, var(--cauldron-c-primary) 10%, transparent);
  font-weight: 700;
}
.cauldron-location-hours .lh-row dt {
  display: inline-flex;
  align-items: center;
  gap: var(--cauldron-space-2);
  font-size: var(--cauldron-size-2);
}
.cauldron-location-hours .lh-today[hidden] {
  display: none;
}
.cauldron-location-hours .lh-today {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--cauldron-c-primary);
  color: var(--on-primary);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.cauldron-location-hours .lh-row dd {
  margin: 0;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cauldron-location-hours .lh-foot {
  margin: var(--cauldron-space-4) 0 0;
  padding-top: var(--cauldron-space-3);
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 14%, transparent);
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-1);
  line-height: 1.5;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-location-hours .lh-arrow {
    transition: none;
  }
  .cauldron-location-hours .lh-directions:hover .lh-arrow {
    transform: none;
  }
}
@media (max-width: 768px) {
  .cauldron-location-hours .lh-wrap {
    grid-template-columns: 1fr;
    gap: var(--cauldron-space-6);
  }
  .cauldron-location-hours .lh-hours {
    padding: var(--cauldron-space-5);
  }
}
@media (max-width: 640px) {
  .cauldron-location-hours {
    padding: var(--cauldron-space-7) var(--cauldron-space-5);
  }
  .cauldron-location-hours .lh-intro h2 {
    font-size: var(--cauldron-size-6);
  }
}`,
    `const todayDay = String(new Date().getDay());
for (const root of document.querySelectorAll('.cauldron-location-hours [data-lh]')) {
  if (root.dataset.lhBound) continue;
  root.dataset.lhBound = '1';
  const todayRow = root.querySelector('[data-day="' + todayDay + '"]');
  if (todayRow) {
    todayRow.classList.add('is-today');
    const badge = todayRow.querySelector('[data-lh-badge]');
    if (badge) badge.hidden = false;
  }
  const copyBtn = root.querySelector('[data-lh-copy]');
  const statusEl = root.querySelector('[data-lh-status]');
  if (copyBtn) {
    let resetTimer;
    const flashStatus = (label, message) => {
      copyBtn.textContent = label;
      if (statusEl) statusEl.textContent = message;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        copyBtn.textContent = 'Copy address';
        if (statusEl) statusEl.textContent = '';
      }, 2000);
    };
    copyBtn.addEventListener('click', () => {
      const addr = copyBtn.dataset.lhCopy || '';
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        flashStatus('Copy failed', 'Clipboard unavailable — copy the address above.');
        return;
      }
      navigator.clipboard.writeText(addr).then(
        () => flashStatus('Copied address', 'Address copied to clipboard.'),
        () => flashStatus('Copy failed', 'Clipboard unavailable — copy the address above.'),
      );
    });
  }
}`,
  ),

  cataloguePiece(
    'post-list',
    'Post List',
    'Sections',
    'A dated journal index with category filter pills and full-row clickable entries with gliding directional arrows.',
    `<div class="pl-wrap" data-pl>
  <header class="pl-head">
    <div class="pl-heading">
      <span class="c-kicker">Journal</span>
      <h2>Notes from the counter</h2>
    </div>
    <a class="pl-all" href="/posts/">All entries</a>
  </header>
  <div class="pl-filters" role="group" aria-label="Filter journal entries">
    <button type="button" class="pl-filter" data-pl-filter="all" aria-pressed="true">All</button>
    <button type="button" class="pl-filter" data-pl-filter="Menu" aria-pressed="false">Menu</button>
    <button type="button" class="pl-filter" data-pl-filter="Sourcing" aria-pressed="false">Sourcing</button>
    <button type="button" class="pl-filter" data-pl-filter="The room" aria-pressed="false">The room</button>
  </div>
  <div class="pl-list">
    <article class="pl-item" data-pl-cat="Menu">
      <time class="pl-date" datetime="2026-11-18">18 Nov 2026</time>
      <div class="pl-body">
        <span class="c-kicker">Menu</span>
        <h3 class="pl-title"><a href="/posts/winter-menu/">The winter menu, and the three dishes we cut</a></h3>
        <p class="pl-summary">Twelve dishes became nine. Here is what left the card, and why.</p>
      </div>
      <span class="pl-arrow" aria-hidden="true">→</span>
    </article>
    <article class="pl-item" data-pl-cat="Sourcing">
      <time class="pl-date" datetime="2026-10-02">2 Oct 2026</time>
      <div class="pl-body">
        <span class="c-kicker">Sourcing</span>
        <h3 class="pl-title"><a href="/posts/yirgacheffe-lot-14/">A single lot from Yirgacheffe, and how we brew it</a></h3>
        <p class="pl-summary">Brighter than anything we have poured. The recipe, in grams.</p>
      </div>
      <span class="pl-arrow" aria-hidden="true">→</span>
    </article>
    <article class="pl-item" data-pl-cat="The room">
      <time class="pl-date" datetime="2026-09-09">9 Sep 2026</time>
      <div class="pl-body">
        <span class="c-kicker">The room</span>
        <h3 class="pl-title"><a href="/posts/quiet-mornings/">Quiet mornings are the whole point</a></h3>
        <p class="pl-summary">We keep the music off until nine. It started as a compromise.</p>
      </div>
      <span class="pl-arrow" aria-hidden="true">→</span>
    </article>
  </div>
</div>`,
    `.cauldron-post-list {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-7) var(--cauldron-space-6);
}
.cauldron-post-list .pl-wrap {
  /* Full width up to the cap: the specimen frame centres as a flex column,
     so a wrap without width would shrink to its widest title. */
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
}
.cauldron-post-list .pl-head {
  display: flex;
  flex-wrap: wrap;
  /* Last baseline: the archive link sits on the heading's baseline in every
     direction, including the condensed faces whose line box crops it. */
  align-items: last baseline;
  justify-content: space-between;
  gap: var(--cauldron-space-3) var(--cauldron-space-6);
  padding-bottom: var(--cauldron-space-4);
}
.cauldron-post-list .pl-heading h2 {
  margin: 0;
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-6);
  line-height: 1.05;
  text-wrap: balance;
}
.cauldron-post-list .pl-all {
  color: var(--cauldron-c-ink);
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
}
.cauldron-post-list .pl-all:hover {
  text-decoration-thickness: 2px;
}
.cauldron-post-list .pl-all:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
.cauldron-post-list .pl-filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--cauldron-space-2);
  margin-bottom: var(--cauldron-space-4);
}
.cauldron-post-list .pl-filter {
  appearance: none;
  border: 1px solid var(--cauldron-c-line);
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border-radius: 999px;
  padding: 5px 14px;
  font-size: var(--cauldron-size-1);
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}
.cauldron-post-list .pl-filter[aria-pressed="true"] {
  background: var(--cauldron-c-ink);
  border-color: var(--cauldron-c-ink);
  color: var(--cauldron-c-bg);
}
.cauldron-post-list .pl-filter:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-post-list .pl-list {
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent);
}
.cauldron-post-list .pl-item[hidden] {
  display: none;
}
.cauldron-post-list .pl-item {
  position: relative;
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1fr) auto;
  /* Baselines line up, so the date sits level with the kicker beside it. */
  align-items: baseline;
  gap: var(--cauldron-space-2) var(--cauldron-space-6);
  padding: var(--cauldron-space-4) 0;
  border-bottom: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent);
}
/* The hit area is the whole row but there is still one link and one tab stop.
   Hover and focus show on the title (full-ink underline, focus ring), not as a
   row tint: even a 4% tint drops the muted date and summary under 4.5:1 in the
   palest directions. */
.cauldron-post-list .pl-item:hover .pl-title a {
  text-decoration-color: var(--cauldron-c-ink);
}
.cauldron-post-list .pl-arrow {
  font-size: var(--cauldron-size-4);
  color: color-mix(in srgb, var(--cauldron-c-ink) 78%, var(--cauldron-c-muted));
  transition: transform 0.2s ease, color 0.2s ease;
}
.cauldron-post-list .pl-item:hover .pl-arrow,
.cauldron-post-list .pl-item:focus-within .pl-arrow {
  transform: translateX(4px);
  color: var(--cauldron-c-ink);
}
.cauldron-post-list .pl-date {
  font-size: var(--cauldron-size-2);
  color: var(--cauldron-c-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cauldron-post-list .pl-item .c-kicker {
  margin: 0 0 var(--cauldron-space-2);
  color: var(--cauldron-c-ink);
}
.cauldron-post-list .pl-title {
  margin: 0 0 var(--cauldron-space-2);
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  font-weight: 600;
  line-height: 1.2;
  text-wrap: balance;
}
.cauldron-post-list .pl-title a {
  color: var(--cauldron-c-ink);
  /* A quiet underline keeps the row readable as a link without turning the
     index into a wall of blue; hover and focus bring it to full ink. */
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, var(--cauldron-c-ink) 28%, transparent);
  text-underline-offset: 4px;
}
.cauldron-post-list .pl-title a::after {
  content: '';
  position: absolute;
  inset: 0;
}
.cauldron-post-list .pl-title a:hover {
  text-decoration-color: var(--cauldron-c-ink);
}
.cauldron-post-list .pl-title a:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 4px;
}
.cauldron-post-list .pl-summary {
  margin: 0;
  max-width: 62ch;
  color: var(--cauldron-c-muted);
  font-size: var(--cauldron-size-3);
  line-height: 1.5;
  text-wrap: pretty;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-post-list .pl-item,
  .cauldron-post-list .pl-arrow,
  .cauldron-post-list .pl-filter {
    transition: none;
  }
  .cauldron-post-list .pl-item:hover .pl-arrow,
  .cauldron-post-list .pl-item:focus-within .pl-arrow {
    transform: none;
  }
}
@media (max-width: 620px) {
  .cauldron-post-list {
    padding: var(--cauldron-space-6) var(--cauldron-space-4);
  }
  .cauldron-post-list .pl-item {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--cauldron-space-2);
    padding: var(--cauldron-space-4) 0;
  }
  .cauldron-post-list .pl-arrow {
    display: none;
  }
  .cauldron-post-list .pl-head {
    align-items: flex-start;
    flex-direction: column;
    gap: var(--cauldron-space-4);
  }
}`,
    `for (const root of document.querySelectorAll('.cauldron-post-list [data-pl]')) {
  if (root.dataset.plBound) continue;
  root.dataset.plBound = '1';
  const buttons = [...root.querySelectorAll('[data-pl-filter]')];
  const items = [...root.querySelectorAll('[data-pl-cat]')];
  for (const btn of buttons) {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.plFilter || 'all';
      for (const b of buttons) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      for (const item of items) {
        item.hidden = cat !== 'all' && item.dataset.plCat !== cat;
      }
    });
  }
}`,
  ),
];
