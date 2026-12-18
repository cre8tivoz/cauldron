import fs from 'node:fs';
import path from 'node:path';
import { findClosingTag, findExpressionBlockEnd, parseTag } from './edit';
import { createFileAtomic, hashOf, isInside, writeFileAtomic } from './files';
import { EXTENDED_LIBRARY } from './library-pieces';
import { DIRECTIONS, tokensCss, type DesignDirection } from './directions';
import { sharedParts } from './library-primitives';

/**
 * The starter component library (plan 4.3). Five starter pieces here (more in
 * library-pieces.ts), built on the direction's
 * tokens, written as plain Astro so a site stays light. The look comes from ThreeUI
 * Community (MIT, Meng To); the code here is Cauldron's own plain-Astro version.
 * Everything else Billy uses is a link, because its licence does not allow copying.
 */

export type LibraryPiece = {
  id: string;
  name: string;
  category: string;
  description: string;
  licence: string;
  source: string;
  needsScript: boolean;
  codeAllowed: boolean;
  astro: string;
  styles: string;
  markup: string;
  code: string;
  plainAstro: boolean;
  script?: string;
};

function piece(
  id: string,
  name: string,
  category: LibraryPiece['category'],
  description: string,
  markup: string,
  styles: string,
): LibraryPiece {
  // Scoped site rules like section[data-astro-cid] outrank a single class, so every
  // selector here carries the class twice and the piece keeps its own colours.
  const doubled = `.cauldron-${id}.cauldron-${id}`;
  const common = `
.cauldron-${id} { font-family: var(--cauldron-font-body); font-size: var(--cauldron-size-3);
  /* Text that reads on the site's own primary: exact when the tokens provide it. */
  --on-primary: var(--cauldron-c-on-primary, oklch(from var(--cauldron-c-primary) clamp(0, (0.56 - l) * 1000, 1) 0 0));  }
.cauldron-${id}, .cauldron-${id} * { border-radius: var(--cauldron-radius-0); }
/* Padding and borders sit inside the width, as in the catalogue pieces, so a copy
   fits on a host page that has no box-sizing reset of its own. */
.cauldron-${id}, .cauldron-${id} *, .cauldron-${id} *::before, .cauldron-${id} *::after { box-sizing: border-box; }
.cauldron-${id} p, .cauldron-${id} label, .cauldron-${id} input, .cauldron-${id} button { font-family: var(--cauldron-font-body); }
.cauldron-${id} input:hover { border-color: var(--cauldron-c-primary); }
.cauldron-${id} button:disabled, .cauldron-${id} input:disabled { opacity: .45; cursor: not-allowed; }
${sharedParts(id)}`;
  const strongStyles = (common + styles).split(`.cauldron-${id}`).join(doubled);

  const astro = `---
// ${name} — Cauldron starter set.
// Look adapted from ThreeUI Community (MIT, Copyright (c) 2026 Meng To).
// Plain Astro, no client-side JavaScript. Edit freely: this file belongs to your site.
${id === 'newsletter-footer' ? 'const emailId = `cauldron-email-${crypto.randomUUID()}`;' : ''}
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
`;
  return {
    id,
    name,
    category,
    description,
    licence:
      "MIT (ThreeUI Community, Copyright (c) 2026 Meng To). Cauldron's plain-Astro version, MIT.",
    source: 'ThreeUI Community',
    needsScript: false,
    codeAllowed: true,
    astro,
    code: astro,
    plainAstro: true,
    styles: common + styles,
    markup,
  };
}

export const LIBRARY: LibraryPiece[] = [
  piece(
    'editorial-intro',
    'Editorial intro',
    'Sections',
    'A calm opening: small label, large display heading, one short paragraph and a quiet action.',
    `<div class="wrap">
  <p class="label">Cauldron starter</p>
  <h2>Something worth reading, set properly.</h2>
  <p class="lede">A short paragraph that says what this place is and who it is for, in plain language.</p>
  <a class="action" href="/contact/">Start a conversation</a>
</div>`,
    `.cauldron-editorial-intro {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-5);
}
.cauldron-editorial-intro .wrap {
  max-width: 62ch;
  margin-inline: auto;
}
.cauldron-editorial-intro .label {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-1);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--cauldron-c-muted);
  margin: 0 0 var(--cauldron-space-3);
}
.cauldron-editorial-intro h2 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-8);
  line-height: 1.05;
  letter-spacing: -0.02em;
  margin: 0 0 var(--cauldron-space-4);
}
.cauldron-editorial-intro .lede {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-4);
  line-height: 1.6;
  color: var(--cauldron-c-muted);
  margin: 0 0 var(--cauldron-space-5);
}
.cauldron-editorial-intro .action {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-2);
  color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  text-decoration: none;
  border-bottom: 1px solid currentColor;
  padding-bottom: var(--cauldron-space-2);
  transition: opacity var(--cauldron-motion-quick) var(--cauldron-motion-easing);
}
.cauldron-editorial-intro .action:hover {
  opacity: 0.7;
}
.cauldron-editorial-intro .action:focus-visible {
  outline: 2px solid var(--cauldron-c-primary);
  outline-offset: 3px;
}
@media (max-width: 640px) {
  .cauldron-editorial-intro h2 {
    font-size: var(--cauldron-size-6);
  }
}`,
  ),

  piece(
    'newsletter-footer',
    'Newsletter footer',
    'Sections',
    'A closing block with a labelled email field beside its button and a line of reassurance.',
    `<div class="inner">
  <div class="copy">
    <h2>A short letter from the studio, once a month.</h2>
    <p>What we are building, what broke, and one thing worth a look. Written on the last Friday, sent the next morning.</p>
  </div>
  <form class="form" action="/newsletter/" method="post">
    <label for={emailId}>Email address</label>
    <div class="row">
      <input id={emailId} name="email" type="email" autocomplete="email" required />
      <button type="submit" class="c-btn c-btn-primary">Subscribe</button>
    </div>
    <p class="fine">One email a month. Unsubscribe in a click.</p>
  </form>
</div>`,
    `.cauldron-newsletter-footer {
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border-top: 1px solid var(--cauldron-c-line);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
}
.cauldron-newsletter-footer .inner {
  width: 100%;
  max-width: 66rem;
  margin-inline: auto;
  display: grid;
  gap: var(--cauldron-space-7);
  align-items: start;
}
.cauldron-newsletter-footer h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.5rem, 2.6vw, var(--cauldron-size-6));
  line-height: 1.12;
  letter-spacing: -0.01em;
  margin: 0 0 var(--cauldron-space-3);
  max-width: 24ch;
  text-wrap: balance;
}
.cauldron-newsletter-footer .copy p {
  font-family: var(--cauldron-font-body);
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
  color: var(--cauldron-c-muted);
  margin: 0;
  max-width: 48ch;
}
/* The label is a real control label, not a caption: readable size, ink, and
   the only thing between the heading block and the field. */
.cauldron-newsletter-footer label {
  display: block;
  font-size: var(--cauldron-size-2);
  font-weight: 600;
  color: var(--cauldron-c-ink);
  margin-bottom: var(--cauldron-space-3);
}
.cauldron-newsletter-footer .row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: stretch;
  gap: var(--cauldron-space-4);
}
.cauldron-newsletter-footer input {
  min-width: 0;
  font: inherit;
  color: var(--cauldron-c-ink);
  /* The field has to read as a field on a white surface: its own tinted
     ground plus a border mixed from the ink, not the pale hairline token. */
  background: var(--cauldron-c-bg);
  border: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 62%, transparent);
  border-radius: var(--cauldron-radius-control, var(--cauldron-radius-1));
  min-height: 48px;
  padding: var(--cauldron-space-3) var(--cauldron-space-4);
}
.cauldron-newsletter-footer input:hover {
  border-color: var(--cauldron-c-ink);
}
.cauldron-newsletter-footer input:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-newsletter-footer .form .c-btn {
  /* Only the fill moves on hover; the label colour never transitions, so it is
     always painted at full contrast. */
  transition-property: background-color, border-color;
}
.cauldron-newsletter-footer .form .c-btn:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 2px;
}
.cauldron-newsletter-footer .fine {
  font-size: var(--cauldron-size-2);
  line-height: 1.45;
  color: var(--cauldron-c-muted);
  margin: var(--cauldron-space-3) 0 0;
  max-width: 42ch;
}
@media (min-width: 800px) {
  .cauldron-newsletter-footer .inner {
    grid-template-columns: minmax(0, 1fr) minmax(0, 25rem);
    column-gap: var(--cauldron-space-8);
  }
}
@media (max-width: 799px) {
  .cauldron-newsletter-footer .row {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--cauldron-space-4);
  }
  .cauldron-newsletter-footer .row .c-btn {
    width: 100%;
  }
}`,
  ),

  piece(
    'glow-action',
    'Soft-light button',
    'Buttons',
    'A closing call to action: a short reason to book, with one soft-lit button as the decision.',
    `<div class="wrap">
  <p class="c-kicker">March intake</p>
  <h2>Three days a week, kept clear for new work.</h2>
  <p class="note">Forty-five minutes with the two of us, a look at what you are making, and a straight answer on timing.</p>
  <div class="stage">
    <a class="c-btn c-btn-primary c-btn-lg glow" href="/contact/">Book a studio chat</a>
  </div>
  <p class="alt"><a href="/work/">Or see what we built last year</a></p>
</div>`,
    `.cauldron-glow-action {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  display: grid;
  place-items: center;
  text-align: center;
}
.cauldron-glow-action .wrap {
  width: 100%;
  max-width: 38rem;
  margin-inline: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.cauldron-glow-action h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(1.75rem, 4vw, var(--cauldron-size-8));
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.015em;
  margin: 0 0 var(--cauldron-space-4);
  text-wrap: balance;
}
.cauldron-glow-action .note {
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
  color: var(--cauldron-c-muted);
  margin: 0 0 var(--cauldron-space-7);
  max-width: 46ch;
}
.cauldron-glow-action .stage {
  position: relative;
  display: inline-flex;
  margin-bottom: var(--cauldron-space-6);
}
.cauldron-glow-action .stage::before {
  content: '';
  position: absolute;
  /* The halo follows the button's own box, so it stays even on every side and
     reads as light under the control rather than a smudge beside it. */
  inset: -8px;
  background: var(--cauldron-c-primary);
  filter: blur(20px);
  opacity: 0.45;
  /* Light is soft whatever the button's shape: the glow stays a rounded blob. */
  border-radius: var(--cauldron-radius-4);
  transition: opacity var(--cauldron-motion-quick) var(--cauldron-motion-easing);
  z-index: 0;
}
.cauldron-glow-action .stage:hover::before {
  opacity: 0.58;
}
.cauldron-glow-action .glow {
  position: relative;
  z-index: 1;
  transition:
    transform var(--cauldron-motion-quick) var(--cauldron-motion-easing),
    box-shadow var(--cauldron-motion-quick) var(--cauldron-motion-easing);
}
.cauldron-glow-action .glow:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 20px color-mix(in srgb, var(--cauldron-c-ink) 12%, transparent);
}
.cauldron-glow-action .glow:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
.cauldron-glow-action .alt {
  margin: 0;
  font-size: var(--cauldron-size-2);
}
.cauldron-glow-action .alt a {
  color: var(--cauldron-c-ink);
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--cauldron-c-ink) 45%, transparent);
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;
}
.cauldron-glow-action .alt a:hover {
  text-decoration-color: var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  text-decoration-thickness: 2px;
}
.cauldron-glow-action .alt a:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-glow-action .glow,
  .cauldron-glow-action .stage::before {
    transition: none;
  }
  .cauldron-glow-action .glow:hover {
    transform: none;
  }
}`,
  ),

  piece(
    'heading-reveal',
    'Heading reveal',
    'Text effects',
    'A large heading whose lines settle into place as the page arrives. Stops entirely for reduced motion.',
    `<h2 class="reveal">
  <span style="--i: 0">Built slowly,</span>
  <span style="--i: 1">so it lasts.</span>
</h2>`,
    `.cauldron-heading-reveal {
  background: var(--cauldron-c-bg);
  color: var(--cauldron-c-ink);
  padding: var(--cauldron-space-7) var(--cauldron-space-5);
}
.cauldron-heading-reveal .reveal {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-9);
  line-height: 1.02;
  letter-spacing: -0.03em;
  margin: 0;
  display: grid;
  gap: var(--cauldron-space-2);
}
.cauldron-heading-reveal .reveal span {
  display: block;
  animation: cauldron-rise 700ms var(--cauldron-motion-easing) both;
  animation-delay: calc(var(--i) * 90ms);
}
@keyframes cauldron-rise {
  from {
    opacity: 0;
    transform: translateY(0.5em);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (max-width: 640px) {
  .cauldron-heading-reveal .reveal { font-size: var(--cauldron-size-6); }
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-heading-reveal .reveal span {
    animation: none;
    opacity: 1;
    transform: none;
  }
}`,
  ),

  piece(
    'woven-cloth',
    'Woven cloth background',
    'Backgrounds',
    'A woven cloth texture, drawn with gradients, carrying a heading on a solid paper panel.',
    `<div class="cloth">
  <div class="panel">
    <p class="c-kicker">Gertrude Street, Fitzroy</p>
    <h2>Linen by the metre, cut while you wait.</h2>
    <p class="note">Bolt ends and offcuts from the mill in Brunswick, dyed in small batches.</p>
    <p class="hours">Thursday to Sunday, nine till four</p>
    <a class="c-btn c-btn-primary c-btn-lg" href="/visit/">Plan your visit</a>
  </div>
</div>`,
    `.cauldron-woven-cloth {
  padding: var(--cauldron-space-8) var(--cauldron-space-6);
  background-color: var(--cauldron-c-bg);
  /* Twill at ±45°: the two thread directions cross into a visible weave, mixed
     from the ink so the cloth turns light-on-dark or dark-on-light with the
     direction. Nine-pixel spacing keeps the lines from moiring on screen. */
  background-image:
    repeating-linear-gradient(
      45deg,
      color-mix(in srgb, var(--cauldron-c-ink) 13%, transparent) 0 1px,
      transparent 1px 9px
    ),
    repeating-linear-gradient(
      -45deg,
      color-mix(in srgb, var(--cauldron-c-ink) 9%, transparent) 0 1px,
      transparent 1px 9px
    ),
    repeating-linear-gradient(
      0deg,
      color-mix(in srgb, var(--cauldron-c-ink) 4%, transparent) 0 1px,
      transparent 1px 23px
    );
}
.cauldron-woven-cloth .cloth {
  width: 100%;
  max-width: 62rem;
  margin-inline: auto;
  min-height: 360px;
  display: grid;
  place-items: center;
}
/* The copy sits on solid paper, not on the threads: the weave is the field,
   the panel is where the reading happens. One surface, no card inside a card. */
.cauldron-woven-cloth .panel {
  width: 100%;
  max-width: 32rem;
  /* One paper surface, taken straight from the direction's surface token: white
     paper on a warm cloth, a lifted near-black on a dark one. */
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 30%, transparent);
  border-radius: var(--cauldron-radius-card, var(--cauldron-radius-2));
  padding: var(--cauldron-space-7);
}
.cauldron-woven-cloth h2 {
  font-family: var(--cauldron-font-display);
  font-size: clamp(2rem, 4.2vw, var(--cauldron-size-8));
  font-weight: 500;
  line-height: 1.1;
  letter-spacing: -0.015em;
  margin: 0 0 var(--cauldron-space-4);
  text-wrap: balance;
}
.cauldron-woven-cloth .note {
  font-size: var(--cauldron-size-3);
  line-height: 1.55;
  color: var(--cauldron-c-muted);
  margin: 0 0 var(--cauldron-space-5);
  max-width: 46ch;
  text-wrap: pretty;
}
.cauldron-woven-cloth .hours {
  font-size: var(--cauldron-size-2);
  color: var(--cauldron-c-muted);
  margin: 0 0 var(--cauldron-space-6);
  padding-top: var(--cauldron-space-4);
  border-top: 1px solid color-mix(in srgb, var(--cauldron-c-ink) 18%, transparent);
}
.cauldron-woven-cloth .panel .c-btn {
  /* Only the fill moves on hover; the label colour never transitions. */
  transition-property: background-color, border-color;
}
.cauldron-woven-cloth .panel .c-btn:focus-visible {
  outline: 2px solid var(--cauldron-c-primary-text, var(--cauldron-c-primary));
  outline-offset: 3px;
}
@media (max-width: 640px) {
  .cauldron-woven-cloth {
    padding: var(--cauldron-space-7) var(--cauldron-space-5);
  }
  .cauldron-woven-cloth .cloth {
    min-height: 0;
  }
  .cauldron-woven-cloth .panel {
    padding: var(--cauldron-space-6);
  }
}`,
  ),
];

/** Pieces whose licence allows bundling the code. Everything else is a link only. */
export const LINKS_SHELF = [
  {
    name: 'Unsection',
    url: 'https://www.unsection.com',
    why: 'Section ideas. No reuse licence.',
  },
  {
    name: 'Lander blocks',
    url: 'https://blocks.lander.studio/?category=website',
    why: 'Figma blocks. No reuse licence.',
  },
  {
    name: 'Gradient Deck',
    url: 'https://ui.gradientdeck.com',
    why: 'Design notes. No licence found.',
  },
  {
    name: 'mkdir.directory',
    url: 'https://mkdir.directory',
    why: 'Reference shelf.',
  },
  {
    name: 'Subframe Motion',
    url: 'https://www.subframe.com/motion',
    why: 'Motion reference.',
  },
  {
    name: 'Prompt Motion',
    url: 'https://prompt-motion.com/?tag=diagrams',
    why: 'Motion reference.',
  },
  {
    name: 'React Bits',
    url: 'https://reactbits.dev',
    why: 'Licence forbids redistribution; link only.',
  },
  { name: 'OriginKit', url: 'https://originkit.dev', why: 'Discovery only.' },
  {
    name: 'Lexington Themes',
    url: 'https://lexingtonthemes.com',
    why: 'Paid. Reference only.',
  },
];

export function piecePreview(
  piece: LibraryPiece,
  direction: DesignDirection = DIRECTIONS[0],
  options?: { interactive?: boolean },
): string {
  const interactive = options?.interactive === true;
  // Never interpolate site files into a preview. Only the shipped component and
  // the selected design tokens are used. Escaping '<' keeps tokens inside CSS.
  const css = tokensCss(direction).replaceAll('<', '\\3c ');
  const markup = piece.markup
    .replaceAll('{emailId}', '"cauldron-news-email-preview"')
    .replace(/href="[^"]*"/g, 'href="#"');
  const csp = interactive
    ? "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'"
    : "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'";
  const previewLinkGuard =
    "document.addEventListener('click', (event) => { const a = event.target instanceof Element ? event.target.closest('a[href]') : null; if (a) event.preventDefault(); });";
  const pieceScript = piece.script
    ? `\n${piece.script.replace(/<\/script/gi, '<\\/script')}`
    : '';
  const scriptBlock = interactive
    ? `\n<script>\n${previewLinkGuard}${pieceScript}\n</script>`
    : '';
  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<style>${css}</style>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin: 0; min-height: 100vh; display: flex; flex-direction: column;
    background: var(--cauldron-c-bg); color: var(--cauldron-c-ink);
    font-family: var(--cauldron-font-body); }
  /* The section fills the whole specimen frame, so a component's own
     background is the canvas (no box-inside-a-box letterboxing), and its
     content centres within it. min-width:0 stops auto-fit grids inflating
     past a narrow phone frame. */
  body > section { flex: 1 0 auto; min-width: 0; min-height: 100vh;
    display: flex; flex-direction: column; justify-content: center; }
  ${piece.styles}
</style></head>
<body><section class="cauldron-${piece.id}">${markup}</section>${scriptBlock}</body></html>`;
}

/**
 * Puts the piece inside the page, never after it. Pages that close with a layout
 * component (`</Base>`, `</Layout>`) used to get the new section after `</html>`,
 * outside the page body; now it becomes the layout's last child.
 */
/**
 * Replaces frontmatter, HTML comments, and raw-text `<script>` / `<style>`
 * blocks with spaces while preserving line breaks and length so regex match
 * indices map 1:1 back to the original source. Skips `{...}` template
 * expressions (and optionally blanks them when `maskExpressions` is true) so
 * quoted tag strings like `{'<script>'}` or `{'</main>'}` are never treated as
 * template markup.
 */
function maskAstroNonTemplate(text: string, maskExpressions = false): string {
  const chars = text.split('');
  const blank = (start: number, end: number) => {
    for (let i = start; i < end && i < chars.length; i += 1) {
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
    }
  };
  const fmEnd = templateStart(text);
  if (fmEnd > 0) blank(0, fmEnd);

  let index = fmEnd;
  while (index < text.length) {
    const nextTagStart = text.indexOf('<', index);
    if (nextTagStart === -1) break;
    const braceStart = text.indexOf('{', index);
    if (braceStart !== -1 && braceStart < nextTagStart) {
      const exprEnd = findExpressionBlockEnd(text, braceStart);
      if (exprEnd === -1) {
        // Uncertain expression boundary: never blank to EOF and hide real closing tags.
        index = braceStart + 1;
        continue;
      }
      if (maskExpressions) blank(braceStart, exprEnd);
      index = exprEnd;
      continue;
    }
    if (text.startsWith('<!--', nextTagStart)) {
      const endComment = text.indexOf('-->', nextTagStart + 4);
      const stop = endComment === -1 ? text.length : endComment + 3;
      blank(nextTagStart, stop);
      index = stop;
      continue;
    }
    if (text[nextTagStart + 1] === '/') {
      const endClose = text.indexOf('>', nextTagStart);
      index = endClose === -1 ? text.length : endClose + 1;
      continue;
    }
    const parsed = parseTag(text, nextTagStart);
    if (!parsed) {
      index = nextTagStart + 1;
      continue;
    }
    const lower = parsed.name.toLowerCase();
    if (lower === 'script' || lower === 'style') {
      const stop = parsed.selfClosing
        ? parsed.tagEnd
        : (findClosingTag(text, parsed)?.end ?? text.length);
      blank(parsed.start, stop);
      index = stop;
      continue;
    }
    index = parsed.tagEnd;
  }
  return chars.join('');
}

function insertBeforeClosingTag(
  text: string,
  closePos: number,
  tag: string,
): string {
  const lineStart = text.lastIndexOf('\n', closePos - 1) + 1;
  const originalPrefix = text.slice(lineStart, closePos);
  if (/^[ \t]*$/.test(originalPrefix)) {
    return (
      text.slice(0, lineStart) +
      `${originalPrefix}  ${tag}\n${originalPrefix}` +
      text.slice(closePos)
    );
  }
  return text.slice(0, closePos) + `\n  ${tag}\n` + text.slice(closePos);
}

function placeOnPage(text: string, componentName: string): string {
  const tag = `<${componentName} />`;
  const masked = maskAstroNonTemplate(text, true);
  const inMain = /<\/main>/.exec(masked);
  if (inMain) return insertBeforeClosingTag(text, inMain.index, tag);
  const inBody = /<\/body>/.exec(masked);
  if (inBody) return insertBeforeClosingTag(text, inBody.index, tag);
  // A layout's closing tag sits at the start of its line; anything indented is
  // a component inside the page and is left alone. Match the last unindented
  // closing PascalCase tag outside comments, frontmatter, scripts, and styles
  // so an inner component or trailing comment does not capture placement.
  const layout = /^<\/[A-Z][A-Za-z0-9]*>[ \t]*$/gm;
  let lastLayout: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = layout.exec(masked)) !== null) {
    const lineStart = text.lastIndexOf('\n', match.index - 1) + 1;
    if (lineStart === match.index) lastLayout = match;
  }
  if (lastLayout) {
    return (
      text.slice(0, lastLayout.index) +
      `${tag}\n` +
      text.slice(lastLayout.index)
    );
  }
  return `${text}\n${tag}\n`;
}

export type AddResult =
  | {
      ok: true;
      componentFile: string;
      page: string;
      replaced?: string;
      reusedExisting?: boolean;
    }
  | { ok: false; problem: string };

function isSamePieceFile(existingText: string, item: LibraryPiece): boolean {
  return (
    existingText.includes(`cauldron-${item.id}`) ||
    existingText.includes(`// ${item.name} — Cauldron`)
  );
}

/**
 * Every name an import in the page's frontmatter binds, and the module it comes
 * from: default, namespace, named and `{ Y as X }` forms alike.
 */
export type ImportBinding = {
  identifier: string;
  specifier: string;
  /** `import type …` or `{ type X }`: erased at runtime, so it can't render. */
  typeOnly?: boolean;
  /** What the name holds: the default export, the whole module, or a named export. */
  kind: 'default' | 'namespace' | 'named';
};

/**
 * Frontmatter with comments blanked and template-literal text blanked, so only
 * live declarations are read: a commented-out import binds nothing.
 */
function liveCode(code: string): string {
  let out = '';
  let quote: string | null = null;
  // The last significant character outside strings and comments: a `/` after
  // one of these starts a regex literal (`= /[/*]/`), not a comment or division.
  let last = '';
  let beforeLast = '';
  const regexCanStart = () =>
    // `n++ / 2` and `n-- / 2` are division: a postfix operator ends an expression.
    !((last === '+' || last === '-') && beforeLast === last) &&
    (last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last));
  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    const next = code[i + 1];
    if (quote) {
      if (c === '\\') {
        out += quote === '`' ? '  ' : c + (next ?? '');
        i += 1;
      } else if (c === quote) {
        quote = null;
        out += c;
        beforeLast = last;
        last = c;
      } else out += quote === '`' && c !== '\n' ? ' ' : c;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
    } else if (c === '/' && next !== '/' && next !== '*' && regexCanStart()) {
      // Copy the regex literal through, classes and escapes included.
      let j = i + 1;
      let inClass = false;
      for (; j < code.length && code[j] !== '\n'; j += 1) {
        if (code[j] === '\\') j += 1;
        else if (code[j] === '[') inClass = true;
        else if (code[j] === ']') inClass = false;
        else if (code[j] === '/' && !inClass) break;
      }
      out += code.slice(i, j + 1).replace(/[^\n]/g, ' ');
      i = j;
      beforeLast = last;
      last = '/';
    } else if (c === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i += 1;
      out += '\n';
    } else if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end < 0 ? code.length : end + 2;
      out += code.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else {
      out += c;
      if (!/\s/.test(c)) {
        beforeLast = last;
        last = c;
      }
    }
  }
  return out;
}

const frontmatterOpening = /^\uFEFF?(?:[ \t]*\r?\n)*---[ \t]*\r?\n/;

export function importBindings(text: string): ImportBinding[] {
  const opening = frontmatterOpening.exec(text);
  if (!opening) return [];
  const frontmatter = /^([\s\S]*?)\r?\n---/.exec(text.slice(opening[0].length));
  if (!frontmatter) return [];
  const bindings: ImportBinding[] = [];
  // A declaration starts a line or follows a `;`. The clause can't contain a
  // quote or `;`, so a side-effect import (`import './tokens.css';`) never
  // swallows the declaration after it.
  const declaration =
    /(?:^|(?<=;))[ \t]*import\s+(type\s+)?([^'"`;]*?)\s+from\s+(['"])([^'"]+)\3\s*;?/gm;
  for (const match of liveCode(frontmatter[1]).matchAll(declaration)) {
    const wholeType = Boolean(match[1]);
    const clause = match[2].trim();
    const specifier = match[4];
    const named = /\{([^}]*)\}/.exec(clause);
    if (named) {
      for (const part of named[1].split(',')) {
        const typeOnly = wholeType || /^\s*type\s+/.test(part);
        const piece = part.trim().replace(/^type\s+/, '');
        if (!piece) continue;
        const alias = /^([\w$]+)\s+as\s+([A-Za-z_$][\w$]*)\s*$/.exec(piece);
        const name = (alias?.[2] ?? piece).trim();
        const imported = (alias?.[1] ?? piece).trim();
        if (/^[A-Za-z_$][\w$]*$/.test(name))
          bindings.push({
            identifier: name,
            specifier,
            typeOnly,
            kind: imported === 'default' ? 'default' : 'named',
          });
      }
    }
    const rest = clause
      .replace(/\{[^}]*\}/, '')
      .replace(/,\s*$/, '')
      .trim();
    // What's left is `Default`, `* as NS` or both (`Default, * as NS`).
    for (const part of rest.split(',')) {
      const namespace = /^\s*\*\s+as\s+([A-Za-z_$][\w$]*)\s*$/.exec(part);
      const name = namespace?.[1] ?? part.trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name))
        bindings.push({
          identifier: name,
          specifier,
          typeOnly: wholeType,
          kind: namespace ? 'namespace' : 'default',
        });
    }
  }
  return bindings;
}

/**
 * The name to render `componentImport` under on this page, and the import to add
 * when it is not already bound to that same file. A name bound to another file
 * gets a number until it is free, so the tag never renders the wrong piece.
 */
export function bindComponentName(
  text: string,
  preferred: string,
  componentImport: string,
): { identifier: string; importLine: string | null } {
  const bindings = importBindings(text);
  for (let attempt = 1; ; attempt += 1) {
    const identifier = attempt === 1 ? preferred : `${preferred}${attempt}`;
    const bound = bindings.filter((item) => item.identifier === identifier);
    if (bound.length === 0)
      return {
        identifier,
        importLine: `import ${identifier} from '${componentImport}';\n`,
      };
    // Reuse only a value import of this same file's default export. A type-only,
    // namespace or named import of it holds something else, so the name is
    // taken but can't render the piece.
    if (
      bound.every(
        (item) =>
          item.specifier === componentImport &&
          !item.typeOnly &&
          item.kind === 'default',
      )
    )
      return { identifier, importLine: null };
  }
}

function resolveComponentTarget(
  root: string,
  baseName: string,
  item: LibraryPiece,
):
  | {
      ok: true;
      componentName: string;
      componentFile: string;
      existed: boolean;
    }
  | { ok: false; problem: string } {
  for (let attempt = 1; ; attempt += 1) {
    const componentName = attempt === 1 ? baseName : `${baseName}${attempt}`;
    const componentFile = path.join(
      root,
      'src/components',
      `${componentName}.astro`,
    );
    if (!isInside(root, componentFile))
      return { ok: false, problem: 'That path is outside the site.' };
    if (!fs.existsSync(componentFile))
      return { ok: true, componentName, componentFile, existed: false };
    const existing = fs.readFileSync(componentFile, 'utf8');
    if (isSamePieceFile(existing, item))
      return { ok: true, componentName, componentFile, existed: true };
  }
}

export function ensureTokensImport(
  root: string,
  pageFile: string,
  text: string,
): string {
  const tokensFile = path.join(root, 'cauldron/tokens.css');
  if (!fs.existsSync(tokensFile) || text.includes('cauldron/tokens.css')) {
    return text;
  }
  let relative = path
    .relative(path.dirname(pageFile), tokensFile)
    .split(path.sep)
    .join('/');
  if (!relative.startsWith('.')) relative = `./${relative}`;
  return prependFrontmatterLine(text, `import '${relative}';\n`);
}

function prependFrontmatterLine(source: string, line: string): string {
  if (frontmatterOpening.test(source)) {
    return source.replace(frontmatterOpening, (prefix) => `${prefix}${line}`);
  }
  if (source.startsWith('\uFEFF')) {
    return `\uFEFF---\n${line}---\n${source.slice(1)}`;
  }
  return `---\n${line}---\n${source}`;
}

/**
 * Pieces whose markup changed shape after release. Bump a piece's number when
 * its markup changes again, so inline copies of each version keep their own CSS.
 */
const STYLE_REVISION: Record<string, number> = {
  'glow-action': 2,
  'newsletter-footer': 2,
  'woven-cloth': 2,
  'dock-nav': 3,
  'editorial-hero': 2,
  'aurora-field': 4,
  'dot-matrix': 3,
  'grain-gradient': 3,
  coverflow: 2,
  stepper: 2,
  'spotlight-card': 2,
  'bento-grid': 2,
  'holo-card': 3,
  'pill-nav': 2,
  'specular-button': 2,
  'glow-cta': 2,
  'stat-band': 2,
  'pricing-ticket': 2,
  'gradient-headline': 2,
  'shiny-sweep': 2,
  'marquee-strip': 2,
  'masonry-gallery': 2,
  'editorial-diptych': 2,
  'split-cta-button': 2,
  'pull-quote': 2,
  'faq-list': 2,
  'comparison-table': 2,
  'team-grid': 2,
  'location-hours': 2,
  'post-list': 2,
};

export function inlineLibraryPiece(pieceId: string): {
  id: string;
  name: string;
  sectionHtml: string;
  styleCss: string;
  /** Just the shared parts, for a page that already has an older copy's CSS. */
  sharedCss: string;
  markerClass: string;
  script?: string;
} | null {
  const found = [...LIBRARY, ...EXTENDED_LIBRARY].find(
    (item) => item.id === pieceId,
  );
  if (!found || !found.codeAllowed) return null;
  const markup = found.markup.replaceAll(
    '{emailId}',
    `"cauldron-email-${crypto.randomUUID()}"`,
  );
  const indented = markup
    .split('\n')
    .map((line) => (line.trim() === '' ? '' : `  ${line}`))
    .join('\n');
  // A redesigned piece's inline copy carries only its revision class, and its
  // rules are scoped to that class doubled. The older copy's rules (and an
  // owner's edits to them) are on the base class, so they can't reach the new
  // copy, and the new rules can't reach the old one. "Already styled" looks for
  // this revision's class, so the new copy always brings its own stylesheet.
  const revision = STYLE_REVISION[found.id];
  const sectionClass = revision
    ? `cauldron-${found.id}-r${revision}`
    : `cauldron-${found.id}`;
  const doubled = `.${sectionClass}.${sectionClass}`;
  const styleCss = found.styles.split(`.cauldron-${found.id}`).join(doubled);
  const rawScript = found.script?.trim();
  const script = rawScript
    ? rawScript.split(`.cauldron-${found.id}`).join(`.${sectionClass}`)
    : undefined;
  return {
    id: found.id,
    name: found.name,
    sectionHtml: `<section class="${sectionClass}">\n${indented}\n</section>`,
    styleCss: styleCss.trim(),
    // Appended after an older copy's own CSS, so the parts go in :where() to
    // add nothing to specificity: the page's existing rules still win, and the
    // parts only fill in what the older CSS never had.
    sharedCss: sharedParts(found.id)
      .split(`.cauldron-${found.id}`)
      .join(doubled)
      .replace(/ (\.c-[\w-]+(?:\[[^\]]*\]|:[\w-]+)*)/g, ' :where($1)')
      .trim(),
    markerClass: sectionClass,
    script,
  };
}

function escapeReplacementTag(tag: string): string {
  return tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type LibraryReplacementMatch = {
  0: string;
  index: number;
};

function templateStart(text: string): number {
  const opening = frontmatterOpening.exec(text);
  if (!opening) return 0;
  const afterOpening = text.slice(opening[0].length);
  const closing =
    /^(?:---[ \t]*(?:\r?\n|$)|[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$))/.exec(
      afterOpening,
    );
  return closing ? opening[0].length + closing[0].length : 0;
}

/**
 * Strips JS/TS line and block comments while keeping strings and template
 * literal interpolations (`${Foo.name}`) intact so binding-usage checks never
 * drop an import that is still referenced inside an interpolation.
 */
const STRIP_REGEX_PREFIX_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'typeof',
  'void',
  'delete',
  'new',
  'else',
  'yield',
  'await',
]);

function stripJsComments(code: string): string {
  let out = '';
  let quote: string | null = null;
  let braceDepth = 0;
  const templateBraceDepths: number[] = [];
  const parenIsCondition: boolean[] = [];
  let pendingCondition = false;
  let canStartRegex = true;
  let afterDot = false;
  let word = '';
  let wordAfterDot = false;
  let wordCanStartRegex = true;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i];
    const nextCh = code[i + 1];
    if (quote) {
      if (ch === '\\') {
        out += ch + (nextCh ?? '');
        i += 1;
      } else if (quote === '`' && ch === '$' && nextCh === '{') {
        templateBraceDepths.push(braceDepth);
        braceDepth += 1;
        quote = null;
        canStartRegex = true;
        afterDot = false;
        pendingCondition = false;
        out += '${';
        i += 1;
      } else {
        if (ch === quote) {
          quote = null;
          canStartRegex = false;
          afterDot = false;
        }
        out += ch;
      }
      continue;
    }
    if (/[\p{ID_Continue}$]/u.test(ch)) {
      if (!word) {
        wordAfterDot = afterDot;
        wordCanStartRegex = canStartRegex;
        afterDot = false;
      }
      word += ch;
      out += ch;
      continue;
    }
    if (word) {
      if (wordAfterDot) {
        canStartRegex = false;
        pendingCondition = false;
      } else if (word === 'of') {
        canStartRegex = !wordCanStartRegex;
        pendingCondition = false;
      } else {
        canStartRegex = STRIP_REGEX_PREFIX_KEYWORDS.has(word);
        pendingCondition =
          word === 'if' ||
          word === 'while' ||
          word === 'for' ||
          word === 'with';
      }
      word = '';
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      pendingCondition = false;
      afterDot = false;
      out += ch;
    } else if (ch === '/' && nextCh === '/') {
      while (i < code.length && code[i] !== '\n') i += 1;
      if (i < code.length) out += '\n';
    } else if (ch === '/' && nextCh === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end === -1 ? code.length : end + 2;
      out += code.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else if (ch === '/' && canStartRegex) {
      let j = i + 1;
      let inClass = false;
      for (; j < code.length && code[j] !== '\n'; j += 1) {
        if (code[j] === '\\') j += 1;
        else if (code[j] === '[') inClass = true;
        else if (code[j] === ']' && inClass) inClass = false;
        else if (code[j] === '/' && !inClass) break;
      }
      const stop = Math.min(j + 1, code.length);
      out += code.slice(i, stop);
      i = stop - 1;
      canStartRegex = false;
      afterDot = false;
      pendingCondition = false;
    } else if (
      (ch === '+' && nextCh === '+') ||
      (ch === '-' && nextCh === '-')
    ) {
      out += ch + nextCh;
      i += 1;
      afterDot = false;
      pendingCondition = false;
    } else if (ch === '.' && nextCh === '.' && code[i + 2] === '.') {
      out += '...';
      i += 2;
      canStartRegex = true;
      afterDot = false;
      pendingCondition = false;
    } else if (ch === '.') {
      out += ch;
      canStartRegex = false;
      afterDot = true;
      pendingCondition = false;
    } else if (ch === '!') {
      out += ch;
      if (nextCh === '=') canStartRegex = true;
      afterDot = false;
      pendingCondition = false;
    } else if (ch === '(') {
      out += ch;
      parenIsCondition.push(pendingCondition);
      pendingCondition = false;
      canStartRegex = true;
      afterDot = false;
    } else if (ch === ')') {
      out += ch;
      pendingCondition = false;
      canStartRegex = parenIsCondition.pop() ?? false;
      afterDot = false;
    } else if (ch === '{') {
      out += ch;
      braceDepth += 1;
      canStartRegex = true;
      afterDot = false;
      pendingCondition = false;
    } else if (ch === '}') {
      out += ch;
      braceDepth -= 1;
      pendingCondition = false;
      afterDot = false;
      if (
        templateBraceDepths.length > 0 &&
        templateBraceDepths[templateBraceDepths.length - 1] === braceDepth
      ) {
        templateBraceDepths.pop();
        quote = '`';
        canStartRegex = false;
      } else {
        canStartRegex = false;
      }
    } else {
      out += ch;
      if (!/\s/.test(ch)) {
        canStartRegex = ch !== ']';
        afterDot = false;
        pendingCondition = false;
      }
    }
  }
  return out;
}

function hasTemplateExpressionIdentifier(
  maskedTemplate: string,
  identifierRe: RegExp,
): boolean {
  let braceDepth = 0;
  let exprStart = -1;
  let quote: string | null = null;
  for (let i = 0; i < maskedTemplate.length; i += 1) {
    const ch = maskedTemplate[i];
    const nextCh = maskedTemplate[i + 1];
    if (braceDepth === 0) {
      if (ch === '{') {
        braceDepth = 1;
        exprStart = i + 1;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '/' && nextCh === '/') {
      while (i < maskedTemplate.length && maskedTemplate[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && nextCh === '*') {
      const end = maskedTemplate.indexOf('*/', i + 2);
      i = end === -1 ? maskedTemplate.length : end + 1;
      continue;
    }
    if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth === 0) {
        const expr = maskedTemplate.slice(exprStart, i);
        if (identifierRe.test(stripJsComments(expr))) return true;
      }
    }
  }
  // Unbalanced `{`: conservatively assume the binding may still be referenced.
  return braceDepth > 0;
}

export function findLibraryReplacement(
  text: string,
  tag: string,
): LibraryReplacementMatch | null {
  let index = templateStart(text);
  while (index < text.length) {
    const nextTagStart = text.indexOf('<', index);
    if (nextTagStart === -1) return null;

    if (text[nextTagStart + 1] === '/') {
      const endClose = text.indexOf('>', nextTagStart);
      index = endClose === -1 ? text.length : endClose + 1;
      continue;
    }
    if (text.startsWith('<!--', nextTagStart)) {
      const endComment = text.indexOf('-->', nextTagStart + 4);
      index = endComment === -1 ? text.length : endComment + 3;
      continue;
    }

    const parsed = parseTag(text, nextTagStart);
    if (!parsed) {
      index = nextTagStart + 1;
      continue;
    }

    const lower = parsed.name.toLowerCase();
    if ((lower === 'script' || lower === 'style') && parsed.name !== tag) {
      if (parsed.selfClosing) {
        index = parsed.tagEnd;
      } else {
        const closing = findClosingTag(text, parsed);
        index = closing ? closing.end : parsed.tagEnd;
      }
      continue;
    }

    if (parsed.name === tag) {
      if (parsed.selfClosing) {
        return {
          0: text.slice(parsed.start, parsed.tagEnd),
          index: parsed.start,
        };
      }
      const closing = findClosingTag(text, parsed);
      if (closing) {
        return {
          0: text.slice(parsed.start, closing.end),
          index: parsed.start,
        };
      }
      index = parsed.tagEnd;
      continue;
    }

    index = parsed.tagEnd;
  }
  return null;
}

/**
 * Copies the piece into the site as the site's own file, and places it on one page.
 * Touches only those two files (plan 4.3, check 1).
 */
export function addPiece(
  root: string,
  options: {
    pieceId: string;
    page: string;
    mode: 'add' | 'replace';
    replaceSelector?: string;
    baseHash?: string;
  },
): AddResult {
  const piece_ = [...LIBRARY, ...EXTENDED_LIBRARY].find(
    (item) => item.id === options.pieceId,
  );
  if (!piece_)
    return { ok: false, problem: 'That piece is not in the starter set.' };
  if (!piece_.codeAllowed)
    return { ok: false, problem: 'That piece is a link only, not code.' };

  const resolvedPage = resolvePageFileResult(root, options.page);
  if (!resolvedPage.ok) return { ok: false, problem: resolvedPage.problem };
  const pageFile = resolvedPage.file;

  const baseName = piece_.name.replace(/[^A-Za-z]/g, '') || 'Section';
  const target = resolveComponentTarget(root, baseName, piece_);
  if (!target.ok) return target;
  const { componentName, componentFile, existed } = target;

  if (options.mode === 'replace' && !options.replaceSelector) {
    return { ok: false, problem: 'Choose the component tag to replace first.' };
  }
  const original = fs.readFileSync(pageFile, 'utf8');
  if (
    options.baseHash !== undefined &&
    (!options.baseHash || hashOf(original) !== options.baseHash)
  ) {
    return {
      ok: false,
      problem:
        'That page changed since the replacement section was selected. Refresh and try again.',
    };
  }
  let next = original;
  let componentImport = path
    .relative(path.dirname(pageFile), componentFile)
    .split(path.sep)
    .join('/');
  if (!componentImport.startsWith('.'))
    componentImport = `./${componentImport}`;
  const placement = bindComponentName(next, componentName, componentImport);
  const localName = placement.identifier;
  const importLine = placement.importLine;

  if (importLine) {
    next = prependFrontmatterLine(next, importLine);
  }

  // The piece is written in the site's direction, so the page has to load the tokens.
  next = ensureTokensImport(root, pageFile, next);

  if (options.mode === 'replace' && options.replaceSelector) {
    const selector = escapeReplacementTag(options.replaceSelector);
    const match = findLibraryReplacement(next, options.replaceSelector);
    if (!match) {
      return {
        ok: false,
        problem: `I could not find <${options.replaceSelector} /> on that page to replace.`,
      };
    }
    next =
      next.slice(0, match.index) +
      `<${localName} />` +
      next.slice(match.index + match[0].length);
    // Drop the import of the tag it replaced only when nothing else uses it
    // (no remaining component tag, no live frontmatter binding reference, and
    // no template expression reference). Keep conservatively when uncertain.
    if (
      options.replaceSelector !== localName &&
      !findLibraryReplacement(next, options.replaceSelector)
    ) {
      const fmEnd = templateStart(next);
      if (fmEnd > 0) {
        const fmSection = next.slice(0, fmEnd);
        const importRe = new RegExp(
          `^[ \\t]*import\\s+${selector}\\s+from\\s+['"][^'"]+['"];?[ \\t]*\\r?\\n?`,
          'm',
        );
        if (importRe.test(fmSection)) {
          const fmWithoutImport = fmSection.replace(importRe, '');
          const identifierRe = new RegExp(`(?<![$\\w])${selector}(?![$\\w])`);
          const opening = frontmatterOpening.exec(fmWithoutImport);
          const fmBody = opening
            ? fmWithoutImport
                .slice(opening[0].length)
                .replace(/\r?\n?---[ \t]*(?:\r?\n|$)$/, '')
            : '';
          const usedInFrontmatter = identifierRe.test(stripJsComments(fmBody));
          const usedInTemplate = hasTemplateExpressionIdentifier(
            maskAstroNonTemplate(next).slice(fmEnd),
            identifierRe,
          );
          if (!usedInFrontmatter && !usedInTemplate) {
            next = fmWithoutImport + next.slice(fmEnd);
          }
        }
      }
    }
  } else {
    next = placeOnPage(next, localName);
  }

  // Re-adding the same Cauldron piece must not overwrite owner edits; an unrelated
  // component with the same name already got a distinct suffix above.
  let createdComponent = false;
  try {
    if (!existed) {
      fs.mkdirSync(path.dirname(componentFile), { recursive: true });
      createFileAtomic(componentFile, piece_.astro);
      createdComponent = true;
    }
    writeFileAtomic(pageFile, next);
  } catch (error) {
    if (createdComponent) {
      try {
        fs.unlinkSync(componentFile);
      } catch {
        // Best-effort cleanup so a failed page write does not leave an orphan component.
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Library add failed for ${piece_.id}:`, error);
    return {
      ok: false,
      problem: `Could not write component files: ${detail}`,
    };
  }
  return {
    ok: true,
    componentFile: path.relative(root, componentFile),
    page: path.relative(root, pageFile),
    replaced: options.replaceSelector,
    reusedExisting: existed,
  };
}

export function resolvePageFileResult(
  root: string,
  page: string,
):
  | { ok: true; file: string }
  | { ok: false; problem: string; ambiguous?: boolean } {
  const clean = page.replace(/^\/+|\/+$/g, '');
  const candidates =
    clean === ''
      ? [path.join(root, 'src/pages', 'index.astro')]
      : [
          path.join(root, 'src/pages', `${clean}.astro`),
          path.join(root, 'src/pages', clean, 'index.astro'),
        ];
  const seen = new Set<string>();
  const matches: string[] = [];
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    if (isInside(root, candidate) && fs.existsSync(candidate)) {
      matches.push(candidate);
    }
  }
  if (matches.length === 0) {
    return { ok: false, problem: `No page file for ${page}.` };
  }
  if (matches.length > 1) {
    const list = matches.map((m) => path.relative(root, m)).join(' and ');
    return {
      ok: false,
      problem: `Multiple page files match ${page} (${list}). Keep only one.`,
      ambiguous: true,
    };
  }
  return { ok: true, file: matches[0] };
}

export function resolvePageFile(root: string, page: string): string | null {
  const result = resolvePageFileResult(root, page);
  return result.ok ? result.file : null;
}
