import { hashOf } from './files';

export type Location = {
  file: string;
  line: number;
  column: number;
  name: string;
};

export type Attribute = {
  name: string;
  value: string | null;
  quote: string;
  valueStart: number;
  valueEnd: number;
  start: number;
  end: number;
};

export type Tag = {
  name: string;
  start: number;
  tagEnd: number;
  selfClosing: boolean;
  attributes: Attribute[];
};

/** Elements with no closing tag, so nesting arithmetic ignores them. */
const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const MAX_SCAN_DEPTH = 64;
const TAG_START = /<([a-zA-Z][\w.:-]*)/g;

type ScanState = {
  failedTags: Set<number>;
  failedExprs: Set<number>;
  steps: number;
  maxSteps: number;
};

function createScanState(text: string): ScanState {
  return {
    failedTags: new Set(),
    failedExprs: new Set(),
    steps: 0,
    maxSteps: Math.max(4096, text.length * 4),
  };
}

export function parseTag(
  text: string,
  start: number,
  scanDepth = 0,
  state: ScanState = createScanState(text),
): Tag | null {
  if (scanDepth >= MAX_SCAN_DEPTH || state.steps > state.maxSteps) return null;
  const match = TAG_START.exec(text.slice(start, start + 80));
  TAG_START.lastIndex = 0;
  if (!match || start + match.index !== start) return null;

  const name = match[1];
  const attributes: Attribute[] = [];
  let index = start + match[0].length;
  let selfClosing = false;

  while (index < text.length) {
    while (index < text.length && /\s/.test(text[index])) index += 1;
    if (index >= text.length) return null;
    if (text[index] === '>') {
      index += 1;
      break;
    }
    if (text[index] === '/' && text[index + 1] === '>') {
      selfClosing = true;
      index += 2;
      break;
    }

    const attributeStart = index;
    if (text[index] === '{') {
      // A spread or expression: keep it as one opaque attribute.
      const end = findExpressionBlockEnd(text, index, scanDepth + 1, state);
      if (end === -1) return null;
      index = end;
      attributes.push({
        name: text.slice(attributeStart, index),
        value: null,
        quote: '',
        valueStart: index,
        valueEnd: index,
        start: attributeStart,
        end: index,
      });
      continue;
    }

    while (index < text.length && !/[\s=/>]/.test(text[index])) index += 1;
    const name_ = text.slice(attributeStart, index);
    if (!name_) {
      index += 1;
      continue;
    }

    let cursor = index;
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
    if (text[cursor] !== '=') {
      attributes.push({
        name: name_,
        value: null,
        quote: '',
        valueStart: index,
        valueEnd: index,
        start: attributeStart,
        end: index,
      });
      continue;
    }

    cursor += 1;
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
    const quote =
      text[cursor] === '"' || text[cursor] === "'" ? text[cursor] : '';
    if (quote) {
      const valueStart = cursor + 1;
      let valueEnd = valueStart;
      while (valueEnd < text.length && text[valueEnd] !== quote) valueEnd += 1;
      attributes.push({
        name: name_,
        value: text.slice(valueStart, valueEnd),
        quote,
        valueStart,
        valueEnd,
        start: attributeStart,
        end: valueEnd + 1,
      });
      index = valueEnd + 1;
    } else {
      const valueStart = cursor;
      let valueEnd = cursor;
      if (text[cursor] === '{') {
        const end = findExpressionBlockEnd(text, cursor, scanDepth + 1, state);
        if (end === -1) return null;
        valueEnd = end;
      } else {
        while (valueEnd < text.length && !/[\s>]/.test(text[valueEnd]))
          valueEnd++;
      }
      attributes.push({
        name: name_,
        value: text.slice(valueStart, valueEnd),
        quote: '',
        valueStart,
        valueEnd,
        start: attributeStart,
        end: valueEnd,
      });
      index = valueEnd;
    }
  }

  return { name, start, tagEnd: index, selfClosing, attributes };
}

function lineStart(text: string, line: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next === -1) return text.length;
    offset = next + 1;
  }
  return offset;
}

/**
 * The rendered page says which file an element came from and where it sits in that file.
 * Astro's column points at the end of the opening tag, so we search back for the tag and
 * confirm its name before trusting it.
 */
const VALID_TAG_NAME = /^[A-Za-z][A-Za-z0-9:._-]*$/;

export function findTag(text: string, location: Location): Tag | null {
  if (!VALID_TAG_NAME.test(location.name)) return null;
  const start = lineStart(text, location.line);
  const offset = Math.min(
    start + Math.max(0, location.column - 1),
    text.length,
  );
  const pattern = new RegExp(`<${location.name}(?=[\\s/>])`, 'gi');

  let best: number | null = null;
  const windowStart = Math.max(0, offset - 600);
  const windowText = text.slice(
    windowStart,
    Math.min(text.length, offset + 40),
  );
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(windowText)) !== null) {
    const absolute = windowStart + match.index;
    if (absolute <= offset + 1) best = absolute;
  }
  if (best === null) {
    // Fall back to the start of the reported line.
    const lineText = text.slice(
      start,
      text.indexOf('\n', start) === -1
        ? text.length
        : text.indexOf('\n', start),
    );
    const local = new RegExp(`<${location.name}(?=[\\s/>])`, 'i').exec(
      lineText,
    );
    if (!local) return null;
    best = start + local.index;
  }

  const tag = parseTag(text, best);
  if (!tag || tag.name.toLowerCase() !== location.name.toLowerCase())
    return null;
  return tag;
}

const REGEX_PREFIX_KEYWORDS = new Set([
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

function skipRegexLiteral(text: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') return -1;
    if (ch === '[') inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    else if (ch === '/' && !inClass) return i;
  }
  return -1;
}

function findClosingFragment(
  text: string,
  start: number,
  scanDepth = 0,
  state: ScanState = createScanState(text),
): number {
  if (scanDepth >= MAX_SCAN_DEPTH) return -1;
  let depth = 1;
  let i = start;
  while (i < text.length) {
    if (++state.steps > state.maxSteps) return -1;
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end === -1) return -1;
      i = end + 3;
      continue;
    }
    if (text[i] === '{') {
      i = skipExpressionBlock(text, i, scanDepth + 1, state);
      continue;
    }
    if (text.startsWith('<>', i)) {
      depth += 1;
      i += 2;
      continue;
    }
    if (text.startsWith('</>', i)) {
      depth -= 1;
      if (depth === 0) return i + 3;
      i += 3;
      continue;
    }
    if (text[i] === '<') {
      const tag = parseTag(text, i, scanDepth + 1, state);
      if (tag) {
        if (!tag.selfClosing && !/^[A-Z]/.test(tag.name)) {
          const lower = tag.name.toLowerCase();
          if (lower === 'script' || lower === 'style') {
            const close = findClosingTag(text, tag, scanDepth + 1, state);
            if (!close) return -1;
            i = close.end;
            continue;
          }
        }
        i = tag.tagEnd;
        continue;
      }
    }
    i += 1;
  }
  return -1;
}

export function findExpressionBlockEnd(
  text: string,
  start: number,
  scanDepth = 0,
  state: ScanState = createScanState(text),
): number {
  let depth = 0;
  let quote: string | null = null;
  const templateBraceDepths: number[] = [];
  const parenIsCondition: boolean[] = [];
  let pendingCondition = false;
  let canStartRegex = true;
  let afterDot = false;
  let word = '';
  let wordAfterDot = false;
  let wordCanStartRegex = true;
  for (let i = start; i < text.length; i += 1) {
    if (++state.steps > state.maxSteps) return -1;
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (quote === '`' && ch === '$' && text[i + 1] === '{') {
        templateBraceDepths.push(depth);
        depth += 1;
        quote = null;
        canStartRegex = true;
        afterDot = false;
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        canStartRegex = false;
        afterDot = false;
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
      continue;
    }
    if (word) {
      if (wordAfterDot) {
        canStartRegex = false;
        pendingCondition = false;
      } else if (word === 'of') {
        // `of` only precedes a regex/iterable in `for (x of ...)` after a
        // binding/expression, never at expression start like `of / 2`.
        canStartRegex = !wordCanStartRegex;
        pendingCondition = false;
      } else {
        canStartRegex = REGEX_PREFIX_KEYWORDS.has(word);
        pendingCondition =
          word === 'if' ||
          word === 'while' ||
          word === 'for' ||
          word === 'with';
      }
      word = '';
    }
    if (ch === '/' && text[i + 1] === '/') {
      let end = i + 2;
      while (
        end < text.length &&
        text[end] !== '\n' &&
        text[end] !== '\r' &&
        text[end] !== '\u2028' &&
        text[end] !== '\u2029'
      ) {
        end += 1;
      }
      if (end >= text.length) return -1;
      i = end;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) return -1;
      i = end + 1;
      continue;
    }
    if (ch === '/' && canStartRegex && text[i - 1] !== '<') {
      const regexEnd = skipRegexLiteral(text, i);
      if (regexEnd !== -1) {
        i = regexEnd;
        canStartRegex = false;
        afterDot = false;
        continue;
      }
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      afterDot = false;
      continue;
    }
    if (ch === '<' && text[i + 1] === '<') {
      i += 1;
      canStartRegex = true;
      afterDot = false;
      continue;
    }
    if (
      ch === '<' &&
      canStartRegex &&
      scanDepth < MAX_SCAN_DEPTH &&
      !state.failedTags.has(i)
    ) {
      if (text.startsWith('<>', i)) {
        const fragEnd = findClosingFragment(text, i + 2, scanDepth + 1, state);
        if (fragEnd !== -1) {
          i = fragEnd - 1;
          canStartRegex = false;
          afterDot = false;
          continue;
        }
        if (state.steps <= state.maxSteps) state.failedTags.add(i);
      } else {
        const jsxTag = parseTag(text, i, scanDepth + 1, state);
        if (jsxTag) {
          const jsxIsComponent = /^[A-Z]/.test(jsxTag.name);
          const jsxLower = jsxTag.name.toLowerCase();
          if (
            jsxTag.selfClosing ||
            (!jsxIsComponent && VOID_ELEMENTS.has(jsxLower))
          ) {
            i = jsxTag.tagEnd - 1;
            canStartRegex = false;
            afterDot = false;
            continue;
          }
          const jsxClose = findClosingTag(text, jsxTag, scanDepth + 1, state);
          if (jsxClose) {
            i = jsxClose.end - 1;
            canStartRegex = false;
            afterDot = false;
            continue;
          }
          if (state.steps <= state.maxSteps) state.failedTags.add(i);
        }
      }
    }
    if (ch === '.' && text[i + 1] === '.' && text[i + 2] === '.') {
      i += 2;
      canStartRegex = true;
      afterDot = false;
      continue;
    }
    if (
      (ch === '+' && text[i + 1] === '+') ||
      (ch === '-' && text[i + 1] === '-')
    ) {
      // Preserve expression vs prefix context so `count++ / 2` stays division.
      i += 1;
      afterDot = false;
      continue;
    }
    if (ch === '{') {
      if (state.failedExprs.has(i)) return -1;
      depth += 1;
      canStartRegex = true;
      afterDot = false;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (
        templateBraceDepths.length > 0 &&
        templateBraceDepths[templateBraceDepths.length - 1] === depth
      ) {
        templateBraceDepths.pop();
        quote = '`';
        canStartRegex = false;
        afterDot = false;
      } else {
        canStartRegex = false;
        afterDot = false;
      }
    } else if (ch === '.') {
      canStartRegex = false;
      afterDot = true;
    } else if (ch === '!') {
      // Preserve operand context for TS postfix non-null (`value! / 2`).
      if (text[i + 1] === '=') canStartRegex = true;
      pendingCondition = false;
      afterDot = false;
    } else if (ch === '(') {
      parenIsCondition.push(pendingCondition);
      pendingCondition = false;
      canStartRegex = true;
      afterDot = false;
    } else if (ch === ')') {
      pendingCondition = false;
      canStartRegex = parenIsCondition.pop() ?? false;
      afterDot = false;
    } else if (!/\s/.test(ch)) {
      pendingCondition = false;
      canStartRegex = ch !== ']';
      afterDot = false;
    }
  }
  if (scanDepth < MAX_SCAN_DEPTH && state.steps <= state.maxSteps) {
    state.failedExprs.add(start);
  }
  return -1;
}

export function skipExpressionBlock(
  text: string,
  start: number,
  scanDepth = 0,
  state: ScanState = createScanState(text),
): number {
  const end = findExpressionBlockEnd(text, start, scanDepth, state);
  return end === -1 ? text.length : end;
}

export function findClosingTag(
  text: string,
  tag: Tag,
  scanDepth = 0,
  state: ScanState = createScanState(text),
): { start: number; end: number } | null {
  if (scanDepth >= MAX_SCAN_DEPTH) return null;
  const isComponent = /^[A-Z]/.test(tag.name);
  const targetName = tag.name.toLowerCase();
  if (tag.selfClosing || (!isComponent && VOID_ELEMENTS.has(targetName))) {
    return null;
  }

  // Raw-text elements (<script>, <style>) run directly to their matching closing tag;
  // never parse embedded JS/CSS string fragments as nested HTML tags.
  if (!isComponent && (targetName === 'script' || targetName === 'style')) {
    const closeRe = new RegExp(`</${targetName}\\s*>`, 'i');
    const match = closeRe.exec(text.slice(tag.tagEnd));
    if (!match) return null;
    return {
      start: tag.tagEnd + match.index,
      end: tag.tagEnd + match.index + match[0].length,
    };
  }

  let depth = 1;
  let i = tag.tagEnd;
  while (i < text.length) {
    if (++state.steps > state.maxSteps) return null;
    if (text.startsWith('<!--', i)) {
      const commentEnd = text.indexOf('-->', i + 4);
      if (commentEnd === -1) return null;
      i = commentEnd + 3;
      continue;
    }
    if (text[i] === '{') {
      i = skipExpressionBlock(text, i, scanDepth + 1, state);
      continue;
    }
    if (text[i] !== '<') {
      i += 1;
      continue;
    }

    // Closing tag?
    if (text[i + 1] === '/') {
      const closeMatch = /^<\/([A-Za-z][\w.:-]*)\s*>/.exec(text.slice(i));
      if (closeMatch) {
        const closeMatches = isComponent
          ? closeMatch[1] === tag.name
          : closeMatch[1].toLowerCase() === targetName;
        if (closeMatches) {
          depth -= 1;
          if (depth === 0) {
            return { start: i, end: i + closeMatch[0].length };
          }
        }
        i += closeMatch[0].length;
        continue;
      }
      i += 2;
      continue;
    }

    // Skip raw <script>/<style> content unless it is a PascalCase component.
    if (/^<script(?=[\s/>])/i.test(text.slice(i))) {
      const parsed = parseTag(text, i, scanDepth + 1, state);
      if (parsed && !/^[A-Z]/.test(parsed.name) && !parsed.selfClosing) {
        const endRaw = text.slice(parsed.tagEnd).search(/<\/script\s*>/i);
        if (endRaw === -1) return null;
        const closeTagEnd = text.indexOf('>', parsed.tagEnd + endRaw);
        i = closeTagEnd === -1 ? text.length : closeTagEnd + 1;
        continue;
      }
    }
    if (/^<style(?=[\s/>])/i.test(text.slice(i))) {
      const parsed = parseTag(text, i, scanDepth + 1, state);
      if (parsed && !/^[A-Z]/.test(parsed.name) && !parsed.selfClosing) {
        const endRaw = text.slice(parsed.tagEnd).search(/<\/style\s*>/i);
        if (endRaw === -1) return null;
        const closeTagEnd = text.indexOf('>', parsed.tagEnd + endRaw);
        i = closeTagEnd === -1 ? text.length : closeTagEnd + 1;
        continue;
      }
    }

    const parsed = parseTag(text, i, scanDepth + 1, state);
    if (parsed) {
      const openMatches = isComponent
        ? parsed.name === tag.name
        : parsed.name.toLowerCase() === targetName;
      if (openMatches && !parsed.selfClosing) {
        depth += 1;
      }
      i = parsed.tagEnd;
      continue;
    }
    i += 1;
  }
  return null;
}

export type ElementSnapshot = {
  sourceText: string;
  text: string;
  textEditable: boolean;
  textEditReason?: string;
  style: Record<string, string>;
  attributes: Array<{ name: string; value: string }>;
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  rsquo: '\u2019',
  lsquo: '\u2018',
};

export function decodeEntities(value: string): string {
  return value.replace(
    /&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g,
    (whole, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        const code = Number.parseInt(body.slice(2), 16);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      if (body.startsWith('#')) {
        const code = Number.parseInt(body.slice(1), 10);
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : whole;
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    },
  );
}

export function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/{/g, '&#123;')
    .replace(/}/g, '&#125;');
}

function escapeTextPreservingOutOfRangeEntities(
  originalInner: string,
  nextValue: string,
): string {
  const occurrencesByRaw = new Map<string, boolean[]>();
  let hasRawOutOfRange = false;
  for (const match of originalInner.matchAll(
    /&(amp;)?(#(?:x[0-9a-fA-F]+|[0-9]+);)/gi,
  )) {
    const amp = match[1];
    const rest = match[2];
    const body = rest.slice(0, -1);
    const code =
      body.startsWith('#x') || body.startsWith('#X')
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10);
    if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) {
      const raw = `&${rest}`;
      const isRaw = amp === undefined;
      if (isRaw) hasRawOutOfRange = true;
      const list = occurrencesByRaw.get(raw);
      if (list) list.push(isRaw);
      else occurrencesByRaw.set(raw, [isRaw]);
    }
  }
  const escaped = escapeText(nextValue);
  if (!hasRawOutOfRange) return escaped;
  return escaped.replace(
    /&amp;(#(?:x[0-9a-fA-F]+|[0-9]+);)/gi,
    (whole, rest: string) => {
      const queue = occurrencesByRaw.get(`&${rest}`);
      const wasRaw = queue?.shift();
      return wasRaw ? `&${rest}` : whole;
    },
  );
}

function splitStyleDeclarations(style: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote: string | null = null;
  let parens = 0;
  for (let i = 0; i < style.length; i += 1) {
    const ch = style[i];
    if (quote) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parens += 1;
    } else if (ch === ')' && parens > 0) {
      parens -= 1;
    } else if (ch === ';' && parens === 0) {
      parts.push(style.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(style.slice(start));
  return parts;
}

export function parseStyle(style: string): Record<string, string> {
  const result: Record<string, string> = {};
  const decoded = decodeEntities(style);
  for (const part of splitStyleDeclarations(decoded)) {
    const index = part.indexOf(':');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name && value) result[name] = value;
  }
  return result;
}

export function serialiseStyle(properties: Record<string, string>): string {
  return Object.entries(properties)
    .filter(([, value]) => value.trim() !== '')
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ');
}

/** What the inspector shows, and what later edits are checked against. */
function nonEditableTextReason(
  inner: string,
  hasClose: boolean,
): string | null {
  if (!hasClose) return 'This element has no closing tag to edit.';
  if (/<[a-zA-Z]/.test(inner)) {
    return 'This element holds other elements. Select the text itself, not the box around it.';
  }
  if (/[{}]/.test(inner)) {
    return 'This text comes from the page’s code, so it can’t be edited here. Change it in the code or ask the agent.';
  }
  return null;
}

export function snapshotElement(
  text: string,
  location: Location,
): ElementSnapshot | null {
  const tag = findTag(text, location);
  if (!tag) return null;
  const close = findClosingTag(text, tag);
  const inner = close ? text.slice(tag.tagEnd, close.start) : '';
  const textEditReason = nonEditableTextReason(inner, Boolean(close));
  const hasUneditableInner = textEditReason !== null;
  const trimmed = inner.trim();
  const styleAttribute = tag.attributes.find(
    (attribute) => attribute.name === 'style',
  );

  return {
    sourceText: text,
    text: hasUneditableInner ? '' : decodeEntities(trimmed),
    textEditable: !hasUneditableInner,
    ...(textEditReason ? { textEditReason } : {}),
    style: parseStyle(styleAttribute?.value ?? ''),
    attributes: tag.attributes
      .filter(
        (attribute) =>
          !attribute.name.startsWith('data-astro-') &&
          !attribute.name.startsWith('{'),
      )
      .filter((attribute) => attribute.value !== null)
      .map((attribute) => ({
        name: attribute.name,
        value: attribute.value ?? '',
      })),
  };
}

export type EditOperation =
  | { kind: 'text'; value: string }
  | { kind: 'attribute'; name: string; value: string | null }
  | { kind: 'style'; properties: Record<string, string> };

export type EditResult =
  | { ok: true; text: string; hash: string; snapshot: ElementSnapshot }
  | { ok: false; reason: string; conflict?: { diskText: string } };

/**
 * Changes exactly one thing in the file and leaves every other byte alone.
 * If the same thing was changed on disk since the edit was started, it refuses
 * and hands back the disk version rather than overwriting it.
 */
export function applyEdit(
  diskText: string,
  location: Location,
  operation: EditOperation,
  expected: { text?: string; attributes?: Record<string, string> },
): EditResult {
  const tag = findTag(diskText, location);
  if (!tag) {
    return {
      ok: false,
      reason: 'The element could not be found in the file any more.',
    };
  }

  const close = findClosingTag(diskText, tag);
  const elementBounds = {
    start: tag.start,
    end: close ? close.end : tag.tagEnd,
  };
  const styleAttribute = tag.attributes.find(
    (attribute) => attribute.name === 'style',
  );

  if (operation.kind === 'text') {
    const innerStart = tag.tagEnd;
    const inner = close ? diskText.slice(innerStart, close.start) : '';
    const reason = nonEditableTextReason(inner, Boolean(close));
    if (reason) return { ok: false, reason };
    if (!close)
      return { ok: false, reason: 'This element has no closing tag to edit.' };
    const currentText = decodeEntities(inner.trim());
    if (expected.text !== undefined && currentText !== expected.text.trim()) {
      return {
        ok: false,
        reason: 'This text was changed on disk since you started editing it.',
        conflict: { diskText },
      };
    }
    const leading = inner.slice(0, inner.indexOf(inner.trim()));
    const trailing = inner.slice(inner.trim().length + leading.length);
    const next =
      diskText.slice(0, innerStart) +
      leading +
      escapeTextPreservingOutOfRangeEntities(inner, operation.value) +
      trailing +
      diskText.slice(close.start);
    return finish(diskText, next, location, operation, elementBounds);
  }

  if (operation.kind === 'attribute') {
    if (!/^[A-Za-z_:][\w:.-]*$/.test(operation.name))
      return { ok: false, reason: 'Invalid attribute name.' };
    const escaped =
      operation.value === null
        ? ''
        : escapeText(operation.value)
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    const existing = tag.attributes.find(
      (attribute) => attribute.name === operation.name,
    );
    if (existing && !existing.quote && existing.value?.startsWith('{'))
      return {
        ok: false,
        reason:
          'This attribute is an Astro expression. Edit its source instead of replacing it with a literal.',
      };
    if (expected.attributes) {
      const wanted =
        operation.name in expected.attributes
          ? expected.attributes[operation.name]
          : '';
      if ((existing?.value ?? '') !== wanted) {
        return {
          ok: false,
          reason: `The ${operation.name} setting was changed on disk since you started editing.`,
          conflict: { diskText },
        };
      }
    }

    if (operation.value === null) {
      if (!existing)
        return { ok: false, reason: 'That setting is not on this element.' };
      const next =
        diskText.slice(0, existing.start) + diskText.slice(existing.end);
      return finish(diskText, next, location, operation, elementBounds);
    }

    if (existing) {
      const quote = existing.quote || '"';
      const next =
        diskText.slice(0, existing.start) +
        `${operation.name}=${quote}${escaped}${quote}` +
        diskText.slice(existing.end);
      return finish(diskText, next, location, operation, elementBounds);
    }

    const insertAt = tag.selfClosing ? tag.tagEnd - 2 : tag.tagEnd - 1;
    const next =
      diskText.slice(0, insertAt) +
      ` ${operation.name}="${escaped}"` +
      diskText.slice(insertAt);
    return finish(diskText, next, location, operation, elementBounds);
  }

  // Style: kept on the element itself, so it lands in the real file.
  if (
    styleAttribute &&
    !styleAttribute.quote &&
    styleAttribute.value?.startsWith('{')
  )
    return {
      ok: false,
      reason:
        'These styles are generated by an Astro expression. Their source is left intact.',
    };
  const wanted = { ...parseStyle(styleAttribute?.value ?? '') };
  for (const [name, value] of Object.entries(operation.properties)) {
    const trimmed = value.trim();
    if (trimmed === '') {
      delete wanted[name];
    } else {
      if (/[;{}]/.test(trimmed)) {
        return {
          ok: false,
          reason: 'Style values cannot contain ";", "{", or "}".',
        };
      }
      wanted[name] = trimmed;
    }
  }
  const serialised = escapeText(serialiseStyle(wanted))
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  if (expected.attributes && 'style' in expected.attributes) {
    if ((styleAttribute?.value ?? '') !== expected.attributes.style) {
      return {
        ok: false,
        reason:
          'The styles on this element were changed on disk since you started editing.',
        conflict: { diskText },
      };
    }
  }

  if (styleAttribute) {
    const quote = styleAttribute.quote || '"';
    const replacement =
      serialised === '' ? '' : `style=${quote}${serialised}${quote}`;
    let start = styleAttribute.start;
    if (serialised === '' && start > 0) {
      const prev = diskText[start - 1];
      if (prev === ' ' || prev === '\t') start -= 1;
    }
    const next =
      diskText.slice(0, start) +
      replacement +
      diskText.slice(styleAttribute.end);
    return finish(diskText, next, location, operation, elementBounds);
  }

  if (serialised === '') {
    return {
      ok: false,
      reason: 'There are no styles on this element to remove.',
    };
  }
  const insertAt = tag.selfClosing ? tag.tagEnd - 2 : tag.tagEnd - 1;
  const next =
    diskText.slice(0, insertAt) +
    ` style="${serialised}"` +
    diskText.slice(insertAt);
  return finish(diskText, next, location, operation, elementBounds);
}

function finish(
  diskText: string,
  next: string,
  location: Location,
  _operation: EditOperation,
  allowedRegion?: { start: number; end: number },
): EditResult {
  const snapshot = snapshotElement(next, location);
  if (!snapshot) {
    return {
      ok: false,
      reason: 'The change would have broken the element, so it was not saved.',
    };
  }
  const changed = differsOnlyOnce(diskText, next, allowedRegion);
  if (!changed) {
    return {
      ok: false,
      reason:
        'The change would have altered more of the file than the element, so it was not saved.',
    };
  }
  return { ok: true, text: next, hash: hashOf(next), snapshot };
}

const TAG_BOUNDARY_RE = /<\/?[A-Za-z][\w:-]*(?=[\s/>]|$)/y;
const FRONT_MATTER_RE =
  /^---\r?\n(?:---[ \t]*(?:\r?\n|$)|[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$))/;

function collectUnquotedTags(
  source: string,
  start: number,
  end: number,
): string[] {
  const tags: string[] = [];
  const fm = FRONT_MATTER_RE.exec(source);
  let inTag = false;
  let quote: string | null = null;
  let rawTag: string | null = null;
  for (let i = fm ? fm[0].length : 0; i < end; i += 1) {
    const ch = source[i];
    if (inTag) {
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '{') {
        const exprEnd = skipExpressionBlock(source, i);
        if (exprEnd > end) break;
        i = exprEnd - 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        inTag = false;
        const closingRaw = rawTag;
        rawTag = null;
        if (closingRaw && source[i - 1] !== '/') {
          const closeRe = new RegExp(`</${closingRaw}\\s*>`, 'i');
          const closeMatch = closeRe.exec(source.slice(i + 1));
          if (!closeMatch) break;
          i += closeMatch.index;
        }
      }
      continue;
    }
    if (ch === '<') {
      if (source.startsWith('<!--', i)) {
        const commentEnd = source.indexOf('-->', i + 4);
        if (commentEnd === -1) break;
        i = commentEnd + 2;
        continue;
      }
      TAG_BOUNDARY_RE.lastIndex = i;
      const match = TAG_BOUNDARY_RE.exec(source);
      if (match) {
        const tag = match[0];
        if (i >= start) tags.push(tag);
        if (!tag.startsWith('</')) {
          inTag = true;
          const lower = tag.slice(1).toLowerCase();
          rawTag = lower === 'script' || lower === 'style' ? lower : null;
        }
        i += tag.length - 1;
      }
    }
  }
  return tags;
}

/**
 * A single edit touches one region: everything before it and everything after it is identical.
 * This is what keeps unknown code, comments and formatting exactly as written (plan item 1.5).
 */
export function differsOnlyOnce(
  before: string,
  after: string,
  allowedRegion?: { start: number; end: number },
): boolean {
  if (before === after) return true;

  let start = 0;
  while (
    start < before.length &&
    start < after.length &&
    before[start] === after[start]
  ) {
    start += 1;
  }
  let endBefore = before.length - 1;
  let endAfter = after.length - 1;
  while (
    endBefore >= start &&
    endAfter >= start &&
    before[endBefore] === after[endAfter]
  ) {
    endBefore -= 1;
    endAfter -= 1;
  }

  if (
    allowedRegion &&
    (start < allowedRegion.start || endBefore + 1 > allowedRegion.end)
  ) {
    return false;
  }

  const beforeMid = before.slice(start, endBefore + 1);
  const afterMid = after.slice(start, endAfter + 1);

  // Reject disjoint edits separated by an unchanged interior line when no
  // single-element byte bound was provided.
  if (!allowedRegion && beforeMid.includes('\n') && afterMid.includes('\n')) {
    const beforeLines = beforeMid.split('\n');
    const afterLines = afterMid.split('\n');
    if (beforeLines.length >= 3 && afterLines.length >= 3) {
      const afterInterior = new Set(
        afterLines.slice(1, -1).filter((line) => line.trim().length > 0),
      );
      for (const line of beforeLines.slice(1, -1)) {
        if (line.trim().length > 0 && afterInterior.has(line)) {
          return false;
        }
      }
    }
  }

  // Reject disjoint edits separated by an unchanged HTML/Astro tag boundary,
  // excluding quoted attribute content and expressions.
  const beforeTags = collectUnquotedTags(before, start, endBefore + 1);
  if (beforeTags.length > 0) {
    const afterTags = new Set(collectUnquotedTags(after, start, endAfter + 1));
    if (beforeTags.some((tag) => afterTags.has(tag))) {
      return false;
    }
  }

  return true;
}
