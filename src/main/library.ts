import fs from 'node:fs';
import path from 'node:path';
import { createFileAtomic, isInside, writeFileAtomic } from './files';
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
    'A quiet closing block with one field, one button and a line of reassurance.',
    `<div class="inner">
  <div>
    <h2>One good letter, now and then.</h2>
    <p>Nothing else. No noise, no weekly nagging.</p>
  </div>
  <form class="form" action="/" method="post">
    <label for={emailId}>Email address</label>
    <div class="row">
      <input id={emailId} name="email" type="email" autocomplete="email" required />
      <button type="submit" class="c-btn c-btn-primary">Join</button>
    </div>
  </form>
</div>`,
    `.cauldron-newsletter-footer {
  background: var(--cauldron-c-surface);
  color: var(--cauldron-c-ink);
  border-top: 1px solid var(--cauldron-c-line);
  padding: var(--cauldron-space-7) var(--cauldron-space-5);
}
.cauldron-newsletter-footer .inner {
  max-width: 72ch;
  margin-inline: auto;
  display: grid;
  gap: var(--cauldron-space-4);
}
.cauldron-newsletter-footer h2 {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-5);
  margin: 0 0 var(--cauldron-space-2);
}
.cauldron-newsletter-footer p {
  font-family: var(--cauldron-font-body);
  color: var(--cauldron-c-muted);
  margin: 0;
}
.cauldron-newsletter-footer label {
  display: block;
  font-size: var(--cauldron-size-1);
  color: var(--cauldron-c-muted);
  margin-bottom: var(--cauldron-space-2);
}
.cauldron-newsletter-footer .row {
  display: flex;
  gap: var(--cauldron-space-2);
  flex-wrap: wrap;
}
.cauldron-newsletter-footer input {
  flex: 1 1 16rem;
  min-width: 0;
  font: inherit;
  color: var(--cauldron-c-ink);
  background: var(--cauldron-c-bg);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-control, var(--cauldron-radius-1));
  min-height: 44px;
  padding: var(--cauldron-space-2) var(--cauldron-space-3);
}
.cauldron-newsletter-footer input:focus-visible {
  outline: 2px solid var(--cauldron-c-primary);
  outline-offset: 1px;
}
.cauldron-newsletter-footer button:focus-visible {
  outline: 2px solid var(--cauldron-c-ink);
  outline-offset: 2px;
}
@media (min-width: 720px) {
  .cauldron-newsletter-footer .inner {
    grid-template-columns: 1fr auto;
    align-items: end;
  }
}`,
  ),

  piece(
    'glow-action',
    'Soft-light button',
    'Buttons',
    'One button with a soft light behind it, for the single most important action on a page.',
    `<div class="stage">
  <a class="c-btn c-btn-primary c-btn-lg glow" href="/contact/">Book a chat</a>
</div>`,
    `.cauldron-glow-action {
  background: var(--cauldron-c-bg);
  padding: var(--cauldron-space-6) var(--cauldron-space-5);
  display: grid;
  place-items: center;
}
.cauldron-glow-action .stage {
  position: relative;
  display: inline-block;
}
.cauldron-glow-action .stage::before {
  content: '';
  position: absolute;
  inset: -14% -8%;
  background: var(--cauldron-c-primary);
  filter: blur(28px);
  opacity: 0.35;
  /* Light is soft whatever the button's shape: the glow stays a rounded blob. */
  border-radius: var(--cauldron-radius-4);
  z-index: 0;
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
  outline: 2px solid var(--cauldron-c-ink);
  outline-offset: 3px;
}
@media (prefers-reduced-motion: reduce) {
  .cauldron-glow-action .glow {
    transition: none;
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
    'A woven texture behind a quiet message, drawn with gradients instead of images or shaders.',
    `<div class="cloth">
  <p>Woven from paper and thread.</p>
</div>`,
    `.cauldron-woven-cloth {
  padding: var(--cauldron-space-8) var(--cauldron-space-5);
  background: var(--cauldron-c-bg);
}
.cauldron-woven-cloth .cloth {
  min-height: 320px;
  display: grid;
  place-items: center;
  color: var(--cauldron-c-ink);
  border: 1px solid var(--cauldron-c-line);
  border-radius: var(--cauldron-radius-2);
  background-image:
    repeating-linear-gradient(
      45deg,
      color-mix(in srgb, var(--cauldron-c-ink) 6%, transparent) 0 1px,
      transparent 1px 7px
    ),
    repeating-linear-gradient(
      -45deg,
      color-mix(in srgb, var(--cauldron-c-ink) 4%, transparent) 0 1px,
      transparent 1px 7px
    ),
    radial-gradient(
      120% 90% at 20% 0%,
      color-mix(in srgb, var(--cauldron-c-surface) 70%, transparent),
      transparent 60%
    );
}
.cauldron-woven-cloth p {
  font-family: var(--cauldron-font-display);
  font-size: var(--cauldron-size-4);
  letter-spacing: 0.02em;
  margin: 0;
  opacity: 0.9;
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
): string {
  // Never interpolate site files into a preview. Only the shipped component and
  // the selected design tokens are used. Escaping '<' keeps tokens inside CSS.
  const css = tokensCss(direction).replaceAll('<', '\\3c ');
  const markup = piece.markup
    .replaceAll('{emailId}', '"cauldron-news-email-preview"')
    .replace(/href="[^"]*"/g, 'href="#"');
  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'; base-uri 'none'" />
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
<body><section class="cauldron-${piece.id}">${markup}</section></body></html>`;
}

/**
 * Puts the piece inside the page, never after it. Pages that close with a layout
 * component (`</Base>`, `</Layout>`) used to get the new section after `</html>`,
 * outside the page body; now it becomes the layout's last child.
 */
function placeOnPage(text: string, componentName: string): string {
  const tag = `<${componentName} />`;
  const inMain = /^([ \t]*)<\/main>/m.exec(text);
  if (inMain)
    return text.replace(
      /^([ \t]*)<\/main>/m,
      (_match, pad: string) => `${pad}  ${tag}\n${pad}</main>`,
    );
  const inBody = /^([ \t]*)<\/body>/m.exec(text);
  if (inBody)
    return text.replace(
      /^([ \t]*)<\/body>/m,
      (_match, pad: string) => `${pad}  ${tag}\n${pad}</body>`,
    );
  // A layout's closing tag sits at the start of its line; anything indented is
  // a component inside the page and is left alone.
  const layout = /^<\/[A-Z][A-Za-z0-9]*>[ \t]*$/m;
  if (layout.test(text)) return text.replace(layout, `${tag}\n$&`);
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

export function importBindings(text: string): ImportBinding[] {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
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
  const tokensImport = `import '${relative}';\n`;
  if (/^---\r?\n/.test(text)) {
    return text.replace(/^---\r?\n/, (fence) => `${fence}${tokensImport}`);
  }
  return `---\n${tokensImport}---\n${text}`;
}

export function inlineLibraryPiece(pieceId: string): {
  id: string;
  name: string;
  sectionHtml: string;
  styleCss: string;
  /** Just the shared parts, for a page that already has an older copy's CSS. */
  sharedCss: string;
  markerClass: string;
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
  const doubled = `.cauldron-${found.id}.cauldron-${found.id}`;
  const styleCss = found.styles.split(`.cauldron-${found.id}`).join(doubled);
  return {
    id: found.id,
    name: found.name,
    sectionHtml: `<section class="cauldron-${found.id}">\n${indented}\n</section>`,
    styleCss: styleCss.trim(),
    // Appended after an older copy's own CSS, so the parts go in :where() to
    // add nothing to specificity: the page's existing rules still win, and the
    // parts only fill in what the older CSS never had.
    sharedCss: sharedParts(found.id)
      .split(`.cauldron-${found.id}`)
      .join(doubled)
      .replace(/ (\.c-[\w-]+(?:\[[^\]]*\]|:[\w-]+)*)/g, ' :where($1)')
      .trim(),
    markerClass: `cauldron-${found.id}`,
  };
}

function escapeReplacementTag(tag: string): string {
  return tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function findLibraryReplacement(
  text: string,
  tag: string,
): RegExpExecArray | null {
  return new RegExp(`<${escapeReplacementTag(tag)}(\\s[^>]*)?/>`).exec(text);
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
  },
): AddResult {
  const piece_ = [...LIBRARY, ...EXTENDED_LIBRARY].find(
    (item) => item.id === options.pieceId,
  );
  if (!piece_)
    return { ok: false, problem: 'That piece is not in the starter set.' };
  if (!piece_.codeAllowed)
    return { ok: false, problem: 'That piece is a link only, not code.' };

  const pageFile = resolvePage(root, options.page);
  if (!pageFile)
    return { ok: false, problem: `No page file for ${options.page}.` };

  const baseName = piece_.name.replace(/[^A-Za-z]/g, '') || 'Section';
  const target = resolveComponentTarget(root, baseName, piece_);
  if (!target.ok) return target;
  const { componentName, componentFile, existed } = target;

  if (options.mode === 'replace' && !options.replaceSelector) {
    return { ok: false, problem: 'Choose the component tag to replace first.' };
  }
  const original = fs.readFileSync(pageFile, 'utf8');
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
    if (/^---\r?\n/.test(next))
      next = next.replace(/^---\r?\n/, (fence) => `${fence}${importLine}`);
    else next = `---\n${importLine}---\n${next}`;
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
    // Drop the import of the tag it replaced when nothing else uses it, so the
    // page does not keep importing a component it no longer renders.
    if (
      selector !== localName &&
      !new RegExp(`<${selector}[\\s/>]`).test(next)
    ) {
      next = next.replace(
        new RegExp(
          `^import\\s+${selector}\\s+from\\s+['"][^'"]+['"];\\r?\\n`,
          'm',
        ),
        '',
      );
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

function resolvePage(root: string, page: string): string | null {
  const clean = page.replace(/^\/+|\/+$/g, '');
  const candidates = [
    path.join(root, 'src/pages', `${clean}.astro`),
    path.join(root, 'src/pages', clean, 'index.astro'),
  ];
  return (
    candidates.find(
      (candidate) => isInside(root, candidate) && fs.existsSync(candidate),
    ) ?? null
  );
}
