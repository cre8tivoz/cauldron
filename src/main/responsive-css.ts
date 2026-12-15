import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashOf, isInside, writeFileAtomic } from './files';
import type {
  ResponsiveBreakpoint,
  ResponsiveStyleMap,
} from '../responsive-layer';

export const RESPONSIVE_CSS_REL = 'cauldron/responsive.css';
const HEADER_COMMENT =
  '/* Managed by Cauldron responsive layer edits. Plain CSS; safe to edit or keep without Cauldron. */';
const MANAGED_START = '/* cauldron:responsive:start */';
const MANAGED_END = '/* cauldron:responsive:end */';

const BREAKPOINT_WIDTHS: Record<ResponsiveBreakpoint, number> = {
  tablet: 768,
  phone: 375,
};

const VALID_ID = /^r-[a-z0-9_-]{4,24}$/i;
const VALID_PROP = /^[a-z][a-z0-9-]*$/;
const UNSAFE_VALUE = /[;{}\r\n]|\/\*|\*\/|\burl\s*\(/i;

export type ResponsiveRuleSet = Record<
  ResponsiveBreakpoint,
  Record<string, Record<string, string>>
>;

/** Deterministic, human-readable identifier for targeting an element in CSS. */
export function createResponsiveId(
  relativeFile: string,
  line: number,
  column: number,
  name: string,
): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${relativeFile}:${line}:${column}:${name}`)
    .digest('hex')
    .slice(0, 8);
  return `r-${digest}`;
}

export function isValidResponsiveId(id: string): boolean {
  return VALID_ID.test(id);
}

/**
 * Allocates a unique responsive ID that will not collide with any existing
 * `data-cauldron-r` attribute in the file or any selector already present in
 * `cauldron/responsive.css` (even after sections move to an earlier line).
 */
export function allocateResponsiveId(
  siteRoot: string,
  sourceText: string,
  relativeFile: string,
  line: number,
  column: number,
  name: string,
): string {
  const used = new Set<string>();
  const attrPattern = /\bdata-cauldron-r\s*=\s*["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(sourceText)) !== null) {
    used.add(match[1]);
  }
  const cssFile = path.join(siteRoot, RESPONSIVE_CSS_REL);
  if (isInside(siteRoot, cssFile) && fs.existsSync(cssFile)) {
    const parsed = parseResponsiveCss(fs.readFileSync(cssFile, 'utf8'));
    for (const id of Object.keys(parsed.tablet)) used.add(id);
    for (const id of Object.keys(parsed.phone)) used.add(id);
  }

  let candidate = createResponsiveId(relativeFile, line, column, name);
  while (used.has(candidate)) {
    candidate = `r-${crypto.randomBytes(4).toString('hex')}`;
  }
  return candidate;
}

/**
 * Remaps every `data-cauldron-r="..."` attribute in a duplicated section's
 * markup to a fresh unique ID and clones any existing breakpoint rules for
 * those IDs in `cauldron/responsive.css` so the original and duplicate stay
 * independently editable.
 */
export function cloneResponsiveIdsInMarkup(
  siteRoot: string,
  fullPageText: string,
  markup: string,
): {
  markup: string;
  remapped: Record<string, string>;
  cssWrite?: ResponsiveFileWrite;
} {
  const attrPattern = /\bdata-cauldron-r\s*=\s*(["'])([^"']+)\1/gi;
  const oldIds: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(markup)) !== null) {
    if (!oldIds.includes(match[2])) oldIds.push(match[2]);
  }
  if (oldIds.length === 0) return { markup, remapped: {} };

  const used = new Set<string>();
  const pagePattern = /\bdata-cauldron-r\s*=\s*["']([^"']+)["']/gi;
  while ((match = pagePattern.exec(fullPageText)) !== null) {
    used.add(match[1]);
  }
  const cssFile = path.join(siteRoot, RESPONSIVE_CSS_REL);
  const hasCss = isInside(siteRoot, cssFile) && fs.existsSync(cssFile);
  const beforeBytes = hasCss ? fs.readFileSync(cssFile) : null;
  const beforeCss = beforeBytes?.toString('utf8') ?? '';
  const parsed = hasCss
    ? parseResponsiveCss(beforeCss)
    : { tablet: {}, phone: {} };
  for (const id of Object.keys(parsed.tablet)) used.add(id);
  for (const id of Object.keys(parsed.phone)) used.add(id);

  const remapped: Record<string, string> = {};
  for (const oldId of oldIds) {
    let fresh = `r-${crypto.randomBytes(4).toString('hex')}`;
    while (used.has(fresh)) {
      fresh = `r-${crypto.randomBytes(4).toString('hex')}`;
    }
    used.add(fresh);
    remapped[oldId] = fresh;
  }

  const nextMarkup = markup.replace(
    /\bdata-cauldron-r\s*=\s*(["'])([^"']+)\1/gi,
    (whole, quote: string, id: string) => {
      const replacement = remapped[id];
      return replacement
        ? `data-cauldron-r=${quote}${replacement}${quote}`
        : whole;
    },
  );

  let cssWrite: ResponsiveFileWrite | undefined;
  if (hasCss) {
    let copiedAny = false;
    for (const [oldId, newId] of Object.entries(remapped)) {
      for (const bp of ['tablet', 'phone'] as const) {
        const existingRules = parsed[bp][oldId];
        if (existingRules && Object.keys(existingRules).length > 0) {
          parsed[bp][newId] = { ...existingRules };
          copiedAny = true;
        }
      }
    }
    if (copiedAny) {
      const afterCss = mergeResponsiveCss(beforeCss, parsed);
      writeFileAtomic(cssFile, afterCss);
      cssWrite = {
        file: cssFile,
        before: beforeCss,
        beforeBytes,
        after: afterCss,
        beforeHash: hashOf(beforeCss),
        afterHash: hashOf(afterCss),
        created: false,
      };
    }
  }

  return { markup: nextMarkup, remapped, ...(cssWrite ? { cssWrite } : {}) };
}

/** Finds the matching closing brace for the `{` at `openBraceIndex`. */
function findMatchingBrace(text: string, openBraceIndex: number): number {
  let depth = 0;
  let inComment = false;
  let quote: string | null = null;
  for (let i = openBraceIndex; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Extracts Cauldron-managed `[data-cauldron-r="..."]` rules inside the two
 * managed breakpoints (`768px` and `375px`) while preserving any custom CSS
 * rules or extra media queries byte-for-byte.
 */
function extractManagedAndPreserved(css: string): {
  rules: ResponsiveRuleSet;
  preserved: string;
} {
  const rules: ResponsiveRuleSet = { tablet: {}, phone: {} };
  const preservedChunks: string[] = [];
  const mediaStartPattern =
    /@media\s*\(\s*max-width\s*:\s*(768|375)px\s*\)\s*\{/g;
  let cursor = 0;

  while (cursor < css.length) {
    mediaStartPattern.lastIndex = cursor;
    const match = mediaStartPattern.exec(css);
    if (!match) {
      preservedChunks.push(css.slice(cursor));
      break;
    }
    const blockStart = match.index;
    const openBrace = blockStart + match[0].length - 1;
    const closeBrace = findMatchingBrace(css, openBrace);
    if (closeBrace === -1) {
      preservedChunks.push(css.slice(cursor));
      break;
    }

    preservedChunks.push(css.slice(cursor, blockStart));
    const bp: ResponsiveBreakpoint = match[1] === '768' ? 'tablet' : 'phone';
    const body = css.slice(openBrace + 1, closeBrace);

    // Walk top-level rules inside the @media body so compound selectors like
    // `body [data-cauldron-r="r1"]` or `[data-cauldron-r="r1"]:hover` are never
    // partially stripped into invalid CSS.
    const customInsideBody: string[] = [];
    let ruleCursor = 0;
    while (ruleCursor < body.length) {
      let openRuleBrace = -1;
      let inComment = false;
      let quote: string | null = null;
      for (let i = ruleCursor; i < body.length; i += 1) {
        const ch = body[i];
        const nextCh = body[i + 1];
        if (inComment) {
          if (ch === '*' && nextCh === '/') {
            inComment = false;
            i += 1;
          }
          continue;
        }
        if (quote) {
          if (ch === '\\') i += 1;
          else if (ch === quote) quote = null;
          continue;
        }
        if (ch === '/' && nextCh === '*') {
          inComment = true;
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          continue;
        }
        if (ch === '{') {
          openRuleBrace = i;
          break;
        }
      }
      if (openRuleBrace === -1) {
        customInsideBody.push(body.slice(ruleCursor));
        break;
      }
      const closeRuleBrace = findMatchingBrace(body, openRuleBrace);
      if (closeRuleBrace === -1) {
        customInsideBody.push(body.slice(ruleCursor));
        break;
      }
      const rawSelector = body.slice(ruleCursor, openRuleBrace);
      const cleanSelector = rawSelector.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      const managedSel = /^\[data-cauldron-r="([a-z0-9_-]+)"\]$/i.exec(
        cleanSelector,
      );
      if (managedSel) {
        const id = managedSel[1];
        const declText = body.slice(openRuleBrace + 1, closeRuleBrace);
        const declarations: Record<string, string> = {};
        for (const line of declText.split(';')) {
          const idx = line.indexOf(':');
          if (idx === -1) continue;
          const prop = line.slice(0, idx).trim().toLowerCase();
          const rawVal = line
            .slice(idx + 1)
            .replace(/!important\s*$/i, '')
            .trim();
          if (prop && rawVal) declarations[prop] = rawVal;
        }
        if (Object.keys(declarations).length > 0) {
          rules[bp][id] = { ...rules[bp][id], ...declarations };
        }
      } else {
        customInsideBody.push(body.slice(ruleCursor, closeRuleBrace + 1));
      }
      ruleCursor = closeRuleBrace + 1;
    }
    const customRemainder = customInsideBody.join('').trim();
    if (customRemainder !== '') {
      preservedChunks.push(
        `@media (max-width: ${BREAKPOINT_WIDTHS[bp]}px) {\n  ${customRemainder}\n}`,
      );
    }

    cursor = closeBrace + 1;
  }

  const preserved = preservedChunks
    .join('')
    .replace(HEADER_COMMENT, '')
    .replace(MANAGED_START, '')
    .replace(MANAGED_END, '')
    .trim();

  return { rules, preserved };
}

/** Parses Cauldron's plain-CSS responsive override file into per-breakpoint rules. */
export function parseResponsiveCss(css: string): ResponsiveRuleSet {
  const startIdx = css.indexOf(MANAGED_START);
  const endIdx =
    startIdx !== -1
      ? css.indexOf(MANAGED_END, startIdx + MANAGED_START.length)
      : -1;
  if (startIdx !== -1 && endIdx !== -1) {
    const inside = css.slice(startIdx + MANAGED_START.length, endIdx);
    return extractManagedAndPreserved(inside).rules;
  }
  return extractManagedAndPreserved(css).rules;
}

function serialiseManagedBlocks(rules: ResponsiveRuleSet): string {
  const blocks: string[] = [];
  for (const bp of ['tablet', 'phone'] as const) {
    const ids = Object.keys(rules[bp])
      .filter((id) => Object.keys(rules[bp][id]).length > 0)
      .sort();
    if (ids.length === 0) continue;
    const idBlocks = ids.map((id) => {
      const props = Object.entries(rules[bp][id])
        .filter(([, val]) => val.trim() !== '')
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([prop, val]) => `    ${prop}: ${val} !important;`)
        .join('\n');
      return `  [data-cauldron-r="${id}"] {\n${props}\n  }`;
    });
    blocks.push(
      `@media (max-width: ${BREAKPOINT_WIDTHS[bp]}px) {\n${idBlocks.join('\n\n')}\n}`,
    );
  }
  if (blocks.length === 0) {
    return `${MANAGED_START}\n${MANAGED_END}`;
  }
  return `${MANAGED_START}\n${blocks.join('\n\n')}\n${MANAGED_END}`;
}

/** Serialises per-breakpoint overrides as plain CSS, tablet before phone. */
export function serialiseResponsiveCss(rules: ResponsiveRuleSet): string {
  return `${HEADER_COMMENT}\n\n${serialiseManagedBlocks(rules)}\n`;
}

/**
 * Updates only the Cauldron-managed section of `cauldron/responsive.css` while
 * preserving any custom CSS added outside (or alongside) managed rules.
 */
function mergeResponsiveCss(before: string, rules: ResponsiveRuleSet): string {
  const managedBlock = serialiseManagedBlocks(rules);
  if (before.trim() === '') {
    return `${HEADER_COMMENT}\n\n${managedBlock}\n`;
  }

  const startIdx = before.indexOf(MANAGED_START);
  const endIdx =
    startIdx !== -1
      ? before.indexOf(MANAGED_END, startIdx + MANAGED_START.length)
      : -1;

  if (startIdx !== -1 && endIdx !== -1) {
    const prefix = before.slice(0, startIdx).trimEnd();
    const inside = before.slice(startIdx + MANAGED_START.length, endIdx);
    const suffix = before.slice(endIdx + MANAGED_END.length).trimStart();
    const { preserved: customInside } = extractManagedAndPreserved(inside);
    const parts: string[] = [];
    if (prefix) parts.push(prefix);
    if (customInside) parts.push(customInside);
    parts.push(managedBlock);
    if (suffix) parts.push(suffix.trimEnd());
    return `${parts.join('\n\n')}\n`;
  }

  const { preserved } = extractManagedAndPreserved(before);
  if (preserved === '') {
    return `${HEADER_COMMENT}\n\n${managedBlock}\n`;
  }
  return `${HEADER_COMMENT}\n\n${preserved}\n\n${managedBlock}\n`;
}

export function readResponsiveStyles(
  siteRoot: string,
  responsiveId: string | null | undefined,
): ResponsiveStyleMap {
  if (!responsiveId || !VALID_ID.test(responsiveId)) {
    return { tablet: {}, phone: {} };
  }
  const file = path.join(siteRoot, RESPONSIVE_CSS_REL);
  if (!isInside(siteRoot, file) || !fs.existsSync(file)) {
    return { tablet: {}, phone: {} };
  }
  const parsed = parseResponsiveCss(fs.readFileSync(file, 'utf8'));
  return {
    tablet: { ...parsed.tablet[responsiveId] },
    phone: { ...parsed.phone[responsiveId] },
  };
}

export type ResponsiveFileWrite = {
  file: string;
  before: string;
  beforeBytes: Buffer | null;
  after: string;
  beforeHash: string;
  afterHash: string;
  created: boolean;
};

function relativeCssImportPath(fromAstroFile: string, cssFile: string): string {
  const rel = path
    .relative(path.dirname(fromAstroFile), cssFile)
    .split(path.sep)
    .join('/');
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function astroFrontmatter(source: string): string {
  if (!source.startsWith('---')) return '';
  const closeIdx = source.indexOf('\n---', 3);
  return closeIdx === -1 ? '' : source.slice(3, closeIdx);
}

function importedLocalAstroFiles(
  siteRoot: string,
  astroFile: string,
  source: string,
): string[] {
  const fm = astroFrontmatter(source);
  if (!fm) return [];
  const results: string[] = [];
  const importPattern =
    /import\s+[^'"]*?from\s+['"](\.[^'"]+\.astro)['"]\s*;?/g;
  let match: RegExpExecArray | null;
  while ((match = importPattern.exec(fm)) !== null) {
    const resolved = path.resolve(path.dirname(astroFile), match[1]);
    if (isInside(siteRoot, resolved) && fs.existsSync(resolved)) {
      results.push(resolved);
    }
  }
  return results;
}

function isLikelyLayoutFile(siteRoot: string, file: string): boolean {
  const rel = path.relative(siteRoot, file).split(path.sep).join('/');
  if (/(?:^|\/)layouts\//i.test(rel)) return true;
  if (/(?:^|\/)(?:Base|Layout|MainLayout|SiteLayout)\.astro$/i.test(rel)) {
    return true;
  }
  try {
    const text = fs.readFileSync(file, 'utf8');
    return /<!doctype\s+html|<head[\s>]/i.test(text);
  } catch {
    return false;
  }
}

function isStandalonePageFile(
  siteRoot: string,
  file: string,
  source: string,
): boolean {
  const rel = path.relative(siteRoot, file).split(path.sep).join('/');
  return (
    rel.startsWith('src/pages/') || /<!doctype\s+html|<head[\s>]/i.test(source)
  );
}

function insertResponsiveCssImport(
  astroFile: string,
  cssFile: string,
): ResponsiveFileWrite | null {
  const beforeBytes = fs.readFileSync(astroFile);
  const before = beforeBytes.toString('utf8');
  if (before.includes('cauldron/responsive.css')) return null;

  const importLine = `import '${relativeCssImportPath(astroFile, cssFile)}';`;
  let after: string;
  const tokenImport = /import\s+['"][^'"]*cauldron\/tokens\.css['"];?/;
  if (tokenImport.test(before)) {
    after = before.replace(tokenImport, (match) => `${match}\n${importLine}`);
  } else if (before.startsWith('---')) {
    const closeIdx = before.indexOf('\n---', 3);
    if (closeIdx === -1) return null;
    after = `${before.slice(0, closeIdx)}\n${importLine}${before.slice(closeIdx)}`;
  } else {
    after = `---\n${importLine}\n---\n${before}`;
  }
  writeFileAtomic(astroFile, after);
  return {
    file: astroFile,
    before,
    beforeBytes,
    after,
    beforeHash: hashOf(before),
    afterHash: hashOf(after),
    created: false,
  };
}

/**
 * Resolves the `.astro` file that should import `cauldron/responsive.css`:
 * - Returns `{ kind: 'already-imported' }` if the target or an imported layout
 *   already imports it.
 * - Returns `{ kind: 'wire', file }` for the layout (or standalone page) to add
 *   the import to.
 * - Returns `{ kind: 'unsupported', problem }` if no layout or standalone page
 *   can be wired so callers visibly refuse instead of writing an unused file.
 */
function resolveResponsiveImportTarget(
  siteRoot: string,
  targetFile?: string,
):
  | { kind: 'already-imported' }
  | { kind: 'wire'; file: string }
  | { kind: 'unsupported'; problem: string } {
  const baseLayout = path.join(siteRoot, 'src', 'layouts', 'Base.astro');
  const hasBaseLayout =
    isInside(siteRoot, baseLayout) && fs.existsSync(baseLayout);

  if (targetFile) {
    if (
      !isInside(siteRoot, targetFile) ||
      !fs.existsSync(targetFile) ||
      !targetFile.endsWith('.astro')
    ) {
      return {
        kind: 'unsupported',
        problem:
          'Responsive overrides can only be wired into an Astro page or layout inside this site.',
      };
    }
    const source = fs.readFileSync(targetFile, 'utf8');
    if (source.includes('cauldron/responsive.css')) {
      return { kind: 'already-imported' };
    }

    const imported = importedLocalAstroFiles(siteRoot, targetFile, source);
    for (const candidate of imported) {
      const candidateText = fs.readFileSync(candidate, 'utf8');
      if (candidateText.includes('cauldron/responsive.css')) {
        return { kind: 'already-imported' };
      }
      // Check one further layout hop (e.g. Page -> PostLayout -> BaseLayout).
      for (const nested of importedLocalAstroFiles(
        siteRoot,
        candidate,
        candidateText,
      )) {
        if (
          fs.readFileSync(nested, 'utf8').includes('cauldron/responsive.css')
        ) {
          return { kind: 'already-imported' };
        }
      }
    }

    const importedLayout = imported.find((candidate) =>
      isLikelyLayoutFile(siteRoot, candidate),
    );
    if (importedLayout) {
      return { kind: 'wire', file: importedLayout };
    }

    if (isStandalonePageFile(siteRoot, targetFile, source)) {
      return { kind: 'wire', file: targetFile };
    }

    if (hasBaseLayout) {
      const baseText = fs.readFileSync(baseLayout, 'utf8');
      if (baseText.includes('cauldron/responsive.css')) {
        return { kind: 'already-imported' };
      }
      return { kind: 'wire', file: baseLayout };
    }

    return {
      kind: 'unsupported',
      problem:
        'Could not find a layout importing cauldron/responsive.css for this file. Import cauldron/responsive.css in your site layout first.',
    };
  }

  if (hasBaseLayout) {
    const baseText = fs.readFileSync(baseLayout, 'utf8');
    if (baseText.includes('cauldron/responsive.css')) {
      return { kind: 'already-imported' };
    }
    return { kind: 'wire', file: baseLayout };
  }

  return {
    kind: 'unsupported',
    problem:
      'Could not find src/layouts/Base.astro to import cauldron/responsive.css. Pass the target page or import cauldron/responsive.css in your layout first.',
  };
}

/**
 * Updates breakpoint-specific token styles for one element in
 * `cauldron/responsive.css`. Passing an empty string for a property removes
 * that override cleanly. Preserves any unrecognized custom CSS in the file,
 * and visibly refuses when the site has no wireable layout or page.
 */
export function writeResponsiveStyle(
  siteRoot: string,
  responsiveId: string,
  layer: ResponsiveBreakpoint,
  properties: Record<string, string>,
  options?: { targetFile?: string },
):
  | {
      ok: true;
      styles: ResponsiveStyleMap;
      writes: ResponsiveFileWrite[];
    }
  | {
      ok: false;
      problem: string;
      retryableWrites?: ResponsiveFileWrite[];
    } {
  if (!VALID_ID.test(responsiveId)) {
    return { ok: false, problem: 'Invalid responsive target identifier.' };
  }
  for (const [rawProp, rawVal] of Object.entries(properties)) {
    const prop = rawProp.trim().toLowerCase();
    const val = rawVal.trim();
    if (!VALID_PROP.test(prop)) {
      return { ok: false, problem: `Invalid CSS property name: ${rawProp}` };
    }
    if (val !== '' && UNSAFE_VALUE.test(val)) {
      return {
        ok: false,
        problem: `Refusing unsafe CSS value for ${prop}.`,
      };
    }
  }

  const file = path.join(siteRoot, RESPONSIVE_CSS_REL);
  if (!isInside(siteRoot, file)) {
    return {
      ok: false,
      problem: 'Responsive stylesheet path is outside the site.',
    };
  }

  const wiring = resolveResponsiveImportTarget(siteRoot, options?.targetFile);
  if (wiring.kind === 'unsupported') {
    return { ok: false, problem: wiring.problem };
  }

  const beforeBytes = readBytesIfPresent(file);
  const existed = beforeBytes !== null;
  const before = beforeBytes?.toString('utf8') ?? '';
  const parsed = existed
    ? parseResponsiveCss(before)
    : { tablet: {}, phone: {} };

  const current = { ...parsed[layer][responsiveId] };
  for (const [rawProp, rawVal] of Object.entries(properties)) {
    const prop = rawProp.trim().toLowerCase();
    const val = rawVal.trim();
    if (val === '') delete current[prop];
    else current[prop] = val;
  }
  if (Object.keys(current).length === 0) {
    delete parsed[layer][responsiveId];
  } else {
    parsed[layer][responsiveId] = current;
  }

  const after = mergeResponsiveCss(before, parsed);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, after);

  const writes: ResponsiveFileWrite[] = [
    {
      file,
      before,
      beforeBytes,
      after,
      beforeHash: hashOf(before),
      afterHash: hashOf(after),
      created: !existed,
    },
  ];

  if (wiring.kind === 'wire') {
    try {
      const layoutWrite = insertResponsiveCssImport(wiring.file, file);
      if (layoutWrite) writes.push(layoutWrite);
    } catch (error) {
      const baseProblem =
        error instanceof Error
          ? `Could not wire responsive stylesheet import: ${error.message}`
          : 'Could not wire responsive stylesheet import.';
      const { failed, retryable } = rollbackResponsiveWrites(siteRoot, writes);
      return {
        ok: false,
        problem:
          failed.length > 0
            ? `${baseProblem} Rollback could not restore ${RESPONSIVE_CSS_REL}.`
            : baseProblem,
        ...(retryable.length > 0 ? { retryableWrites: retryable } : {}),
      };
    }
  }

  return {
    ok: true,
    styles: {
      tablet: { ...parsed.tablet[responsiveId] },
      phone: { ...parsed.phone[responsiveId] },
    },
    writes,
  };
}

/** Only a missing directory entry counts as absent; propagate read failures. */
function readBytesIfPresent(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // readFile also returns ENOENT for dangling symlinks.
    if (!fs.lstatSync(file, { throwIfNoEntry: false })) return null;
    throw error;
  }
}

/**
 * Rolls back a list of responsive stylesheet/layout writes in reverse order,
 * verifying site-root containment and that each file still matches what the
 * responsive write produced so newer external saves are never overwritten.
 */
function rollbackResponsiveWrites(
  siteRoot: string,
  writes: ResponsiveFileWrite[],
): { failed: ResponsiveFileWrite[]; retryable: ResponsiveFileWrite[] } {
  const failed: ResponsiveFileWrite[] = [];
  const retryable: ResponsiveFileWrite[] = [];
  for (let i = writes.length - 1; i >= 0; i -= 1) {
    const write = writes[i];
    if (!isInside(siteRoot, write.file)) {
      console.error(
        `Responsive rollback refused outside site root for ${write.file}`,
      );
      failed.push(write);
      continue;
    }
    try {
      const current = readBytesIfPresent(write.file);
      if (
        current === null
          ? write.beforeBytes === null
          : write.beforeBytes?.equals(current)
      ) {
        continue;
      }
      if (current === null || hashOf(current) !== write.afterHash) {
        console.error(
          `Responsive rollback skipped ${write.file} because it changed on disk`,
        );
        failed.push(write);
        continue;
      }
      if (write.beforeBytes === null) {
        fs.rmSync(write.file, { force: true });
      } else {
        writeFileAtomic(write.file, write.beforeBytes);
      }
    } catch (rollbackError) {
      console.error(
        `Responsive rollback failed for ${write.file}:`,
        rollbackError,
      );
      failed.push(write);
      retryable.push(write);
    }
  }
  return { failed, retryable };
}

export type ResponsiveTagStepResult<TEntry> =
  | { ok: true; historyEntry?: TEntry }
  | { ok: false; problem: string; [key: string]: unknown };

/**
 * Coordinates the multi-file responsive write transaction: writes the
 * responsive stylesheet and layout import, runs the page-tag callback when
 * needed, rolls back earlier writes on any tag failure or throw, and records
 * the whole group atomically on full success. Failed compensation is handed
 * back for a guarded Undo retry.
 */
export function applyResponsiveStyleTransaction<TEntry>(params: {
  siteRoot: string;
  responsiveId: string;
  breakpoint: ResponsiveBreakpoint;
  properties: Record<string, string>;
  targetFile: string;
  needsTag: boolean;
  onSelfWrite?: (selfWrite: ResponsiveFileWrite) => void;
  onRollback?: (failedWrites: ResponsiveFileWrite[]) => void;
  buildWriteEntry: (write: ResponsiveFileWrite, recovery?: true) => TEntry;
  writeTag: () => ResponsiveTagStepResult<TEntry>;
  onTagEntry?: (entry: TEntry) => TEntry;
  recordGroup: (entries: TEntry[]) => void;
}):
  | { ok: true; writes: ResponsiveFileWrite[] }
  | {
      ok: false;
      problem: string;
      tagFailure?: ResponsiveTagStepResult<TEntry>;
    } {
  const res = writeResponsiveStyle(
    params.siteRoot,
    params.responsiveId,
    params.breakpoint,
    params.properties,
    { targetFile: params.targetFile },
  );
  if (!res.ok) {
    if (res.retryableWrites?.length) {
      params.recordGroup(
        res.retryableWrites.map((write) => params.buildWriteEntry(write, true)),
      );
      params.onRollback?.(res.retryableWrites);
    }
    return { ok: false, problem: res.problem };
  }

  const selfWrite = res.writes.find((w) => w.file === params.targetFile);
  if (selfWrite && params.onSelfWrite) {
    params.onSelfWrite(selfWrite);
  }

  const groupEntries: TEntry[] = res.writes.map((write) =>
    params.buildWriteEntry(write),
  );

  if (params.needsTag) {
    const rollback = (problem: string): string => {
      const { failed, retryable } = rollbackResponsiveWrites(
        params.siteRoot,
        res.writes,
      );
      if (retryable.length) {
        params.recordGroup(
          res.writes
            .filter((write) => retryable.includes(write))
            .map((write) => params.buildWriteEntry(write, true)),
        );
      }
      params.onRollback?.(failed);
      const paths = failed.map((write) =>
        path.relative(params.siteRoot, write.file),
      );
      return paths.length
        ? `${problem} Rollback could not restore: ${paths.join(', ')}.`
        : problem;
    };
    let tagged: ResponsiveTagStepResult<TEntry>;
    try {
      tagged = params.writeTag();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error('applyResponsiveStyleTransaction tagging threw:', error);
      return {
        ok: false,
        problem: rollback(`Could not save responsive tag (${detail}).`),
      };
    }
    if (!tagged.ok) {
      const problem = rollback(tagged.problem);
      return { ok: false, problem, tagFailure: { ...tagged, problem } };
    }
    if (tagged.historyEntry) {
      groupEntries.push(
        params.onTagEntry
          ? params.onTagEntry(tagged.historyEntry)
          : tagged.historyEntry,
      );
    }
  }

  params.recordGroup(groupEntries);
  return { ok: true, writes: res.writes };
}
