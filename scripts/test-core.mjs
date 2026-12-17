// Regression checks for the file-safety requirements in plan 1.3–1.5 and 2.1.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// A tiny stand-in so main-process modules that import electron can be unit-tested.
const electronStub = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-electron-')),
  'electron.mjs',
);
fs.writeFileSync(
  electronStub,
  `export const app = {
    isPackaged: false,
    getAppPath: () => process.cwd(),
    getVersion: () => ${JSON.stringify(
      JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
    )},
    getPath: () => globalThis.__cauldronUserData ?? ${JSON.stringify(
      path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-electron-home-')),
        'userData',
      ),
    )},
    on: () => {},
    once: () => {},
    whenReady: async () => {},
    requestSingleInstanceLock: () => true,
    quit: () => {},
    exit: () => {},
  };
  export class BrowserWindow {
    static getAllWindows() { return []; }
    constructor(options) {
      if (typeof globalThis.__cauldronBrowserWindowFactory === 'function') {
        return globalThis.__cauldronBrowserWindowFactory(options);
      }
    }
  }
  export class WebContentsView {}
  export const Menu = { buildFromTemplate: () => ({}), setApplicationMenu: () => {} };
  export const dialog = { showErrorBox: () => {} };
  export const ipcMain = { handle: () => {}, on: () => {} };
  export const shell = { openExternal: async () => {} };
  export const webContents = {};
  export const safeStorage = { isEncryptionAvailable: () => false, encryptString: () => { throw new Error('no keychain in tests'); }, decryptString: () => '' };
  export default { app, BrowserWindow, WebContentsView, Menu, dialog, ipcMain, shell, webContents, safeStorage };\n`,
);

registerHooks({
  load(url, context, next) {
    return next(url, {
      ...context,
      format: url.endsWith('.ts') ? 'module-typescript' : context.format,
    });
  },
  resolve(specifier, context, next) {
    if (specifier === 'electron') {
      return next(pathToFileURL(electronStub).href, context);
    }
    if (
      specifier.startsWith('.') &&
      !path.extname(specifier) &&
      !context.parentURL?.includes('/node_modules/')
    ) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
});
const {
  runAction,
  actionCatalogue,
  isReadOnlyAction,
  editCssRule,
  createPageFile,
  readPageSections,
  reorderPageSections,
  deletePageSection,
  setPageSectionAnchor,
  duplicatePageSection,
  insertPageSection,
} = await import('../src/main/actions.ts');
const { History } = await import('../src/main/history.ts');
const { Runs } = await import('../src/main/runs.ts');
const { hashOf, isInside } = await import('../src/main/files.ts');
const {
  detectDependencySetup,
  findMissingPackages,
  planMissingPackageInstall,
  planPrepareDependencies,
  prepareDependencies,
  startInstallMissingPackages,
} = await import('../src/main/dependencies.ts');
const {
  resolveAstroOutDir,
  resolveSiteBuildConfig,
  buildSiteAsync,
  checkSite,
} = await import('../src/main/quality.ts');
const {
  repoStateAsync,
  publishAsync,
  exportStaticSiteAsync,
  deployCloudflarePagesAsync,
  slugForSite,
  deployVercelAsync,
  deployGitHubPagesAsync,
  parseCloudflarePagesUrl,
  parseVercelUrl,
  parseGitHubRepoFromRemote,
  parseGitHubPagesUrl,
  rewriteGitHubPagesBase,
  classifyWranglerFailure,
  classifyVercelFailure,
  classifyGitHubPagesFailure,
} = await import('../src/main/publishing.ts');
const { downloadAndSaveStockPhoto, extensionForImageMime } =
  await import('../src/main/assets.ts');
const { configurePreviewSecurity } = await import('../src/main/preview.ts');
const {
  isAuthorizedEditorIpc,
  isEditorUiAvailable,
  formatUnexpectedError,
  registerUnexpectedErrorHandlers,
} = await import('../src/main/index.ts');
const { STARTER_TEMPLATES, getTemplateFiles } =
  await import('../src/main/templates.ts');
const { createProject } = await import('../src/main/projects.ts');

const wdl188Root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl188-'));
const wdl188Results = await (async () => {
  const pngRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'hero-shot',
    url: 'https://images.unsplash.com/photo-1',
    fetchImpl: async () =>
      new Response(Uint8Array.from([137, 80, 78, 71]), {
        status: 200,
        headers: { 'content-type': 'image/png; charset=utf-8' },
      }),
  });
  const secondPngRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'hero-shot',
    url: 'https://images.unsplash.com/photo-1',
    fetchImpl: async () =>
      new Response(Uint8Array.from([137, 80, 78, 72]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
  });
  const webpRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'hero-webp',
    url: 'https://images.unsplash.com/photo-2',
    fetchImpl: async () =>
      new Response(Uint8Array.from([82, 73, 70, 70]), {
        status: 200,
        headers: { 'content-type': 'image/webp' },
      }),
  });
  const badStatusRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'missing',
    url: 'https://images.unsplash.com/missing',
    fetchImpl: async () =>
      new Response('Not Found', { status: 404, statusText: 'Not Found' }),
  });
  const htmlRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'spoof',
    url: 'https://images.unsplash.com/html',
    fetchImpl: async () =>
      new Response('<html>oops</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
  });
  const httpSchemeRes = await downloadAndSaveStockPhoto(wdl188Root, {
    photoId: 'insecure',
    url: 'http://images.unsplash.com/photo-1',
    fetchImpl: async () => {
      throw new Error('should not fetch non-https');
    },
  });
  return {
    pngRes,
    secondPngRes,
    webpRes,
    badStatusRes,
    htmlRes,
    httpSchemeRes,
  };
})();
// Ticket 27/28: the outside-agent connection must offer the same source actions.
const mcpModule = await import('../src/main/mcp.ts').catch((error) => ({
  error,
}));
// Ticket 13 modules: imported leniently so a missing implementation fails a test
// rather than aborting the whole run.
const draftSchedule = await import('../src/draft-schedule.ts').catch(
  () => null,
);
const draftRestore = await import('../src/draft-restore.ts').catch(() => null);
const agentStream = await import('../src/agent-stream.ts').catch(() => null);
// Ticket 14 modules: imported leniently so a missing implementation fails a test.
const recovery = await import('../src/main/recovery.ts').catch(() => null);
const directions = await import('../src/main/directions.ts').catch(() => null);
// Ticket 23: contrast thresholds and how measured, failed and opinion results
// are told apart.
const contrast = await import('../src/main/contrast.ts').catch(() => null);
const qualityRules = await import('../src/main/quality.ts').catch(() => null);
// Ticket 24: judging the agent's own changes, not the whole site.
const tasteChange = await import('../src/main/taste-change.ts').catch(
  () => null,
);
// Ticket 29: shared checker helpers, imported once so the tests stay
// synchronous (the harness below only sees synchronous results).
const tasteCheck = await import('../src/main/taste-check.ts').catch(() => null);
// Ticket 14 case 7: an accessibility-check exception must be reported, not
// discarded. A window whose page scripts fail stands in for a broken check.
const axeOutcome = await (async () => {
  const quality = await import('../src/main/quality.ts').catch((error) => ({
    importError: error,
  }));
  if ('importError' in quality) return { importError: quality.importError };
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const failing = {
      webContents: {
        executeJavaScript: () =>
          Promise.reject(new Error('page script failed')),
      },
    };
    const value = await quality.runAxe(failing);
    return { value, logged };
  } catch (error) {
    return { error, logged };
  } finally {
    console.error = original;
  }
})();
const batchEResults = await (async () => {
  // WDL-216 + WDL-204: custom outDir build + async export & deploy + async Git
  const siteRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-batche-'));
  fs.mkdirSync(path.join(siteRoot, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(siteRoot, 'astro.config.mjs'),
    "// outDir: 'commented-out'\nexport default {\n  outDir: './custom-out',\n};\n",
    'utf8',
  );
  fs.writeFileSync(
    path.join(siteRoot, 'package.json'),
    JSON.stringify({
      name: 'batch-e-site',
      scripts: {
        build:
          "node -e \"const fs=require('node:fs'); fs.mkdirSync('custom-out',{recursive:true}); fs.writeFileSync('custom-out/index.html','<!doctype html><h1>Custom Out</h1>');\"",
      },
    }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(siteRoot, 'src/pages/index.astro'),
    '<h1>Hello</h1>\n',
    'utf8',
  );

  const customOutDir = resolveAstroOutDir(siteRoot);
  const buildAsyncRes = await buildSiteAsync(siteRoot);
  const exportAsyncRes = await exportStaticSiteAsync(siteRoot);

  // Codex P1 regression: conditional/ternary outDir must not match inactive branch or delete public/
  const condRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-cond-out-'));
  fs.mkdirSync(path.join(condRoot, 'public'), { recursive: true });
  fs.writeFileSync(
    path.join(condRoot, 'public/favicon.svg'),
    '<svg></svg>\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(condRoot, 'astro.config.mjs'),
    "import { defineConfig } from 'astro/config';\nexport default defineConfig(false ? { outDir: './public' } : {});\n",
    'utf8',
  );
  fs.writeFileSync(
    path.join(condRoot, 'package.json'),
    JSON.stringify({
      name: 'cond-site',
      scripts: { build: 'node -e "process.exit(0)"' },
    }),
    'utf8',
  );
  const condResolvedDist = resolveAstroOutDir(condRoot);
  await buildSiteAsync(condRoot);
  const publicStillExists = fs.existsSync(
    path.join(condRoot, 'public/favicon.svg'),
  );

  // deployCloudflarePagesAsync with injected runner (WDL-151 + WDL-204)
  const deployNoUrl = await deployCloudflarePagesAsync(
    siteRoot,
    'batch-e-site',
    {
      runner: async () => ({
        status: 0,
        stdout: 'Uploading files...\nDeployment complete!\n',
        stderr: '',
      }),
    },
  );
  const wranglerAfterNoOpt = fs.existsSync(
    path.join(siteRoot, 'wrangler.toml'),
  );
  const deployWithUrl = await deployCloudflarePagesAsync(
    siteRoot,
    'batch-e-site',
    {
      runner: async () => ({
        status: 0,
        stdout:
          'Deployment complete! Take a peek over at https://batch-e-site.pages.dev\n',
        stderr: '',
      }),
    },
  );
  const deployProjectError = await deployCloudflarePagesAsync(
    siteRoot,
    'batch-e-site',
    {
      runner: async () => ({
        status: 1,
        stdout: '',
        stderr: '✘ [ERROR] Project not found. Please verify your project name.',
      }),
    },
  );

  // WDL-204: repoStateAsync & publishAsync against an initialized temp Git repo
  const { execFileSync } = await import('node:child_process');
  execFileSync('git', ['init'], { cwd: siteRoot });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: siteRoot });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: siteRoot,
  });
  const repoBefore = await repoStateAsync(siteRoot);
  const pubRes = await publishAsync(siteRoot, {
    message: 'Initial Batch E commit',
    push: false,
  });
  const repoAfter = await repoStateAsync(siteRoot);

  // WDL-200: timeout + cancel on a hung installer subprocess
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-stub-bin-'));
  const sleeperPath = path.join(stubDir, 'fake-pkg-mgr');
  fs.writeFileSync(
    sleeperPath,
    '#!/usr/bin/env node\nsetTimeout(() => {}, 10000);\n',
    { mode: 0o755 },
  );
  const timeoutRes = await startInstallMissingPackages(
    siteRoot,
    ['lucide-react'],
    {
      timeoutMs: 120,
      resolveToolOverride: (tool) => (tool === 'npm' ? sleeperPath : null),
    },
  ).promise;

  const cancelHandle = startInstallMissingPackages(siteRoot, ['lucide-react'], {
    timeoutMs: 10000,
    resolveToolOverride: (tool) => (tool === 'npm' ? sleeperPath : null),
  });
  setTimeout(() => cancelHandle.cancel(), 80);
  const cancelRes = await cancelHandle.promise;

  return {
    siteRoot,
    customOutDir,
    condRoot,
    condResolvedDist,
    publicStillExists,
    buildAsyncRes,
    exportAsyncRes,
    deployNoUrl,
    wranglerAfterNoOpt,
    deployWithUrl,
    deployProjectError,
    repoBefore,
    pubRes,
    repoAfter,
    timeoutRes,
    cancelRes,
  };
})();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-safety-'));
let failures = 0;
/** Async test bodies, awaited before the exit code is set (#128). */
const pendingTests = [];
function test(name, run) {
  const fail = (error) => {
    failures++;
    console.error(`FAIL ${name}: ${error?.message ?? error}`);
  };
  let result;
  try {
    result = run();
  } catch (error) {
    fail(error);
    return;
  }
  if (result && typeof result.then === 'function') {
    pendingTests.push(
      Promise.resolve(result).then(() => console.log(`PASS ${name}`), fail),
    );
    return;
  }
  console.log(`PASS ${name}`);
}
try {
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  const file = path.join(root, 'src/pages/index.astro');
  const base = '<h1>Original</h1>\n<p>Untouched</p>\n';
  const target = {
    file: 'src/pages/index.astro',
    line: 1,
    column: 4,
    name: 'h1',
  };
  test('2.1 stale action cannot overwrite an outside edit', () => {
    fs.writeFileSync(file, '<h1>Outside edit</h1>\n<p>Untouched</p>\n');
    const disk = fs.readFileSync(file, 'utf8');
    const result = runAction(root, {
      action: 'editElementText',
      target,
      value: 'Overwrite',
      baseHash: hashOf(base),
    });
    assert.equal(result.ok, false);
    assert.equal(fs.readFileSync(file, 'utf8'), disk);
  });
  test('2.1 current action edits only its intended text', () => {
    fs.writeFileSync(file, base);
    const result = runAction(root, {
      action: 'editElementText',
      target,
      value: 'New',
      baseHash: hashOf(base),
    });
    assert.equal(result.ok, true);
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      base.replace('Original', 'New'),
    );
  });
  test('1.3 undo and redo preserve an outside edit elsewhere', () => {
    const before = base;
    const after = base.replace('Original', 'New');
    fs.writeFileSync(file, after + '<!-- outside -->\n');
    const history = new History();
    history.record({
      file,
      location: { ...target, file },
      operation: { kind: 'text', value: 'New' },
      before,
      after,
      beforeHash: hashOf(before),
      afterHash: hashOf(after),
      label: 'Text',
    });
    assert.ok(!('problem' in history.undo()));
    assert.equal(fs.readFileSync(file, 'utf8'), before + '<!-- outside -->\n');
    assert.ok(!('problem' in history.redo()));
    assert.equal(fs.readFileSync(file, 'utf8'), after + '<!-- outside -->\n');
  });
  test('1.3 undo refuses an overlapping outside edit', () => {
    const after = base.replace('Original', 'New');
    const disk = base.replace('Original', 'Outside');
    fs.writeFileSync(file, disk);
    const history = new History();
    history.record({
      file,
      location: { ...target, file },
      operation: { kind: 'text', value: 'New' },
      before: base,
      after,
      beforeHash: hashOf(base),
      afterHash: hashOf(after),
      label: 'Text',
    });
    assert.ok('problem' in history.undo());
    assert.equal(fs.readFileSync(file, 'utf8'), disk);
  });
  test('1.8 symlink cannot escape the open site', () => {
    fs.symlinkSync(path.dirname(root), path.join(root, 'escape'));
    assert.equal(
      isInside(root, path.join(root, 'escape', 'outside.astro')),
      false,
    );
  });
  test('2.1 outline cannot read outside the site', () => {
    const result = runAction(root, {
      action: 'readPageOutline',
      page: '../../../outside',
    });
    assert.equal(result.ok, false);
  });
  // Ticket 19: an outside agent has only these actions, so the outline must say
  // where each heading is, or no agent can edit through the shared actions.
  test('3.3 outline gives usable positions for the shared actions', () => {
    fs.writeFileSync(
      file,
      '---\nconst title = "Kept";\n---\n  <h1 class="lead">Positioned</h1>\n<p>Body</p>\n',
    );
    const outline = runAction(root, {
      action: 'readPageOutline',
      page: '/',
    });
    assert.equal(outline.ok, true);
    const heading = outline.headings[0];
    assert.equal(heading.line, 4);
    assert.equal(heading.column, 3);
    const edited = runAction(root, {
      action: 'editElementText',
      target: {
        file: 'src/pages/index.astro',
        line: heading.line,
        column: heading.column,
        name: `h${heading.level}`,
      },
      value: 'Moved',
      baseHash: outline.hash,
    });
    assert.equal(edited.ok, true);
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      '---\nconst title = "Kept";\n---\n  <h1 class="lead">Moved</h1>\n<p>Body</p>\n',
    );
  });
  const { applyEdit, snapshotElement } = await import('../src/main/edit.ts');
  test('1.5 dynamic attributes and unknown source stay byte-for-byte intact', () => {
    const source =
      '---\nconst untouched = { odd: "  >  " };\n---\n<h1 class={true ? "big heading" : "small"}>Original</h1>\n<div class="keep  spaces"  >Opaque</div>';
    const loc = { file, line: 4, column: 50, name: 'h1' };
    const result = applyEdit(
      source,
      loc,
      { kind: 'text', value: 'Changed' },
      { text: 'Original' },
    );
    assert.equal(result.ok, true);
    assert.equal(result.text, source.replace('>Original<', '>Changed<'));
  });
  test('1.5 generated Astro text is not replaced by a literal', () => {
    const source = '<h1>{title}</h1>';
    const snap = snapshotElement(source, {
      file,
      line: 1,
      column: 4,
      name: 'h1',
    });
    assert.equal(snap.textEditable, false);
    assert.match(snap.textEditReason ?? '', /page’s code/i);
    assert.doesNotMatch(snap.textEditReason ?? '', /other elements/i);
    const codeResult = applyEdit(
      source,
      { file, line: 1, column: 4, name: 'h1' },
      { kind: 'text', value: 'literal' },
      {},
    );
    assert.equal(codeResult.ok, false);
    assert.match(codeResult.reason ?? '', /page’s code/i);
    assert.doesNotMatch(codeResult.reason ?? '', /other elements/i);

    const nestedResult = applyEdit(
      '<div><span>nested</span></div>',
      { file, line: 1, column: 5, name: 'div' },
      { kind: 'text', value: 'literal' },
      {},
    );
    assert.equal(nestedResult.ok, false);
    assert.match(nestedResult.reason ?? '', /holds other elements/i);
  });
  test('1.5 literal braces and attribute quotes are escaped safely', () => {
    const source = '<h1 title="Original">Original</h1>';
    const loc = { file, line: 1, column: 4, name: 'h1' };
    const result = applyEdit(
      source,
      loc,
      { kind: 'attribute', name: 'title', value: 'A "quote" {literal}' },
      {},
    );
    assert.equal(result.ok, true);
    assert.equal(
      result.text,
      '<h1 title="A &quot;quote&quot; &#123;literal&#125;">Original</h1>',
    );
  });
  test('1.5 removing one attribute never reformats unrelated tags', () => {
    const source =
      '<h1 title="x">Original</h1>\n<div class="keep"   >Opaque</div>';
    const result = applyEdit(
      source,
      { file, line: 1, column: 4, name: 'h1' },
      { kind: 'attribute', name: 'title', value: null },
      {},
    );
    assert.equal(result.ok, true);
    assert.equal(result.text, source.replace('title="x"', ''));
  });
  const { addPiece } = await import('../src/main/library.ts');
  const { readCollections, readEntry, saveEntry } =
    await import('../src/main/content.ts');
  test('4.3 failed replacement leaves every existing file alone', () => {
    fs.writeFileSync(file, base);
    const result = addPiece(root, {
      pieceId: 'editorial-intro',
      page: '/',
      mode: 'replace',
      replaceSelector: 'Missing',
    });
    assert.equal(result.ok, false);
    assert.equal(fs.readFileSync(file, 'utf8'), base);
    assert.equal(
      fs.existsSync(path.join(root, 'src/components/Editorialintro.astro')),
      false,
    );
  });
  test('4.3 unknown page never silently changes the home page', () => {
    const result = addPiece(root, {
      pieceId: 'editorial-intro',
      page: '/missing/',
      mode: 'add',
    });
    assert.equal(result.ok, false);
    assert.equal(fs.readFileSync(file, 'utf8'), base);
  });
  test('4.3 nested page gets a correct import and re-add preserves component edits', () => {
    fs.mkdirSync(path.join(root, 'src/pages/nested'), { recursive: true });
    const nested = path.join(root, 'src/pages/nested/index.astro');
    fs.writeFileSync(nested, '<main></main>');
    const options = {
      pieceId: 'editorial-intro',
      page: '/nested/',
      mode: 'add',
    };
    const first = addPiece(root, options);
    assert.equal(first.ok, true);
    assert.equal(first.reusedExisting, false);
    assert.ok(
      fs
        .readFileSync(nested, 'utf8')
        .includes('../../components/Editorialintro.astro'),
    );
    const component = path.join(root, 'src/components/Editorialintro.astro');
    fs.appendFileSync(component, '\n<!-- owner edit -->');
    const edited = fs.readFileSync(component, 'utf8');
    const second = addPiece(root, options);
    assert.equal(second.ok, true);
    assert.equal(second.reusedExisting, true);
    assert.equal(fs.readFileSync(component, 'utf8'), edited);
  });
  test('WDL-209 unrelated existing component keeps custom file untouched and disambiguates', () => {
    const collisionRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-library-collision-'),
    );
    try {
      const customComponentDir = path.join(collisionRoot, 'src/components');
      const pagesDir = path.join(collisionRoot, 'src/pages');
      fs.mkdirSync(customComponentDir, { recursive: true });
      fs.mkdirSync(pagesDir, { recursive: true });
      const customFooter = path.join(
        customComponentDir,
        'Newsletterfooter.astro',
      );
      const customContent = '<footer>Custom hand-crafted footer</footer>\n';
      fs.writeFileSync(customFooter, customContent);
      const page = path.join(pagesDir, 'index.astro');
      fs.writeFileSync(page, '<main>Home</main>\n');

      const first = addPiece(collisionRoot, {
        pieceId: 'newsletter-footer',
        page: '/index/',
        mode: 'add',
      });
      assert.equal(first.ok, true);
      assert.equal(first.reusedExisting, false);
      assert.equal(
        first.componentFile,
        'src/components/Newsletterfooter2.astro',
      );
      // Pre-existing custom component is completely untouched.
      assert.equal(fs.readFileSync(customFooter, 'utf8'), customContent);
      const suffixed = path.join(customComponentDir, 'Newsletterfooter2.astro');
      assert.ok(fs.existsSync(suffixed));
      const pageText = fs.readFileSync(page, 'utf8');
      assert.ok(
        pageText.includes(
          "import Newsletterfooter2 from '../components/Newsletterfooter2.astro';",
        ),
      );
      assert.ok(pageText.includes('<Newsletterfooter2 />'));

      // Re-adding the same library piece reuses the suffixed Cauldron file rather than creating #3.
      fs.appendFileSync(suffixed, '\n<!-- owner tweak -->');
      const editedSuffixed = fs.readFileSync(suffixed, 'utf8');
      const about = path.join(pagesDir, 'about.astro');
      fs.writeFileSync(about, '<main>About</main>\n');
      const second = addPiece(collisionRoot, {
        pieceId: 'newsletter-footer',
        page: '/about/',
        mode: 'add',
      });
      assert.equal(second.ok, true);
      assert.equal(second.reusedExisting, true);
      assert.equal(
        second.componentFile,
        'src/components/Newsletterfooter2.astro',
      );
      assert.equal(fs.readFileSync(suffixed, 'utf8'), editedSuffixed);
      assert.equal(
        fs.existsSync(path.join(customComponentDir, 'Newsletterfooter3.astro')),
        false,
      );
    } finally {
      fs.rmSync(collisionRoot, { recursive: true, force: true });
    }
  });
  test('WDL-207 library add cleans up new component file if page write fails', () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const rollbackRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-library-rollback-'),
    );
    const pagesDir = path.join(rollbackRoot, 'src/pages/locked');
    try {
      fs.mkdirSync(pagesDir, { recursive: true });
      const lockedPage = path.join(pagesDir, 'index.astro');
      fs.writeFileSync(lockedPage, '<main>Locked</main>\n');
      fs.chmodSync(pagesDir, 0o555);
      const failed = addPiece(rollbackRoot, {
        pieceId: 'editorial-intro',
        page: '/locked/',
        mode: 'add',
      });
      assert.equal(failed.ok, false);
      assert.ok(failed.problem?.includes('Could not write component files'));
      assert.equal(
        fs.existsSync(
          path.join(rollbackRoot, 'src/components/Editorialintro.astro'),
        ),
        false,
      );
    } finally {
      fs.chmodSync(pagesDir, 0o755);
      fs.rmSync(rollbackRoot, { recursive: true, force: true });
    }
  });
  test('#135 a name already bound to another file gets a fresh identifier', () => {
    const bindRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-library-bind-'),
    );
    try {
      const pages = path.join(bindRoot, 'src/pages');
      const components = path.join(bindRoot, 'src/components');
      fs.mkdirSync(pages, { recursive: true });
      fs.mkdirSync(components, { recursive: true });
      fs.writeFileSync(
        path.join(components, 'Promo.astro'),
        '<section>Someone else’s promo</section>\n',
      );

      // The page already binds Editorialintro to a different component.
      const different = path.join(pages, 'different.astro');
      fs.writeFileSync(
        different,
        "---\nimport Editorialintro from '../components/Promo.astro';\n---\n<main><Editorialintro /></main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/different/',
          mode: 'add',
        }).ok,
        true,
      );
      const differentText = fs.readFileSync(different, 'utf8');
      assert.match(
        differentText,
        /import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';/,
      );
      assert.match(differentText, /<Editorialintro2 \/>/);
      assert.equal(
        (differentText.match(/<Editorialintro \/>/g) ?? []).length,
        1,
        'the page’s own tag is left alone',
      );

      // `{ Y as X }` binds X too, so the same rule applies.
      const aliased = path.join(pages, 'aliased.astro');
      fs.writeFileSync(
        aliased,
        "---\nimport { Promo as Editorialintro } from '../components/Promo.astro';\n---\n<main>Aliased</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/aliased/',
          mode: 'add',
        }).ok,
        true,
      );
      const aliasedText = fs.readFileSync(aliased, 'utf8');
      assert.match(
        aliasedText,
        /import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';/,
      );
      assert.match(aliasedText, /<Editorialintro2 \/>/);

      // The same name already importing the same file is reused, not duplicated.
      const same = path.join(pages, 'same.astro');
      fs.writeFileSync(same, '<main>Same</main>\n');
      const first = addPiece(bindRoot, {
        pieceId: 'editorial-intro',
        page: '/same/',
        mode: 'add',
      });
      assert.equal(first.ok, true);
      const second = addPiece(bindRoot, {
        pieceId: 'editorial-intro',
        page: '/same/',
        mode: 'add',
      });
      assert.equal(second.ok, true);
      const sameText = fs.readFileSync(same, 'utf8');
      assert.equal(
        (
          sameText.match(
            /import Editorialintro from '\.\.\/components\/Editorialintro\.astro';/g,
          ) ?? []
        ).length,
        1,
        'the import is not duplicated',
      );
      assert.equal(
        (sameText.match(/<Editorialintro \/>/g) ?? []).length,
        2,
        'both tags use the bound name',
      );

      // A side-effect import above it (the tokens stylesheet Cauldron itself
      // adds) must not hide the component's import on the next line (review).
      fs.mkdirSync(path.join(bindRoot, 'cauldron'), { recursive: true });
      fs.writeFileSync(path.join(bindRoot, 'cauldron/tokens.css'), ':root{}\n');
      const tokened = path.join(pages, 'tokened.astro');
      fs.writeFileSync(tokened, '<main>Tokened</main>\n');
      for (let i = 0; i < 2; i += 1)
        assert.equal(
          addPiece(bindRoot, {
            pieceId: 'editorial-intro',
            page: '/tokened/',
            mode: 'add',
          }).ok,
          true,
        );
      const tokenedText = fs.readFileSync(tokened, 'utf8');
      assert.match(tokenedText, /import ['"][^'"]*cauldron\/tokens\.css['"]/);
      assert.equal(
        (tokenedText.match(/^import Editorialintro\d* from /gm) ?? []).length,
        1,
        'one component import after a side-effect import',
      );
      assert.equal(
        (tokenedText.match(/<Editorialintro \/>/g) ?? []).length,
        2,
        'both placements use the one bound name',
      );

      // Two declarations on one line: the second still binds (review).
      const oneLine = path.join(pages, 'one-line.astro');
      fs.writeFileSync(
        oneLine,
        "---\nimport Base from '../components/Promo.astro'; import Editorialintro from '../components/Editorialintro.astro';\n---\n<main>One line</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/one-line/',
          mode: 'add',
        }).ok,
        true,
      );
      const oneLineText = fs.readFileSync(oneLine, 'utf8');
      assert.equal(
        (oneLineText.match(/import Editorialintro\d* from /g) ?? []).length,
        1,
        'a same-line import is recognised, not duplicated',
      );
      assert.match(oneLineText, /<Editorialintro \/>/);

      // A commented-out import binds nothing, so a live one is added (review).
      const commented = path.join(pages, 'commented.astro');
      fs.writeFileSync(
        commented,
        "---\n/*\nimport { default as Editorialintro } from '../components/Editorialintro.astro';\n*/\nconst sample = `\nimport Editorialintro from '../components/Editorialintro.astro';\n`;\n---\n<main>Commented</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/commented/',
          mode: 'add',
        }).ok,
        true,
      );
      // The fixture's template literal already holds that exact line once, so
      // a live import means a second one (review).
      assert.equal(
        (
          fs
            .readFileSync(commented, 'utf8')
            .match(
              /^import Editorialintro from '\.\.\/components\/Editorialintro\.astro';$/gm,
            ) ?? []
        ).length,
        2,
        'a live import is added when the only ones are in a comment or a string',
      );

      // A regex literal holding `/*` is not a comment opener (review).
      const regexPage = path.join(pages, 'regex.astro');
      fs.writeFileSync(
        regexPage,
        "---\nconst pattern = /[/*]/;\nimport Editorialintro from '../components/Editorialintro.astro';\n---\n<main>Regex</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/regex/',
          mode: 'add',
        }).ok,
        true,
      );
      assert.equal(
        (
          fs
            .readFileSync(regexPage, 'utf8')
            .match(/^import Editorialintro\d* from /gm) ?? []
        ).length,
        1,
        'the import after a regex literal is still recognised',
      );

      // A type-only import of the same file can't render it: take a fresh name.
      const typed = path.join(pages, 'typed.astro');
      fs.writeFileSync(
        typed,
        "---\nimport type Editorialintro from '../components/Editorialintro.astro';\n---\n<main>Typed</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/typed/',
          mode: 'add',
        }).ok,
        true,
      );
      const typedText = fs.readFileSync(typed, 'utf8');
      assert.match(
        typedText,
        /^import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';$/m,
      );
      assert.match(typedText, /<Editorialintro2 \/>/);

      // Import kinds and expression context (review).
      const pagePostfix = path.join(pages, 'postfix.astro');
      fs.writeFileSync(
        pagePostfix,
        "---\nlet n = 4;\nconst ratio = n++ / 2; import Editorialintro from '../components/Editorialintro.astro';\n---\n<main>Postfix</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/postfix/',
          mode: 'add',
        }).ok,
        true,
      );
      {
        const out = fs.readFileSync(pagePostfix, 'utf8');
        assert.equal(
          (out.match(/import Editorialintro\d* from /g) ?? []).length,
          1,
          'division after a postfix ++ is not a regex: no import added',
        );
        assert.match(
          out,
          /<Editorialintro \/>/,
          'division after a postfix ++ is not a regex',
        );
      }
      const pageCombined = path.join(pages, 'combined.astro');
      fs.writeFileSync(
        pageCombined,
        "---\nimport Editorialintro, * as Promo from '../components/Promo.astro';\n---\n<main>Combined</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/combined/',
          mode: 'add',
        }).ok,
        true,
      );
      {
        const out = fs.readFileSync(pageCombined, 'utf8');
        assert.match(
          out,
          /^import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';$/m,
          'a default bound alongside a namespace is seen',
        );
        assert.match(
          out,
          /<Editorialintro2 \/>/,
          'a default bound alongside a namespace is seen',
        );
      }
      const pageNamespace = path.join(pages, 'namespace.astro');
      fs.writeFileSync(
        pageNamespace,
        "---\nimport * as Editorialintro from '../components/Editorialintro.astro';\n---\n<main>Namespace</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/namespace/',
          mode: 'add',
        }).ok,
        true,
      );
      {
        const out = fs.readFileSync(pageNamespace, 'utf8');
        assert.match(
          out,
          /^import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';$/m,
          'a namespace import of the file is not the component',
        );
        assert.match(
          out,
          /<Editorialintro2 \/>/,
          'a namespace import of the file is not the component',
        );
      }
      const pageNamed = path.join(pages, 'named.astro');
      fs.writeFileSync(
        pageNamed,
        "---\nimport { Editorialintro } from '../components/Editorialintro.astro';\n---\n<main>Named</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/named/',
          mode: 'add',
        }).ok,
        true,
      );
      {
        const out = fs.readFileSync(pageNamed, 'utf8');
        assert.match(
          out,
          /^import Editorialintro2 from '\.\.\/components\/Editorialintro\.astro';$/m,
          'a named import of the file is not the component',
        );
        assert.match(
          out,
          /<Editorialintro2 \/>/,
          'a named import of the file is not the component',
        );
      }
      const pageDefaultas = path.join(pages, 'defaultas.astro');
      fs.writeFileSync(
        pageDefaultas,
        "---\nimport { default as Editorialintro } from '../components/Editorialintro.astro';\n---\n<main>Default as</main>\n",
      );
      assert.equal(
        addPiece(bindRoot, {
          pieceId: 'editorial-intro',
          page: '/defaultas/',
          mode: 'add',
        }).ok,
        true,
      );
      {
        const out = fs.readFileSync(pageDefaultas, 'utf8');
        assert.equal(
          (out.match(/^import Editorialintro\d* from /gm) ?? []).length,
          0,
          '{ default as X } is the component and is reused: no import added',
        );
        assert.match(
          out,
          /<Editorialintro \/>/,
          '{ default as X } is the component and is reused',
        );
      }
    } finally {
      fs.rmSync(bindRoot, { recursive: true, force: true });
    }
  });
  test('4.3 a piece is placed inside the page, never after its layout', () => {
    const page = path.join(root, 'src/pages/layout-page.astro');
    fs.writeFileSync(
      page,
      '---\nimport Base from "../layouts/Base.astro";\n---\n<Base title="Hello">\n  <section>\n    <h1>Hello</h1>\n  </section>\n</Base>\n',
    );
    assert.equal(
      addPiece(root, {
        pieceId: 'glow-action',
        page: '/layout-page/',
        mode: 'add',
      }).ok,
      true,
    );
    const text = fs.readFileSync(page, 'utf8');
    assert.ok(
      text.indexOf('<Softlightbutton />') < text.indexOf('</Base>'),
      'the piece belongs inside the page body',
    );
    assert.ok(text.endsWith('</Base>\n'), 'the layout still closes the page');
  });
  test('4.3 replacing a piece drops the import of the piece it replaced', () => {
    const page = path.join(root, 'src/pages/replace-page.astro');
    fs.writeFileSync(page, '---\n---\n<main>\n  <h1>Hi</h1>\n</main>\n');
    assert.equal(
      addPiece(root, {
        pieceId: 'editorial-intro',
        page: '/replace-page/',
        mode: 'add',
      }).ok,
      true,
    );
    assert.ok(
      fs
        .readFileSync(page, 'utf8')
        .includes(
          "import Editorialintro from '../components/Editorialintro.astro';",
        ),
    );
    assert.equal(
      addPiece(root, {
        pieceId: 'glow-action',
        page: '/replace-page/',
        mode: 'replace',
        replaceSelector: 'Editorialintro',
      }).ok,
      true,
    );
    const replaced = fs.readFileSync(page, 'utf8');
    assert.ok(replaced.includes('<Softlightbutton />'));
    assert.equal(
      replaced.includes('Editorialintro'),
      false,
      'a page must not import a component it no longer renders',
    );
    assert.ok(
      replaced.includes(
        "import Softlightbutton from '../components/Softlightbutton.astro';",
      ),
    );
  });
  test('3.4 a colon or newline in text cannot corrupt frontmatter', () => {
    fs.mkdirSync(path.join(root, 'src/content/posts'), { recursive: true });
    const entry = 'src/content/posts/test.md';
    const text = '---\ntitle: Original\n---\nBody stays exactly as written.\n';
    fs.writeFileSync(path.join(root, entry), text);
    const opened = readEntry(root, entry);
    const value = 'Title: value\nnot_a_new_field: yes';
    assert.equal(
      saveEntry(root, entry, opened.hash, {
        field: 'title',
        value,
        schemaHash: opened.schemaHash,
      }).ok,
      true,
    );
    assert.equal(readEntry(root, entry).values.title, value);
    assert.ok(
      fs
        .readFileSync(path.join(root, entry), 'utf8')
        .endsWith('Body stays exactly as written.\n'),
    );
  });
  test('3.4 changed content definition invalidates the form', () => {
    const entry = 'src/content/posts/test.md';
    const opened = readEntry(root, entry);
    fs.writeFileSync(
      path.join(root, 'src/content.config.ts'),
      '// schema changed',
    );
    assert.equal(
      saveEntry(root, entry, opened.hash, {
        field: 'title',
        value: 'No',
        schemaHash: opened.schemaHash,
      }).ok,
      false,
    );
  });

  // Each case below gets its own site so the checks above cannot leak in state.
  const freshSite = (label) => {
    const site = fs.mkdtempSync(path.join(root, `content-${label}-`));
    fs.mkdirSync(path.join(site, 'src/content/posts'), { recursive: true });
    return site;
  };

  test('3.4 a schema-less block list is refused and the rest of the file is intact', () => {
    const site = freshSite('block-list');
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: Hello\ntags:\n  - one\n  - two\n---\nBody\n';
    fs.writeFileSync(path.join(site, entry), text);

    const fields = readCollections(site).find(
      (collection) => collection.name === 'posts',
    ).fields;
    assert.deepEqual(
      fields.map((field) => [field.name, field.type]),
      [
        ['title', 'text'],
        ['tags', 'unknown'],
      ],
    );

    const opened = readEntry(site, entry);
    assert.equal(opened.hash, hashOf(text));
    const refused = saveEntry(site, entry, opened.hash, {
      field: 'tags',
      value: 'replacement',
      schemaHash: opened.schemaHash,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.problem ?? '', /plain-text/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), text);

    const saved = saveEntry(site, entry, opened.hash, {
      field: 'title',
      value: 'Hello again',
      schemaHash: opened.schemaHash,
    });
    assert.equal(saved.ok, true);
    assert.equal(
      fs.readFileSync(path.join(site, entry), 'utf8'),
      '---\ntitle: "Hello again"\ntags:\n  - one\n  - two\n---\nBody\n',
    );
  });

  test('3.4 a block list is refused even when the definition calls it text', () => {
    const site = freshSite('block-list-text');
    fs.writeFileSync(
      path.join(site, 'src/content.config.ts'),
      [
        "import { defineCollection, z } from 'astro:content';",
        '',
        'const posts = defineCollection({',
        '  schema: z.object({',
        '    title: z.string(),',
        '    tags: z.string(),',
        '  }),',
        '});',
        '',
      ].join('\n'),
    );
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: Hello\ntags:\n  - one\n  - two\n---\nBody\n';
    fs.writeFileSync(path.join(site, entry), text);
    assert.equal(
      readCollections(site).find((collection) => collection.name === 'posts')
        .fields[1].type,
      'text',
    );

    const opened = readEntry(site, entry);
    const refused = saveEntry(site, entry, opened.hash, {
      field: 'tags',
      value: 'replacement',
      schemaHash: opened.schemaHash,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.problem ?? '', /plain-text/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), text);
  });

  test('3.4 nested and multi-line definitions stay one field each', () => {
    const site = freshSite('nested');
    fs.writeFileSync(
      path.join(site, 'src/content.config.ts'),
      [
        "import { defineCollection, z } from 'astro:content';",
        '',
        'const posts = defineCollection({',
        '  schema: z.object({',
        '    title: z.string(),',
        '    slug: z',
        '      .string()',
        '      .optional(),',
        '    author: z.object({',
        '      name: z.string(),',
        '    }),',
        '  }),',
        '});',
        '',
      ].join('\n'),
    );
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: Hello\nauthor:\n  name: Ada\n---\nBody\n';
    fs.writeFileSync(path.join(site, entry), text);

    const fields = readCollections(site).find(
      (collection) => collection.name === 'posts',
    ).fields;
    assert.deepEqual(
      fields.map((field) => [field.name, field.type, field.optional]),
      [
        ['title', 'text', false],
        ['slug', 'text', true],
        ['author', 'unknown', false],
      ],
    );

    const opened = readEntry(site, entry);
    const refused = saveEntry(site, entry, opened.hash, {
      field: 'author',
      value: 'Ada',
      schemaHash: opened.schemaHash,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.problem ?? '', /plain-text/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), text);
  });

  test('3.4 a collection without a schema does not take the next collection’s fields', () => {
    const site = freshSite('two-collections');
    fs.mkdirSync(path.join(site, 'src/content/notes'), { recursive: true });
    fs.writeFileSync(
      path.join(site, 'src/content.config.ts'),
      [
        "import { defineCollection, z } from 'astro:content';",
        "import { glob } from 'astro/loaders';",
        '',
        'const posts = defineCollection({',
        "  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),",
        '});',
        '',
        'const notes = defineCollection({',
        "  loader: glob({ pattern: '**/*.md', base: './src/content/notes' }),",
        '  schema: z.object({',
        '    note: z.string(),',
        '  }),',
        '});',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(site, 'src/content/posts/hello.md'),
      '---\ntitle: Hello\n---\nBody\n',
    );
    fs.writeFileSync(
      path.join(site, 'src/content/notes/first.md'),
      '---\nnote: Keep\n---\nBody\n',
    );

    const collections = readCollections(site);
    const posts = collections.find((collection) => collection.name === 'posts');
    const notes = collections.find((collection) => collection.name === 'notes');
    assert.deepEqual(
      posts.fields.map((field) => field.name),
      ['title'],
    );
    assert.deepEqual(
      notes.fields.map((field) => field.name),
      ['note'],
    );
  });

  test('3.4 a field set twice is refused rather than half-rewritten', () => {
    const site = freshSite('duplicate-key');
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: One\ntitle: Two\n---\nBody\n';
    fs.writeFileSync(path.join(site, entry), text);
    const opened = readEntry(site, entry);

    const refused = saveEntry(site, entry, opened.hash, {
      field: 'title',
      value: 'Three',
      schemaHash: opened.schemaHash,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.problem ?? '', /plain-text/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), text);
  });

  test('3.4 plain-text save refuses a stale disk edit', () => {
    const site = freshSite('stale-text');
    const entry = 'src/content/posts/hello.md';
    fs.writeFileSync(path.join(site, entry), '---\ntitle: Hello\n---\nBody\n');
    const opened = readEntry(site, entry);
    const outside = '---\ntitle: Outside\n---\nOutside body\n';
    fs.writeFileSync(path.join(site, entry), outside);

    const refused = saveEntry(site, entry, opened.hash, {
      text: '---\ntitle: Mine\n---\nMine\n',
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.conflict, true);
    assert.match(refused.problem ?? '', /changed/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), outside);
  });

  test('3.4 dollar sequences in a value are saved literally', () => {
    const site = freshSite('dollar');
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: Hello\n---\nBody stays exactly as written.\n';
    fs.writeFileSync(path.join(site, entry), text);
    const opened = readEntry(site, entry);
    const value = "Costs $5 $& $' $` $$";
    assert.equal(
      saveEntry(site, entry, opened.hash, {
        field: 'title',
        value,
        schemaHash: opened.schemaHash,
      }).ok,
      true,
    );
    assert.equal(
      fs.readFileSync(path.join(site, entry), 'utf8'),
      `---\ntitle: ${JSON.stringify(value)}\n---\nBody stays exactly as written.\n`,
    );
  });

  test('1.6 continuous typing cannot postpone the recovery save', () => {
    assert.ok(draftSchedule, 'src/draft-schedule.ts is missing');
    const first = 1_000;
    let schedule = draftSchedule.noteDraftChange({ dueAt: null }, first);
    const dueAt = schedule.dueAt;
    assert.equal(dueAt, first + draftSchedule.DRAFT_SAVE_DELAY_MS);
    for (let now = first + 250; now < first + 10_000; now += 250) {
      schedule = draftSchedule.noteDraftChange(schedule, now);
      assert.equal(
        schedule.dueAt,
        dueAt,
        `a keystroke at ${now} moved the save`,
      );
    }
  });

  test('1.6 a completed save arms a new recovery save', () => {
    assert.ok(draftSchedule, 'src/draft-schedule.ts is missing');
    const cleared = draftSchedule.clearDraftSchedule();
    assert.equal(cleared.dueAt, null);
    assert.equal(
      draftSchedule.noteDraftChange(cleared, 5_000).dueAt,
      5_000 + draftSchedule.DRAFT_SAVE_DELAY_MS,
    );
  });

  test('1.6 style and attribute drafts restore as their own kind, never as text', () => {
    assert.ok(draftRestore, 'src/draft-restore.ts is missing');
    assert.deepEqual(draftRestore.draftEditOperation('text', 'Hello'), {
      kind: 'text',
      value: 'Hello',
    });
    assert.deepEqual(
      draftRestore.draftEditOperation('attribute:href', '/about'),
      { kind: 'attribute', name: 'href', value: '/about' },
    );
    assert.deepEqual(draftRestore.draftEditOperation('style:color', 'red'), {
      kind: 'style',
      properties: { color: 'red' },
    });
    assert.equal(draftRestore.draftEditOperation('content:title', 'Hi'), null);
  });

  test('1.6 a refused content restore changes nothing and keeps the draft usable', () => {
    const site = freshSite('refused-restore');
    const entry = 'src/content/posts/hello.md';
    const text = '---\ntitle: Hello\n---\nBody\n';
    fs.writeFileSync(path.join(site, entry), text);
    const opened = readEntry(site, entry);
    // The definition changed after the draft was taken: the restore must be refused.
    fs.writeFileSync(
      path.join(site, 'src/content.config.ts'),
      '// schema changed',
    );
    const refused = saveEntry(site, entry, opened.hash, {
      field: 'title',
      value: 'Typed before the crash',
      schemaHash: opened.schemaHash,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.problem ?? '', /definition changed/);
    assert.equal(fs.readFileSync(path.join(site, entry), 'utf8'), text);
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
// 2.2 whole-run undo (ticket 12). Loaded late so an import fault is reported per test.
const runsLoad = await import('../src/main/runs.ts').catch((error) => ({
  error,
}));
function runsApi() {
  if (runsLoad.error) throw runsLoad.error;
  return runsLoad;
}
const runSite = (label) => {
  const site = fs.mkdtempSync(
    path.join(os.tmpdir(), `cauldron-runs-${label}-`),
  );
  fs.mkdirSync(path.join(site, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(site, 'public'), { recursive: true });
  return site;
};
const png = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 255,
]);

test('2.2 an image the run changed is listed and undone', () => {
  const { Runs } = runsApi();
  const site = runSite('image');
  fs.writeFileSync(path.join(site, 'public/logo.png'), png);
  fs.writeFileSync(
    path.join(site, 'src/pages/index.astro'),
    '<h1>Before</h1>\n',
  );
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'add a logo');
  fs.writeFileSync(
    path.join(site, 'public/logo.png'),
    Buffer.concat([png, Buffer.from([9, 9])]),
  );
  fs.writeFileSync(
    path.join(site, 'src/pages/index.astro'),
    '<h1>After</h1>\n',
  );
  const finished = runs.finish(site, run.id);
  assert.deepEqual(
    finished.files.map((file) => file.file),
    ['public/logo.png', 'src/pages/index.astro'],
  );
  assert.equal(finished.files[0].status, 'changed');
  assert.equal(finished.files[0].ownership, 'run');
  assert.deepEqual(runs.undo(site, run.id), { ok: true });
  assert.deepEqual(fs.readFileSync(path.join(site, 'public/logo.png')), png);
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/index.astro'), 'utf8'),
    '<h1>Before</h1>\n',
  );
});

test('2.2 a manual edit made during the run survives undo', () => {
  const { Runs } = runsApi();
  const site = runSite('outside');
  fs.writeFileSync(
    path.join(site, 'src/pages/agent.astro'),
    '<h1>Agent v1</h1>\n',
  );
  fs.writeFileSync(
    path.join(site, 'src/pages/manual.astro'),
    '<nav>Menu v1</nav>\n',
  );
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'edit the agent page');
  fs.writeFileSync(
    path.join(site, 'src/pages/agent.astro'),
    '<h1>Agent v2</h1>\n',
  );
  const history = new History();
  const manual = path.join(site, 'src/pages/manual.astro');
  history.record({
    file: manual,
    location: { file: manual, line: 1, column: 1, name: 'nav' },
    operation: { kind: 'text', value: '' },
    before: '<nav>Menu v1</nav>\n',
    after: '<nav>Menu v2</nav>\n',
    beforeHash: hashOf('<nav>Menu v1</nav>\n'),
    afterHash: hashOf('<nav>Menu v2</nav>\n'),
    label: 'editElementText',
  });
  fs.writeFileSync(manual, '<nav>Menu v2</nav>\n');
  const finished = runs.finish(site, run.id, {
    outside: history.writtenSince(run.startedAt),
  });
  assert.deepEqual(
    finished.files.map((file) => file.file),
    ['src/pages/agent.astro'],
  );
  assert.deepEqual(finished.outside, ['src/pages/manual.astro']);
  assert.deepEqual(runs.undo(site, run.id), { ok: true });
  assert.equal(fs.readFileSync(manual, 'utf8'), '<nav>Menu v2</nav>\n');
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/agent.astro'), 'utf8'),
    '<h1>Agent v1</h1>\n',
  );
});

test('2.2 an editor write on top of the agent’s change is refused, not split', () => {
  const { Runs } = runsApi();
  const site = runSite('shared-file');
  const page = path.join(site, 'src/pages/index.astro');
  fs.writeFileSync(page, '<h1>v1</h1>\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'edit the page');
  // The agent writes first, then the person edits the same file in Cauldron.
  fs.writeFileSync(page, '<h1>agent</h1>\n');
  const history = new History();
  history.record({
    file: page,
    location: { file: page, line: 1, column: 1, name: 'h1' },
    operation: { kind: 'text', value: '' },
    before: '<h1>agent</h1>\n',
    after: '<h1>agent and me</h1>\n',
    beforeHash: hashOf('<h1>agent</h1>\n'),
    afterHash: hashOf('<h1>agent and me</h1>\n'),
    label: 'editElementText',
  });
  fs.writeFileSync(page, '<h1>agent and me</h1>\n');
  const finished = runs.finish(site, run.id, {
    outside: history.writtenSince(run.startedAt),
  });
  assert.deepEqual(finished.outside, []);
  assert.deepEqual(
    finished.files.map((file) => [file.file, file.ownership]),
    [['src/pages/index.astro', 'uncertain']],
  );
  const result = runs.undo(site, run.id);
  assert.equal(result.ok, false);
  assert.deepEqual(result.uncertain, ['src/pages/index.astro']);
  assert.equal(fs.readFileSync(page, 'utf8'), '<h1>agent and me</h1>\n');
});

test('2.2 an outside program’s edit during an agent run is refused, never undone', () => {
  const { Runs } = runsApi();
  const site = runSite('raw-outside');
  const agent = path.join(site, 'src/pages/agent.astro');
  const manual = path.join(site, 'src/pages/manual.astro');
  fs.writeFileSync(agent, '<h1>Original</h1>\n');
  fs.writeFileSync(manual, '<p>Original</p>\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'only edit agent.astro');
  // Another program (an editor outside Cauldron) writes while the agent works.
  fs.writeFileSync(manual, '<p>Outside edit while agent runs</p>\n');
  fs.writeFileSync(agent, '<h1>Agent edit</h1>\n');
  const finished = runs.finish(site, run.id, { outside: [], claimed: [agent] });
  assert.deepEqual(
    finished.files.map((file) => [file.file, file.ownership]),
    [
      ['src/pages/agent.astro', 'run'],
      ['src/pages/manual.astro', 'uncertain'],
    ],
  );
  const result = runs.undo(site, run.id);
  assert.equal(result.ok, false);
  assert.deepEqual(result.uncertain, ['src/pages/manual.astro']);
  assert.equal(
    fs.readFileSync(manual, 'utf8'),
    '<p>Outside edit while agent runs</p>\n',
  );
  assert.equal(fs.readFileSync(agent, 'utf8'), '<h1>Agent edit</h1>\n');
});

test('2.2 a run whose every change is claimed undoes in full', () => {
  const { Runs } = runsApi();
  const site = runSite('claimed');
  const agent = path.join(site, 'src/pages/agent.astro');
  fs.writeFileSync(agent, '<h1>Original</h1>\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'edit agent.astro');
  fs.writeFileSync(agent, '<h1>Agent edit</h1>\n');
  runs.finish(site, run.id, { outside: [], claimed: [agent] });
  assert.deepEqual(runs.undo(site, run.id), { ok: true });
  assert.equal(fs.readFileSync(agent, 'utf8'), '<h1>Original</h1>\n');
});

test('2.2 an unreadable file makes undo refuse, not restore', () => {
  const { Runs } = runsApi();
  const site = runSite('unreadable');
  fs.writeFileSync(
    path.join(site, 'src/pages/agent.astro'),
    '<h1>Agent v1</h1>\n',
  );
  const locked = path.join(site, 'src/pages/locked.astro');
  fs.writeFileSync(locked, '<h1>Locked</h1>\n');
  fs.chmodSync(locked, 0o000);
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'edit');
  fs.writeFileSync(
    path.join(site, 'src/pages/agent.astro'),
    '<h1>Agent v2</h1>\n',
  );
  const finished = runs.finish(site, run.id);
  assert.ok(finished.problems.includes('src/pages/locked.astro'));
  const result = runs.undo(site, run.id);
  fs.chmodSync(locked, 0o644);
  assert.equal(result.ok, false);
  assert.ok(result.uncertain.includes('src/pages/locked.astro'));
  assert.match(result.problem, /locked\.astro/);
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/agent.astro'), 'utf8'),
    '<h1>Agent v2</h1>\n',
  );
});

test('2.2 a later edit refuses the whole undo and writes nothing', () => {
  const { Runs } = runsApi();
  const site = runSite('overlap');
  fs.writeFileSync(path.join(site, 'src/pages/a.astro'), 'a v1\n');
  fs.writeFileSync(path.join(site, 'src/pages/b.astro'), 'b v1\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'edit both');
  fs.writeFileSync(path.join(site, 'src/pages/a.astro'), 'a v2\n');
  fs.writeFileSync(path.join(site, 'src/pages/b.astro'), 'b v2\n');
  runs.finish(site, run.id);
  fs.writeFileSync(path.join(site, 'src/pages/a.astro'), 'a v3 (later)\n');
  const result = runs.undo(site, run.id);
  assert.equal(result.ok, false);
  assert.deepEqual(result.clashes, ['src/pages/a.astro']);
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/a.astro'), 'utf8'),
    'a v3 (later)\n',
  );
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/b.astro'), 'utf8'),
    'b v2\n',
  );
});

test('2.2 added and removed files are listed and undone', () => {
  const { Runs } = runsApi();
  const site = runSite('addremove');
  fs.writeFileSync(path.join(site, 'src/pages/old.astro'), 'old page\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'replace a page');
  fs.rmSync(path.join(site, 'src/pages/old.astro'));
  fs.writeFileSync(path.join(site, 'src/pages/new.astro'), 'new page\n');
  const finished = runs.finish(site, run.id);
  assert.deepEqual(
    finished.files.map((file) => [file.file, file.status]),
    [
      ['src/pages/new.astro', 'added'],
      ['src/pages/old.astro', 'removed'],
    ],
  );
  assert.deepEqual(runs.undo(site, run.id), { ok: true });
  assert.equal(fs.existsSync(path.join(site, 'src/pages/new.astro')), false);
  assert.equal(
    fs.readFileSync(path.join(site, 'src/pages/old.astro'), 'utf8'),
    'old page\n',
  );
});

// Ticket 29: a job that fails at the provider (signed out, cancelled) is diffed
// and saved as finished before the failure is known. The saved record must be
// corrected too, or the run history reports success for a job that did nothing.
test('2.2 a run that fails after its diff is saved as failed, not finished', () => {
  const { Runs } = runsApi();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-runs-home-'));
  globalThis.__cauldronUserData = home;
  const site = runSite('failed-persist');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'signed-out job');
  const finished = runs.finish(site, run.id);
  assert.equal(finished.status, 'finished');
  assert.equal(finished.note, 'No files changed.');
  runs.fail(run.id, 'Not logged in · Please run /login');
  assert.equal(runs.get(run.id).status, 'failed');
  const dir = path.join(
    home,
    'runs',
    crypto
      .createHash('sha256')
      .update(Buffer.from(site))
      .digest('hex')
      .slice(0, 12),
  );
  const saved = JSON.parse(
    fs.readFileSync(path.join(dir, `${run.id}.json`), 'utf8'),
  );
  assert.equal(saved.status, 'failed', `saved record says ${saved.status}`);
  assert.match(saved.note, /Not logged in/);
});

// Ticket 14: uncertainty is never reported as an empty or successful result.
test('14 unreadable or malformed drafts are reported, a missing file is not', () => {
  assert.ok(recovery, 'recovery module could not be imported');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-home-'));
  globalThis.__cauldronUserData = home;
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-safety-'));
  const missing = recovery.loadDrafts(site);
  assert.deepEqual(missing.drafts, []);
  assert.equal(missing.problem, null);
  recovery.saveDrafts(site, [
    {
      key: 'k',
      file: 'src/pages/index.astro',
      line: 1,
      column: 1,
      name: 'h1',
      field: 'text',
      value: 'x',
      savedAt: 1,
    },
  ]);
  const folder = path.join(home, 'recovery');
  const file = path.join(folder, fs.readdirSync(folder)[0]);
  fs.writeFileSync(file, '{ not json');
  const malformed = recovery.loadDrafts(site);
  assert.deepEqual(malformed.drafts, []);
  assert.match(malformed.problem ?? '', /could not be read/);
  fs.chmodSync(file, 0o000);
  const unreadable = recovery.loadDrafts(site);
  assert.deepEqual(unreadable.drafts, []);
  assert.match(unreadable.problem ?? '', /could not be read/);
  fs.chmodSync(file, 0o644);
});

test('14 a missing design setting is distinct from a damaged one', () => {
  assert.ok(directions, 'directions module could not be imported');
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-safety-'));
  assert.deepEqual(directions.readDirection(site), {
    direction: null,
    problem: null,
  });
  fs.mkdirSync(path.join(site, 'cauldron'), { recursive: true });
  const file = path.join(site, 'cauldron/design.json');
  fs.writeFileSync(file, '{ broken');
  const malformed = directions.readDirection(site);
  assert.equal(malformed.direction, null);
  assert.match(malformed.problem ?? '', /could not be read/);
  fs.chmodSync(file, 0o000);
  const unreadable = directions.readDirection(site);
  assert.equal(unreadable.direction, null);
  assert.match(unreadable.problem ?? '', /could not be read/);
  fs.chmodSync(file, 0o644);
});

test('14 a failed accessibility check is reported and logged, not discarded', () => {
  assert.ok(!axeOutcome.importError, String(axeOutcome.importError));
  assert.ok(
    axeOutcome.error,
    `runAxe returned ${JSON.stringify(axeOutcome.value)}`,
  );
  assert.match(axeOutcome.error.message, /could not run: page script failed/);
  assert.ok(
    axeOutcome.logged.some((line) => line.includes('page script failed')),
    'no console.error diagnostic',
  );
});

// 5.1 publishing through the site's own repository (ticket 16). Loaded late so
// an import fault is reported per test rather than aborting the whole run.
const publishLoad = await import('../src/main/publishing.ts').catch(
  (error) => ({
    error,
  }),
);
function publishApi() {
  if (publishLoad.error) throw publishLoad.error;
  return publishLoad;
}

function gitIn(cwd, args) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      HOME: cwd,
    },
  });
  return result;
}

/** A site repository plus an isolated bare remote, both under one temp dir. */
function publishFixture(label) {
  const base = fs.mkdtempSync(
    path.join(os.tmpdir(), `cauldron-publish-${label}-`),
  );
  const site = path.join(base, 'site');
  const remote = path.join(base, 'remote.git');
  const page = path.join(site, 'src/pages/index.astro');
  fs.mkdirSync(path.dirname(page), { recursive: true });
  fs.writeFileSync(page, '<h1>v1</h1>\n');
  assert.equal(gitIn(site, ['init', '-q']).status, 0);
  gitIn(site, ['checkout', '-q', '-b', 'main']);
  gitIn(site, ['config', 'user.name', 'Cauldron Test']);
  gitIn(site, ['config', 'user.email', 'test@example.invalid']);
  gitIn(site, ['config', 'commit.gpgsign', 'false']);
  assert.equal(gitIn(site, ['add', '-A']).status, 0);
  assert.equal(gitIn(site, ['commit', '-q', '-m', 'First']).status, 0);
  assert.equal(gitIn(base, ['init', '-q', '--bare', remote]).status, 0);
  assert.equal(gitIn(site, ['remote', 'add', 'origin', remote]).status, 0);
  assert.equal(gitIn(site, ['push', '-q', '-u', 'origin', 'main']).status, 0);
  return { base, site, remote, page };
}

const commitCount = (repo, ref = 'HEAD') => {
  const result = gitIn(repo, ['rev-list', '--count', ref]);
  assert.equal(result.status, 0, result.stderr);
  return Number.parseInt(result.stdout.trim(), 10);
};

test('5.1 a failed upload keeps the commit and a retry uploads it without a second commit', () => {
  const { publish, repoState } = publishApi();
  const { base, site, remote, page } = publishFixture('retry');
  fs.writeFileSync(page, '<h1>v2</h1>\n');

  // The remote is gone: the commit must still be made, and the upload reported
  // as its own, visible failure.
  gitIn(site, ['remote', 'set-url', 'origin', path.join(base, 'gone.git')]);
  const failed = publish(site, { message: 'Second', push: true });
  assert.equal(failed.ok, false);
  assert.equal(failed.committed, 1);
  assert.match(failed.problem, /upload|push/i);
  assert.equal(commitCount(site), 2);

  // The retry happens on a clean tree: the commit exists but was never uploaded.
  assert.equal(repoState(site).changes.length, 0);
  assert.equal(repoState(site).unpushed, 1);

  gitIn(site, ['remote', 'set-url', 'origin', remote]);
  const retried = publish(site, { message: 'Second', push: true });
  assert.equal(retried.ok, true, retried.problem);
  assert.equal(retried.committed, 0);
  assert.equal(retried.pushed, true);
  assert.equal(commitCount(site), 2);
  assert.equal(commitCount(remote, 'main'), 2);
  assert.equal(repoState(site).unpushed, 0);
});

test('5.1 a site with no changes and nothing to upload still refuses', () => {
  const { publish } = publishApi();
  const { site } = publishFixture('clean');
  const result = publish(site, { message: 'Nothing', push: true });
  assert.equal(result.ok, false);
  assert.match(result.problem, /Nothing has changed/);
  assert.equal(commitCount(site), 1);
});

test('5.1 a commit-only publish reports the commit and the missing upload apart', () => {
  const { publish } = publishApi();
  const { site, remote, page } = publishFixture('local');
  fs.writeFileSync(page, '<h1>v2</h1>\n');
  const result = publish(site, { message: 'Local only', push: false });
  assert.equal(result.ok, true, result.problem);
  assert.equal(result.committed, 1);
  assert.equal(result.pushed, false);
  assert.match(result.commit, /Committed/);
  assert.match(result.upload, /not uploaded|waiting/i);
  assert.equal(commitCount(site), 2);
  assert.equal(commitCount(remote, 'main'), 1);
});

test('5.1 publishing refuses while an edit has not reached recovery storage', () => {
  const { publish } = publishApi();
  const { site, remote, page } = publishFixture('unsaved');
  fs.writeFileSync(page, '<h1>typed but not saved</h1>\n');
  const result = publish(site, {
    message: 'Should not happen',
    push: true,
    unsavedBuffers: 2,
  });
  assert.equal(result.ok, false);
  assert.match(result.problem, /not saved|unsaved|still/i);
  assert.equal(commitCount(site), 1);
  assert.equal(commitCount(remote, 'main'), 1);
});

// 2.2 the comparison behind the Before/After toggle (ticket 21). Loaded late so
// an import fault is reported per test rather than aborting the whole run.
const compareLoad = await import('../src/main/compare.ts').catch((error) => ({
  error,
}));
function compareApi() {
  if (compareLoad.error) throw compareLoad.error;
  return compareLoad;
}
const pageEl = (overrides) => ({
  file: '/site/src/pages/index.astro',
  loc: '76:6',
  tag: 'h1',
  text: 'Heading',
  attributes: '',
  class: 'hero-title',
  style: '',
  ...overrides,
});
const ownedPage = ['src/pages/index.astro'];

test('2.2 a text change is part of the run comparison', () => {
  const { compareSnapshots, highlightsFor } = compareApi();
  const before = [pageEl({})];
  const after = [pageEl({ text: 'Heading, edited' })];
  const comparison = compareSnapshots(before, after, ownedPage);
  assert.deepEqual(
    comparison.changed.map((element) => element.loc),
    ['76:6'],
  );
  assert.equal(
    highlightsFor(comparison)[0].label,
    'Changed: h1 at src/pages/index.astro:76:6',
  );
});

test('2.2 an attribute-only change is part of the run comparison', () => {
  const { compareSnapshots } = compareApi();
  const comparison = compareSnapshots(
    [pageEl({})],
    [pageEl({ attributes: 'href=/work' })],
    ownedPage,
  );
  assert.equal(comparison.changed.length, 1);
  assert.deepEqual(comparison.removed, []);
});

test('2.2 a style-only change is part of the run comparison', () => {
  const { compareSnapshots } = compareApi();
  assert.equal(
    compareSnapshots([pageEl({})], [pageEl({ style: 'color: red' })], ownedPage)
      .changed.length,
    1,
    'an inline style change must be seen',
  );
  assert.equal(
    compareSnapshots([pageEl({})], [pageEl({ style: 'color: red' })], ownedPage)
      .changed[0].style,
    'color: red',
  );
});

test('2.2 a removed element is listed by name, since there is no node to outline', () => {
  const { compareSnapshots, highlightsFor } = compareApi();
  const comparison = compareSnapshots([pageEl({})], [], ownedPage);
  assert.deepEqual(comparison.changed, []);
  assert.equal(
    comparison.removed[0].label,
    'Removed: h1 at src/pages/index.astro:76:6',
  );
  const [part] = highlightsFor(comparison);
  assert.equal(part.removed, true);
  assert.match(part.label, /^Removed: h1 at src\/pages\/index\.astro:76:6$/);
});

test('2.2 a person’s edit in another file is not attributed to the run', () => {
  const { compareSnapshots } = compareApi();
  const comparison = compareSnapshots(
    [
      pageEl({}),
      pageEl({
        file: '/site/src/components/Header.astro',
        loc: '27:5',
        tag: 'a',
        text: 'Witch Daddy Labs',
      }),
    ],
    [
      pageEl({ text: 'Heading, edited' }),
      pageEl({
        file: '/site/src/components/Header.astro',
        loc: '27:5',
        tag: 'a',
        text: 'Witch Daddy Labs, by hand',
      }),
    ],
    ownedPage,
  );
  assert.deepEqual(
    comparison.changed.map((element) => element.file),
    ['/site/src/pages/index.astro'],
  );
  assert.equal(comparison.excluded, 1);
  assert.equal(compareSnapshots([], [], []).excluded, 0);
});

test('2.2 removing a line does not make the whole page look rewritten', () => {
  const { compareSnapshots } = compareApi();
  const before = [
    pageEl({ loc: '202:8', tag: 'h2', text: 'Kept close to home' }),
    pageEl({ loc: '203:9', tag: 'p', text: 'One' }),
    pageEl({ loc: '204:9', tag: 'p', text: 'Two' }),
  ];
  const after = [
    pageEl({ loc: '202:9', tag: 'p', text: 'One' }),
    pageEl({ loc: '203:9', tag: 'p', text: 'Two' }),
  ];
  const comparison = compareSnapshots(before, after, ownedPage);
  assert.deepEqual(comparison.changed, []);
  assert.deepEqual(
    comparison.removed.map((element) => element.label),
    ['Removed: h2 at src/pages/index.astro:202:8'],
  );
});

test('2.2 a removal beside a change keeps each on its own element', () => {
  const { compareSnapshots } = compareApi();
  const before = [
    pageEl({ loc: '75:7', tag: 'p', text: 'A tiny coven' }),
    pageEl({ loc: '76:7', tag: 'h1', text: 'Clinic apps' }),
  ];
  const after = [
    pageEl({ loc: '75:7', tag: 'h1', text: 'Clinic apps, edited' }),
  ];
  const comparison = compareSnapshots(before, after, ownedPage);
  assert.deepEqual(
    comparison.changed.map((element) => element.tag),
    ['h1'],
  );
  assert.deepEqual(
    comparison.removed.map((element) => element.tag),
    ['p'],
  );
});

test('4.4 text contrast uses the approved size and weight thresholds', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  assert.equal(contrast.textContrastRequired(17, 400), 4.5);
  assert.equal(contrast.textContrastRequired(24, 400), 3);
  assert.equal(contrast.textContrastRequired(20, 700), 3);
  assert.equal(contrast.textContrastRequired(18, 700), 4.5);
});

test('4.4 a pale focus ring fails instead of counting as visible', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const verdict = contrast.judgeFocus({
    where: 'button.go',
    outlineStyle: 'solid',
    outlineWidth: 2,
    outlineColor: 'rgb(244, 244, 244)',
    boxShadow: 'none',
    background: 'rgb(255, 255, 255)',
    parentBackground: 'rgb(248, 244, 233)',
    beforeBackground: 'rgb(255, 255, 255)',
  });
  assert.equal(verdict.state, 'low-contrast');
  assert.ok(verdict.ratio < 3, `ratio was ${verdict.ratio}`);
});

test('4.4 no focus indicator at all is still a failure', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const verdict = contrast.judgeFocus({
    where: 'a',
    outlineStyle: 'none',
    outlineWidth: 0,
    outlineColor: 'rgb(0, 0, 0)',
    boxShadow: 'none',
    background: 'rgba(0, 0, 0, 0)',
    parentBackground: 'rgb(255, 255, 255)',
    beforeBackground: 'rgba(0, 0, 0, 0)',
  });
  assert.equal(verdict.state, 'missing');
});

test('4.4 a strong focus ring passes the 3:1 threshold', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const verdict = contrast.judgeFocus({
    where: 'button',
    outlineStyle: 'solid',
    outlineWidth: 2,
    outlineColor: 'rgb(42, 23, 18)',
    boxShadow: 'none',
    background: 'rgb(248, 244, 233)',
    parentBackground: 'rgb(248, 244, 233)',
    beforeBackground: 'rgb(248, 244, 233)',
  });
  assert.equal(verdict.state, 'ok');
  assert.ok(verdict.ratio >= 3, `ratio was ${verdict.ratio}`);
});

test('4.4 a translucent text colour is measured over its background', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const ratio = contrast.contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff');
  assert.ok(ratio > 3.5 && ratio < 4.5, `ratio was ${ratio}`);
});

test('4.4 button text is held to 4.5:1 even when it looks like large text', () => {
  assert.ok(qualityRules, 'the quality report module is missing');
  const text = qualityRules.summariseTextContrast([
    {
      where: 'p.headline',
      color: '#7a7a7a',
      background: '#ffffff',
      fontSize: 20,
      fontWeight: 700,
    },
  ]);
  const buttons = qualityRules.summariseButtonContrast([
    {
      where: 'button.go',
      name: 'Go',
      color: '#7a7a7a',
      background: '#ffffff',
    },
  ]);
  assert.equal(text.failures.length, 0, 'large bold text should allow 3:1');
  assert.equal(
    buttons.failures.length,
    1,
    'button text must still reach 4.5:1',
  );
  assert.ok(buttons.failures[0].ratio > 3 && buttons.failures[0].ratio < 4.5);
});

test('4.4 every text node is judged, including short labels past the first sixty', () => {
  assert.ok(qualityRules, 'the quality report module is missing');
  const nodes = Array.from({ length: 80 }, (_, index) => ({
    where: `p.text-${index}`,
    color: '#2a1712',
    background: '#f8f4e9',
    fontSize: 17,
    fontWeight: 400,
  }));
  nodes[70] = {
    ...nodes[70],
    where: 'button.go',
    color: '#999999',
    background: '#ffffff',
  };
  const summary = qualityRules.summariseTextContrast(nodes);
  assert.equal(summary.checked, 80);
  assert.deepEqual(
    summary.failures.map((failure) => failure.where),
    ['button.go'],
  );
});

test('4.4 an offset focus ring is judged against the page behind it', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const verdict = contrast.judgeFocus({
    where: 'a.btn-primary',
    outlineStyle: 'solid',
    outlineWidth: 2,
    outlineColor: 'rgb(200, 255, 0)',
    outlineOffset: 3,
    boxShadow: 'none',
    background: 'rgb(200, 255, 0)',
    parentBackground: 'rgb(13, 13, 13)',
    beforeBackground: 'rgb(200, 255, 0)',
  });
  assert.equal(verdict.state, 'ok');
});

test('24 changed output: only the class and id names a run added are judged', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const changed = [
    {
      file: 'src/components/Booking.astro',
      before: '<section class="card"><h2>Old</h2></section>',
      after:
        '<section class="card booking-callout" id="booking"><h2>New</h2><a class="booking-link" href="#">Book</a></section>',
    },
  ];
  const selectors = tasteChange.changedSelectors(changed);
  assert.ok(selectors.includes('.booking-callout'), selectors.join(', '));
  assert.ok(selectors.includes('.booking-link'), selectors.join(', '));
  assert.ok(selectors.includes('#booking'), selectors.join(', '));
  assert.ok(
    !selectors.includes('.card'),
    'an existing class was treated as the run’s own',
  );
});

test('24 changed output: the CSS judged is the CSS the run wrote', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const css = tasteChange.changedStyleText([
    {
      file: 'src/components/Booking.astro',
      before: null,
      after: '<style>.booking{color:#2563eb}</style><p>hi</p>',
    },
    {
      file: 'src/styles/extra.css',
      before: 'a{color:red}',
      after: '.more{padding:13px}',
    },
    { file: 'public/photo.png', before: null, after: 'not really a png' },
    { file: 'README.md', before: null, after: '# notes only' },
  ]);
  assert.deepEqual(
    css.map((item) => item.file),
    ['src/components/Booking.astro', 'src/styles/extra.css'],
  );
  assert.match(css[0].css, /\.booking\{color:#2563eb\}/);
  assert.match(css[1].css, /padding:13px/);
});

test('24 changed output: off-brand declarations in the agent’s CSS fail', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const direction = directions.findDirection('long-lunch');
  const findings = tasteChange.checkTasteOfCss(
    `.booking { color: #2563eb; background: #ffffff; padding: 13px; border-radius: 7px; font-size: 19px; }
     .booking-hero { background: linear-gradient(90deg, #2563eb, #7c3aed); }`,
    direction,
    '/booking',
  );
  const failed = findings
    .filter((finding) => finding.status === 'fail')
    .map((finding) => finding.label);
  for (const expected of [
    'No unchosen generic SaaS accents',
    'No tired blue-purple gradients',
    'Spacing follows the direction',
    'Type sizes use the direction',
    'Radii follow the direction',
    'Colours follow the direction',
    'Tokens rather than hard-coded values',
  ])
    assert.ok(
      failed.some((label) => label.includes(expected)),
      `${expected} did not fail: ${failed.join(', ')}`,
    );
  assert.ok(
    findings.every(
      (finding) =>
        finding.scope === 'change' &&
        finding.label.startsWith('Agent changes: '),
    ),
    'a changed-output finding was not labelled as the agent’s',
  );
});

test('24 changed output: an on-brand change using the direction’s tokens passes', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const direction = directions.findDirection('long-lunch');
  const findings = tasteChange.checkTasteOfCss(
    `.booking { background: var(--cauldron-c-surface); color: var(--cauldron-c-ink); padding: var(--cauldron-space-4); border-radius: var(--cauldron-radius-2); font-size: var(--cauldron-size-3); }`,
    direction,
    '/booking',
  );
  assert.deepEqual(
    findings
      .filter((finding) => finding.status === 'fail')
      .map((finding) => `${finding.label}: ${finding.detail}`),
    [],
  );
});

// A direction shaped like the one a reference URL produces: measured colours and
// scales, fonts that were named but not licensed or downloaded.
const measuredDirection = {
  id: 'reference-abc123',
  name: 'Measured reference',
  forWhom: 'This site',
  learnedFrom: 'http://127.0.0.1/',
  colours: {
    bg: '#fbf7f2',
    ink: '#333333',
    primary: '#0f5132',
    'reference-1': '#fbf7f2',
  },
  fonts: {
    display: {
      family: 'Georgia',
      package: 'Reference font — supply your own licensed font files',
      weights: [400, 700],
    },
    body: {
      family: 'Verdana',
      package: 'Reference font — supply your own licensed font files',
      weights: [400, 700],
    },
  },
  typeScale: [16, 48],
  spacing: [0, 24],
  radii: [0, 8],
  motion: { quick: '0ms', settle: '0ms', easing: 'linear' },
  character: 'Measured.',
  watch: 'Supply the font files.',
};

test('24 reference URL: the measured direction becomes usable site tokens', () => {
  const tokens = directions.tokensCss(measuredDirection);
  assert.match(tokens, /--cauldron-c-ink: #333333/);
  assert.match(tokens, /--cauldron-c-reference-1: #fbf7f2/);
  assert.match(tokens, /--cauldron-size-2: 3rem/);
  assert.ok(
    !/fonts\.googleapis/.test(tokens),
    'a font that was measured, not licensed, must not be fetched from Google',
  );
});

test('24 reference URL: the checks use the measured direction’s tokens', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const accepted = tasteChange.checkTasteOfCss(
    `.callout { background: var(--cauldron-c-bg); color: var(--cauldron-c-ink); padding: var(--cauldron-space-1); border-radius: var(--cauldron-radius-1); font-size: var(--cauldron-size-1); }`,
    measuredDirection,
    '/',
  );
  assert.deepEqual(
    accepted
      .filter((finding) => finding.status === 'fail')
      .map((finding) => finding.label),
    [],
  );
  const stray = tasteChange.checkTasteOfCss(
    `.callout { color: #b84b30 }`,
    measuredDirection,
    '/',
  );
  assert.equal(
    stray.find((finding) => finding.label.includes('Colours follow'))?.status,
    'fail',
    'a colour outside the measured palette was accepted',
  );
});

test('24 changed output: a run’s page is found even when it also changed a component', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const result = tasteChange.changedPages([
    { file: 'src/components/Booking.astro', before: null, after: '' },
    { file: 'src/pages/booking.astro', before: null, after: '' },
  ]);
  assert.deepEqual(result.pages, ['/booking']);
  assert.equal(result.shared, true);
  const home = tasteChange.changedPages([
    { file: 'src/pages/index.astro', before: null, after: '' },
  ]);
  assert.deepEqual(home.pages, ['/']);
  assert.equal(home.shared, false);
});

test('24 the focus check’s contrast maths uses the approved 3:1 bar', () => {
  assert.ok(tasteChange, 'taste-change could not be imported');
  const near = tasteChange.contrastRatio([254, 254, 253], [255, 255, 255]);
  assert.ok(near < 1.1, `a near-white ring measured ${near}:1`);
  const visible = tasteChange.contrastRatio([42, 23, 18], [255, 253, 247]);
  assert.ok(visible >= 3, `the direction’s ink measured ${visible}:1`);
  assert.ok(tasteChange.contrastRatio([0, 0, 0], [255, 255, 255]) > 20);
  assert.deepEqual(tasteChange.parseColour('rgb(51, 51, 51)'), [51, 51, 51, 1]);
  assert.deepEqual(tasteChange.parseColour('#333'), [51, 51, 51, 1]);
});

// Ticket 29: the real-brief reports showed directions used as small-text
// colours at 3.1–4.1:1, and one site multiplied every rem token by setting
// html font-size to a size token. The guidance must state the measured limits.
test('29 every direction document states measured text pairs and the rem root rule', async () => {
  assert.ok(directions && contrast, 'directions/contrast module missing');
  for (const direction of directions.DIRECTIONS) {
    const doc = directions.designDocument(direction);
    assert.match(doc, /16px root/, `${direction.id}: no rem root rule`);
    assert.match(
      doc,
      /Never set `html \{ font-size/,
      `${direction.id}: no html font-size warning`,
    );
    for (const foreground of ['ink', 'muted', 'primary']) {
      for (const background of ['bg', 'surface']) {
        if (!direction.colours[foreground] || !direction.colours[background])
          continue;
        const raw = contrast.contrastRatio(
          direction.colours[foreground],
          direction.colours[background],
        );
        const ratio = contrast.round1(raw);
        const line = new RegExp(
          `\\| ${foreground} on ${background} \\| ${ratio}:1 \\| (small text and above|large text \\(24px\\+, or 18\\.66px\\+ bold\\) only|decorative fills only, no text) \\|`,
        ).exec(doc);
        assert.ok(
          line,
          `${direction.id}: no measured row for ${foreground} on ${background}`,
        );
        const expected =
          raw >= contrast.TEXT_CONTRAST
            ? 'small text and above'
            : raw >= contrast.LARGE_TEXT_CONTRAST
              ? 'large text (24px+, or 18.66px+ bold) only'
              : 'decorative fills only, no text';
        assert.equal(
          line[1],
          expected,
          `${direction.id}: ${foreground} on ${background} is ${raw}:1 but its use is wrong`,
        );
      }
    }
    for (const on of ['surface', 'bg']) {
      if (!direction.colours[on] || !direction.colours.primary) continue;
      const raw = contrast.contrastRatio(
        direction.colours[on],
        direction.colours.primary,
      );
      const ratio = contrast.round1(raw);
      const line = new RegExp(
        `\\| ${on} on primary fill \\| ${ratio}:1 \\| (button labels allowed|not for button labels) \\|`,
      ).exec(doc);
      assert.ok(line, `${direction.id}: no measured button fill pair`);
      assert.equal(
        line[1] === 'button labels allowed',
        raw >= contrast.BUTTON_CONTRAST,
        `${direction.id}: ${on} on primary is ${raw}:1 but its use is wrong`,
      );
    }
  }
  const openHouse = directions.designDocument(
    directions.findDirection('open-house'),
  );
  assert.match(
    openHouse,
    /\| primary on bg \| 3\.8:1 \| large text/,
    'the Moretti direction’s failing primary-on-bg pair is not marked',
  );
  assert.match(
    openHouse,
    /\| surface on primary fill \| 4\.1:1 \| not for button labels \|/,
    'the Moretti direction’s failing button pair is not marked',
  );
});

// Ticket 29 follow-up: a direction's structure prose must only name tokens it
// actually ships, or the site is told to use a colour/scale step it lacks.
test('29 direction structure prose names only shipped tokens', () => {
  assert.ok(directions, 'directions module missing');
  for (const direction of directions.DIRECTIONS) {
    const prose = Object.values(direction.structure).join('\n');
    for (const colour of prose.match(/\bprimary-(?:deep|soft)\b/g) ?? []) {
      assert.ok(
        direction.colours[colour],
        `${direction.id}: structure names ${colour}, which is not shipped`,
      );
    }
    for (const [, index] of prose.matchAll(/\bsize-(\d+)\b/g)) {
      assert.ok(
        Number(index) >= 1 && Number(index) <= direction.typeScale.length,
        `${direction.id}: size-${index} is outside ${direction.typeScale.length} sizes`,
      );
    }
    for (const [, index] of prose.matchAll(/\bspace-(\d+)\b/g)) {
      assert.ok(
        Number(index) < direction.spacing.length,
        `${direction.id}: space-${index} is outside ${direction.spacing.length} steps`,
      );
    }
    for (const [, index] of prose.matchAll(/\bradius-(\d+)\b/g)) {
      assert.ok(
        Number(index) < direction.radii.length,
        `${direction.id}: radius-${index} is outside ${direction.radii.length} radii`,
      );
    }
    if (/\bdetail\b/i.test(prose)) {
      assert.ok(
        direction.fonts.detail,
        `${direction.id}: structure names a detail face it does not ship`,
      );
    }
  }
});

test('29 contrast use is classified on the raw ratio, not the rounded display', async () => {
  assert.ok(directions && contrast, 'directions/contrast module missing');
  // #777 on white is 4.4781:1 and prints as 4.5:1. #959595 is 2.9953:1 and
  // prints as 3.0:1. Both must stay on the failing side of their threshold.
  const direction = {
    ...directions.findDirection('open-house'),
    colours: {
      ...directions.findDirection('open-house').colours,
      bg: '#ffffff',
      surface: '#ffffff',
      ink: '#777777',
      muted: '#959595',
      primary: '#777777',
      'primary-text': '#777777',
    },
  };
  const doc = directions.designDocument(direction);
  assert.match(
    doc,
    /\| ink on bg \| 4\.5:1 \| large text \(24px\+, or 18\.66px\+ bold\) only \|/,
    '4.478:1 printed as 4.5 is wrongly allowed for small text',
  );
  assert.match(
    doc,
    /\| muted on bg \| 3:1 \| decorative fills only, no text \|/,
    '2.995:1 printed as 3 is wrongly allowed for large text',
  );
  assert.match(
    doc,
    /\| surface on primary fill \| 4\.5:1 \| not for button labels \|/,
    '4.478:1 printed as 4.5 is wrongly allowed for button labels',
  );
  assert.doesNotMatch(doc, /small text and above \|/);
});

test('WDL-263 every direction keeps its text colours readable on its own backgrounds', () => {
  assert.ok(directions, 'directions module missing');
  assert.ok(contrast, 'the contrast measurement module is missing');
  // ink, muted and the primary text colour set small text (captions, links,
  // eyebrows) in every piece, so each must clear WCAG AA (4.5:1) on both the
  // page and the card surface. A direction whose vivid primary fill is too
  // light for small text supplies a darker primary-text and keeps the fill.
  for (const direction of directions.DIRECTIONS) {
    const c = direction.colours;
    const primaryText = c['primary-text'] ?? c.primary;
    for (const [token, value] of [
      ['ink', c.ink],
      ['muted', c.muted],
      ['primary text', primaryText],
    ]) {
      for (const field of ['bg', 'surface']) {
        const ratio = contrast.contrastRatio(value, c[field]);
        assert.ok(
          ratio >= contrast.TEXT_CONTRAST,
          `${direction.id}: ${token} ${value} on ${field} ${c[field]} is ${ratio.toFixed(2)}:1, needs ${contrast.TEXT_CONTRAST}`,
        );
      }
    }
    if (c['primary-text']) {
      assert.ok(
        directions.tokensCss(direction).includes('--cauldron-c-primary-text:'),
        `${direction.id}: primary-text reaches tokens.css`,
      );
      assert.match(
        directions.designDocument(direction),
        /use `primary-text` and keep `primary` for fills/,
        `${direction.id}: DESIGN.md tells the agent when to use primary-text`,
      );
    }
  }
});

const repoRoot = path.resolve(new URL('..', import.meta.url).pathname);

test('WDL-265 every direction’s fonts are requested by the card stylesheet', async () => {
  const fonts = await import('../src/main/fonts.ts');
  const panel = fs.readFileSync(
    path.join(repoRoot, 'src/components/DesignPanel.tsx'),
    'utf8',
  );
  // The cards render real type in each direction's own faces, so a family the
  // catalogue names but the page never loads is a card that lies. Two
  // hand-written font lists drifted from the catalogue and dropped DM Sans,
  // Hanken Grotesk, Instrument Sans and IBM Plex Mono.
  assert.ok(fonts.directionFontUses().length > 0, 'no direction fonts found');
  const shorthand = fonts.directionFontsHref(
    'https://x/css2?family=Archivo&display=swap',
  );
  assert.deepEqual(
    fonts.missingDirectionFamilies(shorthand),
    [],
    'the shared stylesheet helper drops catalogue families',
  );
  // The app's own stylesheet string must be built through that helper, not by
  // hand: assert DesignPanel no longer inlines a literal font URL.
  assert.match(
    panel,
    /SPECIMEN_GOOGLE_FONTS_URL = directionFontsHref\(/,
    'DesignPanel must build its font stylesheet from the catalogue',
  );
  assert.doesNotMatch(
    panel,
    /export const SPECIMEN_GOOGLE_FONTS_URL =\s*'https:/,
    'DesignPanel still inlines a hand-written font list',
  );
  const app = fonts.directionFontsHref(
    'https://fonts.googleapis.com/css2?family=Archivo&display=swap',
  );
  // Every family the catalogue names in any role, including the optional
  // `detail` face, has to be on the page.
  const named = new Set();
  for (const direction of directions.DIRECTIONS) {
    for (const role of [
      direction.fonts.display,
      direction.fonts.body,
      direction.fonts.detail,
    ])
      if (role) named.add(role.family);
  }
  for (const family of fonts.directionFontUses()) {
    assert.ok(
      named.has(family.family),
      `${family.family} is not a catalogue role`,
    );
    assert.ok(
      app.includes(family.family.replace(/ /g, '+')),
      `${family.family} is missing from the card stylesheet`,
    );
  }
  assert.equal(
    named.size,
    fonts.directionFontUses().length,
    'a catalogue font role is missing from the stylesheet helper',
  );
});

test('WDL-265 a card button label is always readable on its fill', async () => {
  const { onPrimary } = await import('../src/main/directions.ts');
  // Codex found this on Niki Studio: a white primary with the fallback white
  // label. The preview uses the same foreground the app writes into a site's
  // tokens, so the card and the generated site cannot disagree.
  for (const direction of directions.DIRECTIONS) {
    const fill = direction.colours.primary;
    const label = direction.colours['on-primary'] ?? onPrimary(fill);
    const ratio = contrast.contrastRatio(label, fill);
    assert.ok(
      ratio >= contrast.BUTTON_CONTRAST,
      `${direction.id}: label ${label} on ${fill} is ${ratio.toFixed(2)}:1, needs ${contrast.BUTTON_CONTRAST}`,
    );
  }
});

test('WDL-265 the card’s font caption meets text contrast in both themes', () => {
  assert.ok(contrast, 'the contrast measurement module is missing');
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const rule = css.match(
    /\.direction-token-strip-fonts\s*\{[^}]*color:\s*var\((--[\w-]+)\)/,
  );
  assert.ok(rule, 'the caption rule lost its colour token');
  const token = rule[1];
  const value = (theme) => {
    const block = css.match(
      new RegExp(`${theme}[^{]*\\{[^}]*${token}:\\s*(#[0-9a-fA-F]{6})`, 's'),
    );
    return block?.[1];
  };
  const light = value(':root');
  const dark =
    value('@media \\(prefers-color-scheme: dark\\)') ??
    value('prefers-color-scheme: dark');
  assert.ok(light, `no light value for ${token}`);
  assert.ok(dark, `no dark value for ${token}`);
  // The card surface sits on the page background in both themes; 11px metadata
  // is body text, so it is held to 4.5:1, not the 3:1 large-text allowance.
  for (const [name, ink, surface] of [
    ['light', light, '#ffffff'],
    ['dark', dark, '#0f1011'],
  ]) {
    const ratio = contrast.contrastRatio(ink, surface);
    assert.ok(
      ratio >= contrast.TEXT_CONTRAST,
      `${name} theme caption ${ink} on ${surface} is ${ratio.toFixed(2)}:1, needs ${contrast.TEXT_CONTRAST}`,
    );
  }
});

// Ticket 29 enrichment: every direction is a system, not just a palette, and
// the three approved artist/designer sources are selectable beside the seven.
test('29 all ten directions carry source-led structure and render it', async () => {
  assert.ok(directions, 'directions module missing');
  const { buildPrompt } = await import('../src/main/agent.ts');
  assert.equal(directions.DIRECTIONS.length, 10, 'the catalogue is not ten');
  for (const id of ['componine', 'niki-studio', 'henry-from-online']) {
    assert.ok(directions.findDirection(id), `${id} is not in the catalogue`);
  }
  for (const direction of directions.DIRECTIONS) {
    for (const field of [
      'density',
      'displayType',
      'surfaces',
      'states',
      'mobile',
    ]) {
      assert.ok(
        typeof direction.structure[field] === 'string' &&
          direction.structure[field].length > 40,
        `${direction.id}: structure.${field} is empty or too short`,
      );
    }
    const doc = directions.designDocument(direction);
    assert.match(
      doc,
      /## Layout and structure/,
      `${direction.id}: DESIGN.md has no structure section`,
    );
    assert.ok(
      doc.includes(direction.structure.density),
      `${direction.id}: density missing from DESIGN.md`,
    );
    assert.ok(
      doc.includes(direction.structure.mobile),
      `${direction.id}: mobile guidance missing from DESIGN.md`,
    );
    const prompt = buildPrompt({
      request: 'build the site',
      siteName: 'fixture',
      direction,
      selection: null,
      catalogue: [],
    });
    for (const field of [
      'density',
      'displayType',
      'surfaces',
      'states',
      'mobile',
    ]) {
      assert.ok(
        prompt.includes(direction.structure[field]),
        `${direction.id}: buildPrompt drops structure.${field}`,
      );
    }
  }
  // Ten palettes on one skeleton was the original defect. Guidance must be
  // genuinely per-direction, not the same boilerplate under ten names.
  assert.equal(
    new Set(directions.DIRECTIONS.map((entry) => entry.structure.density)).size,
    10,
    'directions share the same density guidance',
  );
  assert.equal(
    new Set(directions.DIRECTIONS.map((entry) => entry.structure.states)).size,
    10,
    'directions share the same state guidance',
  );
});

test('29 approved artist directions use free faces and true source credit', () => {
  assert.ok(directions, 'directions module missing');
  const paid = [
    'Memoir',
    'Monument Extended',
    'Louize',
    'Neue Montreal',
    'Apercu',
    'Riposte',
    'DenimWeb',
    'Söhne',
  ];
  for (const id of ['componine', 'niki-studio', 'henry-from-online']) {
    const direction = directions.findDirection(id);
    assert.match(direction.learnedFrom, /https?:\/\//, `${id}: no source link`);
    for (const font of [direction.fonts.display, direction.fonts.body]) {
      assert.ok(
        !paid.some((name) => font.family.includes(name)),
        `${id}: ships a paid source face (${font.family})`,
      );
    }
  }
  const longLunch = directions.findDirection('long-lunch');
  assert.equal(longLunch.fonts.detail.family, 'IBM Plex Mono');
  assert.doesNotMatch(
    directions.designDocument(longLunch),
    /Apercu Mono/,
    'the paid source face leaked into DESIGN.md',
  );
});

test('29 structure and detail survive save, reload and old saves', () => {
  assert.ok(directions, 'directions module missing');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-enrich-'));
  const niki = directions.findDirection('niki-studio');
  assert.ok(directions.writeDirection(root, niki).ok);
  const reloaded = directions.readDirection(root).direction;
  assert.deepEqual(reloaded.structure, niki.structure);
  assert.deepEqual(reloaded.typeScale, niki.typeScale);
  const design = fs.readFileSync(path.join(root, 'cauldron/DESIGN.md'), 'utf8');
  assert.match(design, /92px|5\.75rem/, 'the display step is not documented');
  assert.match(
    design,
    /Archivo Black/,
    'the chosen free display face is absent',
  );
  const tokens = fs.readFileSync(
    path.join(root, 'cauldron/tokens.css'),
    'utf8',
  );
  assert.match(
    tokens,
    /--cauldron-font-display: 'Archivo Black', ui-sans-serif/,
  );
  const solidTokens = directions.tokensCss(
    directions.findDirection('solid-ground'),
  );
  assert.match(
    solidTokens,
    /--cauldron-font-display: 'Archivo', ui-sans-serif/,
    'a sans display still falls back to a serif',
  );

  // A site saved before ticket 29 has no structure or detail font. It must
  // still load, keep its saved colours, and gain the known preset guidance.
  const oldRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-old-'));
  const preset = directions.findDirection('long-lunch');
  const legacy = {
    id: 'long-lunch',
    name: 'Long Lunch',
    forWhom: preset.forWhom,
    learnedFrom: preset.learnedFrom,
    colours: { ...preset.colours, ink: '#123456' },
    fonts: {
      display: preset.fonts.display,
      body: preset.fonts.body,
    },
    typeScale: preset.typeScale,
    spacing: preset.spacing,
    radii: preset.radii,
    motion: preset.motion,
    character: preset.character,
    watch: preset.watch,
  };
  fs.mkdirSync(path.join(oldRoot, 'cauldron'), { recursive: true });
  fs.writeFileSync(
    path.join(oldRoot, 'cauldron/design.json'),
    JSON.stringify({ id: legacy.id, name: legacy.name, tokens: legacy }),
  );
  const old = directions.readDirection(oldRoot);
  assert.equal(old.problem, null);
  assert.equal(old.direction.colours.ink, '#123456', 'saved colour was lost');
  assert.deepEqual(
    old.direction.structure,
    preset.structure,
    'an old preset save did not gain its structure guidance',
  );
  assert.equal(
    old.direction.fonts.detail.family,
    'IBM Plex Mono',
    'an old Long Lunch save did not gain its detail face',
  );

  // A measured reference has no preset to fall back to.
  const referenceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-ref-'));
  fs.mkdirSync(path.join(referenceRoot, 'cauldron'), { recursive: true });
  fs.writeFileSync(
    path.join(referenceRoot, 'cauldron/design.json'),
    JSON.stringify({
      id: 'reference-old',
      tokens: { ...legacy, id: 'reference-old', name: 'Old reference' },
    }),
  );
  const reference = directions.readDirection(referenceRoot);
  assert.equal(reference.problem, null);
  assert.deepEqual(
    reference.direction.structure,
    directions.REFERENCE_STRUCTURE,
  );
});

test('29 the agent brief carries the contrast and rem root rules', async () => {
  assert.ok(directions, 'directions module missing');
  const { buildPrompt } = await import('../src/main/agent.ts');
  const prompt = buildPrompt({
    request: 'build the site',
    siteName: 'fixture',
    direction: directions.findDirection('open-house'),
    selection: null,
    catalogue: [],
  });
  assert.match(prompt, /rem against a 16px root/);
  assert.match(prompt, /small text needs 4\.5:1/i);
  assert.match(
    prompt,
    /Text and buttons meet 4\.5:1/,
    'the approved contrast rule is missing from the taste rules',
  );
});

// Ticket 29: focus and keyboard failed the same controls, and a run’s own
// findings reused the whole-site ids. Both were report defects, not design.
test('29 unreachable controls are keyboard failures, not focus failures', async () => {
  const tasteCheck = await import('../src/main/taste-check.ts');
  const clean = tasteCheck.focusOutcome({
    invisible: 0,
    lowContrast: 0,
    unreached: 2,
    weakest: 99,
    problems: [],
  });
  assert.equal(
    clean.failed,
    false,
    'a focus failure was reported with no indicator fault',
  );
  assert.match(clean.focusDetail, /keyboard/);
  const weak = tasteCheck.focusOutcome({
    invisible: 1,
    lowContrast: 0,
    unreached: 2,
    weakest: 1.09,
    problems: ['button.btn 1.09:1'],
  });
  assert.equal(weak.failed, true);
  assert.match(weak.thresholdDetail, /1\.09:1/);
  const lowContrastOnly = tasteCheck.focusOutcome({
    invisible: 0,
    lowContrast: 2,
    unreached: 0,
    weakest: 1.8,
    problems: ['a.nav 1.8:1'],
  });
  assert.equal(lowContrastOnly.failed, true);
  assert.match(
    lowContrastOnly.thresholdDetail,
    /^2 reached control\(s\) had no indicator or one under 3:1/,
  );
});

test('29 a run’s own taste findings do not reuse the whole-site ids', async () => {
  const tasteCheck = await import('../src/main/taste-check.ts');
  assert.equal(
    tasteCheck.tasteFindingId('hover', '/gallery', 1280, 'site'),
    'taste-hover-/gallery-1280',
  );
  assert.equal(
    tasteCheck.tasteFindingId('hover', '/gallery', 1280, 'change'),
    'taste-change-hover-/gallery-1280',
  );
});

test('29 typographic arrows are punctuation, not emoji icons', () => {
  assert.ok(tasteCheck, 'taste-check module missing');
  assert.equal(
    tasteCheck.usesEmojiAsIcon('Open in mail app ↗'),
    false,
    'an arrow glyph in a label was counted as an emoji icon',
  );
  assert.equal(tasteCheck.usesEmojiAsIcon('Gallery →'), false);
  assert.equal(tasteCheck.usesEmojiAsIcon('Image → Python'), false);
  assert.equal(tasteCheck.usesEmojiAsIcon('🚀 Launch'), true);
  assert.equal(tasteCheck.usesEmojiAsIcon('Save 👍'), true);
  assert.equal(tasteCheck.usesEmojiAsIcon('→'), false);
});

test('WDL-271 one-sided accent stripes are caught; even borders and dividers are not', () => {
  assert.ok(tasteCheck, 'taste-check module missing');
  const box = { width: 320, height: 120 };
  const edges = (left, right = '0px', top = '0px', bottom = '0px') => ({
    borderLeftWidth: left,
    borderRightWidth: right,
    borderTopWidth: top,
    borderBottomWidth: bottom,
    borderLeftStyle: 'solid',
    borderRightStyle: 'solid',
    borderLeftColor: 'rgb(200, 75, 49)',
    borderRightColor: 'rgb(200, 75, 49)',
    boxShadow: 'none',
  });
  const stripe = tasteCheck.hasSideStripe;
  // Striped callout, card and right-hand bar.
  assert.equal(stripe(edges('4px'), box), true);
  assert.equal(stripe(edges('3px', '1px', '1px', '1px'), box), true);
  assert.equal(stripe(edges('0px', '4px'), box), true);
  // An inset shadow bar, either side.
  assert.equal(
    stripe(
      { ...edges('0px'), boxShadow: 'rgb(200, 75, 49) 4px 0px 0px 0px inset' },
      box,
    ),
    true,
  );
  assert.equal(
    stripe(
      { ...edges('0px'), boxShadow: 'rgb(200, 75, 49) -3px 0px 0px 0px inset' },
      box,
    ),
    true,
  );
  // Even borders, hairline dividers and tear lines are fine.
  assert.equal(stripe(edges('2px', '2px', '2px', '2px'), box), false);
  assert.equal(stripe(edges('1px'), box), false);
  assert.equal(
    stripe({ ...edges('2px'), borderLeftStyle: 'dashed' }, box),
    false,
  );
  // A transparent border is not a visible bar.
  assert.equal(
    stripe({ ...edges('4px'), borderLeftColor: 'rgba(0, 0, 0, 0)' }, box),
    false,
  );
  // Transparent in modern colour syntax is not a bar either; opaque still is.
  for (const clear of [
    'oklch(0.6 0.2 30 / 0)',
    'color(srgb 1 0 0 / 0)',
    'hsla(0, 0%, 0%, 0)',
    'oklab(0.5 0.1 0.1 / 0%)',
  ]) {
    assert.equal(
      stripe({ ...edges('4px'), borderLeftColor: clear }, box),
      false,
      clear,
    );
    assert.equal(
      stripe(
        { ...edges('0px'), boxShadow: `${clear} 4px 0px 0px 0px inset` },
        box,
      ),
      false,
      clear,
    );
  }
  assert.equal(
    stripe({ ...edges('4px'), borderLeftColor: 'oklch(0.6 0.2 30)' }, box),
    true,
  );
  assert.equal(
    stripe(
      { ...edges('4px'), borderLeftColor: 'oklch(0.6 0.2 30 / 0.8)' },
      box,
    ),
    true,
  );
  assert.equal(
    stripe(
      { ...edges('0px'), boxShadow: 'lab(50 40 30) 4px 0px 0px 0px inset' },
      box,
    ),
    true,
  );
  // An even inset outline and a focus-style underline are not side bars.
  assert.equal(
    stripe(
      { ...edges('0px'), boxShadow: 'rgb(0, 0, 0) 0px 0px 0px 1px inset' },
      box,
    ),
    false,
  );
  assert.equal(
    stripe(
      { ...edges('0px'), boxShadow: 'rgb(200, 75, 49) 0px -2px 0px 0px inset' },
      box,
    ),
    false,
  );
  // An element that is itself only a thin vertical rule is a divider.
  assert.equal(stripe(edges('2px'), { width: 2, height: 80 }), false);
});

test('29 screen-reader-only helpers are recognised and skipped', () => {
  assert.ok(tasteCheck, 'taste-check module missing');
  // The .visually-hidden pattern: absolute, 1px, clipped.
  assert.equal(
    tasteCheck.isVisuallyHidden(
      { position: 'absolute', clip: 'rect(0 0 0 0)' },
      { width: 1, height: 1 },
    ),
    true,
  );
  // A skip-link is absolute but full-sized and unclipped: still measured.
  assert.equal(
    tasteCheck.isVisuallyHidden(
      { position: 'absolute', clip: 'auto' },
      { width: 140, height: 44 },
    ),
    false,
  );
  // Static in-flow content is never visually hidden.
  assert.equal(
    tasteCheck.isVisuallyHidden(
      { position: 'static', clip: 'auto' },
      { width: 300, height: 40 },
    ),
    false,
  );
});

test('29 an SVG wordmark’s font-size is a drawing size, not off-scale type', () => {
  assert.ok(tasteChange && directions, 'taste-change/directions missing');
  const checkTasteOfCss = tasteChange.checkTasteOfCss;
  const direction = directions.findDirection('long-lunch');
  const css = [
    '.hero__wordmark text { font-size: 440px; letter-spacing: -0.04em; }',
    '.hero__wordmark { width: 100%; }',
  ].join('\n');
  const findings = checkTasteOfCss(css, direction, '/ (src/pages/index.astro)');
  const type = findings.find((finding) =>
    finding.label.endsWith('Type sizes use the direction'),
  );
  const tokens = findings.find((finding) =>
    finding.label.endsWith('Tokens rather than hard-coded values'),
  );
  assert.equal(type?.status, 'pass', type?.detail ?? 'type finding missing');
  assert.equal(
    tokens?.status,
    'pass',
    tokens?.detail ?? 'tokens finding missing',
  );
  // The rule stays strict for real typography.
  const offScale = checkTasteOfCss(
    '.hero__title { font-size: 440px; }',
    direction,
    '/ (src/pages/index.astro)',
  );
  assert.equal(
    offScale.find((finding) =>
      finding.label.endsWith('Type sizes use the direction'),
    )?.status,
    'fail',
  );
});

// Tickets 27/28: a whole-site brief needs bounded, version-checked access to
// page/component/layout markup and design CSS. These actions are whole-file
// reads and writes, never a general filesystem tool.
const sourceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-source-'));
const pagesDir = path.join(sourceRoot, 'src/pages');
fs.mkdirSync(pagesDir, { recursive: true });
fs.mkdirSync(path.join(sourceRoot, 'src/components'), { recursive: true });
fs.mkdirSync(path.join(sourceRoot, 'src/layouts'), { recursive: true });
fs.mkdirSync(path.join(sourceRoot, 'src/styles'), { recursive: true });
const sourceFile = path.join(pagesDir, 'index.astro');

test('27/28 & WDL-193: catalogue matches served MCP tools and includes bounded source actions', () => {
  const catalogue = actionCatalogue('Catalogue Site');
  const names = catalogue.map((entry) => entry.name);
  assert.ok(
    names.includes('read_source'),
    'read_source is not in the catalogue',
  );
  assert.ok(
    names.includes('write_source'),
    'write_source is not in the catalogue',
  );
  assert.match(
    catalogue.find((entry) => entry.name === 'write_source').what,
    /baseHash/i,
  );
  if (!mcpModule.error) {
    assert.deepEqual(
      names,
      mcpModule.toolsFor('Catalogue Site').map((tool) => tool.name),
    );
  }
});

test('83: the agent connection offers run_quality so agents do not launch a browser', () => {
  if (mcpModule.error) return;
  const tools = mcpModule.toolsFor('Catalogue Site');
  const quality = tools.find((tool) => tool.name === 'run_quality');
  assert.ok(quality, 'run_quality is not offered to agents');
  assert.match(quality.description, /do not install or launch a browser/i);
  assert.equal(
    mcpModule.toRequest('run_quality', {}),
    null,
    'run_quality is answered directly by the connection, not routed as an action request',
  );
});

test('27/28 readSource returns the exact bytes and hash of a page', () => {
  const bytes = '---\nconst x = "  keep  ";\n---\n<h1>  Hi  </h1>\n';
  fs.writeFileSync(sourceFile, bytes);
  const read = runAction(sourceRoot, {
    action: 'readSource',
    file: 'src/pages/index.astro',
  });
  assert.equal(read.ok, true, read.problem);
  assert.equal(read.exists, true);
  assert.equal(read.content, bytes);
  assert.equal(read.hash, hashOf(bytes));
});

test('27/28 readSource states creation clearly when the file is absent', () => {
  const read = runAction(sourceRoot, {
    action: 'readSource',
    file: 'src/pages/not-yet.astro',
  });
  assert.equal(read.ok, true, read.problem);
  assert.equal(read.exists, false);
  assert.equal(read.content, null);
  assert.equal(read.hash, null);
});

test('27/28 writeSource replaces the exact bytes when the hash matches', () => {
  const base = '<h1>Old</h1>\n';
  fs.writeFileSync(sourceFile, base);
  const read = runAction(sourceRoot, {
    action: 'readSource',
    file: 'src/pages/index.astro',
  });
  const content = '<h1>New</h1>\n<!--   odd spacing kept   -->\n';
  const wrote = runAction(sourceRoot, {
    action: 'writeSource',
    file: 'src/pages/index.astro',
    content,
    baseHash: read.hash,
  });
  assert.equal(wrote.ok, true, wrote.problem);
  assert.equal(wrote.created, false);
  assert.equal(wrote.hash, hashOf(content));
  assert.equal(fs.readFileSync(sourceFile, 'utf8'), content);
});

test('27/28 writeSource refuses a stale hash and leaves the file alone', () => {
  const base = '<h1>Base</h1>\n';
  fs.writeFileSync(sourceFile, base);
  const read = runAction(sourceRoot, {
    action: 'readSource',
    file: 'src/pages/index.astro',
  });
  const outside = '<h1>Outside edit</h1>\n';
  fs.writeFileSync(sourceFile, outside);
  const wrote = runAction(sourceRoot, {
    action: 'writeSource',
    file: 'src/pages/index.astro',
    content: '<h1>Stale</h1>\n',
    baseHash: read.hash,
  });
  assert.equal(wrote.ok, false);
  assert.ok(wrote.clash, 'a stale write must report the disk version');
  assert.equal(wrote.clash.diskText, outside);
  assert.equal(fs.readFileSync(sourceFile, 'utf8'), outside);
});

test('27/28 create needs an explicit null hash and never clobbers', () => {
  const file = 'src/components/Hero.astro';
  const content = '<section class="hero">Built by the agent</section>\n';
  const created = runAction(sourceRoot, {
    action: 'writeSource',
    file,
    content,
    baseHash: null,
  });
  assert.equal(created.ok, true, created.problem);
  assert.equal(created.created, true);
  assert.equal(fs.readFileSync(path.join(sourceRoot, file), 'utf8'), content);
  assert.equal(
    fs
      .readdirSync(path.join(sourceRoot, 'src/components'))
      .filter((name) => name.startsWith('.Hero.astro.cauldron-')).length,
    0,
    'atomic create left a temporary file behind',
  );
  const again = runAction(sourceRoot, {
    action: 'writeSource',
    file,
    content: '<section>clobbered</section>\n',
    baseHash: null,
  });
  assert.equal(again.ok, false);
  assert.equal(fs.readFileSync(path.join(sourceRoot, file), 'utf8'), content);
});

test('27/28 creating an absent file with a string hash is refused', () => {
  const file = 'src/layouts/Base.astro';
  const wrote = runAction(sourceRoot, {
    action: 'writeSource',
    file,
    content: '<slot />\n',
    baseHash: hashOf('something that is not on disk'),
  });
  assert.equal(wrote.ok, false);
  assert.equal(fs.existsSync(path.join(sourceRoot, file)), false);
});

test('27/28 source paths allow nested design folders', () => {
  const nested = [
    'src/pages/blog/post.astro',
    'src/components/ui/Button.astro',
    'src/styles/blocks/hero.css',
  ];
  for (const file of nested) {
    const wrote = runAction(sourceRoot, {
      action: 'writeSource',
      file,
      content: '<h1>Nested</h1>\n',
      baseHash: null,
    });
    assert.equal(wrote.ok, true, `${file}: ${wrote.problem}`);
    const read = runAction(sourceRoot, { action: 'readSource', file });
    assert.equal(read.content, '<h1>Nested</h1>\n');
  }
});

test('27/28 source paths reject traversal and absolute paths', () => {
  for (const file of [
    '../outside.astro',
    'src/pages/../../outside.astro',
    'src/../package.json',
    path.join(sourceRoot, 'src/pages/index.astro'),
    '/tmp/outside.astro',
  ]) {
    const read = runAction(sourceRoot, { action: 'readSource', file });
    assert.equal(read.ok, false, `read allowed ${file}`);
    const wrote = runAction(sourceRoot, {
      action: 'writeSource',
      file,
      content: '<h1>x</h1>\n',
      baseHash: null,
    });
    assert.equal(wrote.ok, false, `write allowed ${file}`);
  }
});

test('27/28 source paths reject other extensions and private files', () => {
  for (const file of [
    'src/pages/site.css',
    'src/styles/main.astro',
    'src/pages/notes.md',
    'src/pages/app.ts',
    'package.json',
    'cauldron/tokens.css',
    '.env',
  ]) {
    const read = runAction(sourceRoot, { action: 'readSource', file });
    assert.equal(read.ok, false, `read allowed ${file}`);
    const wrote = runAction(sourceRoot, {
      action: 'writeSource',
      file,
      content: 'x',
      baseHash: null,
    });
    assert.equal(wrote.ok, false, `write allowed ${file}`);
  }
});

test('27/28 a symlink cannot be used to read or write outside the site', () => {
  const outside = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-outside-')),
    'secret.astro',
  );
  fs.writeFileSync(outside, 'outside content\n');
  const link = path.join(pagesDir, 'link.astro');
  fs.symlinkSync(outside, link);
  const read = runAction(sourceRoot, {
    action: 'readSource',
    file: 'src/pages/link.astro',
  });
  assert.equal(read.ok, false);
  const wrote = runAction(sourceRoot, {
    action: 'writeSource',
    file: 'src/pages/link.astro',
    content: 'changed\n',
    baseHash: hashOf('outside content\n'),
  });
  assert.equal(wrote.ok, false);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside content\n');
});

test('27/28 undo of a created source deletes it and redo recreates it', () => {
  const full = path.join(sourceRoot, 'src/pages/made.astro');
  const content = '<h1>Made</h1>\n';
  fs.writeFileSync(full, content);
  const history = new History();
  history.record({
    file: full,
    location: { file: full, line: 1, column: 1, name: 'source' },
    operation: { kind: 'text', value: '' },
    before: '',
    after: content,
    beforeHash: '',
    afterHash: hashOf(content),
    label: 'writeSource',
    created: true,
  });
  const undone = history.undo();
  assert.ok(!('problem' in undone), undone.problem);
  assert.equal(fs.existsSync(full), false, 'undo left an empty file behind');
  const redone = history.redo();
  assert.ok(!('problem' in redone), redone.problem);
  assert.equal(fs.readFileSync(full, 'utf8'), content);
});

test('27/28 undo of a created source refuses an outside-modified file', () => {
  const full = path.join(sourceRoot, 'src/pages/changed.astro');
  const content = '<h1>Made</h1>\n';
  fs.writeFileSync(full, content);
  const history = new History();
  history.record({
    file: full,
    location: { file: full, line: 1, column: 1, name: 'source' },
    operation: { kind: 'text', value: '' },
    before: '',
    after: content,
    beforeHash: '',
    afterHash: hashOf(content),
    label: 'writeSource',
    created: true,
  });
  const outside = '<h1>Outside changed it</h1>\n';
  fs.writeFileSync(full, outside);
  const undone = history.undo();
  assert.ok('problem' in undone);
  assert.equal(fs.readFileSync(full, 'utf8'), outside);
});

test('27/28 redo of a created source refuses to clobber a new file', () => {
  const full = path.join(sourceRoot, 'src/pages/recreated.astro');
  const content = '<h1>Made</h1>\n';
  fs.writeFileSync(full, content);
  const history = new History();
  history.record({
    file: full,
    location: { file: full, line: 1, column: 1, name: 'source' },
    operation: { kind: 'text', value: '' },
    before: '',
    after: content,
    beforeHash: '',
    afterHash: hashOf(content),
    label: 'writeSource',
    created: true,
  });
  assert.ok(!('problem' in history.undo()));
  const collision = '<h1>Someone else made this</h1>\n';
  fs.writeFileSync(full, collision);
  const redone = history.redo();
  assert.ok('problem' in redone);
  assert.equal(fs.readFileSync(full, 'utf8'), collision);
});

test('27/28 redo refuses a created file whose ancestor became a symlink', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-scope-redo-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-scope-out-'));
  const pages = path.join(site, 'src/pages');
  fs.mkdirSync(pages, { recursive: true });
  const full = path.join(pages, 'moved.astro');
  const content = '<h1>Made</h1>\n';
  fs.writeFileSync(full, content);
  const history = new History();
  history.record({
    file: full,
    location: { file: full, line: 1, column: 1, name: 'source' },
    operation: { kind: 'text', value: '' },
    before: '',
    after: content,
    beforeHash: '',
    afterHash: hashOf(content),
    label: 'writeSource',
    created: true,
    root: site,
  });
  assert.ok(!('problem' in history.undo()));
  fs.rmSync(pages, { recursive: true });
  fs.symlinkSync(outside, pages);
  const redone = history.redo();
  assert.ok('problem' in redone);
  assert.equal(fs.existsSync(path.join(outside, 'moved.astro')), false);
});

test('27/28 undo refuses a created file whose ancestor became a symlink', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-scope-undo-'));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-scope-out-'));
  const pages = path.join(site, 'src/pages');
  fs.mkdirSync(pages, { recursive: true });
  const full = path.join(pages, 'swapped.astro');
  const content = '<h1>Made</h1>\n';
  fs.writeFileSync(full, content);
  const history = new History();
  history.record({
    file: full,
    location: { file: full, line: 1, column: 1, name: 'source' },
    operation: { kind: 'text', value: '' },
    before: '',
    after: content,
    beforeHash: '',
    afterHash: hashOf(content),
    label: 'writeSource',
    created: true,
    root: site,
  });
  const elsewhere = path.join(outside, 'swapped.astro');
  fs.renameSync(full, elsewhere);
  fs.rmSync(pages, { recursive: true });
  fs.symlinkSync(outside, pages);
  const undone = history.undo();
  assert.ok('problem' in undone);
  assert.equal(fs.readFileSync(elsewhere, 'utf8'), content);
});

test('27/28 run undo replaces a page and deletes a created file, leaving outside work', () => {
  const { Runs } = runsApi();
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-run-source-'));
  fs.mkdirSync(path.join(site, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(site, 'src/styles'), { recursive: true });
  const page = path.join(site, 'src/pages/index.astro');
  const outsideFile = path.join(site, 'src/pages/outside.astro');
  fs.writeFileSync(page, '<h1>Old</h1>\n');
  fs.writeFileSync(outsideFile, '<h1>Outside kept</h1>\n');
  const runs = new Runs();
  const run = runs.start(site, 'claude', 'build a page');
  fs.writeFileSync(page, '<h1>Run page</h1>\n');
  const created = path.join(site, 'src/styles/run.css');
  fs.writeFileSync(created, 'body { margin: 0; }\n');
  const finished = runs.finish(site, run.id, {
    claimed: ['src/pages/index.astro', 'src/styles/run.css'],
  });
  assert.equal(finished.files.length, 2);
  assert.deepEqual(runs.undo(site, run.id), { ok: true });
  assert.equal(fs.readFileSync(page, 'utf8'), '<h1>Old</h1>\n');
  assert.equal(fs.existsSync(created), false);
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), '<h1>Outside kept</h1>\n');
});

// Async round-trip through the real MCP handler: tools/list must show the
// source pair, and write_source's null hash must survive toRequest unchanged.
await (async () => {
  const name = '27/28 MCP offers source actions and keeps the null-create hash';
  try {
    if (mcpModule.error) throw mcpModule.error;
    let seen = null;
    const server = await mcpModule.startMcpServer({
      root: sourceRoot,
      siteName: 'Source test',
      run: (request) => {
        seen = request;
        return { ok: true, file: request.file };
      },
      readSelection: () => ({}),
      readDesign: () => ({}),
    });
    const post = async (payload) => {
      const response = await fetch(server.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cauldron-code': server.code,
        },
        body: JSON.stringify(payload),
      });
      return response.json();
    };
    try {
      // WDL-228: the version reported to agents comes from package.json, not a second copy.
      const init = await post({ jsonrpc: '2.0', id: 0, method: 'initialize' });
      assert.equal(
        init.result.serverInfo.version,
        JSON.parse(fs.readFileSync('package.json', 'utf8')).version,
      );
      const listed = await post({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });
      const tools = listed.result.tools;
      const names = tools.map((tool) => tool.name);
      assert.ok(names.includes('read_source'), 'read_source is not offered');
      assert.ok(names.includes('write_source'), 'write_source is not offered');
      const write = tools.find((tool) => tool.name === 'write_source');
      assert.deepEqual(write.inputSchema.properties.baseHash.type, [
        'string',
        'null',
      ]);
      assert.ok(write.inputSchema.required.includes('baseHash'));
      const called = await post({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'write_source',
          arguments: {
            file: 'src/pages/made-by-agent.astro',
            content: '<h1>Agent</h1>\n',
            baseHash: null,
          },
        },
      });
      assert.equal(called.result.isError, false);
      assert.deepEqual(seen, {
        action: 'writeSource',
        file: 'src/pages/made-by-agent.astro',
        content: '<h1>Agent</h1>\n',
        baseHash: null,
      });
    } finally {
      server.close();
    }
    console.log(`PASS ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
})();

test('Finding 5: section reorder preserves outside edits and requires matching baseHash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-reorder-'));
  const pagesDir = path.join(dir, 'src/pages');
  fs.mkdirSync(pagesDir, { recursive: true });
  const initialContent = `---
const title = 'Outside Frontmatter Edit';
---
<!-- Unrelated top comment -->
<main>
  <section id="hero">
    <h1>Hero</h1>
  </section>
  <section id="about">
    <h2>About</h2>
  </section>
  <section id="contact">
    <h3>Contact</h3>
  </section>
</main>
<!-- Unrelated bottom comment -->
`;
  const file = path.join(pagesDir, 'index.astro');
  fs.writeFileSync(file, initialContent, 'utf8');

  const initialRead = readPageSections(dir, '/');
  assert.equal(initialRead.ok, true);
  assert.equal(initialRead.sections.length, 3);
  const initialHash = initialRead.hash;

  // Make an outside edit outside the sections
  const outsideEdited = initialContent.replace(
    'Outside Frontmatter Edit',
    'Preserved Outside Edit',
  );
  fs.writeFileSync(file, outsideEdited, 'utf8');

  // Attempting reorder with the stale initialHash must be refused
  const staleRes = reorderPageSections(dir, '/', 0, 1, initialHash);
  assert.equal(staleRes.ok, false);
  assert.equal(
    staleRes.problem,
    'That file changed since this action was prepared. Read it again before editing.',
  );

  // Reorder with the fresh baseHash
  const freshHash = hashOf(outsideEdited);
  const reorderRes = reorderPageSections(dir, '/', 0, 1, freshHash);
  assert.equal(reorderRes.ok, true);
  assert.equal(reorderRes.sections.length, 3);
  assert.equal(reorderRes.sections[0].anchorId, 'about');
  assert.equal(reorderRes.sections[1].anchorId, 'hero');

  // Verify the outside edit survived
  const finalText = fs.readFileSync(file, 'utf8');
  assert.ok(
    finalText.includes('Preserved Outside Edit'),
    'Outside frontmatter edit was lost',
  );
  assert.ok(
    finalText.includes('<!-- Unrelated top comment -->'),
    'Top comment was lost',
  );
  assert.ok(
    finalText.includes('<!-- Unrelated bottom comment -->'),
    'Bottom comment was lost',
  );
});

test('Finding 4: duplicatePageSection duplicates section block and validates baseHash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-duplicate-'));
  const pagesDir = path.join(dir, 'src/pages');
  fs.mkdirSync(pagesDir, { recursive: true });
  const content = `<main>\n  <section id="hero">\n    <h1>Original Hero</h1>\n  </section>\n</main>\n`;
  const file = path.join(pagesDir, 'index.astro');
  fs.writeFileSync(file, content, 'utf8');

  const read = readPageSections(dir, '/');
  assert.equal(read.ok, true);

  // Stale hash refusal
  const staleRes = duplicatePageSection(dir, '/', 0, 'stale-hash-1234');
  assert.equal(staleRes.ok, false);
  assert.equal(
    staleRes.problem,
    'That file changed since this action was prepared. Read it again before editing.',
  );

  // Valid duplicate
  const dupRes = duplicatePageSection(dir, '/', 0, read.hash);
  assert.equal(dupRes.ok, true);
  assert.equal(dupRes.sections.length, 2);

  const updatedText = fs.readFileSync(file, 'utf8');
  assert.equal(
    (updatedText.match(/Original Hero/g) || []).length,
    2,
    'Section text should be duplicated',
  );
});

test('Finding 4: insertPageSection inserts at start (-1) or after index and validates baseHash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-insert-'));
  const pagesDir = path.join(dir, 'src/pages');
  fs.mkdirSync(pagesDir, { recursive: true });
  const content = `<main>\n  <section id="s1">First</section>\n  <section id="s2">Second</section>\n</main>\n`;
  const file = path.join(pagesDir, 'index.astro');
  fs.writeFileSync(file, content, 'utf8');

  const read = readPageSections(dir, '/');
  assert.equal(read.ok, true);

  // Insert before first section (-1)
  const insTop = insertPageSection(
    dir,
    '/',
    -1,
    '<section id="top">Top Section</section>',
    read.hash,
  );
  assert.equal(insTop.ok, true);
  assert.equal(insTop.sections.length, 3);
  assert.equal(insTop.sections[0].anchorId, 'top');

  // Insert after index 1 (which is now s1)
  const insAfter = insertPageSection(
    dir,
    '/',
    1,
    '<section id="mid">Middle Section</section>',
    insTop.hash,
  );
  assert.equal(insAfter.ok, true);
  assert.equal(insAfter.sections.length, 4);
  assert.equal(insAfter.sections[2].anchorId, 'mid');
});

test('Finding 5: deletePageSection and setPageSectionAnchor validate baseHash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-anchor-del-'));
  const pagesDir = path.join(dir, 'src/pages');
  fs.mkdirSync(pagesDir, { recursive: true });
  const content = `<main>\n  <section id="s1">First</section>\n  <section id="s2">Second</section>\n</main>\n`;
  const file = path.join(pagesDir, 'index.astro');
  fs.writeFileSync(file, content, 'utf8');

  const read = readPageSections(dir, '/');
  assert.equal(read.ok, true);

  // Stale baseHash for setPageSectionAnchor is refused
  const staleAnchor = setPageSectionAnchor(dir, '/', 0, 'new-anchor', 'stale');
  assert.equal(staleAnchor.ok, false);
  assert.equal(
    staleAnchor.problem,
    'That file changed since this action was prepared. Read it again before editing.',
  );

  // Matching baseHash succeeds
  const goodAnchor = setPageSectionAnchor(dir, '/', 0, 'new-anchor', read.hash);
  assert.equal(goodAnchor.ok, true);
  assert.equal(goodAnchor.sections[0].anchorId, 'new-anchor');

  // Stale baseHash for deletePageSection is refused
  const staleDel = deletePageSection(dir, '/', 0, 'stale');
  assert.equal(staleDel.ok, false);
  assert.equal(
    staleDel.problem,
    'That file changed since this action was prepared. Read it again before editing.',
  );

  // Matching baseHash deletes the section
  const goodDel = deletePageSection(dir, '/', 0, goodAnchor.hash);
  assert.equal(goodDel.ok, true);
  assert.equal(goodDel.sections.length, 1);
});

test('an anchor lands on the section itself and refuses unsafe text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-anchor-own-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const file = path.join(dir, 'src/pages/index.astro');
  const content = `<main>\n  <section class="hero">\n    <div data-id="keep" id="child">Hi</div>\n  </section>\n  <section id='two'>Two</section>\n</main>\n`;
  fs.writeFileSync(file, content, 'utf8');

  const initial = readPageSections(dir, '/');
  assert.equal(initial.ok, true);
  const added = setPageSectionAnchor(dir, '/', 0, '#intro', initial.hash);
  assert.equal(added.ok, true);
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    content.replace(
      '<section class="hero">',
      '<section id="intro" class="hero">',
    ),
  );

  const replaced = setPageSectionAnchor(dir, '/', 1, 'second', added.hash);
  assert.equal(replaced.ok, true);
  assert.ok(fs.readFileSync(file, 'utf8').includes("<section id='second'>Two"));
  assert.ok(
    fs.readFileSync(file, 'utf8').includes('data-id="keep" id="child"'),
  );

  const before = fs.readFileSync(file, 'utf8');
  for (const unsafe of ['a" onclick="x', 'two words', '', '9lives', 'a<b']) {
    const refused = setPageSectionAnchor(dir, '/', 0, unsafe, replaced.hash);
    assert.equal(refused.ok, false, unsafe);
  }
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('CSS and element edits are refused outside style and markup files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-edit-scope-'));
  fs.mkdirSync(path.join(dir, 'src/styles'), { recursive: true });
  const pkg = path.join(dir, 'package.json');
  const pkgText = '{\n  "name": "x"\n}\n';
  fs.writeFileSync(pkg, pkgText, 'utf8');
  const config = path.join(dir, 'astro.config.mjs');
  const configText = 'export default {};\n';
  fs.writeFileSync(config, configText, 'utf8');

  const css = runAction(dir, {
    action: 'editCssRule',
    file: 'package.json',
    selector: 'x',
    property: 'y',
    value: 'z',
    baseHash: hashOf(pkgText),
  });
  assert.equal(css.ok, false);
  assert.equal(fs.readFileSync(pkg, 'utf8'), pkgText);

  const element = runAction(dir, {
    action: 'editElementText',
    target: { file: 'astro.config.mjs', line: 1, column: 1, name: 'export' },
    value: 'x',
    baseHash: hashOf(configText),
  });
  assert.equal(element.ok, false);
  assert.equal(fs.readFileSync(config, 'utf8'), configText);

  const sheet = path.join(dir, 'src/styles/global.css');
  fs.writeFileSync(sheet, 'h1 {\n  color: red;\n}\n', 'utf8');
  const allowed = runAction(dir, {
    action: 'editCssRule',
    file: 'src/styles/global.css',
    selector: 'p',
    property: 'color',
    value: 'blue',
    baseHash: hashOf(fs.readFileSync(sheet, 'utf8')),
  });
  assert.equal(allowed.ok, true);

  const missing = runAction(dir, {
    action: 'editCssRule',
    file: 'src/styles/none.css',
    selector: 'p',
    property: 'color',
    value: 'blue',
    baseHash: '',
  });
  assert.equal(missing.ok, false);
});

const content = await import('../src/main/content.ts');
test('a date field is saved as a date, never as quoted text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-date-'));
  fs.mkdirSync(path.join(dir, 'src/content/blog'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/content.config.ts'),
    `import { defineCollection, z } from 'astro:content';\nconst blog = defineCollection({ schema: z.object({ title: z.string(), pubDate: z.date() }) });\nexport const collections = { blog };\n`,
  );
  const file = path.join(dir, 'src/content/blog/a.md');
  fs.writeFileSync(
    file,
    `---\ntitle: "Hello"\npubDate: 2026-01-01\n---\nBody\n`,
  );

  const entry = content.readEntry(dir, 'src/content/blog/a.md');
  const bad = content.saveEntry(dir, 'src/content/blog/a.md', entry.hash, {
    field: 'pubDate',
    value: 'next Tuesday',
    schemaHash: entry.schemaHash,
  });
  assert.equal(bad.ok, false);
  assert.ok(fs.readFileSync(file, 'utf8').includes('pubDate: 2026-01-01'));

  const good = content.saveEntry(dir, 'src/content/blog/a.md', entry.hash, {
    field: 'pubDate',
    value: '2026-02-02',
    schemaHash: entry.schemaHash,
  });
  assert.equal(good.ok, true);
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    `---\ntitle: "Hello"\npubDate: 2026-02-02\n---\nBody\n`,
  );
});

test('changed files with spaces, accents and renames are read exactly', () => {
  const { repoState } = publishApi();
  const { site, page } = publishFixture('status');
  gitIn(site, ['mv', 'src/pages/index.astro', 'src/pages/home page.astro']);
  fs.writeFileSync(path.join(site, 'src/pages/café menu.astro'), '<p>x</p>\n');
  const files = repoState(site)
    .changes.map((c) => `${c.status} ${c.file}`)
    .sort();
  assert.deepEqual(files, [
    '?? src/pages/café menu.astro',
    'R src/pages/index.astro → src/pages/home page.astro',
  ]);
  assert.equal(fs.existsSync(page), false);
});

test('the remote shown is the one a push would use, by name', () => {
  const { repoState } = publishApi();
  const { site } = publishFixture('remote');
  assert.equal(repoState(site).remote, 'origin');
  // Renaming keeps the branch's upstream, so the new name is the one shown.
  assert.equal(gitIn(site, ['remote', 'rename', 'origin', 'studio']).status, 0);
  assert.equal(repoState(site).remote, 'studio');
  // Push-specific settings win over the upstream, as they do for `git push`.
  gitIn(site, ['remote', 'add', 'mirror', path.join(site, 'mirror.git')]);
  gitIn(site, ['config', 'remote.pushDefault', 'mirror']);
  assert.equal(repoState(site).remote, 'mirror');
  gitIn(site, ['config', 'branch.main.pushRemote', 'studio']);
  assert.equal(repoState(site).remote, 'studio');
  gitIn(site, ['config', '--unset', 'branch.main.pushRemote']);
  gitIn(site, ['config', '--unset', 'remote.pushDefault']);
  gitIn(site, ['remote', 'remove', 'mirror']);
  // Two remotes and no upstream: nothing is chosen, and none is guessed.
  gitIn(site, ['remote', 'add', 'backup', path.join(site, 'nowhere.git')]);
  gitIn(site, ['branch', '--unset-upstream']);
  const state = repoState(site);
  assert.equal(state.hasRemote, true);
  assert.equal(state.remote, null);
});

test('WDL-203 outline ignores code in front matter (CRLF) and components inside loops', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-outline-crlf-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const page = [
    '---',
    'const items: Array<Item> = [];',
    '---',
    '<main>',
    '  <section id="a">First</section>',
    '  {items.map((item) => <Card title={item.title} />)}',
    '  <section id="b">Second</section>',
    '</main>',
    '',
  ].join('\r\n');
  fs.writeFileSync(path.join(dir, 'src/pages/index.astro'), page);
  const read = readPageSections(dir, '/');
  assert.equal(read.ok, true);
  assert.deepEqual(
    read.sections.map((section) => section.anchorId),
    ['a', 'b'],
  );
});

test('WDL-230 a missing folder is reported as missing, not as "no package.json"', async () => {
  const { detectSite } = await import('../src/main/site.ts');
  const gone = path.join(os.tmpdir(), `cauldron-gone-${Date.now()}`);
  const result = detectSite(gone);
  assert.match(result.problem, /does not exist/);
  const file = path.join(os.tmpdir(), `cauldron-file-${Date.now()}.txt`);
  fs.writeFileSync(file, 'x');
  assert.match(detectSite(file).problem, /file, not a folder/);
  fs.rmSync(file);
});

test('WDL-214 the preview server answers a malformed address instead of crashing', async () => {
  if (!qualityRules) return;
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<p>ok</p>');
  const served = await qualityRules.serveDist(dist);
  try {
    const bad = await fetch(`${served.url}%E0%A4%A`);
    assert.equal(bad.status, 400);
    const good = await fetch(served.url);
    assert.equal(good.status, 200);
  } finally {
    served.close();
  }
});

test('WDL-203 an apostrophe in text inside a loop does not hide later sections', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-outline-apos-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/pages/index.astro'),
    `<main>\n  <section id="a">First</section>\n  {items.map(item => <Card>It's here</Card>)}\n  <section id="b">Second</section>\n</main>\n`,
  );
  const read = readPageSections(dir, '/');
  assert.deepEqual(
    read.sections.map((section) => section.anchorId),
    ['a', 'b'],
  );
});

test('WDL-251 reverting content or element fields clears drafts', async () => {
  const { contentDraftValue, selectionDraftValue } =
    await import('../src/draft-restore.ts');

  const savedEntry = {
    text: '---\ntitle: Hello\n---\nBody\n',
    values: { title: 'Hello', summary: '' },
  };
  assert.equal(
    contentDraftValue(savedEntry, 'title', 'Hello world'),
    'Hello world',
  );
  assert.equal(contentDraftValue(savedEntry, 'title', 'Hello'), null);
  assert.equal(contentDraftValue(savedEntry, 'summary', ''), null);
  assert.equal(contentDraftValue(savedEntry, 'text', savedEntry.text), null);
  assert.equal(contentDraftValue(savedEntry, 'text', 'Changed'), 'Changed');

  const selection = {
    text: 'Original',
    style: { color: '#111111' },
    attributes: [{ name: 'href', value: '/about' }],
  };
  assert.equal(selectionDraftValue(selection, 'text', 'Edited'), 'Edited');
  assert.equal(selectionDraftValue(selection, 'text', 'Original'), null);
  assert.equal(selectionDraftValue(selection, 'style:color', '#111111'), null);
  assert.equal(selectionDraftValue(selection, 'style:margin', ''), null);
  assert.equal(
    selectionDraftValue(selection, 'attribute:href', '/about'),
    null,
  );
  assert.equal(
    selectionDraftValue(selection, 'attribute:href', '/contact'),
    '/contact',
  );
});

test('WDL-251 & WDL-213 draft banner copy distinguishes startup recovery from live session edits with proper grammar', async () => {
  const { describeDraftBanner } = await import('../src/draft-restore.ts');

  const oneLive = describeDraftBanner([{ key: 'k1' }], new Set());
  assert.equal(oneLive.heading, 'Unsaved edits.');
  assert.equal(oneLive.detail, '1 change has not been saved to the site yet.');
  assert.equal(oneLive.hasRecovery, false);

  const twoLive = describeDraftBanner(
    [{ key: 'k1' }, { key: 'k2' }],
    new Set(),
  );
  assert.equal(
    twoLive.detail,
    '2 changes have not been saved to the site yet.',
  );

  const oneRecovered = describeDraftBanner([{ key: 'k1' }], new Set(['k1']));
  assert.equal(oneRecovered.heading, 'Unsaved edits from last time.');
  assert.equal(
    oneRecovered.detail,
    '1 change was being typed when Cauldron last stopped.',
  );
  assert.equal(oneRecovered.hasRecovery, true);

  const twoRecovered = describeDraftBanner(
    [{ key: 'k1' }, { key: 'k2' }],
    new Set(['k1', 'k2']),
  );
  assert.equal(
    twoRecovered.detail,
    '2 changes were being typed when Cauldron last stopped.',
  );

  const mixed = describeDraftBanner(
    [{ key: 'k1' }, { key: 'k2' }],
    new Set(['k1']),
  );
  assert.equal(mixed.heading, 'Unsaved edits.');
  assert.match(mixed.detail, /2 changes.*1 from last time/);
});

// Imported up front: test() runs synchronously, so an async test body's
// failures would never be counted.
const { draftRequestMatchesSite } = await import('../src/draft-restore.ts');
test('#106 a draft discard never acts on a project opened while it ran', () => {
  assert.equal(draftRequestMatchesSite('/sites/a', '/sites/a'), true);
  assert.equal(
    draftRequestMatchesSite('/sites/b', '/sites/a'),
    false,
    'a removal asked for project A must not delete project B drafts',
  );
  assert.equal(draftRequestMatchesSite(null, '/sites/a'), false);
  assert.equal(draftRequestMatchesSite('/sites/a'), true);

  const mainSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const removeHandler = mainSrc.slice(
    mainSrc.indexOf("handle('cauldron:remove-drafts'"),
    mainSrc.indexOf("handle('cauldron:content-draft'"),
  );
  assert.match(
    removeHandler,
    /draftRequestMatchesSite\(state\.site\.root, root\)/,
  );
  assert.ok(
    removeHandler.indexOf('draftRequestMatchesSite') <
      removeHandler.indexOf('removeDraftKeys'),
    'main checks the project before removing anything',
  );

  const preloadSrc = fs.readFileSync(
    path.join(repoRoot, 'src/preload.ts'),
    'utf8',
  );
  assert.match(
    preloadSrc,
    /invoke<boolean>\('cauldron:remove-drafts', keys, root\)/,
  );

  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/ContentPanel.tsx'),
    'utf8',
  );
  assert.match(panelSrc, /removeDrafts\(targetKeys, root\)/);

  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const discard = appSrc.slice(
    appSrc.indexOf('const discardAndLeaveView = useCallback'),
    appSrc.indexOf('const discardConfirmedDrafts = useCallback'),
  );
  assert.match(discard, /contentDiscardDraftsRef\.current\(originRoot\)/);
  const awaitAt = discard.indexOf('await contentDiscardDraftsRef.current');
  const guardAt = discard.indexOf('if (switchedProject())', awaitAt);
  const navigateAt = discard.lastIndexOf('applyNavigation(target)');
  assert.ok(
    awaitAt > 0 && guardAt > awaitAt && guardAt < navigateAt,
    'after the async discard, the project is re-checked before navigating',
  );
});

test('WDL-213 & WDL-251 mergeDraftsList, removeDraftKeys, and planBatchDraftRestores handle multi-element batches safely', async () => {
  const {
    draftEditOperation,
    mergeDraftsList,
    planBatchDraftRestores,
    removeDraftKeys,
  } = await import('../src/draft-restore.ts');
  const { applyEdit, snapshotElement } = await import('../src/main/edit.ts');
  const { hashOf } = await import('../src/main/files.ts');

  const recovered = { key: 'recovered-1', value: 'keep me' };
  const liveA = { key: 'live-a', value: 'a' };
  const liveB = { key: 'live-b', value: 'b' };
  const merged = mergeDraftsList([recovered, liveA], [liveB]);
  assert.deepEqual(
    merged.map((d) => d.key),
    ['recovered-1', 'live-a', 'live-b'],
  );
  const afterRemove = removeDraftKeys(merged, ['live-a']);
  assert.deepEqual(
    afterRemove.map((d) => d.key),
    ['recovered-1', 'live-b'],
  );

  // Two consecutive <p> elements where the first gets multiline text:
  // bottom-to-top planning ensures the second <p> is restored at its true tag
  // before the first <p> shifts lines below it.
  let source = '<main>\n  <p>First</p>\n  <p>Second</p>\n</main>\n';
  const originalHash = hashOf(source);
  const planned = planBatchDraftRestores(
    [
      {
        key: 'p1',
        file: 'src/pages/index.astro',
        line: 2,
        column: 6,
        name: 'p',
        field: 'text',
        value: 'Line 1\nLine 2\nLine 3',
        baseHash: originalHash,
      },
      {
        key: 'p2',
        file: 'src/pages/index.astro',
        line: 3,
        column: 6,
        name: 'p',
        field: 'text',
        value: 'Updated second',
        baseHash: originalHash,
      },
    ],
    () => ({ text: source, hash: originalHash }),
  );
  assert.deepEqual(
    planned.map((d) => d.key),
    ['p2', 'p1'],
  );
  for (const draft of planned) {
    const location = {
      file: draft.file,
      line: draft.line,
      column: draft.column,
      name: draft.name,
    };
    const snapshot = snapshotElement(source, location);
    assert.ok(snapshot);
    const op = draftEditOperation(draft.field, draft.value);
    assert.ok(op);
    const edited = applyEdit(source, location, op, snapshot);
    assert.equal(edited.ok, true);
    source = edited.text;
  }
  assert.ok(source.includes('Line 1\nLine 2\nLine 3'));
  assert.ok(source.includes('<p>Updated second</p>'));
});

test('WDL-212 agent stream reducer preserves progress across events', () => {
  assert.ok(agentStream);
  let state = agentStream.beginAgentStream(
    agentStream.INITIAL_AGENT_STREAM,
    'Fix button contrast',
  );
  assert.equal(state.running, true);
  assert.equal(state.activePrompt, 'Fix button contrast');
  assert.deepEqual(state.lines, []);

  state = agentStream.applyAgentStreamEvent(state, {
    type: 'session',
    id: 'sess-1',
  });
  state = agentStream.applyAgentStreamEvent(state, {
    type: 'status',
    text: 'Starting Codex…',
  });
  state = agentStream.applyAgentStreamEvent(state, {
    type: 'tool',
    name: 'apply_style',
  });
  state = agentStream.applyAgentStreamEvent(state, {
    type: 'text',
    text: 'Updating ',
    delta: true,
  });
  state = agentStream.applyAgentStreamEvent(state, {
    type: 'text',
    text: 'contrast token.',
    delta: true,
  });
  state = agentStream.applyAgentStreamEvent(state, {
    type: 'text',
    text: 'Check finished.',
    delta: false,
  });
  assert.deepEqual(state.lines, [
    { kind: 'status', text: 'Starting Codex…' },
    { kind: 'tool', text: 'Using apply_style' },
    { kind: 'agent', text: 'Updating contrast token.' },
    { kind: 'agent', text: 'Check finished.' },
  ]);

  const finished = agentStream.finishAgentStream(state, 'Updated 1 file.');
  assert.equal(finished.running, false);
  assert.equal(finished.message, 'Updated 1 file.');

  const errored = agentStream.applyAgentStreamEvent(
    agentStream.beginAgentStream(agentStream.INITIAL_AGENT_STREAM, 'Retry'),
    { type: 'error', text: 'Process exited' },
  );
  assert.equal(errored.running, false);
  assert.deepEqual(errored.lines, [{ kind: 'error', text: 'Process exited' }]);

  const failedStart = agentStream.failAgentStream(
    agentStream.beginAgentStream(agentStream.INITIAL_AGENT_STREAM, 'Bad'),
    'No tool found.',
  );
  assert.equal(failedStart.running, false);
  assert.equal(failedStart.message, 'No tool found.');
});

test('WDL-192: outline edits require baseHash and leave the file untouched when missing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-192-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const file = path.join(dir, 'src/pages/index.astro');
  const content = `<main>\n  <section>One</section>\n  <section>Two</section>\n</main>\n`;
  fs.writeFileSync(file, content, 'utf8');

  for (const baseHash of [undefined, '']) {
    assert.equal(reorderPageSections(dir, '/', 0, 1, baseHash).ok, false);
    assert.equal(deletePageSection(dir, '/', 0, baseHash).ok, false);
    assert.equal(setPageSectionAnchor(dir, '/', 0, 'one', baseHash).ok, false);
    assert.equal(duplicatePageSection(dir, '/', 0, baseHash).ok, false);
    assert.equal(
      insertPageSection(dir, '/', -1, { kind: 'Hero' }, baseHash).ok,
      false,
    );
  }
  assert.equal(fs.readFileSync(file, 'utf8'), content);
});

test('WDL-160 / WDL-202 / WDL-207: createPageFile writes atomically and History undoes and redoes created pages', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-160-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/pages/index.astro'), '<h1>Home</h1>\n');

  const created = createPageFile(dir, '/about/', 'About Us');
  assert.equal(created.ok, true);
  assert.equal(created.clean, 'about');
  assert.equal(created.file, 'src/pages/about.astro');
  const full = path.join(dir, created.file);
  assert.ok(fs.existsSync(full));
  const initialBody = fs.readFileSync(full, 'utf8');
  assert.ok(initialBody.includes('<title>About Us</title>'));
  assert.equal(
    fs
      .readdirSync(path.join(dir, 'src/pages'))
      .filter((name) => name.includes('.cauldron-')).length,
    0,
  );

  // Refuses existing page without overwriting
  const duplicate = createPageFile(dir, '/about', 'Other');
  assert.equal(duplicate.ok, false);
  assert.equal(fs.readFileSync(full, 'utf8'), initialBody);

  // History undo removes unedited created page, redo recreates it, undo refuses if edited
  const history = new History();
  history.record({
    file: full,
    location: { file: full },
    operation: 'create',
    before: '',
    after: initialBody,
    beforeHash: hashOf(''),
    afterHash: hashOf(initialBody),
    label: 'Create page /about',
    created: true,
    root: dir,
  });
  const undone = history.undo();
  assert.equal('problem' in undone, false);
  assert.equal(fs.existsSync(full), false);

  const redone = history.redo();
  assert.equal('problem' in redone, false);
  assert.equal(fs.readFileSync(full, 'utf8'), initialBody);

  fs.writeFileSync(full, `${initialBody}<!-- edited -->\n`, 'utf8');
  const blockedUndo = history.undo();
  assert.equal('problem' in blockedUndo, true);
  assert.match(blockedUndo.problem, /changed since/i);
});

test('WDL-207: Runs.undo and persist leave no temporary files behind', () => {
  const { Runs } = runsApi();
  const site = runSite('atomic');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-runs-ud-'));
  const previousUserData = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = userData;
  try {
    fs.writeFileSync(path.join(site, 'public/logo.png'), png);
    const runs = new Runs();
    const run = runs.start(site, 'claude', 'replace logo');
    fs.writeFileSync(
      path.join(site, 'public/logo.png'),
      Buffer.concat([png, Buffer.from([1, 2, 3])]),
    );
    runs.finish(site, run.id);
    assert.deepEqual(runs.undo(site, run.id), { ok: true });
    assert.deepEqual(fs.readFileSync(path.join(site, 'public/logo.png')), png);
    assert.equal(
      fs
        .readdirSync(path.join(site, 'public'))
        .filter((name) => name.includes('.cauldron-')).length,
      0,
    );
    const runsFolder = path.join(userData, 'runs');
    const siteRunFolders = fs.readdirSync(runsFolder);
    assert.equal(siteRunFolders.length, 1);
    const runEntries = fs.readdirSync(path.join(runsFolder, siteRunFolders[0]));
    assert.ok(runEntries.some((name) => name.endsWith('.json')));
    assert.equal(
      runEntries.filter((name) => name.includes('.cauldron-')).length,
      0,
    );
  } finally {
    globalThis.__cauldronUserData = previousUserData;
  }
});

test('Codex review P1: read-only actions never claim run ownership', () => {
  for (const action of [
    'listPages',
    'readPageOutline',
    'readPageSections',
    'readSource',
  ]) {
    assert.equal(isReadOnlyAction(action), true, action);
  }
  for (const action of [
    'editElementText',
    'reorderPageSections',
    'createPage',
    'writeSource',
  ]) {
    assert.equal(isReadOnlyAction(action), false, action);
  }
});

test('WDL-194: findMissingPackages ignores tsconfig path aliases and baseUrl targets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-194-'));
  fs.mkdirSync(path.join(dir, 'src/lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/components'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'alias-site', dependencies: { astro: '7.4.7' } }),
  );
  fs.writeFileSync(
    path.join(dir, 'tsconfig.json'),
    `{
      // JSONC comments and trailing commas are standard in Astro tsconfigs
      "extends": "astro/tsconfigs/strict",
      "compilerOptions": {
        "baseUrl": "src",
        "paths": {
          "@lib/*": ["lib/*"],
          "@components/*": ["components/*"],
        },
      },
    }`,
  );
  fs.writeFileSync(
    path.join(dir, 'src/lib/utils.ts'),
    'export const ok = true;\n',
  );
  fs.writeFileSync(
    path.join(dir, 'src/components/card.astro'),
    '<div>Card</div>\n',
  );
  fs.writeFileSync(
    path.join(dir, 'src/pages/index.astro'),
    `---
import { ok } from '@lib/utils';
import Card from '@components/card.astro';
import { helper } from 'lib/utils';
import { realMissing } from 'actually-missing-pkg';
---
<Card />
`,
  );
  assert.deepEqual(findMissingPackages(dir), ['actually-missing-pkg']);

  // Catch-all alias "*" must still flag missing packages when no local file resolves.
  const catchallDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-wdl-194-catchall-'),
  );
  fs.mkdirSync(path.join(catchallDir, 'src/lib'), { recursive: true });
  fs.mkdirSync(path.join(catchallDir, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(catchallDir, 'package.json'),
    JSON.stringify({ name: 'catchall-site', dependencies: { astro: '7.4.7' } }),
  );
  fs.writeFileSync(
    path.join(catchallDir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: {
          '*': ['src/*'],
        },
      },
    }),
  );
  fs.writeFileSync(
    path.join(catchallDir, 'src/lib/utils.ts'),
    'export const ok = true;\n',
  );
  fs.writeFileSync(
    path.join(catchallDir, 'src/pages/index.astro'),
    `---
import { ok } from 'lib/utils';
import nope from 'missing-package';
---
<p>{String(ok)}</p>
`,
  );
  assert.deepEqual(findMissingPackages(catchallDir), ['missing-package']);
});

await (async () => {
  const name =
    'WDL-215 & WDL-205: MCP rejects query code, rotates per session without disk file, and caps call log';
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-mcp-sec-'));
  const prevUd = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = ud;
  try {
    if (mcpModule.error) throw mcpModule.error;
    // Plant a legacy mcp-codes.json and ensure startMcpServer removes it and never persists a new one
    const legacyFile = path.join(ud, 'mcp-codes.json');
    fs.writeFileSync(
      legacyFile,
      JSON.stringify({ [sourceRoot]: 'stale-code' }),
    );

    const s1 = await mcpModule.startMcpServer({
      root: sourceRoot,
      siteName: 'Security Test',
      run: () => ({ ok: true }),
      readSelection: () => ({}),
      readDesign: () => ({}),
    });
    const code1 = s1.code;
    assert.equal(fs.existsSync(legacyFile), false);

    // Reject ?code= in query string
    const queryAttempt = await fetch(
      `${s1.url}?code=${encodeURIComponent(code1)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      },
    );
    assert.equal(queryAttempt.status, 401);

    // Cap recorded calls at 200
    for (let i = 0; i < 210; i += 1) {
      const res = await fetch(s1.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cauldron-code': code1,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: i + 10,
          method: 'tools/call',
          params: { name: 'list_pages', arguments: {} },
        }),
      });
      assert.equal(res.status, 200);
    }
    assert.equal(mcpModule.mcpCalls().length, 200);
    s1.close();

    // New server start rotates access code and clears prior calls
    const s2 = await mcpModule.startMcpServer({
      root: sourceRoot,
      siteName: 'Security Test',
      run: () => ({ ok: true }),
      readSelection: () => ({}),
      readDesign: () => ({}),
    });
    assert.notEqual(s2.code, code1);
    assert.equal(mcpModule.mcpCalls().length, 0);
    assert.equal(fs.existsSync(legacyFile), false);
    s2.close();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${name}: ${error.message}`);
  } finally {
    globalThis.__cauldronUserData = prevUd;
  }
})();

test('WDL-187: editCssRule matches whole selectors, replaces without duplicates, and stays inside Astro style blocks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-187-'));
  fs.mkdirSync(path.join(dir, 'src/styles'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const cssFile = path.join(dir, 'src/styles/main.css');
  fs.writeFileSync(
    cssFile,
    [
      '/* h1 { color: purple; } */',
      '.hero h1 {',
      '  color: blue;',
      '}',
      'h1 {',
      '  font-size: 2rem;',
      '  color: black',
      '}',
    ].join('\n'),
  );

  const r1 = editCssRule(
    dir,
    'src/styles/main.css',
    'h1',
    'color',
    '#b84b30',
    hashOf(fs.readFileSync(cssFile, 'utf8')),
  );
  assert.equal(r1.ok, true);
  const updatedCss = fs.readFileSync(cssFile, 'utf8');
  assert.ok(updatedCss.includes('/* h1 { color: purple; } */'));
  assert.ok(updatedCss.includes('.hero h1 {\n  color: blue;\n}'));
  const h1Block = updatedCss.slice(updatedCss.indexOf('\nh1 {'));
  assert.equal(h1Block.match(/\bcolor:/g)?.length, 1);
  assert.equal(h1Block.includes('color: black'), false);
  assert.ok(h1Block.includes('color: #b84b30;'));

  const astroFile = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(
    astroFile,
    '<main><h1>Hi</h1></main>\n<style>\n.hero h1 { color: blue; }\n</style>\n',
  );
  const r2 = editCssRule(
    dir,
    'src/pages/index.astro',
    'h1',
    'color',
    '#2a1712',
    hashOf(fs.readFileSync(astroFile, 'utf8')),
  );
  assert.equal(r2.ok, true);
  const updatedAstro = fs.readFileSync(astroFile, 'utf8');
  assert.ok(updatedAstro.includes('.hero h1 { color: blue; }'));
  assert.ok(
    updatedAstro.indexOf('h1 {\n  color: #2a1712;\n}') <
      updatedAstro.indexOf('</style>'),
  );

  // Quoted value without trailing semicolon + case-sensitive custom properties
  const edgeCss = path.join(dir, 'src/styles/edge.css');
  fs.writeFileSync(
    edgeCss,
    'h1 { font-family: "Arial" }\n:root { --Accent: red; --accent: blue; }\n',
  );
  const r3 = editCssRule(
    dir,
    'src/styles/edge.css',
    'h1',
    'color',
    'red',
    hashOf(fs.readFileSync(edgeCss, 'utf8')),
  );
  assert.equal(r3.ok, true);
  assert.ok(fs.readFileSync(edgeCss, 'utf8').includes('font-family: "Arial";'));
  const r4 = editCssRule(
    dir,
    'src/styles/edge.css',
    ':root',
    '--accent',
    'green',
    hashOf(fs.readFileSync(edgeCss, 'utf8')),
  );
  assert.equal(r4.ok, true);
  const finalEdge = fs.readFileSync(edgeCss, 'utf8');
  assert.ok(finalEdge.includes('--Accent: red;'));
  assert.ok(finalEdge.includes('--accent: green;'));
});

test('WDL-191 & WDL-197: PageOutline inserts token-based library pieces and LibraryPanel uses previewHtml', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-191-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cauldron'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cauldron/tokens.css'), ':root {}\n');
  const pageFile = path.join(dir, 'src/pages/index.astro');
  const initial =
    '---\nconst title = "Home";\n---\n<main>\n  <section>Existing</section>\n</main>\n';
  fs.writeFileSync(pageFile, initial);

  const res = insertPageSection(
    dir,
    '/',
    0,
    { pieceId: 'editorial-intro' },
    hashOf(initial),
  );
  assert.equal(res.ok, true);
  const written = fs.readFileSync(pageFile, 'utf8');
  assert.ok(written.includes('cauldron/tokens.css'));
  assert.ok(written.includes('var(--cauldron-'));
  assert.ok(written.includes('<section class="cauldron-editorial-intro">'));
  assert.equal(/\b(?:py-16|text-gray-600)\b/.test(written), false);

  const outlineSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/PageOutline.tsx'),
    'utf8',
  );
  assert.equal(/\b(?:py-16|py-24|text-gray-600)\b/.test(outlineSrc), false);

  const librarySrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/LibraryPanel.tsx'),
    'utf8',
  );
  assert.ok(librarySrc.includes('piece.previewHtml'));
  assert.equal(librarySrc.includes('renderStageVisual'), false);
});

test('inserting a piece next to an older copy adds only the missing shared parts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-shared-parts-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cauldron'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cauldron/tokens.css'), ':root {}\n');
  const pageFile = path.join(dir, 'src/pages/index.astro');
  // A Glow CTA inserted before the shared parts: its own CSS, no .c-btn.
  // (Glow CTA's markup is unchanged since, so this copy counts as styled.)
  const legacy =
    '---\n---\n<main>\n  <section class="cauldron-glow-cta"><a class="gc-primary" href="/contact/">Book</a></section>\n</main>\n\n<style>\n.cauldron-glow-cta.cauldron-glow-cta .gc-primary { padding: 13px 26px; }\n</style>\n';
  fs.writeFileSync(pageFile, legacy);
  const once = insertPageSection(
    dir,
    '/',
    0,
    { pieceId: 'glow-cta' },
    hashOf(legacy),
  );
  assert.equal(once.ok, true);
  const first = fs.readFileSync(pageFile, 'utf8');
  assert.ok(
    first.includes('.gc-primary { padding: 13px 26px; }'),
    'owner CSS kept',
  );
  assert.equal(
    first.split(
      '.cauldron-glow-cta.cauldron-glow-cta :where(.c-btn-primary:hover) {',
    ).length - 1,
    1,
    'the shared button rules are added once',
  );
  // The piece's full stylesheet is not appended a second time.
  assert.equal(first.includes('.gc-wrap'), false);
  const twice = insertPageSection(
    dir,
    '/',
    0,
    { pieceId: 'glow-cta' },
    hashOf(first),
  );
  assert.equal(twice.ok, true);
  assert.equal(
    fs
      .readFileSync(pageFile, 'utf8')
      .split(
        '.cauldron-glow-cta.cauldron-glow-cta :where(.c-btn-primary:hover) {',
      ).length - 1,
    1,
    'and never duplicated',
  );
});

test('#136 a redesigned piece next to an older copy brings its own stylesheet', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-revision-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cauldron'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cauldron/tokens.css'), ':root {}\n');
  const pageFile = path.join(dir, 'src/pages/index.astro');
  // A Woven cloth from before the redesign, with an owner edit in its CSS.
  const legacy =
    '---\n---\n<main>\n  <section class="cauldron-woven-cloth"><div class="box"><h2>Old</h2></div></section>\n</main>\n\n<style>\n.cauldron-woven-cloth.cauldron-woven-cloth .box { padding: 31px; }\n</style>\n';
  fs.writeFileSync(pageFile, legacy);
  const once = insertPageSection(
    dir,
    '/',
    0,
    { pieceId: 'woven-cloth' },
    hashOf(legacy),
  );
  assert.equal(once.ok, true);
  const first = fs.readFileSync(pageFile, 'utf8');
  assert.ok(
    first.includes('.box { padding: 31px; }'),
    'the older copy and its edit stay',
  );
  assert.match(
    first,
    /<section class="cauldron-woven-cloth-r2">/,
    'the new copy carries its revision',
  );
  assert.match(
    first,
    /\.cauldron-woven-cloth-r2\.cauldron-woven-cloth-r2 \.panel \{/,
    'the new markup arrives with its own panel rules',
  );
  // Inserting the same revision again adds markup, never a second stylesheet.
  const twice = insertPageSection(
    dir,
    '/',
    0,
    { pieceId: 'woven-cloth' },
    hashOf(first),
  );
  assert.equal(twice.ok, true);
  assert.equal(
    fs.readFileSync(pageFile, 'utf8').split('<style>').length,
    first.split('<style>').length,
    'the second copy adds markup, not another stylesheet',
  );
  // The older copy's selectors are on the base class, so none of them can
  // match the revised section (review: legacy grid and opacity rules leaked).
  const revised = fs.readFileSync(pageFile, 'utf8');
  const newSections = revised.match(/<section class="([^"]*)">/g) ?? [];
  for (const tag of newSections.filter((t) => t.includes('-r2')))
    assert.doesNotMatch(
      tag,
      /\bcauldron-woven-cloth(?!-r2)\b/,
      'a revised copy never carries the base class',
    );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('shared parts appended next to an older copy never outrank its own CSS', async () => {
  const { inlineLibraryPiece } = await import('../src/main/library.ts');
  const shared = inlineLibraryPiece('glow-cta').sharedCss;
  // Every part selector is wrapped in :where(), so the older copy's
  // .gc-kicker colour (and any owner edit) keeps winning.
  const parts = [
    ...shared.matchAll(/\.cauldron-glow-cta\.cauldron-glow-cta ([^{,]+)/g),
  ].map((m) => m[1].trim());
  assert.ok(parts.length >= 10);
  for (const part of parts)
    assert.match(part, /^:where\(\.c-[\w-]+[^)]*\)/, part);
  assert.match(shared, /:where\(\.c-kicker\)/);
  assert.match(shared, /:where\(\.c-btn-primary:hover\)/);
  assert.match(shared, /:where\(\.c-btn\[aria-disabled="true"\]\)/);
});

test('the primary button hover takes its direction from the label, not a lightness guess', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/main/library-primitives.ts'),
    'utf8',
  );
  assert.match(
    src,
    /--btn-away: oklch\(from var\(--btn-text, var\(--on-primary\)\) calc\(1 - l\) 0 0\)/,
  );
  assert.equal(src.includes('--off-primary'), false);
});

test('WDL-188: curated stock photos download in main with MIME extensions and safe collision handling', () => {
  assert.equal(extensionForImageMime('image/jpeg; charset=utf-8'), '.jpg');
  assert.equal(extensionForImageMime('image/png'), '.png');
  assert.equal(extensionForImageMime('image/webp'), '.webp');
  assert.equal(extensionForImageMime('text/html'), null);
  assert.equal(wdl188Results.pngRes.ok, true);
  assert.equal(wdl188Results.pngRes.relativePath, '/images/hero-shot.png');
  assert.equal(wdl188Results.secondPngRes.ok, true);
  assert.equal(
    wdl188Results.secondPngRes.relativePath,
    '/images/hero-shot-2.png',
  );
  assert.deepEqual(
    fs.readFileSync(path.join(wdl188Root, 'public/images/hero-shot.png')),
    Buffer.from([137, 80, 78, 71]),
  );
  assert.equal(wdl188Results.webpRes.ok, true);
  assert.equal(wdl188Results.webpRes.relativePath, '/images/hero-webp.webp');
  assert.equal(wdl188Results.badStatusRes.ok, false);
  assert.match(wdl188Results.badStatusRes.problem, /HTTP 404/);
  assert.equal(wdl188Results.htmlRes.ok, false);
  assert.match(wdl188Results.htmlRes.problem, /Expected an image response/);
  assert.equal(wdl188Results.httpSchemeRes.ok, false);
  const traySrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/AssetTray.tsx'),
    'utf8',
  );
  assert.ok(traySrc.includes('window.cauldron.saveStockPhoto'));
  assert.equal(traySrc.includes('fetch(photo.fullUrl)'), false);
});

test('WDL-206: index.html does not load Google Fonts stylesheets on startup', () => {
  const indexHtml = fs.readFileSync(
    path.join(process.cwd(), 'index.html'),
    'utf8',
  );
  assert.equal(/<link[^>]*fonts\.googleapis\.com/i.test(indexHtml), false);
  assert.equal(/<link[^>]*fonts\.gstatic\.com/i.test(indexHtml), false);
  const designSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/DesignPanel.tsx'),
    'utf8',
  );
  assert.ok(designSrc.includes('cauldron-specimen-fonts'));
  assert.ok(designSrc.includes('SPECIMEN_GOOGLE_FONTS_URL'));
});

test('WDL-210: preview view denies pop-up child windows and permission requests', () => {
  let windowOpenHandler = null;
  let permissionCheckHandler = null;
  let permissionRequestHandler = null;
  configurePreviewSecurity({
    setWindowOpenHandler(fn) {
      windowOpenHandler = fn;
    },
    session: {
      setPermissionCheckHandler(fn) {
        permissionCheckHandler = fn;
      },
      setPermissionRequestHandler(fn) {
        permissionRequestHandler = fn;
      },
    },
  });
  assert.deepEqual(windowOpenHandler({ url: 'https://example.com' }), {
    action: 'deny',
  });
  assert.equal(
    permissionCheckHandler({}, 'media', 'http://localhost:4321'),
    false,
  );
  let granted = true;
  permissionRequestHandler({}, 'geolocation', (allow) => {
    granted = allow;
  });
  assert.equal(granted, false);
});

test('WDL-208: main and renderer wire unhandledRejection and error surfacing visibly', () => {
  assert.equal(formatUnexpectedError(new Error('boom')), 'boom');
  assert.equal(formatUnexpectedError('plain failure'), 'plain failure');
  const handlers = new Map();
  const recorded = [];
  registerUnexpectedErrorHandlers(
    {
      on(event, fn) {
        handlers.set(event, fn);
      },
    },
    (kind, err) => recorded.push([kind, formatUnexpectedError(err)]),
  );
  assert.ok(handlers.has('uncaughtException'));
  assert.ok(handlers.has('unhandledRejection'));
  handlers.get('uncaughtException')(new Error('sync fail'));
  handlers.get('unhandledRejection')('async fail');
  assert.deepEqual(recorded, [
    ['error', 'sync fail'],
    ['unhandled rejection', 'async fail'],
  ]);
  const appSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/App.tsx'),
    'utf8',
  );
  assert.ok(appSrc.includes("'cauldron:problem'"));
  assert.ok(appSrc.includes("window.addEventListener('unhandledrejection'"));
  assert.equal(
    isEditorUiAvailable(
      { isDestroyed: () => false, webContents: { isCrashed: () => false } },
      false,
    ),
    true,
  );
  assert.equal(
    isEditorUiAvailable(
      { isDestroyed: () => false, webContents: { isCrashed: () => false } },
      true,
    ),
    false,
  );
  assert.equal(
    isEditorUiAvailable(
      { isDestroyed: () => false, webContents: { isCrashed: () => true } },
      false,
    ),
    false,
  );
});

test('WDL-229: startup editor IPC check allows top-level editor frame and gates pickMode until preview runs', () => {
  const mainFrame = { parent: null, frameTreeNodeId: 1 };
  const editor = { isDestroyed: () => false, mainFrame };
  assert.equal(isAuthorizedEditorIpc(editor, editor, mainFrame), true);
  // Frame wrapper re-creation sharing the top-level frameTreeNodeId still passes.
  assert.equal(
    isAuthorizedEditorIpc(editor, editor, { parent: null, frameTreeNodeId: 1 }),
    true,
  );
  // Child frames and preview webContents are always refused.
  assert.equal(
    isAuthorizedEditorIpc(editor, editor, {
      parent: mainFrame,
      frameTreeNodeId: 2,
    }),
    false,
  );
  assert.equal(isAuthorizedEditorIpc(editor, {}, mainFrame), false);
  assert.equal(
    isAuthorizedEditorIpc(
      { isDestroyed: () => true, mainFrame },
      editor,
      mainFrame,
    ),
    false,
  );
  const indexSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/main/index.ts'),
    'utf8',
  );
  assert.ok(
    indexSrc.indexOf('state.window = window;') <
      indexSrc.indexOf('void window.loadURL(rendererUrl)'),
  );
  const appSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/App.tsx'),
    'utf8',
  );
  assert.ok(appSrc.includes('if (!site || !preview.running) return;'));
});

test('WDL-216: astro outDir detection and site package-manager build config', () => {
  assert.equal(
    batchEResults.customOutDir,
    path.join(batchEResults.siteRoot, 'custom-out'),
  );
  const traversalDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-wdl216-traversal-'),
  );
  fs.writeFileSync(
    path.join(traversalDir, 'astro.config.mjs'),
    "export default { outDir: '../../escape' };\n",
    'utf8',
  );
  assert.equal(
    resolveAstroOutDir(traversalDir),
    path.join(traversalDir, 'dist'),
  );

  const pnpmDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-wdl216-pnpm-'),
  );
  fs.writeFileSync(path.join(pnpmDir, 'pnpm-lock.yaml'), '', 'utf8');
  const pnpmCfg = resolveSiteBuildConfig(pnpmDir, (t) =>
    t === 'pnpm' ? '/usr/local/bin/pnpm' : '/usr/bin/npm',
  );
  assert.equal(pnpmCfg.manager, 'pnpm');
  assert.deepEqual(pnpmCfg.args, ['run', 'build']);
  const pnpmFallbackCfg = resolveSiteBuildConfig(pnpmDir, (t) =>
    t === 'pnpm' ? null : '/usr/bin/npm',
  );
  assert.equal(pnpmFallbackCfg.manager, 'npm');
  assert.deepEqual(pnpmFallbackCfg.args, ['run', 'build']);

  assert.equal(batchEResults.buildAsyncRes.ok, true);
  assert.equal(
    batchEResults.buildAsyncRes.dist,
    path.join(batchEResults.siteRoot, 'custom-out'),
  );
  assert.equal(
    batchEResults.condResolvedDist,
    path.join(batchEResults.condRoot, 'dist'),
  );
  assert.equal(batchEResults.publicStillExists, true);

  const defineCfgDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-definecfg-'),
  );
  fs.writeFileSync(
    path.join(defineCfgDir, 'astro.config.mjs'),
    "export default defineConfig({ outDir: './out-dir', nested: { outDir: './ignored' } });\n",
    'utf8',
  );
  assert.equal(
    resolveAstroOutDir(defineCfgDir),
    path.join(defineCfgDir, 'out-dir'),
  );
});

test('WDL-204: async build, static export, and async git publish stay non-blocking', () => {
  assert.equal(batchEResults.exportAsyncRes.ok, true);
  assert.equal(
    batchEResults.exportAsyncRes.distPath,
    path.join(batchEResults.siteRoot, 'custom-out'),
  );
  assert.equal(batchEResults.repoBefore.isRepo, true);
  assert.ok(batchEResults.repoBefore.changes.length > 0);
  assert.equal(batchEResults.pubRes.ok, true);
  assert.equal(batchEResults.repoAfter.changes.length, 0);
});

test('WDL-200: npm fallback drops pnpm flags and package installer supports timeout and cancel', () => {
  const npmFallbackPlan = planMissingPackageInstall({
    setupManager: 'pnpm',
    packages: ['lucide-react'],
    storeDirOrUserData: '/tmp/user-data',
    resolveToolOverride: (t) => (t === 'pnpm' ? null : '/usr/bin/npm'),
  });
  assert.equal(npmFallbackPlan.ok, true);
  assert.equal(npmFallbackPlan.manager, 'npm');
  assert.equal(npmFallbackPlan.fallbackFrom, 'pnpm');
  assert.deepEqual(npmFallbackPlan.args, [
    'install',
    '--save',
    '--no-audit',
    '--no-fund',
    'lucide-react',
  ]);
  assert.ok(!npmFallbackPlan.args.includes('--store-dir'));
  assert.ok(!npmFallbackPlan.args.includes('--reporter=append-only'));
  assert.ok(!npmFallbackPlan.args.includes('add'));

  const pnpmPlan = planMissingPackageInstall({
    setupManager: 'pnpm',
    packages: ['lucide-react'],
    storeDirOrUserData: '/tmp/user-data',
    resolveToolOverride: () => '/usr/local/bin/pnpm',
  });
  assert.equal(pnpmPlan.ok, true);
  assert.equal(pnpmPlan.manager, 'pnpm');
  assert.ok(pnpmPlan.args.includes('add'));
  assert.ok(pnpmPlan.args.includes('--store-dir'));
  assert.ok(pnpmPlan.args.includes('--reporter=append-only'));

  assert.equal(batchEResults.timeoutRes.ok, false);
  assert.equal(batchEResults.timeoutRes.timedOut, true);
  assert.ok(batchEResults.timeoutRes.problem?.includes('timed out'));

  assert.equal(batchEResults.cancelRes.ok, false);
  assert.equal(batchEResults.cancelRes.cancelled, true);
  assert.ok(batchEResults.cancelRes.problem?.includes('cancelled'));
});

test('WDL-151: Cloudflare deploy never invents URLs, classifies auth vs non-auth errors, and avoids unasked wrangler.toml', () => {
  assert.equal(
    parseCloudflarePagesUrl('Visit https://demo-123.pages.dev/preview now'),
    'https://demo-123.pages.dev/preview',
  );
  assert.equal(parseCloudflarePagesUrl('Deployed without URL'), undefined);

  assert.equal(batchEResults.deployNoUrl.ok, true);
  assert.equal(batchEResults.deployNoUrl.url, undefined);
  assert.ok(
    batchEResults.deployNoUrl.note?.includes('check your Cloudflare dashboard'),
  );
  assert.equal(batchEResults.wranglerAfterNoOpt, false);

  assert.equal(batchEResults.deployWithUrl.ok, true);
  assert.equal(
    batchEResults.deployWithUrl.url,
    'https://batch-e-site.pages.dev',
  );

  assert.equal(batchEResults.deployProjectError.ok, false);
  assert.equal(batchEResults.deployProjectError.isAuthError, false);
  assert.ok(
    batchEResults.deployProjectError.problem?.includes('Project not found'),
  );

  const authFailure = classifyWranglerFailure(
    'Not logged in. Run wrangler login or set CLOUDFLARE_API_TOKEN',
    1,
  );
  assert.equal(authFailure.isAuthError, true);
  assert.ok(authFailure.problem.includes('Wrangler login'));

  const missingCli = classifyWranglerFailure(
    'npm error could not determine executable to run',
    1,
  );
  assert.equal(missingCli.isAuthError, false);
  assert.ok(missingCli.problem.includes('Wrangler CLI could not be found'));
});

test('WDL-190: starter templates use single cauldron/tokens.css, pass CSS token rules, and provide mobile menu', () => {
  const starterParent = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-wdl190-'),
  );
  const dirs = directions.DIRECTIONS;
  for (const tmpl of STARTER_TEMPLATES) {
    const dir =
      dirs.find((d) => d.id === tmpl.directionId) ??
      dirs.find((d) => d.id === 'long-lunch');
    assert.ok(dir, `direction exists for ${tmpl.id}`);
    const created = createProject({
      parent: starterParent,
      name: `Test ${tmpl.id}`,
      astroVersion: '5.0.0',
      template: tmpl.id,
    });
    assert.equal(created.ok, true, `createProject succeeded for ${tmpl.id}`);
    const siteDir = created.project.root;
    assert.equal(
      fs.existsSync(path.join(siteDir, 'cauldron/tokens.css')),
      true,
      `cauldron/tokens.css created for ${tmpl.id}`,
    );
    assert.equal(
      fs.existsSync(path.join(siteDir, 'src/styles/tokens.css')),
      false,
      `src/styles/tokens.css must not exist for ${tmpl.id}`,
    );

    const files = getTemplateFiles(tmpl.id, `Test ${tmpl.id}`);
    const baseAstro = files['src/layouts/Base.astro'];
    assert.ok(
      baseAstro.includes("import '../../cauldron/tokens.css'"),
      `${tmpl.id} Base.astro imports cauldron/tokens.css`,
    );
    assert.equal(
      baseAstro.includes('fonts.googleapis.com'),
      false,
      `${tmpl.id} Base.astro does not hardcode Google Fonts link`,
    );

    if (tmpl.id !== 'minimal') {
      assert.ok(
        baseAstro.includes('details class="mobile-nav"'),
        `${tmpl.id} Base.astro includes mobile disclosure menu`,
      );
      assert.ok(
        baseAstro.includes('aria-label="Menu"'),
        `${tmpl.id} Base.astro mobile toggle has accessible Menu label`,
      );
      assert.ok(
        baseAstro.includes('min-height: 44px'),
        `${tmpl.id} Base.astro mobile toggle meets 44px touch target`,
      );
      assert.ok(
        baseAstro.includes('Escape'),
        `${tmpl.id} Base.astro mobile menu closes on Escape`,
      );
      assert.ok(
        baseAstro.includes(':focus-visible'),
        `${tmpl.id} Base.astro includes visible focus ring`,
      );
      assert.ok(
        baseAstro.includes(':disabled'),
        `${tmpl.id} Base.astro includes disabled state styling`,
      );
    }

    for (const [rel, body] of Object.entries(files)) {
      assert.equal(
        /\sstyle=["']/.test(body),
        false,
        `${tmpl.id}:${rel} must not contain inline style="..." attributes`,
      );
      for (const css of tasteChange.styleBlocks(body)) {
        const findings = tasteChange.checkTasteOfCss(css, dir, '/');
        const failuresForFile = findings.filter((f) => f.status === 'fail');
        assert.equal(
          failuresForFile.length,
          0,
          `${tmpl.id}:${rel} failed CSS taste check: ${failuresForFile.map((f) => `${f.label} (${f.detail})`).join(', ')}`,
        );
      }
      // Every form control has an explicit <label for="..."> matching its id.
      const inputIds = [
        ...body.matchAll(/<(?:input|textarea)\b[^>]*\bid="([^"]+)"/g),
      ].map((m) => m[1]);
      for (const id of inputIds) {
        assert.ok(
          body.includes(`for="${id}"`),
          `${tmpl.id}:${rel} input#${id} must have a matching <label for="${id}">`,
        );
      }
    }
  }
});

test('WDL-235 & WDL-233: canonical contrast module shared cleanly and checkSite eliminates double contrast & slow waits', () => {
  assert.deepEqual(contrast.parseColour('hsl(0, 100%, 50%)'), {
    r: 255,
    g: 0,
    b: 0,
    a: 1,
  });
  assert.deepEqual(
    tasteChange.parseColour('hsl(120, 100%, 50%)'),
    contrast.parseColourTuple('hsl(120, 100%, 50%)'),
  );
  assert.equal(
    tasteChange.contrastRatio([42, 23, 18, 1], [255, 253, 247, 1]),
    contrast.contrastRatio('#2a1712', '#fffdf7'),
  );

  const tasteChangeSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/main/taste-change.ts'),
    'utf8',
  );
  assert.equal(tasteChangeSrc.includes('NAMED_COLOURS'), false);
  assert.equal(tasteChangeSrc.includes('function channel('), false);

  const tasteCheckSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/main/taste-check.ts'),
    'utf8',
  );
  assert.equal(tasteCheckSrc.includes('const lum ='), false);
  assert.equal(tasteCheckSrc.includes('__cauldronFocusContrast'), false);
  assert.equal(tasteCheckSrc.includes('setTimeout(resolve, 160)'), false);
  assert.equal(tasteCheckSrc.includes('setTimeout(resolve, 120)'), false);
  assert.ok(tasteCheckSrc.includes('requestAnimationFrame'));

  const qualitySrc = fs.readFileSync(
    path.join(process.cwd(), 'src/main/quality.ts'),
    'utf8',
  );
  assert.ok(qualitySrc.includes('includeContrast: false'));
  assert.ok(qualitySrc.includes('verifiedInteractionKeys'));
});

test('WDL-232: snapshot hashes files without holding site Buffers, skips build folders, and prunes unused blobs', () => {
  const { Runs, snapshot } = runsApi();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-w232-ud-'));
  const previousUserData = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = userData;
  try {
    const site = runSite('w232');
    fs.writeFileSync(
      path.join(site, 'src/pages/index.astro'),
      '<h1>Hello</h1>\n',
    );
    fs.writeFileSync(
      path.join(site, 'public/unchanged.png'),
      Buffer.from([1, 2, 3, 4]),
    );
    fs.writeFileSync(path.join(site, 'public/changed.png'), png);
    fs.mkdirSync(path.join(site, 'src/pages/build'), { recursive: true });
    fs.writeFileSync(
      path.join(site, 'src/pages/build/index.astro'),
      '<h1>Build guide</h1>\n',
    );
    fs.mkdirSync(path.join(site, 'public/out'), { recursive: true });
    fs.writeFileSync(path.join(site, 'public/out/image.png'), png);
    for (const dir of [
      'node_modules',
      'dist',
      '.git',
      '.astro',
      '.vercel',
      '.netlify',
      '.output',
      '.nuxt',
      '.next',
      '.svelte-kit',
      '.cache',
      'build',
      'out',
      '.turbo',
      'coverage',
      '.pnpm-store',
      '.tmp',
    ]) {
      fs.mkdirSync(path.join(site, dir), { recursive: true });
      fs.writeFileSync(path.join(site, dir, 'artifact.js'), 'ignored\n');
    }

    const snap = snapshot(site);
    assert.equal(typeof snap.files.get('src/pages/index.astro'), 'string');
    assert.equal(snap.files.get('src/pages/index.astro').length, 64);
    assert.ok(snap.files.has('src/pages/build/index.astro'));
    assert.ok(snap.files.has('public/out/image.png'));
    for (const key of snap.files.keys()) {
      assert.equal(
        key.includes('artifact.js'),
        false,
        `should skip build folder file: ${key}`,
      );
    }

    const runs = new Runs();
    const run = runs.start(site, 'claude', 'update changed.png only');
    const changedAfter = Buffer.concat([png, Buffer.from([9, 8])]);
    fs.writeFileSync(path.join(site, 'public/changed.png'), changedAfter);
    const finished = runs.finish(site, run.id);

    assert.equal('before' in finished.files[0], false);
    assert.equal('after' in finished.files[0], false);

    const siteHash = crypto
      .createHash('sha256')
      .update(Buffer.from(site))
      .digest('hex')
      .slice(0, 12);
    const blobsDir = path.join(userData, 'runs', siteHash, 'blobs');
    const keptBlobs = fs.readdirSync(blobsDir);
    assert.deepEqual(keptBlobs, [finished.files[0].beforeHash]);

    assert.deepEqual(runs.undo(site, run.id), { ok: true });
    assert.deepEqual(
      fs.readFileSync(path.join(site, 'public/changed.png')),
      png,
    );
    assert.deepEqual(fs.readdirSync(blobsDir), []);
  } finally {
    globalThis.__cauldronUserData = previousUserData;
  }
});

test('WDL-196: persisted runs and undo backups survive restart and UI copy is honest', () => {
  const { Runs } = runsApi();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-w196-ud-'));
  const previousUserData = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = userData;
  try {
    const site = runSite('w196');
    fs.writeFileSync(
      path.join(site, 'src/pages/index.astro'),
      '<h1>Start</h1>\n',
    );
    fs.writeFileSync(
      path.join(site, 'src/pages/gone.astro'),
      '<h1>Delete me</h1>\n',
    );

    const runs1 = new Runs();
    const run = runs1.start(site, 'codex', 'persist across quit');
    fs.writeFileSync(
      path.join(site, 'src/pages/index.astro'),
      '<h1>Edited</h1>\n',
    );
    fs.rmSync(path.join(site, 'src/pages/gone.astro'));
    fs.writeFileSync(
      path.join(site, 'src/pages/created.astro'),
      '<h1>Added</h1>\n',
    );
    runs1.finish(site, run.id);
    runs1.setComparison(run.id, {
      highlighted: [],
      cssChanges: [
        {
          file: 'src/styles/site.css',
          selector: '.hero',
          status: 'changed',
          label: 'Changed rule: .hero in src/styles/site.css',
        },
      ],
      otherPages: [{ file: 'src/pages/created.astro', page: '/created' }],
    });

    // Simulate app restart with a fresh Runs instance
    const runs2 = new Runs();
    const loaded = runs2.load(site);
    assert.equal(loaded.problem, null);
    assert.equal(loaded.runs.length, 1);
    assert.equal(loaded.runs[0].id, run.id);
    assert.equal(loaded.runs[0].cssChanges.length, 1);
    assert.equal(loaded.runs[0].otherPages[0].page, '/created');
    assert.equal(runs2.canUndo(site, run.id), true);

    assert.deepEqual(runs2.undo(site, run.id), { ok: true });
    assert.equal(
      fs.readFileSync(path.join(site, 'src/pages/index.astro'), 'utf8'),
      '<h1>Start</h1>\n',
    );
    assert.equal(
      fs.readFileSync(path.join(site, 'src/pages/gone.astro'), 'utf8'),
      '<h1>Delete me</h1>\n',
    );
    assert.equal(
      fs.existsSync(path.join(site, 'src/pages/created.astro')),
      false,
    );
    assert.equal(runs2.canUndo(site, run.id), false);

    // Crashed running record is persisted by start(), loads back as failed and non-undoable
    const crashRuns = new Runs();
    const crashed = crashRuns.start(site, 'claude', 'interrupted job');
    const afterCrash = new Runs();
    const loadedAfterCrash = afterCrash.load(site);
    assert.equal(loadedAfterCrash.problem, null);
    const loadedCrash = loadedAfterCrash.runs.find(
      (item) => item.id === crashed.id,
    );
    assert.equal(loadedCrash.status, 'failed');
    assert.match(loadedCrash.note, /Interrupted/);
    assert.equal(afterCrash.canUndo(site, crashed.id), false);

    // Damaged run JSON surfaces a problem and preserves existing backup blobs
    const nextRun = afterCrash.start(site, 'codex', 'valid undoable run');
    fs.writeFileSync(
      path.join(site, 'src/pages/index.astro'),
      '<h1>Changed again</h1>\n',
    );
    afterCrash.finish(site, nextRun.id);
    const siteHash = crypto
      .createHash('sha256')
      .update(Buffer.from(site))
      .digest('hex')
      .slice(0, 12);
    const siteRunDir = path.join(userData, 'runs', siteHash);
    const blobsBefore = fs.readdirSync(path.join(siteRunDir, 'blobs'));
    assert.equal(blobsBefore.length, 1);
    fs.writeFileSync(path.join(siteRunDir, 'corrupt.json'), '{ not json');
    const damagedLoad = new Runs().load(site);
    assert.match(damagedLoad.problem ?? '', /corrupt\.json/);
    assert.deepEqual(
      fs.readdirSync(path.join(siteRunDir, 'blobs')),
      blobsBefore,
      'incomplete load must never prune backup blobs',
    );

    const agentPanelSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/AgentPanel.tsx'),
      'utf8',
    );
    assert.equal(
      agentPanelSrc.includes('Every run is verified and can be undone cleanly'),
      false,
    );
  } finally {
    globalThis.__cauldronUserData = previousUserData;
  }
});

test('#72 reloading runs keeps direct edits and never fails a live run', () => {
  const { Runs } = runsApi();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-72-ud-'));
  const previousUserData = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = userData;
  try {
    const site = runSite('72');
    const page = path.join(site, 'src/pages/index.astro');
    fs.writeFileSync(page, '<h1>Start</h1>\n');
    const siteHash = crypto
      .createHash('sha256')
      .update(Buffer.from(site))
      .digest('hex')
      .slice(0, 12);
    const siteRunDir = path.join(userData, 'runs', siteHash);

    // A finished run with direct edits keeps them after a restart.
    const first = new Runs();
    const done = first.start(site, 'claude', 'edit the page');
    fs.writeFileSync(page, '<h1>Edited</h1>\n');
    first.finish(site, done.id);
    const recordPath = path.join(siteRunDir, `${done.id}.json`);
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    record.directEdits = ['src/pages/index.astro', 42];
    fs.writeFileSync(recordPath, JSON.stringify(record));
    const reloaded = new Runs().load(site);
    assert.deepEqual(
      reloaded.runs.find((item) => item.id === done.id).directEdits,
      ['src/pages/index.astro'],
    );

    // A run still going in this session is not rewritten as failed on disk.
    const live = new Runs();
    const running = live.start(site, 'claude', 'still working');
    const runningPath = path.join(siteRunDir, `${running.id}.json`);
    const loaded = live.load(site);
    assert.equal(loaded.problem, null);
    assert.equal(
      loaded.runs.find((item) => item.id === running.id).status,
      'running',
    );
    assert.equal(
      JSON.parse(fs.readFileSync(runningPath, 'utf8')).status,
      'running',
      'loading must not overwrite a live run record as failed',
    );
  } finally {
    globalThis.__cauldronUserData = previousUserData;
  }
});

await (async () => {
  const compareMod = await import('../src/main/compare.ts');
  test('WDL-161: CSS rule diffs, deleted files, and other changed pages work cleanly', () => {
    const cssChanges = compareMod.collectCssRuleChanges([
      {
        file: '/tmp/site/src/styles/main.css',
        before:
          '.hero { color: red; }\n.old { opacity: 0.5; }\n@media (min-width: 768px) { .grid { gap: 12px; } }',
        after:
          '.hero { color: blue; }\n.added { padding: 8px; }\n@media (min-width: 768px) { .grid { gap: 24px; } }',
      },
      {
        file: '/tmp/site/src/pages/about.astro',
        before:
          '---\nconst msg = "<style>.fake { color: red; }</style>";\n---\n<style>.card { color: red; &:hover { opacity: 0.5; } border: 1px solid #ccc; }</style>',
        after:
          '---\nconst msg = "<style>.fake { color: blue; }</style>";\n---\n<style>.card { color: blue; &:hover { opacity: 0.5; } border: 2px solid #000; }</style>',
      },
      {
        file: '/tmp/site/src/styles/nested.css',
        before: '.panel { color: red; &:hover { opacity: 0.5; } }',
        after: '.panel { color: blue; &:hover { opacity: 0.5; } }',
      },
    ]);

    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/styles/main.css' &&
          c.selector === '.hero' &&
          c.status === 'changed',
      ),
    );
    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/styles/main.css' &&
          c.selector === '.added' &&
          c.status === 'added',
      ),
    );
    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/styles/main.css' &&
          c.selector === '.old' &&
          c.status === 'removed',
      ),
    );
    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/styles/main.css' &&
          c.selector.includes('@media (min-width: 768px)') &&
          c.selector.includes('.grid') &&
          c.status === 'changed',
      ),
    );
    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/pages/about.astro' &&
          c.selector === '.card' &&
          c.status === 'changed',
      ),
    );
    assert.ok(
      cssChanges.some(
        (c) =>
          c.file === 'src/styles/nested.css' &&
          c.selector === '.panel' &&
          c.status === 'changed',
      ),
    );
    assert.equal(
      cssChanges.some((c) => c.selector === '.fake'),
      false,
      'must ignore style strings inside Astro frontmatter',
    );

    const othersFromHome = compareMod.otherChangedPages(
      [
        { file: 'src/pages/index.astro', status: 'changed' },
        { file: 'src/pages/about.astro', status: 'changed' },
        { file: 'src/pages/blog/post.astro', status: 'added' },
        { file: 'src/pages/removed.astro', status: 'removed' },
        { file: 'src/pages/[slug].astro', status: 'changed' },
      ],
      'http://127.0.0.1:4321/',
    );
    assert.deepEqual(othersFromHome, [
      { file: 'src/pages/about.astro', page: '/about' },
      { file: 'src/pages/blog/post.astro', page: '/blog/post' },
    ]);

    const othersFromAbout = compareMod.otherChangedPages(
      [
        { file: 'src/pages/index.astro', status: 'changed' },
        { file: 'src/pages/about.astro', status: 'changed' },
      ],
      'http://127.0.0.1:4321/about/',
    );
    assert.deepEqual(othersFromAbout, [
      { file: 'src/pages/index.astro', page: '/' },
    ]);
  });

  await (async () => {
    const { mergeProblemMessages } = await import('../src/problems.ts');
    test('WDL-252: mergeProblemMessages keeps distinct simultaneous errors', () => {
      assert.equal(mergeProblemMessages(null, null), null);
      assert.equal(
        mergeProblemMessages(null, 'Saved edits could not be read.'),
        'Saved edits could not be read.',
      );
      assert.equal(
        mergeProblemMessages(
          'Saved edits could not be read.',
          'Saved edits could not be read.',
        ),
        'Saved edits could not be read.',
      );
      assert.equal(
        mergeProblemMessages(
          'Saved edits could not be read.',
          'The design setting could not be read.',
        ),
        'Saved edits could not be read. The design setting could not be read.',
      );
    });

    const netMod = await import('node:net');
    const cpMod = await import('node:child_process');
    const siteMod = await import('../src/main/site.ts');

    const busyServer = netMod.default.createServer();
    await new Promise((resolve) =>
      busyServer.listen(0, '127.0.0.1', () => resolve(undefined)),
    );
    const busyAddr = busyServer.address();
    const busyPort =
      busyAddr && typeof busyAddr === 'object' ? busyAddr.port : 0;
    try {
      const picked = await siteMod.findFreePort(busyPort);
      test('WDL-248: findFreePort falls back when preferred port is busy', () => {
        assert.ok(picked > 0 && picked !== busyPort);
      });
    } finally {
      await new Promise((resolve) =>
        busyServer.close(() => resolve(undefined)),
      );
    }

    const freeCheckPort = await siteMod.findFreePort(0);
    const keptPreferred = await siteMod.findFreePort(freeCheckPort);
    test('WDL-248: findFreePort keeps free preferred port', () => {
      assert.equal(keptPreferred, freeCheckPort);
    });

    const prevUserData = globalThis.__cauldronUserData;
    const orphanUserData = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-orphan-ud-'),
    );
    globalThis.__cauldronUserData = orphanUserData;
    const fakeSiteRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-orphan-site-'),
    );
    const otherSiteRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'cauldron-other-site-'),
    );

    const isAlive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };

    const spawnDummy = (args, cwd = orphanUserData) =>
      cpMod.spawn(
        process.execPath,
        ['-e', 'setTimeout(() => {}, 30000)', '--', ...args],
        { cwd, stdio: 'ignore' },
      );

    const orphanChild = spawnDummy(
      [
        path.join(fakeSiteRoot, 'node_modules/.bin/astro'),
        'dev',
        '--host',
        '127.0.0.1',
        '--port',
        '49123',
      ],
      fakeSiteRoot,
    );
    const otherSiteAstroChild = spawnDummy(
      [
        path.join(otherSiteRoot, 'node_modules/.bin/astro'),
        'dev',
        '--host',
        '127.0.0.1',
        '--port',
        '49123',
      ],
      otherSiteRoot,
    );
    const unrelatedChild = spawnDummy(['unrelated-tool', fakeSiteRoot]);
    const staleStartChild = spawnDummy(
      [
        path.join(fakeSiteRoot, 'node_modules/.bin/astro'),
        'dev',
        '--host',
        '127.0.0.1',
        '--port',
        '49125',
      ],
      fakeSiteRoot,
    );

    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.ok(
        orphanChild.pid &&
          otherSiteAstroChild.pid &&
          unrelatedChild.pid &&
          staleStartChild.pid,
      );
      siteMod.recordDevServerPid(orphanChild.pid, fakeSiteRoot, 49123);
      siteMod.recordDevServerPid(otherSiteAstroChild.pid, fakeSiteRoot, 49123);
      siteMod.recordDevServerPid(unrelatedChild.pid, fakeSiteRoot, 49123);
      siteMod.recordDevServerPid(staleStartChild.pid, fakeSiteRoot, 49125);

      const trackedFile = path.join(orphanUserData, 'preview-servers.json');
      const entries = JSON.parse(fs.readFileSync(trackedFile, 'utf8'));
      const tampered = entries.map((entry) =>
        entry.pid === staleStartChild.pid
          ? {
              ...entry,
              startedAt: Date.now() - 600_000,
              processStart: 'Thu Jan 01 00:00:00 1970',
            }
          : entry,
      );
      fs.writeFileSync(trackedFile, JSON.stringify(tampered, null, 2));

      const cleanedCount = await siteMod.cleanupOrphanedDevServers();
      await new Promise((resolve) => setTimeout(resolve, 100));
      test('WDL-248: only verified orphaned Astro server for the site is stopped', () => {
        assert.equal(cleanedCount, 1);
        assert.equal(isAlive(orphanChild.pid), false);
        assert.equal(isAlive(otherSiteAstroChild.pid), true);
        assert.equal(isAlive(unrelatedChild.pid), true);
        assert.equal(isAlive(staleStartChild.pid), true);
        const stored = JSON.parse(fs.readFileSync(trackedFile, 'utf8'));
        assert.deepEqual(stored, []);
      });
    } finally {
      for (const child of [
        orphanChild,
        otherSiteAstroChild,
        unrelatedChild,
        staleStartChild,
      ]) {
        try {
          child.kill('SIGKILL');
        } catch {}
      }
      globalThis.__cauldronUserData = prevUserData;
      fs.rmSync(orphanUserData, { recursive: true, force: true });
      fs.rmSync(fakeSiteRoot, { recursive: true, force: true });
      fs.rmSync(otherSiteRoot, { recursive: true, force: true });
    }
  })();
})();

await (async () => {
  const { isCodexProcessArgs } = await import('../src/main/e2e.ts');
  const { default: mainViteConfig } = await import('../vite.main.config.mts');

  test('no binary zip archives are tracked under docs', () => {
    const zips = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith('.zip'))
          zips.push(path.relative(process.cwd(), full));
      }
    };
    walk(path.join(process.cwd(), 'docs'));
    assert.deepEqual(zips, []);
  });

  test('WDL-237: declarations.d.ts derives CauldronApi from preload.ts without duplication', () => {
    const declarations = fs.readFileSync(
      path.join(process.cwd(), 'src/declarations.d.ts'),
      'utf8',
    );
    assert.match(declarations, /import\(['"]\.\/preload['"]\)\.CauldronApi/);
    assert.equal(
      /\b(?:type|interface)\s+CauldronApi\s*=\s*\{/.test(declarations),
      false,
    );
  });

  test('WDL-238: main Vite config gates __CAULDRON_E2E__ behind serve or CAULDRON_BUNDLE_E2E=1', () => {
    const prev = process.env.CAULDRON_BUNDLE_E2E;
    try {
      delete process.env.CAULDRON_BUNDLE_E2E;
      const prodDefault = mainViteConfig({
        command: 'build',
        mode: 'production',
      });
      const devDefault = mainViteConfig({
        command: 'serve',
        mode: 'development',
      });
      process.env.CAULDRON_BUNDLE_E2E = '1';
      const prodOptIn = mainViteConfig({
        command: 'build',
        mode: 'production',
      });
      assert.equal(prodDefault.define?.__CAULDRON_E2E__, 'false');
      assert.equal(devDefault.define?.__CAULDRON_E2E__, 'true');
      assert.equal(prodOptIn.define?.__CAULDRON_E2E__, 'true');
    } finally {
      if (prev === undefined) delete process.env.CAULDRON_BUNDLE_E2E;
      else process.env.CAULDRON_BUNDLE_E2E = prev;
    }
  });

  test('WDL-253: isCodexProcessArgs distinguishes real codex processes from helper flags', () => {
    assert.equal(isCodexProcessArgs('codex exec --json'), true);
    assert.equal(
      isCodexProcessArgs(
        '/opt/homebrew/bin/codex exec --sandbox workspace-write',
      ),
      true,
    );
    assert.equal(
      isCodexProcessArgs('/usr/local/bin/node /opt/homebrew/bin/codex exec'),
      true,
    );
    assert.equal(
      isCodexProcessArgs(
        '/usr/local/bin/node /opt/homebrew/lib/node_modules/@openai/codex/bin/codex.js exec',
      ),
      true,
    );
    assert.equal(
      isCodexProcessArgs('/bin/sh /tmp/cauldron-codex-1/codex'),
      true,
    );
    assert.equal(
      isCodexProcessArgs(
        'Cauldron Helper (GPU) --type=gpu-process --user-data-dir=/tmp/codex --no-sandbox',
      ),
      false,
    );
    assert.equal(
      isCodexProcessArgs(
        '/Applications/Cauldron.app/Contents/MacOS/Cauldron --user-data-dir=/tmp/ud-codex',
      ),
      false,
    );
    assert.equal(isCodexProcessArgs('node /tmp/smoke.mjs /tmp/codex'), false);
    assert.equal(isCodexProcessArgs(''), false);
  });

  test('WDL-253: runQualityFeedbackTest normalizes whitespace without stripping s', () => {
    const e2eSource = fs.readFileSync(
      path.join(process.cwd(), 'src/main/e2e.ts'),
      'utf8',
    );
    assert.equal(
      e2eSource.includes(
        ".replace(/[➤✳←→]/g, '').replace(/\\\\s+/g, ' ').trim()",
      ),
      true,
    );
    assert.equal(e2eSource.includes('.replace(/s+/g,'), false);
  });
})();

await (async () => {
  const { createProject } = await import('../src/main/projects.ts');
  const { CURATED_STOCK_PHOTOS, getCuratedPhotos } =
    await import('../src/main/assets.ts');

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-wdl-batch-'));
  try {
    const withPnpmParent = path.join(tmpBase, 'with-pnpm');
    const npmOnlyParent = path.join(tmpBase, 'npm-only');
    fs.mkdirSync(withPnpmParent, { recursive: true });
    fs.mkdirSync(npmOnlyParent, { recursive: true });

    const createdPnpm = createProject({
      parent: withPnpmParent,
      name: 'Pnpm Site',
      astroVersion: '7.4.7',
      resolveToolOverride: (t) => (t === 'pnpm' ? '/usr/local/bin/pnpm' : null),
    });
    const createdNpm = createProject({
      parent: npmOnlyParent,
      name: 'Npm Fallback Site',
      astroVersion: '7.4.7',
      resolveToolOverride: (t) => (t === 'npm' ? '/usr/bin/npm' : null),
    });

    assert.equal('ok' in createdPnpm && createdPnpm.ok, true);
    assert.equal('ok' in createdNpm && createdNpm.ok, true);
    const npmRoot = createdNpm.project.root;
    const fakeNpmBin = path.join(tmpBase, 'fake-npm');
    const argvLog = path.join(tmpBase, 'fake-npm-args.json');
    fs.writeFileSync(
      fakeNpmBin,
      `#!${process.execPath}\nconst fs = require('node:fs');\nfs.writeFileSync(${JSON.stringify(argvLog)}, JSON.stringify(process.argv.slice(2)));\n`,
      { mode: 0o755 },
    );
    const legacyPnpmRoot = path.join(tmpBase, 'legacy-pnpm');
    fs.mkdirSync(legacyPnpmRoot, { recursive: true });
    fs.writeFileSync(
      path.join(legacyPnpmRoot, 'package.json'),
      JSON.stringify({ name: 'legacy', packageManager: 'pnpm@10.34.2' }),
      'utf8',
    );
    const prepUpdates = [];
    await new Promise((resolve) => {
      prepareDependencies({
        root: legacyPnpmRoot,
        storeDir: path.join(tmpBase, 'store'),
        resolveToolOverride: (t) => (t === 'npm' ? fakeNpmBin : null),
        onUpdate: (update) => {
          prepUpdates.push(update);
          if (update.type === 'done') resolve(undefined);
        },
      });
    });

    test('WDL-201: new projects choose pnpm when available and fall back to npm cleanly', () => {
      const pnpmPkg = JSON.parse(
        fs.readFileSync(
          path.join(createdPnpm.project.root, 'package.json'),
          'utf8',
        ),
      );
      const npmPkg = JSON.parse(
        fs.readFileSync(path.join(npmRoot, 'package.json'), 'utf8'),
      );
      assert.equal(createdPnpm.project.packageManager, 'pnpm');
      assert.match(pnpmPkg.packageManager, /^pnpm@/);
      assert.equal(createdNpm.project.packageManager, 'npm');
      assert.equal('packageManager' in npmPkg, false);
      const setup = detectDependencySetup(npmRoot);
      assert.equal(setup.manager, 'npm');
      assert.equal(setup.conflict, null);

      const fallbackPlan = planPrepareDependencies({
        setup: {
          manager: 'pnpm',
          lockfile: null,
          hasNodeModules: false,
          hasAstroBin: false,
          conflict: null,
        },
        storeDir: '/tmp/store',
        resolveToolOverride: (t) => (t === 'npm' ? '/usr/bin/npm' : null),
      });
      assert.equal(fallbackPlan.ok, true);
      assert.equal(fallbackPlan.manager, 'npm');
      assert.equal(fallbackPlan.fallbackFrom, 'pnpm');
      assert.deepEqual(fallbackPlan.args, [
        'install',
        '--no-audit',
        '--no-fund',
      ]);

      const missingPlan = planPrepareDependencies({
        setup: {
          manager: 'pnpm',
          lockfile: null,
          hasNodeModules: false,
          hasAstroBin: false,
          conflict: null,
        },
        resolveToolOverride: () => null,
      });
      assert.equal(missingPlan.ok, false);
      assert.match(missingPlan.problem, /pnpm could not be found/);
      assert.match(missingPlan.detail, /nodejs\.org/i);

      assert.equal(prepUpdates.at(-1)?.type, 'done');
      assert.equal(prepUpdates.at(-1)?.ok, true);
      assert.deepEqual(JSON.parse(fs.readFileSync(argvLog, 'utf8')), [
        'install',
        '--no-audit',
        '--no-fund',
      ]);
    });

    test('WDL-189: unverified stock photo credits removed and Tray shows COMING SOON', () => {
      assert.deepEqual(CURATED_STOCK_PHOTOS, []);
      assert.deepEqual(getCuratedPhotos(), []);
      const assetsSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/main/assets.ts'),
        'utf8',
      );
      assert.equal(assetsSrc.includes('unsplash.com/photos/'), false);
      const traySrc = fs.readFileSync(
        path.join(process.cwd(), 'src/components/AssetTray.tsx'),
        'utf8',
      );
      assert.equal(traySrc.includes('COMING SOON'), true);
      assert.equal(traySrc.includes('public/images/'), true);
    });

    test('WDL-153: release version matches the README download name, unsigned release docs, and research cleanup', () => {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'),
      );
      assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
      assert.equal(pkg.license, 'MIT');
      assert.equal(
        fs.existsSync(path.join(process.cwd(), 'originalresearch')),
        false,
      );
      assert.equal(
        fs.existsSync(
          path.join(
            process.cwd(),
            'docs/rescue/reference-upload-manifest.json',
          ),
        ),
        false,
      );
      const readme = fs.readFileSync(
        path.join(process.cwd(), 'README.md'),
        'utf8',
      );
      // The README names the zip a release must ship, so a version bump that
      // forgets the download path fails here instead of shipping a dead link.
      assert.equal(
        readme.includes(`Cauldron-darwin-arm64-${pkg.version}.zip`),
        true,
      );
      assert.equal(readme.includes('Open Anyway'), true);
      // The lockfile carries the version twice; both must move with the bump.
      const lock = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), 'package-lock.json'), 'utf8'),
      );
      assert.equal(lock.version, pkg.version, 'package-lock.json version');
      assert.equal(
        lock.packages?.['']?.version,
        pkg.version,
        'package-lock.json packages[""].version',
      );
    });

    test('WDL-198: Publishing removes fake Mac download bar and macBuild IPC', () => {
      const publishPanel = fs.readFileSync(
        path.join(process.cwd(), 'src/components/PublishPanel.tsx'),
        'utf8',
      );
      const publishingMain = fs.readFileSync(
        path.join(process.cwd(), 'src/main/publishing.ts'),
        'utf8',
      );
      assert.equal(publishPanel.includes('mac-download-fullwidth-bar'), false);
      assert.equal(publishPanel.includes('window.cauldron.macBuild'), false);
      assert.equal(publishingMain.includes('macBuildInfo'), false);
    });

    test('WDL-220: Agent panel removes outside-agent connection details and preload mcpInfo', () => {
      const agentPanel = fs.readFileSync(
        path.join(process.cwd(), 'src/components/AgentPanel.tsx'),
        'utf8',
      );
      const preload = fs.readFileSync(
        path.join(process.cwd(), 'src/preload.ts'),
        'utf8',
      );
      assert.equal(agentPanel.includes('mcp-outside-connect'), false);
      assert.equal(agentPanel.includes('window.cauldron.mcpInfo'), false);
      assert.equal(preload.includes('mcpInfo'), false);
    });

    test('WDL-239: App menu omits View Reload and Toggle Developer Tools while keeping GitHub link', () => {
      const appMenu = fs.readFileSync(
        path.join(process.cwd(), 'src/app-menu.ts'),
        'utf8',
      );
      assert.equal(appMenu.includes("role: 'reload'"), false);
      assert.equal(appMenu.includes("role: 'toggleDevTools'"), false);
      assert.equal(appMenu.includes('Cauldron on GitHub'), true);
    });

    test('WDL-218: staged v1screenshots folder is removed', () => {
      assert.equal(
        fs.existsSync(path.join(process.cwd(), 'v1screenshots')),
        false,
      );
    });

    test('WDL-219: GLOSSARY aligns Site/Project and Starter template with product wording', () => {
      const glossary = fs.readFileSync(
        path.join(process.cwd(), 'GLOSSARY.md'),
        'utf8',
      );
      assert.equal(glossary.includes('**Site / Project**'), true);
      assert.equal(glossary.includes('**Starter template**'), true);
      assert.equal(glossary.includes('_Avoid_: Project'), false);
      assert.equal(glossary.includes('templates'), false);
    });

    test('WDL-234: pre-commit hook runs npm run check and skips npm run smoke', () => {
      const hook = fs.readFileSync(
        path.join(process.cwd(), '.githooks/pre-commit'),
        'utf8',
      );
      assert.equal(hook.includes('npm run check'), true);
      assert.equal(hook.includes('npm run smoke'), false);
    });

    test('WDL-159: Runs.finish tracks directEdits outside checked MCP actions while preserving undo', () => {
      const runsDir = path.join(tmpBase, 'wdl-159-runs');
      fs.mkdirSync(path.join(runsDir, 'src/pages'), { recursive: true });
      fs.mkdirSync(path.join(runsDir, 'src/styles'), { recursive: true });
      fs.writeFileSync(
        path.join(runsDir, 'src/pages/index.astro'),
        '<h1>v1</h1>\n',
      );
      fs.writeFileSync(
        path.join(runsDir, 'src/styles/main.css'),
        'body { color: #111; }\n',
      );
      const runs = new Runs();
      const r1 = runs.start(runsDir, 'codex', 'Mixed edits');
      fs.writeFileSync(
        path.join(runsDir, 'src/pages/index.astro'),
        '<h1>v2</h1>\n',
      );
      fs.writeFileSync(
        path.join(runsDir, 'src/styles/main.css'),
        'body { color: #222; }\n',
      );
      const finished1 = runs.finish(runsDir, r1.id, {
        claimed: ['src/pages/index.astro', 'src/styles/main.css'],
        checkedFiles: {
          'src/pages/index.astro': hashOf('<h1>v2</h1>\n'),
        },
      });
      assert.deepEqual(finished1?.directEdits, ['src/styles/main.css']);
      assert.equal(runs.canUndo(runsDir, r1.id), true);

      const r2 = runs.start(runsDir, 'codex', 'Checked edit only');
      fs.writeFileSync(
        path.join(runsDir, 'src/pages/index.astro'),
        '<h1>v3</h1>\n',
      );
      const finished2 = runs.finish(runsDir, r2.id, {
        claimed: ['src/pages/index.astro'],
        checkedFiles: {
          'src/pages/index.astro': hashOf('<h1>v3</h1>\n'),
        },
      });
      assert.equal(finished2?.directEdits, undefined);

      // Codex P2: checked MCP edit followed by direct overwrite on the same file
      const r3 = runs.start(runsDir, 'codex', 'Checked then overwritten');
      fs.writeFileSync(
        path.join(runsDir, 'src/pages/index.astro'),
        '<h1>v3-direct-overwrite</h1>\n',
      );
      const finished3 = runs.finish(runsDir, r3.id, {
        claimed: ['src/pages/index.astro'],
        checkedFiles: {
          'src/pages/index.astro': hashOf('<h1>v3-mcp-only</h1>\n'),
        },
      });
      assert.deepEqual(finished3?.directEdits, ['src/pages/index.astro']);
    });

    const cfSiteRoot = path.join(tmpBase, 'wdl-241-cf');
    fs.mkdirSync(path.join(cfSiteRoot, 'src/pages'), { recursive: true });
    fs.writeFileSync(
      path.join(cfSiteRoot, 'astro.config.mjs'),
      'export default {};\n',
    );
    fs.writeFileSync(
      path.join(cfSiteRoot, 'src/pages/index.astro'),
      '<h1>Hi</h1>\n',
    );
    fs.writeFileSync(
      path.join(cfSiteRoot, 'package.json'),
      JSON.stringify({
        name: 'wdl-241-cf',
        scripts: {
          build:
            "node -e \"const fs=require('node:fs'); fs.mkdirSync('dist',{recursive:true}); fs.writeFileSync('dist/index.html','<h1>Hi</h1>');\"",
        },
      }),
    );
    const cfCalls = [];
    const cfAutoCreateRes = await deployCloudflarePagesAsync(
      cfSiteRoot,
      'wdl-241-new-site',
      {
        runner: async (_cmd, args) => {
          cfCalls.push(args);
          if (cfCalls.length === 1) {
            return {
              status: 1,
              stdout: '',
              stderr:
                '✘ [ERROR] This command cannot be run in a non-interactive context',
            };
          }
          if (cfCalls.length === 2) {
            return { status: 0, stdout: 'Created project', stderr: '' };
          }
          return {
            status: 0,
            stdout:
              'Deployment complete! Take a peek over at https://wdl-241-new-site.pages.dev\n',
            stderr: '',
          };
        },
      },
    );
    test('WDL-241: deployCloudflarePagesAsync creates missing Pages project and retries deploy with --branch main', () => {
      assert.equal(
        cfAutoCreateRes.ok,
        true,
        `${cfAutoCreateRes.problem ?? ''}\n${cfAutoCreateRes.log ?? ''}`,
      );
      assert.equal(cfAutoCreateRes.url, 'https://wdl-241-new-site.pages.dev');
      assert.equal(cfCalls.length, 3);
      assert.equal(cfCalls[0].includes('--branch'), true);
      assert.equal(cfCalls[0].includes('main'), true);
      assert.equal(cfCalls[1].includes('create'), true);
      assert.equal(cfCalls[1].includes('--production-branch'), true);
      assert.equal(cfCalls[2].includes('--branch'), true);
    });

    let cfCreateFailStep = 0;
    const cfCreateAuthFailRes = await deployCloudflarePagesAsync(
      cfSiteRoot,
      'wdl-241-auth-fail',
      {
        runner: async () => {
          cfCreateFailStep += 1;
          if (cfCreateFailStep === 1) {
            return {
              status: 1,
              stdout: '',
              stderr:
                '✘ [ERROR] This command cannot be run in a non-interactive context',
            };
          }
          return {
            status: 1,
            stdout: '',
            stderr:
              '✘ [ERROR] Not logged in. Run wrangler login or set CLOUDFLARE_API_TOKEN',
          };
        },
      },
    );
    test('WDL-241: failed project create surfaces create failure and auth guidance', () => {
      assert.equal(cfCreateAuthFailRes.ok, false);
      assert.equal(cfCreateAuthFailRes.isAuthError, true);
      assert.ok(cfCreateAuthFailRes.problem?.includes('Wrangler login'));
    });

    test('L11: slugForSite strips leading/trailing hyphens for folder names starting with -, _, or whitespace', () => {
      assert.equal(slugForSite('/tmp/-my-site'), 'my-site');
      assert.equal(slugForSite('/tmp/_preview_app_'), 'preview-app');
      assert.equal(slugForSite('/tmp/  spaced site  '), 'spaced-site');
      assert.equal(slugForSite('/tmp/---'), 'cauldron-site');
      assert.equal(slugForSite('/tmp/___'), 'cauldron-site');
      assert.equal(slugForSite('/tmp/   '), 'cauldron-site');
      assert.equal(slugForSite('/tmp/-ignored', 'My Site'), 'my-site');
    });

    const { computePreviewBounds } = await import('../src/preview-viewport.ts');
    test('WDL-173: computePreviewBounds centers 768px tablet and 375px phone inside stage and clamps narrow windows', () => {
      const wideStage = { left: 320, top: 84, width: 900, height: 700 };
      assert.deepEqual(computePreviewBounds(wideStage, 'desktop'), {
        x: 320,
        y: 84,
        width: 900,
        height: 700,
      });
      assert.deepEqual(computePreviewBounds(wideStage, 'tablet'), {
        x: 386,
        y: 84,
        width: 768,
        height: 700,
      });
      assert.deepEqual(computePreviewBounds(wideStage, 'phone'), {
        x: 583,
        y: 84,
        width: 375,
        height: 700,
      });
      const narrowStage = { left: 100, top: 80, width: 600, height: 500 };
      assert.deepEqual(computePreviewBounds(narrowStage, 'tablet'), {
        x: 100,
        y: 80,
        width: 600,
        height: 500,
      });
    });

    const { LIBRARY } = await import('../src/main/library.ts');
    const { EXTENDED_LIBRARY } = await import('../src/main/library-pieces.ts');
    const { LIBRARY_CATEGORIES, filterLibraryPieces } =
      await import('../src/library-filter.ts');
    test('#110 every library piece sits under one of the seven named category pills', () => {
      const named = LIBRARY_CATEGORIES.filter(
        (c) => c !== 'Featured' && c !== 'All',
      );
      const all = [...LIBRARY, ...EXTENDED_LIBRARY];
      for (const piece of all)
        assert.ok(
          named.includes(piece.category),
          `${piece.id} has category "${piece.category}"`,
        );
      const shown = new Set(
        named.flatMap((c) => filterLibraryPieces(all, c, '').map((p) => p.id)),
      );
      assert.equal(shown.size, all.length, 'every piece appears under a pill');
      const names = all.map((p) => p.name.toLowerCase());
      assert.equal(new Set(names).size, names.length, 'piece names are unique');
    });

    test('every direction carries its own control and card shape as tokens', async () => {
      const { DIRECTIONS, tokensCss, DEFAULT_SHAPE } =
        await import('../src/main/directions.ts');
      const radius = (css, name) =>
        Number(
          new RegExp(`--cauldron-radius-${name}: (\\d+)px;`).exec(css)?.[1],
        );
      for (const d of DIRECTIONS) {
        assert.ok(d.shape, `${d.id} states its shape`);
        const css = tokensCss(d);
        assert.equal(radius(css, 'control'), d.radii[d.shape.control], d.id);
        assert.equal(radius(css, 'card'), d.radii[d.shape.card], d.id);
      }
      // Spot-check against the directions' own written surface rules.
      const by = Object.fromEntries(
        DIRECTIONS.map((d) => [d.id, tokensCss(d)]),
      );
      assert.equal(radius(by['silver-screen'], 'control'), 0, 'sharp corners');
      assert.equal(radius(by['open-house'], 'control'), 999, 'pills');
      // A reference-measured direction has no shape and falls back.
      const { shape: _shape, ...measured } = DIRECTIONS[0];
      assert.equal(
        radius(tokensCss(measured), 'control'),
        measured.radii[DEFAULT_SHAPE.control],
      );
    });

    test('library buttons and kickers are the shared parts, shaped by the direction', () => {
      const all = [...LIBRARY, ...EXTENDED_LIBRARY];
      for (const piece of all) {
        assert.match(
          piece.astro,
          /\.c-btn-primary/,
          `${piece.id} ships the shared button`,
        );
        assert.match(
          piece.astro,
          /border-radius: var\(--cauldron-radius-control, var\(--cauldron-radius-1, 4px\)\)/,
        );
      }
      const byId = Object.fromEntries(all.map((p) => [p.id, p]));
      for (const id of [
        'specular-button',
        'glow-cta',
        'editorial-hero',
        'pricing-ticket',
        'newsletter-footer',
        'glow-action',
      ])
        assert.match(
          byId[id].markup,
          /class="c-btn c-btn-(primary|secondary)/,
          id,
        );
      for (const id of ['gradient-headline', 'glow-cta', 'editorial-hero'])
        assert.match(byId[id].markup, /class="c-kicker /, id);
      // No piece re-draws the button's shape: the direction owns it.
      for (const piece of all)
        for (const [, sel, body] of piece.styles.matchAll(
          /([^{}]*\.(?:sb-btn|gc-btn|pt-cta|glow))\s*\{([^}]*)\}/g,
        ))
          assert.doesNotMatch(
            body,
            /border-radius|padding:/,
            `${piece.id} ${sel.trim()}`,
          );
    });

    test('#136 starters read as sections: heading, labelled field beside its button', () => {
      const byId = Object.fromEntries(LIBRARY.map((p) => [p.id, p]));
      const glow = byId['glow-action'];
      assert.match(
        glow.markup,
        /<h2>[^<]+<\/h2>/,
        'the button has a reason above it',
      );
      assert.match(
        glow.markup,
        /class="c-btn c-btn-primary[^"]*"/,
        'the glowing action is still the shared primary',
      );
      assert.match(
        glow.markup,
        /class="c-kicker"/,
        'a kicker places the section',
      );
      assert.doesNotMatch(glow.markup, /href="#"/, 'no dead links');

      const news = byId['newsletter-footer'];
      assert.match(
        news.markup,
        /<label for=\{emailId\}>Email address<\/label>/,
        'a visible label names the field',
      );
      assert.match(
        news.markup,
        /<input id=\{emailId\}[^>]*type="email"[^>]*autocomplete="email"/,
        'an email field with autofill, carrying the id the label points at',
      );
      assert.match(
        news.markup,
        /<button type="submit" class="c-btn c-btn-primary">/,
        'a submit button beside the field',
      );
      assert.match(
        news.markup,
        /<form[^>]*action="\/newsletter\/"[^>]*method="post"/,
        'a real form that posts with JavaScript off',
      );
      assert.match(
        news.styles,
        /\.row \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/,
        'field and button sit side by side on desktop',
      );
      assert.match(
        news.styles,
        /@media \(max-width: 799px\) \{\s*\.cauldron-newsletter-footer \.row \{\s*grid-template-columns: minmax\(0, 1fr\);/,
        'and stack on a phone',
      );
      assert.match(
        news.styles,
        /border: 1px solid color-mix\(in srgb, var\(--cauldron-c-ink\) 62%, transparent\)/,
        'the field has a border that clears 3:1',
      );
      assert.doesNotMatch(news.markup, /href="#"/, 'no dead links');

      const woven = byId['woven-cloth'];
      assert.match(woven.markup, /<h2>[^<]+<\/h2>/, 'a section-scale heading');
      assert.match(
        woven.styles,
        /\.panel \{[^}]*background: var\(--cauldron-c-surface\)/,
        'the copy sits on solid paper over the threads',
      );
      assert.match(
        woven.styles,
        /border-radius: var\(--cauldron-radius-card/,
        'the panel takes the direction card shape',
      );
      assert.doesNotMatch(woven.markup, /href="#"/, 'no dead links');
    });

    test("cards, panels and media take the direction's card radius", () => {
      const css = EXTENDED_LIBRARY.map((p) => p.styles).join('\n');
      for (const sel of [
        '.cp-panel',
        '.sc-card',
        '.bg-cell',
        '.hc-card',
        '.mg-item',
        '.cf-card',
        '.dk-dock',
        '.st-band',
        '.eh-figure',
        '.pt-ticket',
      ]) {
        const block = new RegExp(`\\${sel} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        assert.match(
          block,
          /border-radius: var\(--cauldron-radius-card, \d+px\)/,
          sel,
        );
      }
    });

    test('#109 Bento Grid tiles a 3 × 2 grid with no empty slot', () => {
      const bento = EXTENDED_LIBRARY.find((p) => p.id === 'bento-grid');
      assert.match(
        bento.styles,
        /grid-template-areas:\s*"glow quote quote"\s*"glow stat list"/,
      );
      for (const cell of ['stat', 'quote', 'glow', 'list'])
        assert.ok(bento.markup.includes(`bg-${cell}`), `${cell} cell exists`);
      assert.doesNotMatch(bento.styles, /span 2/, 'no spans that add a row');
    });

    test('#111 #112 #116 quote, FAQ and table pieces use the real HTML for the job', () => {
      const get = (id) => EXTENDED_LIBRARY.find((p) => p.id === id);
      const quote = get('pull-quote');
      const faq = get('faq-list');
      const table = get('comparison-table');
      for (const piece of [quote, faq, table]) {
        assert.ok(piece, 'piece exists');
        assert.equal(piece.category, 'Sections');
        assert.equal(piece.needsScript, false, `${piece.id} needs no script`);
        assert.doesNotMatch(
          piece.markup,
          /href="#"/,
          `${piece.id}: no dead links`,
        );
      }
      // Quote: a figure with the words in a blockquote and the person in a figcaption.
      assert.match(quote.markup, /<figure[\s\S]*<blockquote[\s\S]*<figcaption/);
      assert.match(quote.markup, /class="pq-mark" aria-hidden="true"/);
      // FAQ: native disclosure, the browser triangle hidden, a drawn icon, its own focus ring.
      assert.equal(faq.markup.match(/<details/g).length, 4);
      assert.equal(faq.markup.match(/<summary>/g).length, 4);
      assert.match(faq.styles, /summary \{[^}]*list-style: none/);
      assert.match(
        faq.styles,
        /summary::-webkit-details-marker \{\s*display: none;/,
      );
      assert.match(faq.styles, /summary:focus-visible \{/);
      assert.match(faq.styles, /prefers-reduced-motion: reduce/);
      // Table: caption, column and row headers, and a focusable named scroll region.
      assert.match(table.markup, /<caption/);
      assert.equal(table.markup.match(/scope="col"/g).length, 3);
      assert.equal(table.markup.match(/scope="row"/g).length, 4);
      assert.match(
        table.markup,
        /class="ct-scroll" role="region" aria-label="[^"]+" tabindex="0"/,
      );
      assert.match(table.styles, /\.ct-scroll \{[^}]*overflow-x: auto/);
      assert.match(table.styles, /\.ct-scroll:focus-visible \{/);
      // Yes is drawn, so it's also said in words for screen readers; no is written out.
      assert.equal(table.markup.match(/class="ct-sr">Included</g).length, 2);
      assert.match(table.markup, /class="ct-no">Not included</);
    });

    test('#113 team piece uses real HTML for people', () => {
      const team = EXTENDED_LIBRARY.find((p) => p.id === 'team-grid');
      assert.ok(team, 'piece exists');
      assert.equal(team.category, 'Sections');
      assert.equal(team.needsScript, false, 'team-grid needs no script');
      assert.doesNotMatch(team.markup, /href="#"/, 'no dead links');
      assert.doesNotMatch(team.markup, /<img/i, 'monograms, no images');
      // People are a list, with a heading per person under the section heading.
      assert.match(team.markup, /<ul[\s\S]*<li[\s\S]*<\/li>[\s\S]*<\/ul>/);
      assert.equal(team.markup.match(/<li[ >]/g).length, 3);
      assert.match(team.markup, /<h2[\s\S]*<h3/);
      assert.equal(team.markup.match(/<h3>/g).length, 3);
      // The initials are decoration drawn in CSS; the name is still text.
      assert.match(
        team.markup,
        /class="tg-monogram" aria-hidden="true">[A-Z]{2}</,
      );
      assert.equal(
        team.markup.match(/class="tg-monogram" aria-hidden="true"/g).length,
        3,
      );
      // Three across, one on a phone.
      assert.match(
        team.styles,
        /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/,
      );
      assert.match(team.styles, /@media \(max-width: 720px\) \{/);
      assert.match(team.styles, /border-radius: var\(--cauldron-radius-card,/);
    });

    test('#114 location piece uses real HTML for address and hours', () => {
      const location = EXTENDED_LIBRARY.find((p) => p.id === 'location-hours');
      assert.ok(location, 'piece exists');
      assert.equal(location.category, 'Sections');
      assert.equal(
        location.needsScript,
        false,
        'location piece needs no script',
      );
      assert.doesNotMatch(location.markup, /href="#"/, 'no dead links');
      assert.doesNotMatch(location.markup, /<iframe/i, 'no embedded map frame');
      assert.doesNotMatch(location.astro, /<script/i, 'no script at all');
      // The shopfront is an address, the week is real times, and contact is dialable.
      assert.match(location.markup, /<address[\s>]/);
      assert.match(location.markup, /<time datetime="\d{2}:\d{2}"/);
      assert.match(location.markup, /href="tel:\+?\d+"/);
      assert.match(location.markup, /href="mailto:[^"]+"/);
      assert.match(
        location.markup,
        /href="https:\/\/www\.openstreetmap\.org\/search\?query=/,
        'directions are a plain link to a real map',
      );
    });

    test('#115 post list uses articles, dates and real links', () => {
      const piece = EXTENDED_LIBRARY.find((p) => p.id === 'post-list');
      assert.ok(piece, 'piece exists');
      assert.equal(piece.category, 'Sections');
      assert.equal(piece.needsScript, false, 'post-list needs no script');
      assert.doesNotMatch(piece.markup, /href="#"/, 'no dead links');
      // Three posts, each its own article with a heading inside it.
      assert.equal(piece.markup.match(/<article/g).length, 3);
      assert.equal(piece.markup.match(/<h3 class="pl-title">/g).length, 3);
      // The publication date is machine-readable, not just painted text.
      assert.match(
        piece.markup,
        /<time class="pl-date" datetime="\d{4}-\d{2}-\d{2}">[^<]+<\/time>/,
      );
      assert.equal(piece.markup.match(/<time /g).length, 3);
      // Every destination is a real relative path inside the site.
      const hrefs = [...piece.markup.matchAll(/href="([^"]*)"/g)].map(
        (m) => m[1],
      );
      assert.equal(hrefs.length, 4, 'three titles and the archive link');
      for (const href of hrefs)
        assert.match(href, /^\/[A-Za-z0-9/-]*$/, `${href} is relative`);
      // One link per row, stretched over the whole card rather than a second
      // wrapper link around the summary.
      assert.match(
        piece.styles,
        /\.pl-title a::after \{[^}]*position: absolute;[^}]*inset: 0;/,
      );
      assert.match(piece.styles, /\.pl-title a:focus-visible \{/);
      assert.match(piece.styles, /prefers-reduced-motion: reduce/);
    });

    test('#136 dock nav and editorial hero: labelled real links, no glyph icons', () => {
      const dock = EXTENDED_LIBRARY.find((p) => p.id === 'dock-nav');
      const hero = EXTENDED_LIBRARY.find((p) => p.id === 'editorial-hero');
      assert.ok(dock && hero, 'both pieces exist');
      assert.equal(dock.category, 'Navigation');
      assert.equal(hero.category, 'Sections');
      assert.equal(dock.needsScript, false, 'the dock stays CSS-only');

      // Dock: a named nav landmark of real destinations, each with visible text.
      assert.match(dock.markup, /<nav[^>]*aria-label="[^"]+"/);
      const dockLinks = [
        ...dock.markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g),
      ];
      assert.ok(dockLinks.length >= 4, 'at least four destinations');
      for (const [, attrs, inner] of dockLinks) {
        assert.doesNotMatch(
          attrs,
          /aria-label=/,
          'the name is visible text, not only aria-label',
        );
        const visible = inner
          .replace(/<svg[\s\S]*?<\/svg>/g, '')
          .replace(/<[^>]+>/g, '')
          .trim();
        assert.ok(visible.length >= 3, `a visible label: ${visible || 'none'}`);
        assert.match(attrs, /href="\/[A-Za-z0-9/-]*"/, 'a real relative href');
      }
      assert.equal(
        dock.markup.match(/aria-current="page"/g).length,
        1,
        'one current page',
      );
      assert.equal(
        dock.markup.match(/<svg[^>]*aria-hidden="true"/g).length,
        dockLinks.length,
        'every icon is decoration over a visible label',
      );
      assert.doesNotMatch(dock.markup, /href="#"/, 'no dead links');
      for (const glyph of ['⌂', '◐', '✦', '✎', '✉'])
        assert.equal(
          dock.markup.includes(glyph),
          false,
          `the ${glyph} glyph is not an icon`,
        );

      // Hero: specific copy, the shared parts, a described and untinted photograph.
      assert.doesNotMatch(hero.markup, /href="#"/, 'no dead links');
      assert.equal(
        hero.markup.includes('permanent integrity'),
        false,
        'the template line is gone',
      );
      assert.match(hero.markup, /class="c-kicker /);
      assert.match(hero.markup, /class="c-btn c-btn-primary"/);
      assert.match(hero.markup, /class="c-btn c-btn-secondary"/);
      const img = /<img\b[^>]*>/.exec(hero.markup)?.[0] ?? '';
      assert.match(img, /alt="[^"]{20,}"/, 'the photograph is described');
      assert.match(img, /width="\d+" height="\d+"/, 'the crop cannot shift');
      assert.doesNotMatch(hero.styles, /\bfilter:/, 'the photo is not tinted');
      const h1 = /\.eh-copy h1 \{([\s\S]*?)\}/.exec(hero.styles)?.[1] ?? '';
      const leading = Number(/line-height:\s*([\d.]+);/.exec(h1)?.[1]);
      assert.ok(
        leading >= 1.05,
        `display leading is ${leading}, not under 1.05`,
      );
    });

    test('#136 no glyph icons or placeholder links left in the catalogue', () => {
      const glyphs = [
        '⌕',
        '⌂',
        '↑',
        '↓',
        '←',
        '→',
        '↵',
        '●',
        '◐',
        '✦',
        '✎',
        '✉',
      ];
      const pieces = [...LIBRARY, ...EXTENDED_LIBRARY];
      assert.ok(pieces.length >= 25, 'the check covers the catalogue');
      for (const piece of pieces) {
        assert.doesNotMatch(
          piece.markup,
          /href="#"/,
          `${piece.id} still links to "#"`,
        );
        const found = glyphs.filter((glyph) => piece.markup.includes(glyph));
        assert.deepEqual(
          found,
          [],
          `${piece.id} still draws ${found.join(' ')} as an icon`,
        );
      }
    });

    test('WDL-263: the catalogue is distinct, plain-Astro pieces held to one quality bar', () => {
      const ids = new Set(EXTENDED_LIBRARY.map((p) => p.id));
      assert.equal(ids.size, EXTENDED_LIBRARY.length, 'piece ids are unique');
      assert.ok(EXTENDED_LIBRARY.length >= 20, 'at least 20 catalogue pieces');
      const combinedIds = new Set([
        ...LIBRARY.map((p) => p.id),
        ...EXTENDED_LIBRARY.map((p) => p.id),
      ]);
      assert.equal(combinedIds.size, LIBRARY.length + EXTENDED_LIBRARY.length);
      // Every piece, not a sample: plain Astro, tokenised, keyboard focus.
      // Script only where the piece's promise IS interaction (ADR 0008), and
      // then only small plain DOM code behind markup that works without it.
      const INTERACTIVE = ['command-palette', 'coverflow'];
      for (const piece of EXTENDED_LIBRARY) {
        assert.equal(piece.plainAstro, true, `${piece.id} is plain Astro`);
        const script = /<script>([\s\S]*?)<\/script>/.exec(piece.astro)?.[1];
        if (INTERACTIVE.includes(piece.id)) {
          assert.equal(
            piece.needsScript,
            true,
            `${piece.id} says it needs a script`,
          );
          assert.ok(script, `${piece.id} ships the script for its interaction`);
          assert.doesNotMatch(
            script,
            /\bimport\b|fetch\(|XMLHttpRequest|eval\(|innerHTML/,
            `${piece.id}: plain DOM code only`,
          );
          assert.ok(
            script.length < 5000,
            `${piece.id}: the script stays small`,
          );
          assert.ok(
            script.includes('querySelectorAll(') &&
              /for \(const \w+ of document\.querySelectorAll/.test(script),
            `${piece.id}: the script sets up every copy on the page`,
          );
          assert.match(
            piece.markup,
            / hidden[ >]/,
            `${piece.id}: controls that need the script start hidden`,
          );
          assert.doesNotMatch(
            piece.markup,
            /readonly|href="#"/,
            `${piece.id}: no fake inputs or dead links`,
          );
        } else {
          assert.equal(piece.needsScript, false, `${piece.id} needs no script`);
          assert.equal(script, undefined, `${piece.id} ships no script`);
        }
        assert.ok(
          piece.styles.includes('--cauldron-'),
          `${piece.id} uses design tokens`,
        );
        assert.ok(
          piece.styles.includes(':focus-visible'),
          `${piece.id} shows focus`,
        );
        // Any multi-column layout must collapse on phones.
        const multiColumn =
          /grid-template-columns:\s*(repeat\((?:[2-9]|auto)|[^;]*\s[^;]*fr)/.test(
            piece.styles,
          ) || /\bcolumns:\s*[2-9]/.test(piece.styles);
        if (multiColumn)
          assert.match(
            piece.styles,
            /@media \(max-width: (?:[0-9]{3})px\)/,
            `${piece.id} collapses its columns on phones`,
          );
        // Motion respects reduced motion.
        if (/animation:/.test(piece.styles))
          assert.ok(
            piece.styles.includes('prefers-reduced-motion: reduce'),
            `${piece.id} stops motion under reduced motion`,
          );
        // No placeholder imagery or labels.
        assert.doesNotMatch(
          piece.markup,
          /\[\s*(?:photo|image|photography)/i,
          `${piece.id} has no placeholder label`,
        );
      }
      // The catalogue spans genuinely different kinds of component.
      const categories = new Set(EXTENDED_LIBRARY.map((p) => p.category));
      for (const expected of [
        'Text effects',
        'Backgrounds',
        'Cards',
        'Galleries',
        'Navigation',
        'Buttons',
        'Sections',
      ])
        assert.ok(categories.has(expected), `catalogue has ${expected}`);
      for (const category of LIBRARY_CATEGORIES.filter(
        (c) => c !== 'Featured' && c !== 'All',
      ))
        assert.ok(
          filterLibraryPieces(EXTENDED_LIBRARY, category, '').length > 0,
          `${category} filter is not empty`,
        );
      // Featured leads with the strongest pieces, not the first five in the file.
      const featured = filterLibraryPieces(
        [...LIBRARY, ...EXTENDED_LIBRARY],
        'Featured',
        '',
      );
      assert.ok(featured.length >= 6, 'featured shows a real opening set');
      assert.ok(
        featured.every((p) => !LIBRARY.some((s) => s.id === p.id)),
        'featured shows catalogue pieces, not the plain starters',
      );
      assert.equal(
        filterLibraryPieces(EXTENDED_LIBRARY, 'All', '').length,
        EXTENDED_LIBRARY.length,
      );
      assert.equal(
        filterLibraryPieces(EXTENDED_LIBRARY, 'All', 'coverflow').length,
        1,
      );
      // The outline's quick-insert menu must only name pieces the catalogue really has;
      // a stale id is silently filtered out of the menu (Codex review, PR #35).
      const outlineSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/PageOutline.tsx'),
        'utf8',
      );
      const quickBlock = outlineSource.match(
        /QUICK_SECTION_PIECES[^=]*=\s*\[([\s\S]*?)\];/,
      );
      assert.ok(quickBlock, 'PageOutline declares its quick-insert pieces');
      const quickIds = [...quickBlock[1].matchAll(/id:\s*'([a-z0-9-]+)'/g)].map(
        (m) => m[1],
      );
      assert.ok(quickIds.length >= 3, 'outline offers several quick inserts');
      for (const id of quickIds)
        assert.ok(
          combinedIds.has(id),
          `outline quick-insert ${id} exists in the library`,
        );
      // Text-clipped effects need a transparent glyph fill, or the opaque colour paints
      // over the clipped gradient and the effect never shows (Codex review, PR #35).
      for (const piece of [...LIBRARY, ...EXTENDED_LIBRARY]) {
        for (const rule of piece.styles.matchAll(/\{([^{}]*)\}/g)) {
          if (!/background-clip:\s*text/.test(rule[1])) continue;
          assert.match(
            rule[1],
            /(?<![-\w])color:\s*transparent|-webkit-text-fill-color:\s*transparent/,
            `${piece.id}: a text-clipped background has a transparent glyph fill`,
          );
          // The gradient only paints inside the box, so descenders (g, y) need room below.
          assert.match(
            rule[1],
            /padding(-bottom|-block)?:[^;]*em/,
            `${piece.id}: a text-clipped headline pads its descenders`,
          );
        }
      }
    });

    const vercelRes = await deployVercelAsync(cfSiteRoot, 'wdl-241-vercel', {
      runner: async (_cmd, args) => {
        assert.equal(args.includes('--prod'), true);
        assert.equal(args.includes('--yes'), true);
        return {
          status: 0,
          stdout:
            '▲ Production  https://wdl-241-vercel-abc.vercel.app\n▲ Aliased     https://wdl-241-vercel.vercel.app\n',
          stderr: '',
        };
      },
    });
    const vercelAuthFail = await deployVercelAsync(
      cfSiteRoot,
      'wdl-241-vercel',
      {
        runner: async () => ({
          status: 1,
          stdout: '',
          stderr:
            'Error: No existing credentials found. Please run `vercel login`.',
        }),
      },
    );
    const ghCalls = [];
    const ghRes = await deployGitHubPagesAsync(cfSiteRoot, 'wdl-241-gh', {
      runner: async (_cmd, args) => {
        ghCalls.push(args);
        if (args[0] === 'auth')
          return { status: 0, stdout: 'Logged in', stderr: '' };
        if (args[0] === 'api' && args[1] === 'user')
          return { status: 0, stdout: 'cre8tivoz\n', stderr: '' };
        if (args[0] === 'repo' && args[1] === 'view')
          return { status: 1, stdout: '', stderr: 'not found' };
        if (args[0] === 'repo' && args[1] === 'create')
          return {
            status: 0,
            stdout: 'https://github.com/cre8tivoz/wdl-241-gh\n',
            stderr: '',
          };
        if (args[0] === 'api' && args.includes('POST'))
          return {
            status: 0,
            stdout: 'https://cre8tivoz.github.io/wdl-241-gh/\n',
            stderr: '',
          };
        if (args[0] === 'api' && args[1] === 'repos/cre8tivoz/wdl-241-gh/pages')
          return { status: 1, stdout: '', stderr: '404' };
        return { status: 0, stdout: '', stderr: '' };
      },
    });
    const ghAuthFail = await deployGitHubPagesAsync(cfSiteRoot, 'wdl-241-gh', {
      runner: async () => ({
        status: 1,
        stdout: '',
        stderr:
          'You are not logged into any GitHub hosts. To log in, run: gh auth login',
      }),
    });
    test('WDL-241 Step 2: Vercel and GitHub Pages deploy cleanly, parse real URLs, and classify auth failures', () => {
      assert.equal(vercelRes.ok, true);
      assert.equal(vercelRes.url, 'https://wdl-241-vercel.vercel.app');
      assert.equal(vercelAuthFail.ok, false);
      assert.equal(vercelAuthFail.isAuthError, true);
      assert.ok(vercelAuthFail.problem?.includes('vercel login'));
      assert.equal(
        parseVercelUrl('▲ Aliased https://demo.vercel.app'),
        'https://demo.vercel.app',
      );
      assert.equal(classifyVercelFailure('not logged in', 1).isAuthError, true);

      assert.equal(ghRes.ok, true);
      assert.equal(ghRes.url, 'https://cre8tivoz.github.io/wdl-241-gh/');
      assert.equal(
        ghCalls.some(
          (args) =>
            args.includes('push') &&
            args.includes('gh-pages') &&
            args.some((a) => a.includes('auth git-credential')),
        ),
        true,
      );
      const rewriteTmp = path.join(tmpBase, 'wdl-241-rewrite');
      fs.mkdirSync(rewriteTmp, { recursive: true });
      fs.writeFileSync(
        path.join(rewriteTmp, 'index.html'),
        '<link rel="stylesheet" href="/_astro/main.css"><a href="/work">Work</a><a href="//cdn.example.com/x.js">CDN</a>',
      );
      rewriteGitHubPagesBase(rewriteTmp, '/wdl-241-gh');
      const rewrittenHtml = fs.readFileSync(
        path.join(rewriteTmp, 'index.html'),
        'utf8',
      );
      assert.equal(
        rewrittenHtml.includes('href="/wdl-241-gh/_astro/main.css"'),
        true,
      );
      assert.equal(rewrittenHtml.includes('href="/wdl-241-gh/work"'), true);
      assert.equal(
        rewrittenHtml.includes('href="//cdn.example.com/x.js"'),
        true,
      );
      assert.equal(ghAuthFail.ok, false);
      assert.equal(ghAuthFail.isAuthError, true);
      assert.ok(ghAuthFail.problem?.includes('gh auth login'));
      assert.equal(
        parseGitHubRepoFromRemote('git@github.com:cre8tivoz/cauldron.git'),
        'cre8tivoz/cauldron',
      );
      assert.equal(
        parseGitHubPagesUrl('https://cre8tivoz.github.io/demo/'),
        'https://cre8tivoz.github.io/demo/',
      );
      assert.equal(
        classifyGitHubPagesFailure('gh auth login', 1).isAuthError,
        true,
      );
    });
    const {
      isHomePreviewUrl,
      readProjectThemePalette,
      readProjectThumbnailDataUrl,
      removeProjectThumbnail,
      saveProjectThumbnail,
      thumbnailFilePath,
    } = await import('../src/main/thumbnails.ts');

    test('WDL-174: project card thumbnail cache, theme palette fallback, and home URL guard', () => {
      const thumbsDir = path.join(tmpBase, 'wdl-174-thumbs');
      const siteDir = path.join(tmpBase, 'wdl-174-site');
      fs.mkdirSync(path.join(siteDir, 'cauldron'), { recursive: true });
      fs.writeFileSync(
        path.join(siteDir, 'cauldron', 'tokens.css'),
        `:root {
          --cauldron-c-bg: #f8f4e9;
          --cauldron-c-surface: #fffdf7;
          --cauldron-c-ink: #2a1712;
          --cauldron-c-primary: #b84b30;
          --cauldron-c-line: #d99a5b;
        }`,
      );

      assert.equal(readProjectThumbnailDataUrl(thumbsDir, siteDir), null);
      assert.equal(
        saveProjectThumbnail(thumbsDir, siteDir, Buffer.alloc(0)),
        false,
      );
      assert.equal(
        saveProjectThumbnail(thumbsDir, siteDir, Buffer.alloc(600 * 1024, 1)),
        false,
      );

      const sampleJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      assert.equal(saveProjectThumbnail(thumbsDir, siteDir, sampleJpeg), true);
      const dataUrl = readProjectThumbnailDataUrl(thumbsDir, siteDir);
      assert.equal(
        dataUrl,
        `data:image/jpeg;base64,${sampleJpeg.toString('base64')}`,
      );
      assert.equal(fs.existsSync(thumbnailFilePath(thumbsDir, siteDir)), true);

      removeProjectThumbnail(thumbsDir, siteDir);
      assert.equal(readProjectThumbnailDataUrl(thumbsDir, siteDir), null);
      assert.equal(fs.existsSync(siteDir), true);

      const palette = readProjectThemePalette(siteDir);
      assert.deepEqual(palette, {
        bg: '#f8f4e9',
        surface: '#fffdf7',
        ink: '#2a1712',
        primary: '#b84b30',
        line: '#d99a5b',
      });

      // Unsafe CSS token values are rejected cleanly.
      fs.writeFileSync(
        path.join(siteDir, 'cauldron', 'tokens.css'),
        `:root { --cauldron-c-bg: url(javascript:alert(1)); --cauldron-c-ink: #111; }`,
      );
      assert.equal(readProjectThemePalette(siteDir), null);

      assert.equal(
        isHomePreviewUrl('http://127.0.0.1:4321/', 'http://127.0.0.1:4321'),
        true,
      );
      assert.equal(
        isHomePreviewUrl(
          'http://127.0.0.1:4321/index.html',
          'http://127.0.0.1:4321',
        ),
        true,
      );
      assert.equal(
        isHomePreviewUrl(
          'http://127.0.0.1:4321/about',
          'http://127.0.0.1:4321',
        ),
        false,
      );
      assert.equal(
        isHomePreviewUrl('http://127.0.0.1:9999/', 'http://127.0.0.1:4321'),
        false,
      );
    });
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
})();

test('WDL-244 compare frames keep the breakpoint width and scale to fit the column', async () => {
  const { frameForSlot, computeCompareFrames, COMPARE_WIDTHS } =
    await import('../src/preview-compare.ts');
  assert.deepEqual(
    COMPARE_WIDTHS.map((preset) => preset.width),
    [375, 768, 1280],
    'the three widths are the ones the button advertises',
  );

  // A column narrower than the breakpoint: the page is scaled down, so its CSS
  // width (and therefore every media query) stays at the breakpoint.
  const narrow = frameForSlot(
    { left: 100, top: 200, width: 300, height: 600 },
    'phone',
    375,
  );
  assert.equal(narrow.cssWidth, 375);
  assert.equal(narrow.zoom, 0.8);
  assert.equal(narrow.width, 300);
  assert.equal(narrow.height, 600);
  assert.equal(
    narrow.x,
    100,
    'a page that fills its column starts at the column edge',
  );

  // A column wider than the breakpoint: no upscaling — a 375px phone blown up to
  // 900px would misrepresent type size.
  const wide = frameForSlot(
    { left: 40, top: 60, width: 900, height: 700 },
    'phone',
    375,
  );
  assert.equal(wide.zoom, 1);
  assert.equal(wide.width, 375);
  assert.equal(wide.x, 303, 'centred: 40 + (900 - 375) / 2');

  // Chromium will not scale below a quarter; the geometry must not claim it can.
  const tiny = frameForSlot(
    { left: 0, top: 0, width: 60, height: 500 },
    'desktop',
    1280,
  );
  assert.equal(tiny.zoom, 0.25, 'zoom floor matches the browser floor');
  assert.equal(tiny.width, 320, 'so the view is 1280 x 0.25');

  // Nothing measured yet (first paint) is not an error.
  assert.deepEqual(computeCompareFrames([null, null, null]), []);

  // All three slots measured: three frames, in screen order, ascending widths.
  const frames = computeCompareFrames([
    { left: 0, top: 50, width: 380, height: 500 },
    { left: 400, top: 50, width: 380, height: 500 },
    { left: 800, top: 50, width: 380, height: 500 },
  ]);
  assert.equal(frames.length, 3);
  assert.deepEqual(
    frames.map((frame) => frame.id),
    ['phone', 'tablet', 'desktop'],
  );
  assert.ok(
    frames[0].zoom >= frames[1].zoom && frames[1].zoom >= frames[2].zoom,
    'a narrower breakpoint needs less scaling in the same column',
  );
  for (const frame of frames) {
    assert.equal(frame.y, 50);
    assert.ok(frame.width <= 380, `${frame.id} fits inside its column`);
    assert.equal(
      frame.cssWidth,
      COMPARE_WIDTHS.find((p) => p.id === frame.id).width,
    );
  }
});

test('WDL-244 compare frames stay isolated and only allow click-to-select picks', () => {
  const source = fs.readFileSync(
    path.join(repoRoot, 'src/main/preview-compare.ts'),
    'utf8',
  );
  // Compare frames stay in their own locked-down session and flag themselves
  // as compare frames so inline editing and section drag remain disabled.
  assert.match(source, /partition: `cauldron-preview-compare-\$\{id\}`/);
  assert.match(source, /configurePreviewSecurity/);
  assert.match(source, /preview:compare-frame/);
  assert.equal(
    /inline-text|reorder-sections|writeSelection/.test(source),
    false,
  );
  // Main process restricts compare-frame reports strictly to `pick`, and drops
  // compare frames on stopPreview.
  const main = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.match(
    main,
    /state\.previewCompare\.clear\(\)/,
    'stopPreview drops the frames',
  );
  const reportBlock = main.slice(
    main.indexOf("ipcMain.on(\n    'preview:report'"),
    main.indexOf('function writeResponsiveSelection'),
  );
  assert.match(
    reportBlock,
    /Compare frames only report click-to-select picks[\s\S]*if \(!isMainPreview\) return;/,
    'compare frames cannot trigger inline-text or section reorder reports',
  );
});

test('WDL-265 the rail says where you are and which site its tools act on', () => {
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const rail = app.slice(
    app.indexOf('<nav className="rail"'),
    app.indexOf('</nav>'),
  );
  // The home screen has its own labelled rail item, current while you are on it.
  assert.match(
    rail,
    /aria-current=\{view === 'projects' \? 'page' : undefined\}/,
  );
  assert.match(rail, /<span className="rail-label">Projects<\/span>/);
  // The site tools sit in one group labelled by the open site, or by its absence.
  const group = rail.slice(rail.indexOf('className="rail-site-tools"'));
  assert.match(group, /role="group"/);
  assert.match(group, /aria-labelledby="rail-site-name"/);
  assert.match(group, /\{site \? site\.name : 'No site open'\}/);
  for (const label of [
    'Editor',
    'Content',
    'SEO',
    'Components',
    'Design',
    'Quality',
  ]) {
    assert.ok(
      group.includes(`<span className="rail-label">${label}</span>`),
      `${label} is a site tool`,
    );
  }
  assert.equal(
    group.includes('<span className="rail-label">Publishing</span>'),
    false,
    'Publishing lives in TopBar, not duplicated on the rail',
  );
  assert.equal(
    rail.indexOf('Projects</span>') < rail.indexOf('rail-site-tools'),
    true,
  );
  // The caption is text, so it must use the text token that holds 4.5:1, not --faint.
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const rule = css.slice(
    css.indexOf('.rail-site-name {'),
    css.indexOf('}', css.indexOf('.rail-site-name {')),
  );
  assert.match(rule, /color: var\(--muted\)/);
});

// ---------------------------------------------------------------------------
// WDL-243: bring your own AI key.
const aiKeys = await import('../src/main/ai-keys.ts');
const aiAgent = await import('../src/main/ai-agent.ts');
const { MockLanguageModelV4, convertArrayToReadableStream } =
  await import('ai/test');
const fakeKeychain = (available = true) => ({
  isAvailable: async () => available,
  encrypt: async (plain) =>
    Buffer.from(`enc:${Buffer.from(plain).reverse().toString('base64')}`),
  decrypt: async (cipher) =>
    Buffer.from(String(cipher).slice(4), 'base64').reverse().toString(),
});
const aiDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-ai-'));
const SECRET = 'sk-or-v1-TESTSECRET0123456789';

// Key store behaviour, gathered up front (its keychain calls are async).
const aiStore = await (async () => {
  const out = {};
  const dir = aiDir();
  const store = new aiKeys.KeyStore(dir, fakeKeychain());
  await store.saveKey('openrouter', `  ${SECRET}  `);
  out.onDisk = fs.readFileSync(
    path.join(dir, 'keys', 'openrouter.bin'),
    'utf8',
  );
  out.read = await store.readKey('openrouter');
  out.status = await store.status();
  store.removeKey('openrouter');
  out.hasAfterRemove = await store.hasKey('openrouter');
  out.readAfterRemove = await store.readKey('openrouter');
  // A key that no longer decrypts (a reset keychain) reads as no key.
  await store.saveKey('anthropic', SECRET);
  const broken = new aiKeys.KeyStore(dir, {
    ...fakeKeychain(),
    decrypt: async () => {
      throw new Error('reset');
    },
  });
  out.brokenHas = await broken.hasKey('anthropic');
  const lockedDir = aiDir();
  const locked = new aiKeys.KeyStore(lockedDir, fakeKeychain(false));
  const code = (promise) =>
    promise.then(
      () => null,
      (error) => error.code,
    );
  out.noKeychain = await code(locked.saveKey('anthropic', SECRET));
  out.noKeychainFile = fs.existsSync(
    path.join(lockedDir, 'keys', 'anthropic.bin'),
  );
  out.ollama = await code(locked.saveKey('ollama', SECRET));
  out.badKey = await code(
    new aiKeys.KeyStore(aiDir(), fakeKeychain()).saveKey('openai', 'two words'),
  );
  // `beforeWrite` fires only for a key that will actually be written.
  out.beforeWrite = { valid: 0, rejected: 0, noKeychain: 0 };
  await new aiKeys.KeyStore(aiDir(), fakeKeychain()).saveKey('openai', SECRET, {
    beforeWrite: () => (out.beforeWrite.valid += 1),
  });
  await code(
    new aiKeys.KeyStore(aiDir(), fakeKeychain()).saveKey(
      'openai',
      'two words',
      {
        beforeWrite: () => (out.beforeWrite.rejected += 1),
      },
    ),
  );
  await code(
    locked.saveKey('anthropic', SECRET, {
      beforeWrite: () => (out.beforeWrite.noKeychain += 1),
    }),
  );
  return out;
})();

// Each provider goes to its own endpoint with the key it was given. The fake
// fetch answers OpenRouter/Ollama like a chat completion and refuses the
// others with 401, which also exercises the failure copy.
const aiRoutes = await (async () => {
  const seen = [];
  const fakeFetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    seen.push({
      url: String(url),
      auth: headers.get('authorization'),
      xApiKey: headers.get('x-api-key'),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    if (/openrouter|11434/.test(String(url)))
      return new Response(
        JSON.stringify({
          id: 'c1',
          object: 'chat.completion',
          created: 0,
          model: 'm',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'ready' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    return new Response(
      JSON.stringify({
        error: { message: 'bad key', type: 'authentication_error' },
      }),
      {
        status: 401,
        headers: { 'content-type': 'application/json' },
      },
    );
  };
  const results = {};
  for (const [provider, model] of [
    ['openrouter', 'anthropic/claude-sonnet-5.5'],
    ['ollama', 'llama3.2'],
    ['anthropic', 'claude-sonnet-5-5'],
    ['openai', 'gpt-6.2-sol'],
  ]) {
    const m = aiAgent.createModel(
      { provider, model },
      provider === 'ollama' ? null : SECRET,
      { fetch: fakeFetch },
    );
    results[provider] = await aiAgent.testModel(
      m,
      aiKeys.AI_PROVIDER_LABELS[provider],
    );
  }
  return { seen, results };
})();

// The agent loop, driven by a scripted model: one tool call, then a reply.
const aiRun = await (async () => {
  let step = 0;
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  };
  const model = new MockLanguageModelV4({
    doStream: async () => {
      step++;
      const parts =
        step === 1
          ? [
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: 't1',
                toolName: 'write_source',
                input: JSON.stringify({
                  file: 'src/pages/index.astro',
                  content: '<h1>Hi</h1>',
                  baseHash: null,
                }),
              },
              {
                type: 'finish',
                finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
                usage,
              },
            ]
          : [
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 'x' },
              { type: 'text-delta', id: 'x', delta: 'Changed ' },
              { type: 'text-delta', id: 'x', delta: 'the heading.' },
              { type: 'text-end', id: 'x' },
              {
                type: 'finish',
                finishReason: { unified: 'stop', raw: 'stop' },
                usage,
              },
            ];
      return { stream: convertArrayToReadableStream(parts) };
    },
  });
  const calls = [];
  const events = [];
  await new Promise((resolve) => {
    aiAgent.runKeyAgent({
      model,
      providerLabel: 'OpenRouter',
      prompt: 'Change the heading',
      tools: [
        {
          name: 'write_source',
          description: 'Write a file',
          inputSchema: {
            type: 'object',
            properties: {
              file: { type: 'string' },
              content: { type: 'string' },
            },
          },
        },
      ],
      call: async (name, args) => {
        calls.push({ name, args });
        return { ok: true, text: '{"ok":true}' };
      },
      onEvent: (event) => {
        events.push(event);
        if (event.type === 'done' || event.type === 'error') resolve();
      },
    });
  });
  // A follow-up turn carries the first turn, as Claude's --resume would.
  let kept = [];
  const followModel = new MockLanguageModelV4({
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 'y' },
        { type: 'text-delta', id: 'y', delta: 'Noted.' },
        { type: 'text-end', id: 'y' },
        {
          type: 'finish',
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
        },
      ]),
    }),
  });
  for (const prompt of ['Make the hero blue', 'Now make it darker']) {
    await new Promise((resolve) => {
      aiAgent.runKeyAgent({
        model: followModel,
        providerLabel: 'OpenRouter',
        prompt,
        tools: [],
        call: async () => ({ ok: true, text: '' }),
        history: kept,
        onComplete: (messages) => (kept = messages),
        onEvent: (event) => {
          if (event.type === 'done' || event.type === 'error') resolve();
        },
      });
    });
  }
  const secondPrompt = JSON.stringify(
    followModel.doStreamCalls[1]?.prompt ?? [],
  );
  const followUp = { secondPrompt, kept };
  // A run cancelled mid-stream ends as an error, never as done.
  const cancelled = [];
  await new Promise((resolve) => {
    const slow = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            abortSignal?.addEventListener('abort', () =>
              controller.error(
                Object.assign(new Error('aborted'), { name: 'AbortError' }),
              ),
            );
          },
        }),
      }),
    });
    const handle = aiAgent.runKeyAgent({
      model: slow,
      providerLabel: 'OpenRouter',
      prompt: 'x',
      tools: [],
      call: async () => ({ ok: true, text: '' }),
      onEvent: (event) => {
        cancelled.push(event);
        if (event.type === 'done' || event.type === 'error') resolve();
      },
    });
    setTimeout(() => handle.cancel(), 50);
  });
  return { calls, events, cancelled, followUp };
})();

test('WDL-243 a saved key is encrypted on disk and the renderer status never carries it', () => {
  assert.equal(
    aiStore.onDisk.includes(SECRET),
    false,
    'the key is not written in plain text',
  );
  assert.equal(aiStore.read, SECRET, 'trimmed, and readable in main');
  assert.equal(
    JSON.stringify(aiStore.status).includes(SECRET),
    false,
    'status carries no key',
  );
  assert.deepEqual(aiStore.status.keys, {
    openrouter: true,
    anthropic: false,
    openai: false,
    ollama: true,
  });
  assert.equal(aiStore.hasAfterRemove, false);
  assert.equal(aiStore.readAfterRemove, null);
  assert.equal(
    aiStore.brokenHas,
    false,
    'a key that no longer decrypts is no key',
  );
});

test('WDL-243 with no keychain the key is refused, never written', () => {
  assert.equal(aiStore.noKeychain, 'no-keychain');
  assert.equal(aiStore.noKeychainFile, false);
  assert.equal(aiStore.ollama, 'bad-provider');
  assert.equal(aiStore.badKey, 'bad-key');
});

test('WDL-243 settings hold a provider and a model, and nothing secret', () => {
  const dir = aiDir();
  const store = new aiKeys.KeyStore(dir, fakeKeychain());
  assert.deepEqual(store.settings(), {
    provider: 'openrouter',
    model: aiKeys.DEFAULT_MODELS.openrouter,
  });
  assert.throws(() => store.setSettings({ provider: 'bogus' }));
  assert.throws(() =>
    store.setSettings({ provider: 'openai', model: 'has space' }),
  );
  assert.deepEqual(store.setSettings({ provider: 'anthropic', model: '' }), {
    provider: 'anthropic',
    model: aiKeys.DEFAULT_MODELS.anthropic,
  });
  store.setSettings({
    provider: 'openrouter',
    model: 'google/gemini-4-hydrogen',
  });
  assert.deepEqual(new aiKeys.KeyStore(dir, fakeKeychain()).settings(), {
    provider: 'openrouter',
    model: 'google/gemini-4-hydrogen',
  });
  fs.writeFileSync(path.join(dir, 'settings.json'), '{not json');
  assert.equal(
    store.settings().provider,
    'openrouter',
    'a damaged file falls back to defaults',
  );
});

test('WDL-243 each provider goes to its own endpoint with the key it was given', () => {
  const [openrouter, ollama, anthropic, openai] = aiRoutes.seen;
  assert.equal(openrouter.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(openrouter.auth, `Bearer ${SECRET}`);
  assert.equal(openrouter.body.model, 'anthropic/claude-sonnet-5.5');
  assert.equal(ollama.url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(
    ollama.auth?.includes(SECRET) ?? false,
    false,
    'Ollama never receives a key',
  );
  assert.match(anthropic.url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
  assert.equal(anthropic.xApiKey, SECRET);
  assert.match(openai.url, /^https:\/\/api\.openai\.com\/v1\//);
  assert.equal(openai.auth, `Bearer ${SECRET}`);
  assert.deepEqual(aiRoutes.results.openrouter, { ok: true });
  assert.deepEqual(aiRoutes.results.ollama, { ok: true });
  assert.equal(aiRoutes.results.anthropic.failure, 'authorization');
  assert.match(
    aiRoutes.results.anthropic.problem,
    /Anthropic did not accept the key/,
  );
  assert.equal(aiRoutes.results.openai.failure, 'authorization');
});

test('WDL-243 failures are classified from the provider status, never from message text', () => {
  assert.equal(aiAgent.classifyAiFailure({ statusCode: 402 }), 'credits');
  assert.equal(
    aiAgent.classifyAiFailure({ cause: { status: 429 } }),
    'rate-limit',
  );
  assert.equal(
    aiAgent.classifyAiFailure({ lastError: { statusCode: 404 } }),
    'model',
  );
  assert.equal(
    aiAgent.classifyAiFailure({ code: 'ECONNREFUSED' }),
    'connection',
  );
  assert.equal(
    aiAgent.classifyAiFailure({ errors: [{ statusCode: 503 }] }),
    'connection',
  );
  assert.equal(
    aiAgent.classifyAiFailure(new Error('401 Unauthorized')),
    'unknown',
  );
  assert.match(
    aiAgent.aiFailureCopy('connection', 'Ollama (on this computer)'),
    /Ollama is running/,
  );
});

test('WDL-243 the key agent changes the site only through the tools it is given', () => {
  assert.deepEqual(aiRun.calls, [
    {
      name: 'write_source',
      args: {
        file: 'src/pages/index.astro',
        content: '<h1>Hi</h1>',
        baseHash: null,
      },
    },
  ]);
  const tool = aiRun.events.find((event) => event.type === 'tool');
  assert.deepEqual(tool, {
    type: 'tool',
    name: 'write_source',
    paths: ['src/pages/index.astro'],
  });
  const text = aiRun.events
    .filter((event) => event.type === 'text')
    .map((event) => event.text)
    .join('');
  assert.equal(text, 'Changed the heading.');
  assert.deepEqual(aiRun.events.at(-1), {
    type: 'done',
    text: 'Changed the heading.',
  });
  assert.deepEqual(aiRun.cancelled.at(-1), {
    type: 'error',
    text: 'Cancelled.',
  });
  assert.equal(
    aiRun.cancelled.some((event) => event.type === 'done'),
    false,
  );
});

test('WDL-243 a follow-up to the key agent carries the earlier turn', () => {
  const { secondPrompt, kept } = aiRun.followUp;
  assert.ok(
    secondPrompt.includes('Make the hero blue'),
    'the first request is resent',
  );
  assert.ok(secondPrompt.includes('Noted.'), 'the first reply is resent');
  assert.ok(secondPrompt.includes('Now make it darker'));
  assert.equal(kept.filter((message) => message.role === 'user').length, 2);
  // Trimming never starts on a tool result whose tool call was dropped.
  const trimmed = aiAgent.trimHistory(
    [
      { role: 'user', content: 'a' },
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 't', toolName: 'x', input: {} },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 't',
            toolName: 'x',
            output: { type: 'text', value: '' },
          },
        ],
      },
      { role: 'user', content: 'b' },
      { role: 'assistant', content: 'ok' },
    ],
    3,
  );
  assert.deepEqual(
    trimmed.map((message) => message.role),
    ['user', 'assistant'],
  );
});

test('#67 a long tool-calling turn never wipes the key agent history', () => {
  const toolStep = (id) => [
    {
      role: 'assistant',
      content: [
        { type: 'tool-call', toolCallId: id, toolName: 'x', input: {} },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: id,
          toolName: 'x',
          output: { type: 'text', value: '' },
        },
      ],
    },
  ];
  const steps = [];
  for (let i = 0; i < aiAgent.KEY_AGENT_MAX_STEPS; i += 1) {
    steps.push(...toolStep(`t${i}`));
  }
  const history = [
    { role: 'user', content: 'earlier' },
    { role: 'assistant', content: 'done' },
    { role: 'user', content: 'rebuild every page' },
    ...steps,
    { role: 'assistant', content: 'All pages rebuilt.' },
  ];
  assert.ok(steps.length + 2 > aiAgent.KEY_HISTORY_LIMIT);
  const trimmed = aiAgent.trimHistory(history);
  assert.notEqual(trimmed.length, 0, 'history must not be wiped');
  assert.deepEqual(trimmed[0], { role: 'user', content: 'rebuild every page' });
  assert.equal(trimmed.at(-1).content, 'All pages rebuilt.');
  // Every tool result still has its tool call.
  const calls = new Set(
    trimmed
      .filter((m) => m.role === 'assistant' && Array.isArray(m.content))
      .flatMap((m) => m.content.map((part) => part.toolCallId)),
  );
  for (const m of trimmed.filter((item) => item.role === 'tool')) {
    for (const part of m.content) assert.ok(calls.has(part.toolCallId));
  }
});

test('key agent history is never replayed to a different provider', () => {
  assert.notEqual(
    aiAgent.keyHistoryKey('/sites/a', 'ollama'),
    aiAgent.keyHistoryKey('/sites/a', 'openai'),
  );
  assert.equal(
    aiAgent.keyHistoryKey('/sites/a', 'ollama'),
    aiAgent.keyHistoryKey('/sites/a', 'ollama'),
  );
  assert.notEqual(
    aiAgent.keyHistoryKey('/sites/a', 'ollama'),
    aiAgent.keyHistoryKey('/sites/b', 'ollama'),
  );
  const mainSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const uses = mainSrc.match(/keyHistory\.(get|set)\([^)]*\)?/g) ?? [];
  assert.equal(uses.length, 2);
  for (const use of uses) {
    assert.match(use, /keyHistoryKey\(site\.root, keyed\.provider/);
  }
  // A rejected key or missing keychain leaves history alone.
  assert.deepEqual(aiStore.beforeWrite, {
    valid: 1,
    rejected: 0,
    noKeychain: 0,
  });
  // A changed provider, model or key starts a fresh conversation.
  for (const channel of ['cauldron:ai-settings', 'cauldron:ai-key-remove']) {
    const start = mainSrc.indexOf(`'${channel}'`);
    const body = mainSrc.slice(start, mainSrc.indexOf('handle(', start + 1));
    assert.match(body, /clearKeyHistory\(\)/, `${channel} clears history`);
  }
  // A run that read its key before a clear can't write the old history back.
  const clearFn = mainSrc.slice(
    mainSrc.indexOf('function clearKeyHistory'),
    mainSrc.indexOf('function keyStore'),
  );
  assert.match(clearFn, /keyHistory\.clear\(\)/);
  assert.match(clearFn, /keyHistoryGeneration \+= 1/);
  const keyModelFn = mainSrc.slice(
    mainSrc.indexOf('async function keyModel'),
    mainSrc.indexOf('async function callKeyTool'),
  );
  const ordered = (source, first, second, message) => {
    const a = source.indexOf(first);
    const b = source.indexOf(second);
    assert.ok(a >= 0, `missing: ${first}`);
    assert.ok(b >= 0, `missing: ${second}`);
    assert.ok(a < b, message);
  };
  ordered(
    keyModelFn,
    'const generation = keyHistoryGeneration',
    'readKey(',
    'the generation is taken before the key is read',
  );
  const onCompleteAt = mainSrc.indexOf('onComplete: (messages)');
  assert.ok(onCompleteAt >= 0, 'missing: onComplete');
  ordered(
    mainSrc.slice(onCompleteAt),
    'keyed.generation !== keyHistoryGeneration',
    'keyHistory.set(',
    'stale runs return before writing history',
  );
  const saveAt = mainSrc.indexOf("'cauldron:ai-key-save'");
  const saveBody = mainSrc.slice(saveAt, mainSrc.indexOf('handle(', saveAt));
  assert.match(
    saveBody,
    /saveKeyAndClearHistory\(\s*keyStore\(\),\s*provider,\s*key,\s*keyHistory,\s*clearKeyHistory,\s*\(\) => keyHistoryGeneration,?\s*\)/,
    'a failed save puts the history back without dropping the generation bump',
  );
});

test('#130 a valid key that fails to save keeps the conversation', async () => {
  const messages = [{ role: 'user', content: 'make the hero warmer' }];
  const key = '/sites/a|openrouter';
  const history = new Map([[key, messages]]);
  let generation = 0;
  const clear = () => {
    history.clear();
    generation += 1;
  };
  const gen = () => generation;

  // Fails after the key is validated, while encrypting it.
  const encryptDir = aiDir();
  const failingEncrypt = new aiKeys.KeyStore(encryptDir, {
    ...fakeKeychain(),
    encrypt: async () => {
      throw new Error('keychain locked');
    },
  });
  await assert.rejects(
    aiKeys.saveKeyAndClearHistory(
      failingEncrypt,
      'openrouter',
      SECRET,
      history,
      clear,
      gen,
    ),
    /keychain locked/,
  );
  assert.equal(history.get(key), messages, 'the conversation is still there');
  assert.equal(generation, 1, 'the generation still bumps on failure');

  // Fails after a successful encrypt, while writing the key file.
  const writeDir = aiDir();
  fs.writeFileSync(path.join(writeDir, 'keys'), 'not a directory');
  const failingWrite = new aiKeys.KeyStore(writeDir, fakeKeychain());
  await assert.rejects(
    aiKeys.saveKeyAndClearHistory(
      failingWrite,
      'openrouter',
      SECRET,
      history,
      clear,
      gen,
    ),
  );
  assert.equal(history.get(key), messages, 'a write failure restores it too');
  assert.equal(generation, 2);

  // A rejected key never reaches the clear at all.
  const rejected = new Map([[key, messages]]);
  await assert.rejects(
    aiKeys.saveKeyAndClearHistory(
      failingWrite,
      'openrouter',
      'two words',
      rejected,
      clear,
      gen,
    ),
  );
  assert.equal(rejected.size, 1);
  assert.equal(generation, 2, 'an invalid key does not bump the generation');

  // A successful save clears it before the write and again after it.
  const ok = new aiKeys.KeyStore(aiDir(), fakeKeychain());
  await aiKeys.saveKeyAndClearHistory(
    ok,
    'openrouter',
    SECRET,
    history,
    clear,
    gen,
  );
  assert.equal(history.size, 0, 'the new key starts a fresh conversation');
  assert.equal(generation, 4);

  // A clear made by something else while the save is pending (a model change)
  // wins: a failed save then puts nothing back (review).
  const later = new Map([[key, messages]]);
  let laterGen = 0;
  const laterClear = () => {
    later.clear();
    laterGen += 1;
  };
  const racing = new aiKeys.KeyStore(aiDir(), {
    ...fakeKeychain(),
    encrypt: async () => {
      laterClear();
      throw new Error('keychain locked');
    },
  });
  await assert.rejects(
    aiKeys.saveKeyAndClearHistory(
      racing,
      'openrouter',
      SECRET,
      later,
      laterClear,
      () => laterGen,
    ),
    /keychain locked/,
  );
  assert.equal(later.size, 0, 'a newer clear is not undone');
  assert.equal(laterGen, 2);

  // A clear that lands before the save's own clear (a model change while the
  // key is still being validated) must not be undone either (review).
  const early = new Map([[key, messages]]);
  let earlyGen = 0;
  const earlyClear = () => {
    early.clear();
    earlyGen += 1;
  };
  const slow = {
    saveKey: async (_provider, _key, { beforeWrite }) => {
      earlyClear(); // the model change, during validation
      beforeWrite();
      throw new Error('keychain locked');
    },
  };
  await assert.rejects(
    aiKeys.saveKeyAndClearHistory(
      slow,
      'openrouter',
      SECRET,
      early,
      earlyClear,
      () => earlyGen,
    ),
    /keychain locked/,
  );
  assert.equal(
    early.size,
    0,
    'history cleared before the save began clearing stays cleared',
  );
});

test('WDL-243 nothing hands a saved key back to the renderer', () => {
  const preload = fs.readFileSync(
    path.join(repoRoot, 'src/preload.ts'),
    'utf8',
  );
  assert.equal(/readKey|ai-key-read|ai-key-get/.test(preload), false);
  const main = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const ipc = main.slice(
    main.indexOf("handle('cauldron:ai-status'"),
    main.indexOf("handle('cauldron:agent-cancel'"),
  );
  assert.ok(ipc.length > 0);
  assert.equal(ipc.includes('readKey'), false, 'no AI handler returns a key');
  // Test harnesses never touch the person's real keychain.
  assert.equal(main.split("appendSwitch('use-mock-keychain')").length - 1, 1);
  const testOnly = main.slice(
    main.indexOf(
      'if (TEST_OVERRIDES_ENABLED && process.env.CAULDRON_TEST_USER_DATA) {',
    ),
    main.indexOf(
      '}',
      main.indexOf(
        'if (TEST_OVERRIDES_ENABLED && process.env.CAULDRON_TEST_USER_DATA) {',
      ),
    ),
  );
  assert.match(
    testOnly,
    /appendSwitch\('use-mock-keychain'\)/,
    'the fake keychain is switched on only for test runs',
  );
});

// ---------------------------------------------------------------------------
// WDL-267: workspace chrome, preview page switcher, visual token pickers,
// and project home flow.
const statusBar = await import('../src/status-bar.ts');
const inspectorTokens = await import('../src/inspector-tokens.ts');

test('WDL-267 status bar deduplicates live preview URL and parses preview routes', () => {
  assert.equal(
    statusBar.formatStatusMessage(
      'Preview running at http://127.0.0.1:4321/',
      true,
      'http://127.0.0.1:4321/',
    ),
    'Ready',
  );
  assert.equal(
    statusBar.formatStatusMessage(
      'Preview running at http://127.0.0.1:4321/ · 2 unsaved drafts',
      true,
      'http://127.0.0.1:4321/',
    ),
    '2 unsaved drafts',
  );
  assert.equal(
    statusBar.formatStatusMessage(
      'Opened /menu',
      true,
      'http://127.0.0.1:4321/menu',
    ),
    'Opened /menu',
  );
  assert.equal(
    statusBar.formatStatusMessage(
      'Preview running at http://127.0.0.1:4321/',
      false,
      null,
    ),
    'Preview running at http://127.0.0.1:4321/',
  );
  assert.equal(
    statusBar.formatPreviewHost('http://127.0.0.1:4321/menu/'),
    '127.0.0.1:4321',
  );
  assert.equal(statusBar.normalizeSiteRoute('/'), '/');
  assert.equal(statusBar.normalizeSiteRoute('/menu'), '/menu/');
  assert.equal(statusBar.normalizeSiteRoute('menu/'), '/menu/');
  assert.equal(statusBar.normalizeSiteRoute('//about//team'), '/about/team/');
  assert.equal(statusBar.previewRouteFromUrl('http://127.0.0.1:4321/'), '/');
  assert.equal(
    statusBar.previewRouteFromUrl('http://127.0.0.1:4321/menu/'),
    '/menu/',
  );
  assert.equal(
    statusBar.previewRouteFromUrl('http://127.0.0.1:4321/about/team'),
    '/about/team/',
  );
  assert.equal(
    statusBar.previewRouteFromUrl('http://127.0.0.1:4321/caf%C3%A9/'),
    '/café/',
  );
  assert.equal(
    statusBar.previewRouteFromUrl('http://127.0.0.1:4321/%E0%A4%A/'),
    '/%E0%A4%A/',
  );
  assert.equal(statusBar.previewRouteFromUrl(null), '/');
});

test('WDL-267 inspector visual token pickers map direction tokens faithfully', () => {
  const direction = {
    id: 'long-lunch',
    name: 'Long Lunch',
    forWhom: 'Cafes',
    learnedFrom: 'example.com',
    colours: { bg: '#faf6ef', ink: '#241712', primary: '#b54a2c' },
    fonts: { display: 'Fraunces', body: 'Karla', detail: 'IBM Plex Mono' },
    typeScale: [14, 16, 20, 28, 40],
    spacing: [0, 4, 8, 16, 24, 32],
    radii: [0, 6, 14, 999],
    character: 'Warm',
    watch: 'Keep contrast',
    structure: {
      density: 'Airy',
      displayType: 'Serif',
      surfaces: 'Paper',
      states: 'Subtle',
      mobile: 'Stacked',
    },
  };
  assert.equal(inspectorTokens.STYLE_TOKEN_GROUPS.length, 3);
  const colours = inspectorTokens.tokenChoicesFor('color', direction);
  assert.equal(colours.length, 3);
  assert.deepEqual(colours[2], {
    label: 'primary',
    shortLabel: 'primary',
    value: 'var(--cauldron-c-primary)',
    title: 'primary · #b54a2c',
    swatch: '#b54a2c',
  });
  const fonts = inspectorTokens.tokenChoicesFor('font-family', direction);
  assert.deepEqual(
    fonts.map((f) => f.shortLabel),
    ['Display', 'Body', 'Detail'],
  );
  const radii = inspectorTokens.tokenChoicesFor('border-radius', direction);
  assert.equal(radii[3].shortLabel, 'Pill');
  assert.equal(
    inspectorTokens.isTokenSelected(
      ' var(--cauldron-c-primary) ',
      'var(--cauldron-c-primary)',
    ),
    true,
  );
  assert.equal(
    inspectorTokens.describeTokenValue(
      'color',
      'var(--cauldron-c-primary)',
      direction,
    ),
    'primary',
  );
  assert.equal(
    inspectorTokens.describeTokenValue(
      'padding',
      'var(--cauldron-space-3)',
      direction,
    ),
    '16px',
  );
  assert.equal(
    inspectorTokens.describeTokenValue(
      'border-radius',
      'var(--cauldron-radius-3)',
      direction,
    ),
    'Pill',
  );
  assert.equal(
    inspectorTokens.describeTokenValue('color', '#123456', direction),
    '#123456',
  );
});

test('WDL-267 workspace chrome, preview switcher, native dialogs, and docs invariants', () => {
  const topBar = fs.readFileSync(
    path.join(repoRoot, 'src/components/TopBar.tsx'),
    'utf8',
  );
  assert.match(topBar, /publish-cta-btn/, 'TopBar promotes Publish as CTA');
  assert.equal(
    topBar.includes('topbar-projects-link'),
    false,
    'redundant TopBar Projects link is removed',
  );
  assert.match(
    topBar,
    /showAgentToggle = view === 'build' \|\| view === 'quality'/,
  );
  assert.match(topBar, /showInspectorToggle = view === 'build'/);

  const stage = fs.readFileSync(
    path.join(repoRoot, 'src/components/PreviewStage.tsx'),
    'utf8',
  );
  assert.match(stage, /role="toolbar"/);
  assert.match(stage, /aria-label="Current page"/);
  assert.match(stage, /aria-label="Reload preview"/);

  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.equal(
    app.includes("Agent {agentCollapsed ? '▸' : '◂'}"),
    false,
    'always-on bottom Agent/Element strip is removed',
  );
  assert.match(app, /<dialog\b/, 'ConfirmDialog uses native dialog element');
  assert.match(app, /showModal\(\)/);
  const agentDoneBlock = app.slice(
    app.indexOf("window.cauldron.on(\n      'cauldron:agent-done'"),
    app.indexOf('const onWindowError'),
  );
  assert.match(
    agentDoneBlock,
    /refreshSitePages\(\)/,
    'agent completion refreshes the page switcher list',
  );
  const historyBlock = app.slice(
    app.indexOf("window.cauldron.on(\n      'cauldron:history'"),
    app.indexOf('const offAgentEvent'),
  );
  assert.match(
    historyBlock,
    /refreshSitePages\(\)/,
    'history changes refresh the page switcher list',
  );

  const main = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.match(
    main,
    /did-navigate-in-page[\s\S]{0,120}if \(!isMainFrame\) return;/,
    'in-page preview navigation ignores subframe events',
  );

  const outline = fs.readFileSync(
    path.join(repoRoot, 'src/components/PageOutline.tsx'),
    'utf8',
  );
  assert.match(
    outline,
    /normalizeSiteRoute\(currentPage\)/,
    'PageOutline normalises routes to match listPages option values',
  );

  const home = fs.readFileSync(
    path.join(repoRoot, 'src/components/ProjectHome.tsx'),
    'utf8',
  );
  assert.match(
    home,
    /<dialog\b/,
    'ProjectHome uses native dialog for new project',
  );
  assert.match(home, /closedby: 'any'/);
  assert.match(home, /hasRecents \? \(\s*<>\s*\{recentsSection\}/);

  const agentsDoc = fs.readFileSync(path.join(repoRoot, 'AGENTS.md'), 'utf8');
  const readmeDoc = fs.readFileSync(path.join(repoRoot, 'README.md'), 'utf8');
  assert.equal(
    /separate Mac/i.test(readmeDoc),
    false,
    'README no longer claims separate-Mac manual testing is pending',
  );
  assert.equal(
    /Not proven:/i.test(agentsDoc),
    false,
    'AGENTS.md removes ruled-out second-Mac and tested hosted-Git caveats',
  );
});

// ---------------------------------------------------------------------------
// WDL-244: interactive design canvas (inline text, drag-reorder, responsive layer).
const canvasDrag = await import('../src/canvas-drag.ts');
const responsiveLayer = await import('../src/responsive-layer.ts');
const responsiveCss = await import('../src/main/responsive-css.ts');
const pageSectionActions = await import('../src/main/actions.ts');

test('WDL-244 drag reorder geometry computes midpoints, maps target indices, and skips no-op drops', () => {
  const rects = [
    { top: 0, height: 100 }, // mid 50
    { top: 110, height: 100 }, // mid 160
    { top: 220, height: 100 }, // mid 270
  ];
  assert.equal(canvasDrag.computeInsertSlot(20, rects), 0);
  assert.equal(canvasDrag.computeInsertSlot(120, rects), 1);
  assert.equal(canvasDrag.computeInsertSlot(200, rects), 2);
  assert.equal(canvasDrag.computeInsertSlot(300, rects), 3);

  // Dragging index 0 into slot 0 or slot 1 is a no-op.
  assert.equal(canvasDrag.computeDropTarget(20, rects, 0), null);
  assert.equal(canvasDrag.computeDropTarget(120, rects, 0), null);
  // Dragging index 0 below mid(1) moves to index 1; below mid(2) moves to index 2.
  assert.deepEqual(canvasDrag.computeDropTarget(200, rects, 0), {
    insertSlot: 2,
    toIndex: 1,
  });
  assert.deepEqual(canvasDrag.computeDropTarget(300, rects, 0), {
    insertSlot: 3,
    toIndex: 2,
  });
  // Dragging index 2 above mid(0) moves to index 0.
  assert.deepEqual(canvasDrag.computeDropTarget(20, rects, 2), {
    insertSlot: 0,
    toIndex: 0,
  });
  // Drop marker sits at edges or midpoint of adjacent gap.
  assert.equal(canvasDrag.computeDropMarkerY(0, rects), 0);
  assert.equal(canvasDrag.computeDropMarkerY(1, rects), 105);
  assert.equal(canvasDrag.computeDropMarkerY(3, rects), 320);
});

test('WDL-244 reorderPageSections splices multi-step moves instead of swapping two items', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-reorder-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const pageFile = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(
    pageFile,
    [
      '---',
      '---',
      '<main>',
      '  <section id="one"><h2>First</h2></section>',
      '',
      '  <section id="two"><h2>Second</h2></section>',
      '',
      '  <section id="three"><h2>Third</h2></section>',
      '</main>',
      '',
    ].join('\n'),
  );
  const initial = pageSectionActions.readPageSections(dir, '/');
  assert.equal(initial.ok, true);
  assert.equal(initial.sections.length, 3);

  // Move first section (0) to end (2) -> [two, three, one].
  const movedDown = pageSectionActions.reorderPageSections(
    dir,
    '/',
    0,
    2,
    initial.hash,
  );
  assert.equal(movedDown.ok, true);
  assert.deepEqual(
    movedDown.sections.map((s) => s.anchorId),
    ['two', 'three', 'one'],
  );

  // Move last section (2) back to top (0) -> [one, two, three].
  const movedUp = pageSectionActions.reorderPageSections(
    dir,
    '/',
    2,
    0,
    movedDown.hash,
  );
  assert.equal(movedUp.ok, true);
  assert.deepEqual(
    movedUp.sections.map((s) => s.anchorId),
    ['one', 'two', 'three'],
  );
});

test('WDL-244 responsive CSS writes plain @media rules, imports once in Base.astro, and clears cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-resp-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    [
      '---',
      "import '../../cauldron/tokens.css';",
      '---',
      '<html><body><slot /></body></html>',
      '',
    ].join('\n'),
  );

  const id = responsiveCss.createResponsiveId(
    'src/pages/index.astro',
    12,
    3,
    'h1',
  );
  assert.equal(responsiveCss.isValidResponsiveId(id), true);

  const first = responsiveCss.writeResponsiveStyle(dir, id, 'tablet', {
    'font-size': 'var(--text-lg)',
    padding: 'var(--space-2)',
  });
  assert.equal(first.ok, true);
  assert.equal(
    first.writes.length,
    2,
    'writes responsive.css and updates Base.astro once',
  );

  const layoutAfter = fs.readFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    'utf8',
  );
  assert.match(layoutAfter, /import '\.\.\/\.\.\/cauldron\/responsive\.css';/);

  const second = responsiveCss.writeResponsiveStyle(dir, id, 'phone', {
    'font-size': 'var(--text-base)',
  });
  assert.equal(second.ok, true);
  assert.equal(second.writes.length, 1, 'does not duplicate Base.astro import');

  const cssText = fs.readFileSync(
    path.join(dir, responsiveCss.RESPONSIVE_CSS_REL),
    'utf8',
  );
  assert.match(cssText, /@media \(max-width: 768px\)/);
  assert.match(cssText, /@media \(max-width: 375px\)/);
  assert.ok(
    cssText.indexOf('max-width: 768px') < cssText.indexOf('max-width: 375px'),
    'tablet breakpoint precedes phone breakpoint in cascade order',
  );

  const readBack = responsiveCss.readResponsiveStyles(dir, id);
  assert.deepEqual(readBack, {
    tablet: { 'font-size': 'var(--text-lg)', padding: 'var(--space-2)' },
    phone: { 'font-size': 'var(--text-base)' },
  });

  // Clearing all tablet properties removes the empty tablet block.
  const cleared = responsiveCss.writeResponsiveStyle(dir, id, 'tablet', {
    'font-size': '',
    padding: '',
  });
  assert.equal(cleared.ok, true);
  assert.deepEqual(cleared.styles.tablet, {});
  assert.deepEqual(cleared.styles.phone, { 'font-size': 'var(--text-base)' });
  const cssAfterClear = fs.readFileSync(
    path.join(dir, responsiveCss.RESPONSIVE_CSS_REL),
    'utf8',
  );
  assert.equal(cssAfterClear.includes('max-width: 768px'), false);

  // Unsafe CSS values and invalid property names are refused.
  assert.equal(
    responsiveCss.writeResponsiveStyle(dir, id, 'phone', {
      color: 'red; background: url(https://evil.example)',
    }).ok,
    false,
  );
  assert.equal(
    responsiveCss.writeResponsiveStyle(dir, id, 'phone', {
      'bad prop': '1px',
    }).ok,
    false,
  );

  // User-authored CSS outside or alongside managed blocks is preserved intact.
  const cssPath = path.join(dir, responsiveCss.RESPONSIVE_CSS_REL);
  fs.writeFileSync(
    cssPath,
    [
      '/* Custom site styles */',
      '@media (max-width: 600px) {',
      '  .custom-banner { gap: 1rem; }',
      '}',
      '',
      fs.readFileSync(cssPath, 'utf8'),
    ].join('\n'),
  );
  const afterCustom = responsiveCss.writeResponsiveStyle(dir, id, 'tablet', {
    color: 'var(--accent)',
  });
  assert.equal(afterCustom.ok, true);
  const preservedCss = fs.readFileSync(cssPath, 'utf8');
  assert.match(preservedCss, /@media \(max-width: 600px\)/);
  assert.match(preservedCss, /\.custom-banner \{ gap: 1rem; \}/);
  assert.match(preservedCss, /color: var\(--accent\) !important;/);

  // Unique ID allocation never reuses an ID already present in source or responsive.css.
  const occupiedSource = `<section data-cauldron-r="${id}">Moved</section>\n<section>Now here</section>`;
  const freshId = responsiveCss.allocateResponsiveId(
    dir,
    occupiedSource,
    'src/pages/index.astro',
    12,
    3,
    'h1',
  );
  assert.notEqual(freshId, id);
  assert.equal(responsiveCss.isValidResponsiveId(freshId), true);
});

test('WDL-244 responsive CSS wires custom layouts, standalone pages, and visibly refuses unwireable sites', () => {
  // Custom layout (no Base.astro).
  const customDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-resp-custom-'),
  );
  fs.mkdirSync(path.join(customDir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(customDir, 'src/pages'), { recursive: true });
  const customLayout = path.join(customDir, 'src/layouts/Shell.astro');
  const customPage = path.join(customDir, 'src/pages/index.astro');
  fs.writeFileSync(
    customLayout,
    '---\n---\n<!doctype html><html><head></head><body><slot /></body></html>\n',
  );
  fs.writeFileSync(
    customPage,
    "---\nimport Shell from '../layouts/Shell.astro';\n---\n<Shell><h1>Hello</h1></Shell>\n",
  );
  const customId = responsiveCss.createResponsiveId(
    'src/pages/index.astro',
    4,
    8,
    'h1',
  );
  const customRes = responsiveCss.writeResponsiveStyle(
    customDir,
    customId,
    'phone',
    { padding: 'var(--space-2)' },
    { targetFile: customPage },
  );
  assert.equal(customRes.ok, true);
  assert.match(
    fs.readFileSync(customLayout, 'utf8'),
    /import '\.\.\/\.\.\/cauldron\/responsive\.css';/,
  );

  // Standalone layout-less page imports responsive.css directly.
  const standaloneDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-resp-standalone-'),
  );
  fs.mkdirSync(path.join(standaloneDir, 'src/pages/blog'), { recursive: true });
  const standalonePage = path.join(standaloneDir, 'src/pages/blog/post.astro');
  fs.writeFileSync(
    standalonePage,
    '<!doctype html><html><head></head><body><h1>Standalone</h1></body></html>\n',
  );
  const standaloneRes = responsiveCss.writeResponsiveStyle(
    standaloneDir,
    customId,
    'tablet',
    { color: 'var(--text)' },
    { targetFile: standalonePage },
  );
  assert.equal(standaloneRes.ok, true);
  assert.match(
    fs.readFileSync(standalonePage, 'utf8'),
    /import '\.\.\/\.\.\/\.\.\/cauldron\/responsive\.css';/,
  );

  // Site with no layout and non-page component refuses visibly without creating responsive.css.
  const orphanDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-resp-orphan-'),
  );
  fs.mkdirSync(path.join(orphanDir, 'src/components'), { recursive: true });
  const compFile = path.join(orphanDir, 'src/components/Card.astro');
  fs.writeFileSync(compFile, '<div>Card</div>\n');
  const refused = responsiveCss.writeResponsiveStyle(
    orphanDir,
    customId,
    'phone',
    { color: 'red' },
    { targetFile: compFile },
  );
  assert.equal(refused.ok, false);
  assert.equal(
    fs.existsSync(path.join(orphanDir, responsiveCss.RESPONSIVE_CSS_REL)),
    false,
  );
});

test('WDL-244 editing layer stays separate from preview viewport and resets on site switch', () => {
  const sample = {
    style: { color: 'var(--text)' },
    responsiveStyles: {
      tablet: { padding: 'var(--space-2)' },
      phone: { padding: 'var(--space-1)' },
    },
  };
  assert.deepEqual(responsiveLayer.layerStylesFor(sample, 'base'), {
    color: 'var(--text)',
  });
  assert.deepEqual(responsiveLayer.layerStylesFor(sample, 'tablet'), {
    padding: 'var(--space-2)',
  });
  assert.deepEqual(responsiveLayer.layerStylesFor(sample, 'phone'), {
    padding: 'var(--space-1)',
  });

  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.match(app, /useState<EditingLayer>\('base'\)/);
  assert.match(app, /setEditingLayer\('base'\)/);
  assert.match(app, /onViewportChange=\{setPreviewViewport\}/);
  assert.match(app, /onCompareChange=\{setCompareWidths\}/);

  const inspector = fs.readFileSync(
    path.join(repoRoot, 'src/components/Inspector.tsx'),
    'utf8',
  );
  assert.match(inspector, /aria-label="Editing layer"/);
  assert.match(inspector, /independent of preview width/);
  assert.match(inspector, /attr\.name !== 'data-cauldron-r'/);

  const outline = fs.readFileSync(
    path.join(repoRoot, 'src/components/PageOutline.tsx'),
    'utf8',
  );
  assert.match(outline, /setPointerCapture/);
  assert.match(outline, /computeDropTarget/);
  assert.match(outline, /role="status" aria-live="polite"/);

  const preload = fs.readFileSync(
    path.join(repoRoot, 'src/preview/preload.ts'),
    'utf8',
  );
  assert.match(preload, /kind: 'inline-text'/);
  assert.match(preload, /kind: 'reorder-sections'/);
  assert.match(preload, /contenteditable/);
  assert.match(preload, /if \(isCompareFrame\) return;/);
  assert.match(
    preload,
    /!event\.isTrusted/,
    'preview preload gates user interactions and writes on trusted events',
  );
  assert.match(
    preload,
    /editingUserTouched/,
    'inline text commit requires trusted user input',
  );
  assert.match(
    preload,
    /src\.column === sec\.column/,
    'canvas section lookup matches exact column and tag, never container tags on the same line',
  );
});

test('WDL-244 duplicating a styled section remaps responsive IDs and copies rules independently', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-dup-resp-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    "---\nimport '../../cauldron/tokens.css';\n---\n<html><body><slot /></body></html>\n",
  );
  const pageFile = path.join(dir, 'src/pages/index.astro');
  const origId = 'r-aaa11111';
  fs.writeFileSync(
    pageFile,
    `---\nimport Base from '../layouts/Base.astro';\n---\n<Base><main><section id="hero" data-cauldron-r="${origId}"><h1>Hero</h1></section><section id="next"><h2>Next</h2></section></main></Base>\n`,
  );
  const written = responsiveCss.writeResponsiveStyle(
    dir,
    origId,
    'phone',
    { padding: 'var(--space-2)' },
    { targetFile: pageFile },
  );
  assert.equal(written.ok, true);

  // Single-line sections report distinct 1-based columns.
  const initial = pageSectionActions.readPageSections(dir, '/');
  assert.equal(initial.ok, true);
  assert.equal(initial.sections.length, 2);
  assert.equal(initial.sections[0].line, initial.sections[1].line);
  assert.ok(initial.sections[1].column > initial.sections[0].column);

  // Duplicating section 0 gives the copy a distinct responsive ID and clones its CSS rules.
  const dup = pageSectionActions.duplicatePageSection(
    dir,
    '/',
    0,
    initial.hash,
  );
  assert.equal(dup.ok, true);
  const pageAfter = fs.readFileSync(pageFile, 'utf8');
  const ids = [...pageAfter.matchAll(/data-cauldron-r="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.equal(ids.length, 2);
  assert.equal(ids[0], origId);
  assert.notEqual(ids[1], origId);

  assert.deepEqual(responsiveCss.readResponsiveStyles(dir, ids[1]).phone, {
    padding: 'var(--space-2)',
  });

  // Clearing the copy's override leaves the original intact.
  const cleared = responsiveCss.writeResponsiveStyle(
    dir,
    ids[1],
    'phone',
    { padding: '' },
    { targetFile: pageFile },
  );
  assert.equal(cleared.ok, true);
  assert.deepEqual(responsiveCss.readResponsiveStyles(dir, ids[1]).phone, {});
  assert.deepEqual(responsiveCss.readResponsiveStyles(dir, origId).phone, {
    padding: 'var(--space-2)',
  });
});

// ---------------------------------------------------------------------------
// WDL-266: SEO panel that writes into the site's own files.
const seo = await import('../src/main/seo.ts');

test('WDL-266 layout-prop SEO writes <Base> props and updates Base.astro <head> once', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-seo-layout-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const layoutFile = path.join(dir, 'src/layouts/Base.astro');
  const pageFile = path.join(dir, 'src/pages/index.astro');

  fs.writeFileSync(
    layoutFile,
    [
      '---',
      "import '../../cauldron/tokens.css';",
      'interface Props {',
      '  title: string;',
      '}',
      'const { title } = Astro.props;',
      '---',
      '<!doctype html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="utf-8" />',
      '    <title>{title}</title>',
      '  </head>',
      '  <body><slot /></body>',
      '</html>',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    pageFile,
    [
      '---',
      "import Base from '../layouts/Base.astro';",
      '---',
      '<Base title="Sunrise Bakery">',
      '  <main><h1>Fresh bread daily</h1></main>',
      '</Base>',
      '',
    ].join('\n'),
  );

  const initial = seo.readPageSeo(dir, 'src/pages/index.astro');
  assert.equal('problem' in initial, false);
  assert.equal(initial.storage, 'layout-props');
  assert.equal(initial.fields.title.value, 'Sunrise Bakery');
  assert.equal(initial.fields.description.value, '');

  const first = seo.writePageSeo(dir, 'src/pages/index.astro', initial.hash, {
    title: 'Sunrise Bakery — Melbourne',
    description: 'Sourdough baked every morning in Fitzroy.',
    image: '/images/share.jpg',
    imageAlt: 'Warm sourdough loaves on a wooden counter',
    noindex: true,
  });
  assert.equal(first.ok, true);
  assert.equal(
    first.writes.length,
    2,
    'updates Base.astro and index.astro in one batch',
  );
  assert.equal(first.entry.fields.title.value, 'Sunrise Bakery — Melbourne');
  assert.equal(
    first.entry.fields.description.value,
    'Sourdough baked every morning in Fitzroy.',
  );
  assert.equal(first.entry.fields.image.value, '/images/share.jpg');
  assert.equal(
    first.entry.fields.imageAlt.value,
    'Warm sourdough loaves on a wooden counter',
  );
  assert.equal(first.entry.fields.noindex.value, true);

  const layoutAfter = fs.readFileSync(layoutFile, 'utf8');
  assert.match(layoutAfter, /description\?: string;/);
  assert.match(layoutAfter, /image\?: string;/);
  assert.match(layoutAfter, /imageAlt\?: string;/);
  assert.match(layoutAfter, /noindex\?: boolean;/);
  assert.match(layoutAfter, /meta name="description" content=\{description\}/);
  assert.match(layoutAfter, /property="og:image"/);
  assert.match(layoutAfter, /property="og:image:alt"/);
  assert.match(layoutAfter, /name="robots" content="noindex, nofollow"/);

  // Second save does not duplicate props or meta tags in Base.astro.
  const second = seo.writePageSeo(
    dir,
    'src/pages/index.astro',
    first.entry.hash,
    {
      description: 'Updated bakery description.',
      noindex: false,
    },
  );
  assert.equal(second.ok, true);
  assert.equal(
    second.writes.length,
    1,
    'only touches index.astro once Base.astro is wired',
  );
  assert.equal(second.entry.fields.noindex.value, false);
  assert.match(
    fs.readFileSync(pageFile, 'utf8'),
    /noindex=\{false\}/,
    'disabling noindex writes explicit noindex={false} so layout defaults cannot override it',
  );
  assert.equal(
    fs.readFileSync(layoutFile, 'utf8').match(/name="description"/g)?.length,
    1,
  );
});

test('WDL-266 standalone <head>, Markdown frontmatter, hash conflict, and shared-layout literal refusal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-seo-cases-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/content/posts'), { recursive: true });

  // 1. Standalone layout-less Astro page round-trip.
  const standaloneFile = path.join(dir, 'src/pages/landing.astro');
  fs.writeFileSync(
    standaloneFile,
    '<!doctype html><html><head><title>Landing</title></head><body><h1>Hi</h1></body></html>\n',
  );
  const standaloneRead = seo.readPageSeo(dir, 'src/pages/landing.astro');
  assert.equal(standaloneRead.storage, 'page-head');
  const standaloneSave = seo.writePageSeo(
    dir,
    'src/pages/landing.astro',
    standaloneRead.hash,
    {
      title: 'Launch Page',
      description: 'Standalone page description.',
      image: 'https://example.com/card.png',
      imageAlt: 'Launch card',
      noindex: true,
    },
  );
  assert.equal(standaloneSave.ok, true);
  const standaloneAfter = fs.readFileSync(standaloneFile, 'utf8');
  assert.match(standaloneAfter, /<title>Launch Page<\/title>/);
  assert.match(
    standaloneAfter,
    /<meta name="description" content="Standalone page description\." \/>/,
  );
  assert.match(
    standaloneAfter,
    /<meta name="robots" content="noindex, nofollow" \/>/,
  );

  // Hash conflict refuses stale write without overwriting disk.
  const stale = seo.writePageSeo(
    dir,
    'src/pages/landing.astro',
    standaloneRead.hash,
    { title: 'Stale Overwrite' },
  );
  assert.equal(stale.ok, false);
  assert.equal(stale.conflict, true);
  assert.match(fs.readFileSync(standaloneFile, 'utf8'), /Launch Page/);

  // Unsafe share image URL scheme is refused.
  const badUrl = seo.writePageSeo(
    dir,
    'src/pages/landing.astro',
    standaloneSave.entry.hash,
    { image: 'javascript:alert(1)' },
  );
  assert.equal(badUrl.ok, false);

  // Standalone titles containing `{` / `}` are escaped safely and remain editable.
  const braceSave = seo.writePageSeo(
    dir,
    'src/pages/landing.astro',
    standaloneSave.entry.hash,
    { title: 'Hello {world}' },
  );
  assert.equal(braceSave.ok, true);
  assert.match(
    fs.readFileSync(standaloneFile, 'utf8'),
    /<title>Hello &#123;world&#125;<\/title>/,
  );
  assert.equal(braceSave.entry.fields.title.value, 'Hello {world}');
  assert.equal(braceSave.entry.fields.title.locked, undefined);

  // 2. Markdown content frontmatter round-trip preserves body and unrelated keys,
  // and cleanly replaces multiline YAML block scalars without leaving orphaned lines.
  const postFile = path.join(dir, 'src/content/posts/hello.md');
  fs.writeFileSync(
    postFile,
    [
      '---',
      'title: "Hello"',
      'description: >-',
      '  First line of old multiline',
      '  YAML description.',
      'author: "Billy"',
      '---',
      '',
      'Body paragraph stays intact.',
      '',
    ].join('\n'),
  );
  const postRead = seo.readPageSeo(dir, 'src/content/posts/hello.md');
  assert.equal(postRead.storage, 'frontmatter');
  assert.equal(
    postRead.fields.description.value,
    'First line of old multiline YAML description.',
  );
  const postSave = seo.writePageSeo(
    dir,
    'src/content/posts/hello.md',
    postRead.hash,
    {
      description: 'First post summary.',
      image: '/images/post.jpg',
      imageAlt: 'Post cover',
      noindex: true,
    },
  );
  assert.equal(postSave.ok, true);
  const postAfter = fs.readFileSync(postFile, 'utf8');
  assert.match(postAfter, /author: "Billy"/);
  assert.match(postAfter, /description: "First post summary\."/);
  assert.equal(
    postAfter.includes('First line of old multiline'),
    false,
    'multiline YAML continuation lines are removed cleanly',
  );
  assert.match(postAfter, /noindex: true/);
  assert.match(postAfter, /Body paragraph stays intact\./);

  // 2b. Imported layout without frontmatter initializes Props + Astro.props before adding <head> expressions.
  const bareLayout = path.join(dir, 'src/layouts/Bare.astro');
  const barePage = path.join(dir, 'src/pages/bare.astro');
  fs.writeFileSync(
    bareLayout,
    '<!doctype html><html><head><meta charset="utf-8" /></head><body><slot /></body></html>\n',
  );
  fs.writeFileSync(
    barePage,
    "---\nimport Bare from '../layouts/Bare.astro';\n---\n<Bare><main>Bare</main></Bare>\n",
  );
  const bareRead = seo.readPageSeo(dir, 'src/pages/bare.astro');
  assert.equal(bareRead.storage, 'layout-props');
  const bareSave = seo.writePageSeo(
    dir,
    'src/pages/bare.astro',
    bareRead.hash,
    {
      title: 'Bare Page',
      description: 'Now has frontmatter props.',
    },
  );
  assert.equal(bareSave.ok, true);
  const bareLayoutAfter = fs.readFileSync(bareLayout, 'utf8');
  assert.match(bareLayoutAfter, /^---\ninterface Props \{/);
  assert.match(
    bareLayoutAfter,
    /const \{ title, description \} = Astro\.props;/,
  );
  assert.match(bareLayoutAfter, /<title>\{title\}<\/title>/);
  assert.match(
    bareLayoutAfter,
    /\{description && <meta name="description" content=\{description\} \/>\}/,
  );

  // 3. Shared layout hardcoded literal is refused with "set by code in <file>:<line>".
  const sharedLayout = path.join(dir, 'src/layouts/Fixed.astro');
  const sharedPage = path.join(dir, 'src/pages/about.astro');
  fs.writeFileSync(
    sharedLayout,
    '---\n---\n<!doctype html><html><head>\n<title>Fixed Site Title</title>\n</head><body><slot /></body></html>\n',
  );
  fs.writeFileSync(
    sharedPage,
    "---\nimport Fixed from '../layouts/Fixed.astro';\n---\n<Fixed><main>About</main></Fixed>\n",
  );
  const lockedRead = seo.readPageSeo(dir, 'src/pages/about.astro');
  assert.equal(lockedRead.fields.title.inherited, 'Fixed Site Title');
  assert.match(
    lockedRead.fields.title.locked ?? '',
    /^set by code in src\/layouts\/Fixed\.astro:4$/,
  );
  const lockedSave = seo.writePageSeo(
    dir,
    'src/pages/about.astro',
    lockedRead.hash,
    { title: 'About Us' },
  );
  assert.equal(lockedSave.ok, false);
  assert.match(
    lockedSave.problem,
    /set by code in src\/layouts\/Fixed\.astro:4/,
  );

  // 4. Shared layout dynamic expression not bound to page prop (e.g. `{site.description}`) is also refused.
  const computedLayout = path.join(dir, 'src/layouts/Computed.astro');
  const computedPage = path.join(dir, 'src/pages/computed.astro');
  fs.writeFileSync(
    computedLayout,
    [
      '---',
      'const site = { description: "Global" };',
      '---',
      '<!doctype html><html><head>',
      '<meta name="description" content={site.description} />',
      '</head><body><slot /></body></html>',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    computedPage,
    "---\nimport Computed from '../layouts/Computed.astro';\n---\n<Computed><main>Hi</main></Computed>\n",
  );
  const computedRead = seo.readPageSeo(dir, 'src/pages/computed.astro');
  assert.match(
    computedRead.fields.description.locked ?? '',
    /^set by code in src\/layouts\/Computed\.astro:5$/,
  );
  const computedSave = seo.writePageSeo(
    dir,
    'src/pages/computed.astro',
    computedRead.hash,
    { description: 'Page specific' },
  );
  assert.equal(computedSave.ok, false);
  assert.match(
    computedSave.problem,
    /set by code in src\/layouts\/Computed\.astro:5/,
  );
});

test('WDL-266 measured SEO quality findings check title, 1-160 char description, and share image alt', () => {
  const findings = seo.summariseSeoChecks([
    {
      page: '/',
      title: 'Home',
      description: 'Good short description.',
      ogImage: '/share.png',
      ogImageAlt: 'Hero screenshot',
    },
    {
      page: '/about/',
      title: '',
      description: 'a'.repeat(165),
      ogImage: '/about.png',
      ogImageAlt: '',
    },
  ]);
  assert.equal(findings.length, 3);
  const byId = Object.fromEntries(findings.map((f) => [f.id, f]));
  assert.equal(byId['seo-title'].status, 'fail');
  assert.match(byId['seo-title'].detail, /\/about\//);
  assert.equal(byId['seo-description'].status, 'fail');
  assert.match(byId['seo-description'].detail, /165 chars/);
  assert.equal(byId['seo-share-image-alt'].status, 'fail');
  assert.match(byId['seo-share-image-alt'].detail, /\/about\//);

  const passing = seo.summariseSeoChecks([
    {
      page: '/',
      title: 'Home',
      description: 'Concise summary under 160 chars.',
      ogImage: '/share.png',
      ogImageAlt: 'Share preview',
    },
  ]);
  assert.equal(
    passing.every((f) => f.status === 'pass' && f.kind === 'measured'),
    true,
  );
});

// WDL-270: the app's own chrome. Two classes of slop, guarded as classes.
const appStyleFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|tsx)$/.test(entry.name)) out.push(full);
    }
  };
  walk(path.join(repoRoot, 'src'));
  return out;
};

// WDL-271: the same guard covers the site code Cauldron writes (library
// pieces, starter templates, direction CSS), and widths in rem/em as well
// as px. e2e.ts is skipped: its negative control is deliberately striped.
const siteAndAppSourceFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|tsx|ts)$/.test(entry.name) && entry.name !== 'e2e.ts')
        out.push(full);
    }
  };
  walk(path.join(repoRoot, 'src'));
  return out;
};

// A stripe is 2px or more; in rem/em that is 0.125 or more at a 16px root.
const stripeThick = (amount, unit) =>
  unit === 'px' ? Number(amount) >= 2 : Number(amount) >= 0.125;

test('WDL-270 the app has no coloured side stripes on cards, notices or rows', () => {
  const stripes = [];
  for (const file of siteAndAppSourceFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(repoRoot, file);
    const rules = [
      // border-left: 3px solid …, borderLeft: '0.25rem solid …'
      /border-?(?:left|right|inline-?start|inline-?end)\s*:\s*['"`]?\s*(\d*\.?\d+)(px|rem|em)\s+solid/gi,
      // border-left-color: …, borderLeftColor: …
      /border-?(?:left|right|inline-?start|inline-?end)-?color\s*:/gi,
      // box-shadow: inset 3px 0 0 …, inset -0.25rem 0 0 …
      /box-?shadow\s*:\s*['"`]?\s*inset\s+-?(\d*\.?\d+)(px|rem|em)\s+0(?![.\d])/gi,
    ];
    for (const rule of rules) {
      for (const match of text.matchAll(rule)) {
        if (match[1] !== undefined && !stripeThick(match[1], match[2]))
          continue;
        stripes.push(
          `${rel}:${text.slice(0, match.index).split('\n').length} ${match[0]}`,
        );
      }
    }
  }
  assert.deepEqual(
    stripes,
    [],
    'side stripes read as generated UI; tint the whole box instead',
  );
});

test('WDL-270 every token the app uses is defined, so light mode never falls back to dark', () => {
  const defined = new Set();
  const used = [];
  const texts = appStyleFiles().map((file) => [
    file,
    fs.readFileSync(file, 'utf8'),
  ]);
  for (const [, text] of texts) {
    for (const m of text.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defined.add(m[1]);
    for (const m of text.matchAll(/['"](--[a-zA-Z0-9-]+)['"]\s*[:\],)]/g))
      defined.add(m[1]);
  }
  for (const file of fs.readdirSync(path.join(repoRoot, 'src'), {
    recursive: true,
  })) {
    if (!/\.(ts|tsx)$/.test(String(file))) continue;
    const text = fs.readFileSync(
      path.join(repoRoot, 'src', String(file)),
      'utf8',
    );
    for (const m of text.matchAll(/setProperty\(\s*['"](--[a-zA-Z0-9-]+)/g))
      defined.add(m[1]);
  }
  for (const [file, text] of texts) {
    for (const m of text.matchAll(/var\((--[a-zA-Z0-9-]+)/g)) {
      // Site tokens (--cauldron-*) and direction-card tokens (--dm-*) belong to
      // the sites and cards Cauldron renders, not to the app's own chrome.
      if (/^--(cauldron|dm)-/.test(m[1]) || defined.has(m[1])) continue;
      used.push(
        `${path.relative(repoRoot, file)}:${text.slice(0, m.index).split('\n').length} ${m[1]}`,
      );
    }
  }
  assert.deepEqual(used, [], 'undefined tokens');
});

test('WDL-269 SEO writes & and quotes into <Base> props so the page shows them as typed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-seo-entities-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    [
      '---',
      'const { title } = Astro.props;',
      '---',
      '<html><head><title>{title}</title></head><body><slot /></body></html>',
      '',
    ].join('\n'),
  );
  const page = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(
    page,
    [
      '---',
      "import Base from '../layouts/Base.astro';",
      '---',
      '<Base title="Sunrise Bakery">',
      '  <main><h1>Hi</h1></main>',
      '</Base>',
      '',
    ].join('\n'),
  );
  const before = seo.readPageSeo(dir, 'src/pages/index.astro');
  const plain = seo.writePageSeo(dir, 'src/pages/index.astro', before.hash, {
    title: 'Bakery & Hearth',
  });
  assert.equal(plain.ok, true, JSON.stringify(plain));
  let text = fs.readFileSync(page, 'utf8');
  assert.match(text, /<Base title="Bakery & Hearth">/);
  assert.doesNotMatch(text, /&amp;/);
  const afterPlain = seo.readPageSeo(dir, 'src/pages/index.astro');
  assert.equal(afterPlain.fields.title.value, 'Bakery & Hearth');

  const quoted = seo.writePageSeo(
    dir,
    'src/pages/index.astro',
    afterPlain.hash,
    { title: 'Say "hi" & stay' },
  );
  assert.equal(quoted.ok, true, JSON.stringify(quoted));
  text = fs.readFileSync(page, 'utf8');
  assert.ok(text.includes('<Base title={"Say \\"hi\\" & stay"}>'), text);
  assert.equal(
    seo.readPageSeo(dir, 'src/pages/index.astro').fields.title.value,
    'Say "hi" & stay',
  );
});

test('WDL-267 the confirm dialog is never closed by its own effect cleanup', () => {
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const start = app.indexOf('function ConfirmDialog(');
  const body = app.slice(start, app.indexOf('\nexport function App(', start));
  assert.ok(start >= 0 && body.includes('showModal()'));
  // StrictMode re-runs effects on the same node; a cleanup close() fires
  // `close`, onClose treats it as Cancel, and the dialog disappears at once.
  assert.doesNotMatch(body, /return \(\) => \{[^}]*\.close\(/);
});

const { execFileSync: execGitSync } = await import('node:child_process');
const { isSafeGitRefArg, publish: publishSec } =
  await import('../src/main/publishing.ts');
const { SAFE_PKG_NAME_RE } = await import('../src/main/dependencies.ts');
const { writeDirection: writeDirectionSec, DIRECTIONS: DIRECTIONS_SEC } =
  await import('../src/main/directions.ts');

test('Security C1: preview:report enforces origin, inline-text binds to selection, reorder uses tracked URL, and pill uses closed Shadow DOM', () => {
  const mainIndex = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const reportStart = mainIndex.indexOf("ipcMain.on(\n    'preview:report'");
  const reportBlock = mainIndex.slice(reportStart, reportStart + 1400);
  assert.ok(reportStart >= 0);
  assert.ok(
    reportBlock.includes('event.senderFrame?.url') &&
      reportBlock.includes(
        'new URL(frameUrl).origin !== new URL(serverUrl).origin',
      ),
    'preview:report must verify senderFrame origin matches local server',
  );

  const inlineStart = mainIndex.indexOf('function handleInlineTextEdit(');
  const inlineEnd = mainIndex.indexOf('function handleCanvasSectionReorder(');
  const inlineBlock = mainIndex.slice(inlineStart, inlineEnd);
  assert.ok(inlineStart >= 0 && inlineEnd > inlineStart);
  assert.equal(
    inlineBlock.includes('handlePick('),
    false,
    'handleInlineTextEdit must never switch selection to an untrusted preview payload',
  );
  assert.ok(
    inlineBlock.includes('state.selection?.snapshot.textEditable'),
    'handleInlineTextEdit must require an existing text-editable selection',
  );

  const reorderEnd = mainIndex.indexOf('function handlePick(', inlineEnd);
  const reorderBlock = mainIndex.slice(inlineEnd, reorderEnd);
  assert.equal(
    reorderBlock.includes('req.url ??'),
    false,
    'handleCanvasSectionReorder must not trust preview window.location.href',
  );

  const preloadSrc = fs.readFileSync(
    path.join(repoRoot, 'src/preview/preload.ts'),
    'utf8',
  );
  assert.ok(
    preloadSrc.includes("attachShadow({ mode: 'closed' })"),
    'selection pill must mount inside a closed Shadow DOM',
  );
  assert.ok(
    preloadSrc.includes('editingTrustedText') &&
      preloadSrc.includes('rawText !== trustedText'),
    'finishInlineEdit must reject text mutated after the last trusted input event',
  );
});

test('Security C2: isInside rejects dangling symlinks outside root and writeDirection refuses symlink targets', () => {
  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-c2-outer-'));
  const site = path.join(outer, 'site');
  fs.mkdirSync(path.join(site, 'cauldron'), { recursive: true });

  const outsideDangling = path.join(outer, 'outside-new.css');
  const danglingLink = path.join(site, 'cauldron', 'tokens.css');
  fs.symlinkSync(outsideDangling, danglingLink);

  assert.equal(
    isInside(site, danglingLink),
    false,
    'dangling symlink pointing outside root must not pass isInside',
  );

  const loopA = path.join(site, 'loop-a');
  const loopB = path.join(site, 'loop-b');
  fs.symlinkSync(loopB, loopA);
  fs.symlinkSync(loopA, loopB);
  assert.equal(isInside(site, loopA), false, 'symlink loop must return false');

  const dirResult = writeDirectionSec(site, DIRECTIONS_SEC[0]);
  assert.equal(dirResult.ok, false);
  assert.equal(
    fs.existsSync(outsideDangling),
    false,
    'writeDirection must never create a file outside root through a dangling symlink',
  );

  // Verify writeFileAtomic cannot be redirected by a pre-planted PID temp symlink.
  fs.unlinkSync(danglingLink);
  const outsideExisting = path.join(outer, 'outside-existing.css');
  fs.writeFileSync(outsideExisting, 'untouched', 'utf8');
  fs.symlinkSync(
    outsideExisting,
    path.join(site, 'cauldron', `.tokens.css.cauldron-${process.pid}`),
  );
  const cleanDirResult = writeDirectionSec(site, DIRECTIONS_SEC[0]);
  assert.equal(cleanDirResult.ok, true);
  assert.equal(
    fs.readFileSync(outsideExisting, 'utf8'),
    'untouched',
    'writeFileAtomic must use a unique wx temp file so planted temp symlinks cannot redirect writes',
  );

  fs.rmSync(outer, { recursive: true, force: true });
});

test('Security C3: publish refuses leading-hyphen git remote names so flags cannot be injected', () => {
  assert.equal(isSafeGitRefArg('origin'), true);
  assert.equal(isSafeGitRefArg('main'), true);
  assert.equal(isSafeGitRefArg('--receive-pack=id'), false);
  assert.equal(isSafeGitRefArg('--exec=touch /tmp/pwn'), false);
  assert.equal(isSafeGitRefArg('-u'), false);
  assert.equal(isSafeGitRefArg('bad remote'), false);

  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-c3-git-'));
  const markerFile = path.join(repo, 'pwned');
  execGitSync('git', ['init', '-b', 'main'], { cwd: repo });
  execGitSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
  execGitSync('git', ['config', 'user.email', 'test@example.com'], {
    cwd: repo,
  });
  fs.appendFileSync(
    path.join(repo, '.git', 'config'),
    `\n[remote "--receive-pack=touch ${markerFile}"]\n\turl = https://example.invalid/repo.git\n`,
    'utf8',
  );
  fs.writeFileSync(path.join(repo, 'README.md'), 'init\n', 'utf8');
  execGitSync('git', ['add', 'README.md'], { cwd: repo });
  execGitSync('git', ['commit', '-m', 'Initial commit'], { cwd: repo });
  fs.writeFileSync(path.join(repo, 'index.astro'), '<h1>Hi</h1>\n', 'utf8');

  const res = publishSec(repo, { message: 'Test publish', push: true });
  assert.equal(res.ok, false);
  assert.match(res.problem ?? '', /not safe to push/i);
  assert.equal(
    fs.existsSync(markerFile),
    false,
    'injected --receive-pack command must never execute',
  );

  fs.rmSync(repo, { recursive: true, force: true });
});

test('Security C4: package name validation rejects leading-hyphen flags in findMissingPackages and planMissingPackageInstall', () => {
  assert.equal(SAFE_PKG_NAME_RE.test('lucide-react'), true);
  assert.equal(SAFE_PKG_NAME_RE.test('@astrojs/tailwind'), true);
  assert.equal(SAFE_PKG_NAME_RE.test('--userconfig'), false);
  assert.equal(SAFE_PKG_NAME_RE.test('-g'), false);
  assert.equal(SAFE_PKG_NAME_RE.test('@scope/-bad'), false);

  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-c4-deps-'));
  fs.mkdirSync(path.join(site, 'src/pages'), { recursive: true });
  fs.writeFileSync(
    path.join(site, 'package.json'),
    JSON.stringify({ name: 'demo', dependencies: { astro: '^5.0.0' } }),
  );
  fs.writeFileSync(
    path.join(site, 'src/pages/index.astro'),
    "---\nimport '--userconfig';\nimport 'lucide-react';\n---\n<h1>Hi</h1>\n",
  );

  const missing = findMissingPackages(site);
  assert.deepEqual(missing, ['lucide-react']);

  const badPlan = planMissingPackageInstall({
    setupManager: 'npm',
    packages: ['--userconfig', 'rc'],
    resolveToolOverride: () => '/usr/bin/npm',
  });
  assert.equal(badPlan.ok, false);
  assert.match(badPlan.problem, /unsafe package name/i);

  fs.rmSync(site, { recursive: true, force: true });
});

const { isSafeSessionId, clearHermesConnection } =
  await import('../src/main/agent.ts');
const { isBlockedRemoteHostname, isPrivateOrLocalIp } =
  await import('../src/main/files.ts');
const { isSafeGitHubRepoSlug } = await import('../src/main/publishing.ts');
const { serveDist: serveDistSec } = await import('../src/main/quality.ts');

test('Security H1 & H2: sessionId rejects flags, clearHermesConnection scrubs secrets, and Claude MCP config avoids argv', () => {
  assert.equal(isSafeSessionId('session_abc-123:4'), true);
  assert.equal(isSafeSessionId('--dangerously-skip-permissions'), false);
  assert.equal(isSafeSessionId('-c'), false);
  assert.equal(isSafeSessionId('bad id with spaces'), false);

  const hermesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h2-'));
  const envFile = path.join(hermesDir, '.env');
  const prevEnv = process.env.CAULDRON_HERMES_ENV_FILE;
  process.env.CAULDRON_HERMES_ENV_FILE = envFile;
  try {
    fs.writeFileSync(
      envFile,
      'OTHER=keep\nCAULDRON_MCP_URL=http://127.0.0.1:9999/mcp\nCAULDRON_MCP_CODE=secret123\n',
      'utf8',
    );
    assert.equal(clearHermesConnection(), true);
    const scrubbed = fs.readFileSync(envFile, 'utf8');
    assert.equal(scrubbed.includes('CAULDRON_MCP_CODE'), false);
    assert.equal(scrubbed.includes('CAULDRON_MCP_URL'), false);
    assert.equal(scrubbed.includes('OTHER=keep'), true);
  } finally {
    if (prevEnv === undefined) delete process.env.CAULDRON_HERMES_ENV_FILE;
    else process.env.CAULDRON_HERMES_ENV_FILE = prevEnv;
    fs.rmSync(hermesDir, { recursive: true, force: true });
  }
});

test('Security H3: editCssRule rejects </style> breakout and delimiter injection in selector', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h3-'));
  fs.mkdirSync(path.join(site, 'src/pages'), { recursive: true });
  const page = path.join(site, 'src/pages/index.astro');
  const initial =
    '---\n---\n<main><h1>Hi</h1></main>\n<style>\n.hero { color: black; }\n</style>\n';
  fs.writeFileSync(page, initial, 'utf8');
  const baseHash = hashOf(initial);

  const breakout = editCssRule(
    site,
    'src/pages/index.astro',
    '</style><script>alert(1)</script><style>.x',
    'color',
    'blue',
    baseHash,
  );
  assert.equal(breakout.ok, false);
  assert.equal(fs.readFileSync(page, 'utf8'), initial);

  const braceInject = editCssRule(
    site,
    'src/pages/index.astro',
    '.a { color: red; } .b',
    'color',
    'blue',
    baseHash,
  );
  assert.equal(braceInject.ok, false);
  assert.equal(fs.readFileSync(page, 'utf8'), initial);

  fs.rmSync(site, { recursive: true, force: true });
});

const h4h5Results = await (async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h4-'));
  const localBlocked = await downloadAndSaveStockPhoto(site, {
    photoId: 'test',
    url: 'https://127.0.0.1/secret.png',
  });
  const redirectBlocked = await downloadAndSaveStockPhoto(site, {
    photoId: 'test',
    url: 'https://images.example.com/a.png',
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:4321/internal' },
      }),
  });
  const bigChunk = new Uint8Array(64);
  const streamBlocked = await downloadAndSaveStockPhoto(site, {
    photoId: 'big',
    url: 'https://images.example.com/big.png',
    maxBytes: 100,
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bigChunk);
            controller.enqueue(bigChunk);
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'image/png' } },
      ),
  });
  fs.rmSync(site, { recursive: true, force: true });

  const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h5-'));
  const dist = path.join(outer, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const secret = path.join(outer, 'secret.txt');
  fs.writeFileSync(secret, 'top-secret', 'utf8');
  fs.writeFileSync(path.join(dist, 'index.html'), '<h1>OK</h1>', 'utf8');
  fs.symlinkSync(secret, path.join(dist, 'leak.txt'));
  const srv = await serveDistSec(dist);
  let okStatus = 0;
  let leakStatus = 0;
  try {
    okStatus = (await fetch(`${srv.url}index.html`)).status;
    leakStatus = (await fetch(`${srv.url}leak.txt`)).status;
  } finally {
    srv.close();
    fs.rmSync(outer, { recursive: true, force: true });
  }
  return { localBlocked, redirectBlocked, streamBlocked, okStatus, leakStatus };
})();

test('Security H4: SSRF hostname/IP guards and stock-photo redirect/streaming limits work', () => {
  assert.equal(isBlockedRemoteHostname('localhost'), true);
  assert.equal(isBlockedRemoteHostname('127.0.0.1'), true);
  assert.equal(isBlockedRemoteHostname('169.254.169.254'), true);
  assert.equal(isBlockedRemoteHostname('10.0.0.5'), true);
  assert.equal(isBlockedRemoteHostname('[::1]'), true);
  assert.equal(isPrivateOrLocalIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedRemoteHostname('images.unsplash.com'), false);

  assert.equal(h4h5Results.localBlocked.ok, false);
  assert.equal(h4h5Results.redirectBlocked.ok, false);
  assert.equal(h4h5Results.streamBlocked.ok, false);
  assert.match(h4h5Results.streamBlocked.problem, /limit/i);
});

test('Security H5: serveDist blocks symlink escapes outside dist and inspectionWindow uses isolated partition', () => {
  assert.equal(h4h5Results.okStatus, 200);
  assert.equal(h4h5Results.leakStatus, 403);

  const qualitySrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/quality.ts'),
    'utf8',
  );
  assert.ok(qualitySrc.includes("partition: 'cauldron-quality'"));
  assert.ok(qualitySrc.includes('setPermissionRequestHandler'));
});

test('Security H6: parseGitHubRepoFromRemote rejects flags/traversal and credential.helper shell-quotes ghBin', () => {
  assert.equal(
    parseGitHubRepoFromRemote('https://github.com/cre8tivoz/cauldron.git'),
    'cre8tivoz/cauldron',
  );
  assert.equal(
    parseGitHubRepoFromRemote('https://github.com/org/.website.git'),
    'org/.website',
  );
  assert.equal(isSafeGitHubRepoSlug('org/.'), false);
  assert.equal(isSafeGitHubRepoSlug('org/..'), false);
  assert.equal(
    parseGitHubRepoFromRemote('https://github.com/--flag/repo'),
    null,
  );
  assert.equal(
    parseGitHubRepoFromRemote('https://github.com/owner/repo?x=1'),
    null,
  );
  assert.equal(isSafeGitHubRepoSlug('../etc'), false);
  assert.equal(isSafeGitHubRepoSlug('owner/-repo'), false);

  const pubSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/publishing.ts'),
    'utf8',
  );
  assert.ok(pubSrc.includes('credential.helper=!${shellQuotePosix(ghBin)}'));
});

const { applyEdit: applyEditH7 } = await import('../src/main/edit.ts');

test('H7: inline style editing preserves quoted font-family and HTML entities across repeated edits', () => {
  const initial = '<p>Hello</p>\n';
  const loc = { file: 'index.astro', line: 1, column: 1, name: 'p' };
  const first = applyEditH7(
    initial,
    loc,
    {
      kind: 'style',
      properties: { 'font-family': '"Source Sans 3", sans-serif' },
    },
    {},
  );
  assert.equal(first.ok, true);
  const second = applyEditH7(
    first.text,
    loc,
    { kind: 'style', properties: { color: 'red' } },
    {},
  );
  assert.equal(second.ok, true);
  assert.equal(
    second.text.includes('&amp;quot'),
    false,
    `Must not double-escape entities: ${second.text}`,
  );
  assert.ok(
    second.text.includes(
      'font-family: &quot;Source Sans 3&quot;, sans-serif; color: red',
    ),
    second.text,
  );
});

test('H8 & H11: SEO handles empty frontmatter, nested interface Props, and Astro.props object defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h8-h11-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });

  const mdFile = path.join(dir, 'src/pages/post.md');
  fs.writeFileSync(
    mdFile,
    '---\n---\n# Heading\n\nIntro\n\n---\n\nSecond\n',
    'utf8',
  );
  const mdBefore = seo.readPageSeo(dir, 'src/pages/post.md');
  const mdWrite = seo.writePageSeo(dir, 'src/pages/post.md', mdBefore.hash, {
    title: 'Post Title',
  });
  assert.equal(mdWrite.ok, true, JSON.stringify(mdWrite));
  const mdAfter = fs.readFileSync(mdFile, 'utf8');
  assert.ok(
    mdAfter.startsWith('---\ntitle: "Post Title"\n---\n# Heading'),
    mdAfter,
  );

  const layoutFile = path.join(dir, 'src/layouts/Base.astro');
  fs.writeFileSync(
    layoutFile,
    [
      '---',
      'interface Props {',
      '  title: string;',
      '  author?: { name: string };',
      '}',
      'const { title, author = { name: "A" } } = Astro.props;',
      '---',
      '<html><head><title>{title}</title></head><body><slot /></body></html>',
      '',
    ].join('\n'),
    'utf8',
  );
  const pageFile = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(
    pageFile,
    [
      '---',
      "import Base from '../layouts/Base.astro';",
      '---',
      '<Base title="Home"><main><h1>Hi</h1></main></Base>',
      '',
    ].join('\n'),
    'utf8',
  );
  const pageBefore = seo.readPageSeo(dir, 'src/pages/index.astro');
  const pageWrite = seo.writePageSeo(
    dir,
    'src/pages/index.astro',
    pageBefore.hash,
    { description: 'Fresh description' },
  );
  assert.equal(pageWrite.ok, true, JSON.stringify(pageWrite));
  const layoutAfter = fs.readFileSync(layoutFile, 'utf8');
  assert.ok(
    layoutAfter.includes(
      'author?: { name: string };\n  description?: string;\n}',
    ),
    layoutAfter,
  );
  assert.equal(
    (layoutAfter.match(/= Astro\.props/g) ?? []).length,
    1,
    `Must not append duplicate Astro.props destructuring: ${layoutAfter}`,
  );
  assert.ok(
    layoutAfter.includes(
      'const { title, author = { name: "A" }, description } = Astro.props;',
    ),
    layoutAfter,
  );

  fs.rmSync(dir, { recursive: true, force: true });
});

test('H9: editElementAttribute detects disk conflict when adding a previously absent attribute', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h9-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const page = path.join(dir, 'src/pages/index.astro');
  const original = '<img src="/a.png" />\n';
  fs.writeFileSync(page, original, 'utf8');
  const baseHash = hashOf(original);

  const concurrent = '<img src="/a.png" alt="Disk alt" />\n';
  fs.writeFileSync(page, concurrent, 'utf8');

  const res = runAction(dir, {
    action: 'editElementAttribute',
    target: { file: 'src/pages/index.astro', line: 1, column: 1, name: 'img' },
    name: 'alt',
    value: 'Stale alt',
    baseHash,
    expected: { text: '', attributes: { src: '/a.png', style: '' } },
  });
  assert.equal(res.ok, false);
  assert.equal(fs.readFileSync(page, 'utf8'), concurrent);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('H10: deletePageSection ignores commented-out closing tags inside HTML comments', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h10-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const page = path.join(dir, 'src/pages/index.astro');
  const initial = [
    '---',
    '---',
    '<main>',
    '  <section id="a">',
    '    <!-- </section> -->',
    '    <p>Real content</p>',
    '  </section>',
    '  <section id="b"><p>Keep</p></section>',
    '</main>',
    '',
  ].join('\n');
  fs.writeFileSync(page, initial, 'utf8');
  const res = deletePageSection(dir, '/', 0, hashOf(initial));
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = fs.readFileSync(page, 'utf8');
  assert.equal(after.includes('Real content'), false, after);
  assert.equal(after.includes('-->'), false, after);
  assert.ok(after.includes('<section id="b"><p>Keep</p></section>'), after);

  // Regex literal containing `{` inside an Astro expression must not throw off brace depth.
  const regexPage = [
    '---',
    'const value = "{";',
    '---',
    '<main>',
    '  <section id="rx">{ /{/.test(value) && <p>Yes</p> }</section>',
    '  <section id="after"><p>Still here</p></section>',
    '</main>',
    '',
  ].join('\n');
  fs.writeFileSync(page, regexPage, 'utf8');
  const rxRes = deletePageSection(dir, '/', 0, hashOf(regexPage));
  assert.equal(rxRes.ok, true, JSON.stringify(rxRes));
  const rxAfter = fs.readFileSync(page, 'utf8');
  assert.equal(rxAfter.includes('Yes'), false, rxAfter);
  assert.ok(rxAfter.includes('<section id="after">'), rxAfter);

  // Target <script> elements with unclosed HTML fragments in JS strings must stay raw text.
  const scriptPage = [
    '---',
    '---',
    "<script>const prefix = '<div class=\"';</script>",
    '<main><section id="live"><p>Visible</p></section></main>',
    '',
  ].join('\n');
  fs.writeFileSync(page, scriptPage, 'utf8');
  const sectionsRead = readPageSections(dir, '/');
  assert.equal(sectionsRead.ok, true, JSON.stringify(sectionsRead));
  assert.equal(sectionsRead.sections.length, 1, JSON.stringify(sectionsRead));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('H12: editor-created file during an agent run is marked outside and does not block Run Undo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h12-'));
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-h12-store-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const indexFile = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(indexFile, '<h1>Before</h1>\n', 'utf8');

  const runsInst = new Runs(store);
  const started = runsInst.start(dir, 'claude', 'Update heading');

  fs.writeFileSync(indexFile, '<h1>After</h1>\n', 'utf8');
  const aboutFile = path.join(dir, 'src/pages/about.astro');
  const aboutContent = '<h1>About</h1>\n';
  fs.writeFileSync(aboutFile, aboutContent, 'utf8');

  const finished = runsInst.finish(dir, started.id, {
    status: 'done',
    summary: 'Updated heading',
    claimed: [indexFile],
    outside: [
      {
        file: aboutFile,
        beforeHash: hashOf(''),
        afterHash: hashOf(aboutContent),
      },
    ],
  });
  assert.ok(
    finished.outside.includes('src/pages/about.astro'),
    JSON.stringify(finished),
  );
  assert.equal(
    finished.files.some((f) => f.file === 'src/pages/about.astro'),
    false,
  );

  const undoRes = runsInst.undo(dir, started.id);
  assert.equal(undoRes.ok, true, JSON.stringify(undoRes));
  assert.equal(fs.readFileSync(indexFile, 'utf8'), '<h1>Before</h1>\n');
  assert.equal(fs.readFileSync(aboutFile, 'utf8'), aboutContent);

  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(store, { recursive: true, force: true });
});

const { draftKeysForOperation } = await import('../src/draft-restore.ts');

test('H13: Inspector attribute rows key by selection.id, attribute name, and value', () => {
  const inspectorSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/Inspector.tsx'),
    'utf8',
  );
  assert.equal(
    inspectorSrc.includes('key={`attr-row-${attribute.name}`}'),
    false,
    'attribute row key must include selection.id and attribute.value to prevent cross-element bleed',
  );
  assert.ok(
    inspectorSrc.includes(
      'key={`${selection.id}:attr:${attribute.name}:${attribute.value}`}',
    ),
  );
});

test('H14: draftKeysForOperation scopes draft pruning per operation and App prunes on restore & conflict resolution', () => {
  const sel = { file: 'src/pages/index.astro', line: 4, column: 3 };
  assert.deepEqual(draftKeysForOperation(sel, { kind: 'text', value: 'Hi' }), [
    'src/pages/index.astro:4:3:text',
  ]);
  assert.deepEqual(
    draftKeysForOperation(sel, {
      kind: 'attribute',
      name: 'href',
      value: '/x',
    }),
    ['src/pages/index.astro:4:3:attribute:href'],
  );
  assert.deepEqual(
    draftKeysForOperation(sel, {
      kind: 'style',
      properties: { color: 'red', padding: '8px' },
    }),
    [
      'src/pages/index.astro:4:3:style:color',
      'src/pages/index.astro:4:3:style:padding',
    ],
  );
  assert.deepEqual(draftKeysForOperation(null, { kind: 'text' }), []);

  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('pruneDraftKeys(targetKeys)'));
  assert.ok(appSrc.includes('pruneDraftKeys([first.key])'));
  assert.ok(appSrc.includes('pruneDraftKeys(restoredKeys)'));
});

test('H15: PreviewStage hides compare views on modalBlocking and observes stageRef across tooNarrow transitions', () => {
  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('modalBlocking={modalBlockingPreview}'));

  const stageSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/PreviewStage.tsx'),
    'utf8',
  );
  assert.ok(stageSrc.includes('if (stage) observer.observe(stage);'));
  assert.ok(
    stageSrc.includes(
      '[compare, running, modalBlocking, tooNarrow, reportFrames, stageRef]',
    ),
  );
});

test('M17: Cancel install button only renders in the Missing Packages banner, not the Unsaved Edits banner', () => {
  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const cancelMatches = appSrc.match(/cancelInstallPackages\(\)/g) ?? [];
  assert.equal(
    cancelMatches.length,
    1,
    `expected exactly 1 cancelInstallPackages() button in App.tsx, found ${cancelMatches.length}`,
  );
});

test('M18: PublishPanel.send and QualityPanel.run wrap IPC calls in try/catch/finally', () => {
  const publishSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/PublishPanel.tsx'),
    'utf8',
  );
  const sendStart = publishSrc.indexOf(
    'const send = async (push: boolean) => {',
  );
  const sendEnd = publishSrc.indexOf('const handleExportStatic =', sendStart);
  assert.ok(sendStart !== -1 && sendEnd > sendStart);
  const sendBody = publishSrc.slice(sendStart, sendEnd);
  assert.ok(sendBody.includes('try {'), 'PublishPanel.send missing try');
  assert.ok(
    sendBody.includes('catch (err)'),
    'PublishPanel.send missing catch',
  );
  assert.ok(
    sendBody.includes('finally {'),
    'PublishPanel.send missing finally',
  );
  assert.ok(sendBody.includes('setBusy(false);'));
  assert.ok(
    sendBody.includes('console.error(') &&
      sendBody.includes('Could not refresh the repository file list'),
    'PublishPanel.send must log and surface repoState refresh failures',
  );

  const qualitySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/QualityPanel.tsx'),
    'utf8',
  );
  const runStart = qualitySrc.indexOf('const run = async () => {');
  const runEnd = qualitySrc.indexOf('const sendFeedback =', runStart);
  assert.ok(runStart !== -1 && runEnd > runStart);
  const runBody = qualitySrc.slice(runStart, runEnd);
  assert.ok(runBody.includes('try {'), 'QualityPanel.run missing try');
  assert.ok(runBody.includes('catch (err)'), 'QualityPanel.run missing catch');
  assert.ok(runBody.includes('finally {'), 'QualityPanel.run missing finally');
  assert.ok(runBody.includes('setRunning(false);'));
});

test('M19: QualityPanel feedback agent selector includes the Your AI key option', () => {
  const qualitySrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/QualityPanel.tsx'),
    'utf8',
  );
  assert.ok(
    qualitySrc.includes('<SelectItem value="key">Your AI key</SelectItem>'),
    'QualityPanel tool selector is missing the "key" option',
  );
});

test('#120 app chrome uses the shared Select, and the stage page menu hides the native preview', () => {
  const dir = path.join(repoRoot, 'src/components');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(src, /<select[\s>]/, `${file} has no native <select>`);
  }
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  for (const gone of [
    'stage-page-select',
    'agent-tool-select',
    'feedback-agent-select',
    'library-page-select',
    'content-field-select',
  ])
    assert.equal(css.includes(gone), false, `${gone} CSS is deleted`);
  // Radix portals (Select, DropdownMenu, Popover, Tooltip) drop over the
  // native preview view, which would paint over them, so any open portal
  // registers with PreviewOverlayProvider to hide the preview.
  const renderer = fs.readFileSync(
    path.join(repoRoot, 'src/renderer.tsx'),
    'utf8',
  );
  assert.match(renderer, /<PreviewOverlayProvider>/);
  for (const uiFile of [
    'select.tsx',
    'dropdown-menu.tsx',
    'popover.tsx',
    'tooltip.tsx',
  ]) {
    const uiSrc = fs.readFileSync(path.join(dir, 'ui', uiFile), 'utf8');
    assert.match(
      uiSrc,
      /useTrackOverlayOpen\(/,
      `${uiFile} tracks Root/Sub open state with PreviewOverlayProvider`,
    );
    assert.doesNotMatch(
      uiSrc,
      /usePreviewOverlay\(/,
      `${uiFile} does not register from always-mounted Content wrappers`,
    );
  }
  // Every @radix-ui/react-* package imported in src/components/ui/ must be
  // declared directly in package.json (no phantom hoisted dependencies).
  const pkgDeps = Object.keys(
    JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
      .dependencies ?? {},
  );
  for (const uiFile of fs.readdirSync(path.join(dir, 'ui'))) {
    if (!uiFile.endsWith('.tsx') && !uiFile.endsWith('.ts')) continue;
    const uiSrc = fs.readFileSync(path.join(dir, 'ui', uiFile), 'utf8');
    for (const match of uiSrc.matchAll(/@radix-ui\/react-[a-z0-9-]+/g)) {
      assert.ok(
        pkgDeps.includes(match[0]),
        `${uiFile} imports ${match[0]} which must be declared in package.json`,
      );
    }
  }
  const stage = fs.readFileSync(path.join(dir, 'PreviewStage.tsx'), 'utf8');
  assert.match(stage, /const overlayOpen = usePreviewOverlayOpen\(\);/);
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.match(app, /const overlayOpen = usePreviewOverlayOpen\(\);/);
  assert.match(
    app,
    /const previewCovered = modalBlockingPreview \|\| overlayOpen;/,
  );
  assert.match(app, /compareWidths \|\| previewCovered\s*\?/);
  // Compare views are hidden, never dropped, while a portal is open: dropping
  // them destroys the views and their page state.
  const blocking = app.slice(
    app.indexOf('const modalBlockingPreview'),
    app.indexOf(');', app.indexOf('const modalBlockingPreview')),
  );
  assert.doesNotMatch(blocking, /overlayOpen/);
  assert.match(
    stage,
    /overlayOpenRef\.current \? \{ \.\.\.frame, hidden: true \}/,
  );
  const compareMain = fs.readFileSync(
    path.join(repoRoot, 'src/main/preview-compare.ts'),
    'utf8',
  );
  assert.match(compareMain, /view\.setVisible\(frame\.hidden !== true\)/);
  // Radix rejects '' as an item value; the content field maps it instead.
  const content = fs.readFileSync(path.join(dir, 'ContentPanel.tsx'), 'utf8');
  assert.doesNotMatch(content, /<SelectItem value="">/);
  // Every real option is encoded apart from the blank choice, so a schema
  // value can never be mistaken for "no option".
  assert.match(content, /value=\{toItem\(option\)\}/);
  assert.match(content, /const value = fromItem\(picked\);/);
});

await test('#145 overlay lifecycle keeps preview visible when closed, hides while open, and restores on last close', async () => {
  const { acquireOverlayToken, releaseOverlayToken, resolveOverlayOpen } =
    await import('../src/preview-overlay-state.ts');

  // Initially closed uncontrolled and controlled overlays must not claim preview coverage.
  assert.equal(resolveOverlayOpen(undefined, false), false);
  assert.equal(resolveOverlayOpen(false, true), false);
  assert.equal(resolveOverlayOpen(true, true, false), false);

  // Opening a single control claims coverage; closing releases it.
  let active = new Set();
  const pageMenu = Symbol('page-menu');
  assert.equal(resolveOverlayOpen(undefined, true), true);
  active = acquireOverlayToken(active, pageMenu);
  assert.equal(active.size, 1);

  // Nested or concurrent overlay (e.g. DropdownMenu + Sub or Tooltip) holds
  // its own token so closing one does not prematurely restore the preview.
  const subMenu = Symbol('sub-menu');
  active = acquireOverlayToken(active, subMenu);
  assert.equal(active.size, 2);

  active = releaseOverlayToken(active, subMenu);
  assert.equal(active.size, 1);

  // Closing the last overlay restores both single and compare previews.
  active = releaseOverlayToken(active, pageMenu);
  assert.equal(active.size, 0);

  // Releasing an already-released token is a safe no-op (e.g. unmount after close).
  const sameRef = releaseOverlayToken(active, pageMenu);
  assert.equal(sameRef, active);
  assert.equal(resolveOverlayOpen(false, false), false);
});

test('#145 primary buttons keep Tailwind hover states, drafts Restore uses Button, and TooltipProvider wraps the app root', () => {
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(
    app,
    /<button\s+className=\{drafts\.length === 1 \? 'button primary'/,
    'unsaved-drafts Restore CTA uses the shared Button primitive',
  );
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  for (const gone of [
    '.open-site-btn',
    '.publish-cta-btn',
    '.run-checks-btn',
    '.send-feedback-btn',
    '.agent-send-btn',
    '.panel-toggle-btn',
    '.replace-tag-input',
    '.version-drawer',
  ]) {
    assert.equal(
      css.includes(gone),
      false,
      `${gone} legacy override is removed from src/index.css`,
    );
  }
  const renderer = fs.readFileSync(
    path.join(repoRoot, 'src/renderer.tsx'),
    'utf8',
  );
  assert.match(renderer, /<TooltipProvider/);
});

await test('#146 Runs.undo and History.undo/redo refuse traversal and symlink escapes outside site root', async () => {
  const { Runs } = await import('../src/main/runs.ts');
  const { History } = await import('../src/main/history.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-146-scope-'));
  const site = path.join(tmp, 'site');
  const outside = path.join(tmp, 'outside.txt');
  fs.mkdirSync(path.join(site, 'src/pages'), { recursive: true });
  fs.writeFileSync(outside, 'secret-outside-content', 'utf8');

  // 1) Runs.undo refuses traversal paths outside site root
  const prevUserData = globalThis.__cauldronUserData;
  const testUserData = path.join(tmp, 'user-data');
  globalThis.__cauldronUserData = testUserData;
  const runs = new Runs();
  const siteKey = crypto
    .createHash('sha256')
    .update(Buffer.from(site))
    .digest('hex')
    .slice(0, 12);
  const runDir = path.join(testUserData, 'runs', siteKey);
  fs.mkdirSync(runDir, { recursive: true });
  const craftedRun = {
    id: 'run-escape',
    at: Date.now(),
    tool: 'claude',
    prompt: 'test',
    note: 'Done.',
    files: [
      {
        file: '../outside.txt',
        status: 'added',
        beforeHash: null,
        afterHash: hashOf('secret-outside-content'),
        ownership: 'run',
      },
    ],
    pages: [],
    styles: [],
  };
  fs.writeFileSync(
    path.join(runDir, 'run-escape.json'),
    JSON.stringify(craftedRun),
    'utf8',
  );
  runs.load(site);
  const escapeRes = runs.undo(site, 'run-escape');
  assert.equal(escapeRes.ok, false);
  assert.match(escapeRes.problem ?? '', /outside the open site/i);
  assert.equal(
    fs.readFileSync(outside, 'utf8'),
    'secret-outside-content',
    'outside file must remain untouched',
  );

  // 2) History.undo and History.redo refuse modified files swapped to an outside symlink
  const page = path.join(site, 'src/pages/index.astro');
  fs.writeFileSync(page, '<h1>After</h1>\n', 'utf8');
  const history = new History();
  history.record({
    file: page,
    location: { file: page, line: 1, column: 1, name: 'h1' },
    operation: { kind: 'text', value: 'After' },
    before: '<h1>Before</h1>\n',
    after: '<h1>After</h1>\n',
    beforeHash: hashOf('<h1>Before</h1>\n'),
    afterHash: hashOf('<h1>After</h1>\n'),
    label: 'Text edit',
    root: site,
  });
  fs.rmSync(page);
  fs.symlinkSync(outside, page);
  const undoRes = history.undo();
  assert.ok('problem' in undoRes);
  assert.match(undoRes.problem, /no longer inside the site/i);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'secret-outside-content');

  // Undo validly while inside site, then swap to outside symlink before redo
  fs.rmSync(page);
  fs.writeFileSync(page, '<h1>After</h1>\n', 'utf8');
  const validUndo = history.undo();
  assert.ok('change' in validUndo);
  fs.rmSync(page);
  fs.symlinkSync(outside, page);
  const redoRes = history.redo();
  assert.ok('problem' in redoRes);
  assert.match(redoRes.problem, /no longer inside the site/i);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'secret-outside-content');

  globalThis.__cauldronUserData = prevUserData;
  fs.rmSync(tmp, { recursive: true, force: true });
});

await test('#146 stock photo downloads reject DNS-resolved private IPs on initial and redirect hops, and reference.ts guards webRequest', async () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-146-ssrf-'));
  const privateLookup = async () => [{ address: '127.0.0.1', family: 4 }];
  let fetchCalled = false;
  const initialBlocked = await downloadAndSaveStockPhoto(site, {
    photoId: 'dns-initial',
    url: 'https://rebind.example.com/photo.png',
    lookupImpl: privateLookup,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    },
  });
  assert.equal(initialBlocked.ok, false);
  assert.equal(
    fetchCalled,
    false,
    'fetch must not run when initial DNS resolves privately',
  );

  const redirectBlocked = await downloadAndSaveStockPhoto(site, {
    photoId: 'dns-redirect',
    url: 'https://public.example.com/photo.png',
    lookupImpl: async (host) =>
      host === 'public.example.com'
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '169.254.169.254', family: 4 }],
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://metadata.example.com/latest' },
      }),
  });
  assert.equal(redirectBlocked.ok, false);
  assert.match(redirectBlocked.problem, /unsafe or private/i);

  // Slow DNS lookup must respect timeoutMs
  const slowDns = await downloadAndSaveStockPhoto(site, {
    photoId: 'dns-timeout',
    url: 'https://slow.example.com/photo.png',
    timeoutMs: 30,
    lookupImpl: () => new Promise(() => {}),
    fetchImpl: async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
  });
  assert.equal(slowDns.ok, false);
  assert.match(slowDns.problem, /timed out/i);

  // Behavioural test for directionFromUrl: overlapping calls get isolated
  // sessions, allow public destinations, cancel private ones, and clear on
  // both success and failure.
  const { directionFromUrl } = await import('../src/main/reference.ts');
  const sessions = new Map();
  const loadResolvers = [];
  const fakeMeasured = {
    bg: '#ffffff',
    ink: '#111111',
    primary: '#333333',
    palette: [],
    display: 'Georgia',
    body: 'sans-serif',
    sizes: [16],
    spacing: [8],
    radii: [4],
  };
  const prevFactory = globalThis.__cauldronBrowserWindowFactory;
  globalThis.__cauldronBrowserWindowFactory = (opts) => {
    const partition = opts?.webPreferences?.partition ?? 'default';
    let session = sessions.get(partition);
    if (!session) {
      session = {
        partition,
        handler: null,
        setPermissionRequestHandler: () => {},
        setPermissionCheckHandler: () => {},
        webRequest: {
          onBeforeRequest(fn) {
            session.handler = fn;
          },
        },
      };
      sessions.set(partition, session);
    }
    let destroyed = false;
    return {
      webContents: {
        session,
        on: () => {},
        setWindowOpenHandler: () => {},
        executeJavaScript: async () => fakeMeasured,
      },
      loadURL: () =>
        new Promise((resolve, reject) => {
          loadResolvers.push({ resolve, reject, session });
        }),
      isDestroyed: () => destroyed,
      destroy: () => {
        destroyed = true;
      },
    };
  };
  try {
    const lookup = async (host) =>
      host.includes('private')
        ? [{ address: '127.0.0.1', family: 4 }]
        : [{ address: '93.184.216.34', family: 4 }];
    const p1 = directionFromUrl('https://one.example.com/', {
      lookupImpl: lookup,
    });
    const p2 = directionFromUrl('https://two.example.com/', {
      lookupImpl: lookup,
    });
    while (loadResolvers.length < 2) {
      await new Promise((r) => setTimeout(r, 5));
    }
    const [first, second] = loadResolvers;
    assert.notEqual(
      first.session.partition,
      second.session.partition,
      'overlapping reference measurements must use isolated sessions',
    );
    assert.equal(typeof first.session.handler, 'function');
    assert.equal(typeof second.session.handler, 'function');

    // Finish first measurement while second is still loading
    first.resolve();
    await p1;
    assert.equal(first.session.handler, null, 'finished session clears guard');
    assert.equal(
      typeof second.session.handler,
      'function',
      'finishing first measurement must not remove second session guard',
    );

    // Second session still allows public URLs and cancels private redirects
    const allowRes = await new Promise((resolve) =>
      second.session.handler({ url: 'https://cdn.example.com/a.css' }, resolve),
    );
    assert.deepEqual(allowRes, { cancel: false });
    const blockRes = await new Promise((resolve) =>
      second.session.handler({ url: 'https://private.example.com/' }, resolve),
    );
    assert.deepEqual(blockRes, { cancel: true });

    // Failure path also clears the handler
    second.reject(new Error('load failed'));
    await assert.rejects(p2, /load failed/);
    assert.equal(
      second.session.handler,
      null,
      'failed measurement clears its session guard',
    );
  } finally {
    globalThis.__cauldronBrowserWindowFactory = prevFactory;
  }

  fs.rmSync(site, { recursive: true, force: true });
});

await test('#146 findTag rejects invalid tag names and decodeEntities handles out-of-range code points', async () => {
  const { findTag, decodeEntities } = await import('../src/main/edit.ts');
  const html = '<h1>Hello</h1>\n';
  assert.equal(
    findTag(html, { file: 'index.astro', line: 1, column: 4, name: '(a+)+$' }),
    null,
  );
  assert.equal(
    findTag(html, {
      file: 'index.astro',
      line: 1,
      column: 4,
      name: 'h1[invalid',
    }),
    null,
  );
  assert.equal(decodeEntities('&#99999999;'), '&#99999999;');
  assert.equal(decodeEntities('&#x110000;'), '&#x110000;');
  assert.equal(decodeEntities('&#65;&#x42;'), 'AB');

  // Editing adjacent text preserves unedited out-of-range entities without double-escaping
  const { applyEdit } = await import('../src/main/edit.ts');
  const srcHtml = '<p>Hello &#x110000;</p>\n';
  const edited = applyEdit(
    srcHtml,
    { file: 'index.astro', line: 1, column: 3, name: 'p' },
    { kind: 'text', value: 'Hi &#x110000;' },
    { text: 'Hello &#x110000;' },
  );
  assert.equal(edited.ok, true);
  assert.equal(edited.text, '<p>Hi &#x110000;</p>\n');

  // Occurrence-aware preservation keeps untouched literal &amp;#x110000; escaped
  const mixedEdited = applyEdit(
    '<p>Hello &#x110000; &amp;#x110000;</p>\n',
    { file: 'index.astro', line: 1, column: 3, name: 'p' },
    { kind: 'text', value: 'Hi &#x110000; &#x110000;' },
    { text: 'Hello &#x110000; &#x110000;' },
  );
  assert.equal(mixedEdited.ok, true);
  assert.equal(mixedEdited.text, '<p>Hi &#x110000; &amp;#x110000;</p>\n');

  const reversedEdited = applyEdit(
    '<p>Hello &amp;#x110000; &#x110000;</p>\n',
    { file: 'index.astro', line: 1, column: 3, name: 'p' },
    { kind: 'text', value: 'Hi &#x110000; &#x110000;' },
    { text: 'Hello &#x110000; &#x110000;' },
  );
  assert.equal(reversedEdited.ok, true);
  assert.equal(reversedEdited.text, '<p>Hi &amp;#x110000; &#x110000;</p>\n');
});

test('#120 asset tray, inspector, stage, content and SEO panels use the shared Button', () => {
  const dir = path.join(repoRoot, 'src/components');
  // The one inline style left is the token swatch's runtime colour
  // (choice.swatch comes from the direction), not a static pixel value.
  const budget = {
    'AssetTray.tsx': { buttons: 0, styles: 0 },
    'Inspector.tsx': { buttons: 0, styles: 1 },
    'PreviewStage.tsx': { buttons: 0, styles: 0 },
    'ContentPanel.tsx': { buttons: 0, styles: 0 },
    'SeoPanel.tsx': { buttons: 0, styles: 0 },
  };
  for (const [file, allowed] of Object.entries(budget)) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    const buttons = src.match(/<button[\s>]/g) ?? [];
    assert.equal(
      buttons.length,
      allowed.buttons,
      `${file} hand-rolls ${buttons.length} raw <button> element(s); use the shared Button or Toggle`,
    );
    const styles = src.match(/style=\{\{/g) ?? [];
    assert.ok(
      styles.length <= allowed.styles,
      `${file} has ${styles.length} inline style object(s); static values belong in class rules, at most ${allowed.styles} runtime value(s) may stay`,
    );
    assert.match(
      src,
      /from '\.\/ui\/button'/,
      `${file} must import the shared Button`,
    );
  }
});

test('M20: LibrarySpecimen reads parent clientHeight inside resize() on every ResizeObserver callback', () => {
  const specSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/LibrarySpecimen.tsx'),
    'utf8',
  );
  const resizeIdx = specSrc.indexOf('const resize = () => {');
  const availIdx = specSrc.indexOf('element.parentElement?.clientHeight ?? 0');
  assert.ok(resizeIdx !== -1 && availIdx > resizeIdx);
});

test('M21: AgentPanel delegates missing-package installs to App handler so site state and errors stay in sync', () => {
  const agentSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/AgentPanel.tsx'),
    'utf8',
  );
  assert.equal(
    agentSrc.includes('window.cauldron.installMissingPackages'),
    false,
    'AgentPanel should use the shared onInstallMissingPackages handler instead of calling IPC directly',
  );
  assert.ok(agentSrc.includes('onInstallMissingPackages'));
  assert.ok(agentSrc.includes('onMessage(result.problem)'));

  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.ok(
    appSrc.includes('onInstallMissingPackages={installMissingPackages}'),
  );
});

test('M22: async site/list/read handlers guard against stale responses and clear stale state', () => {
  const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('const targetRoot = currentSiteRootRef.current;'));
  assert.ok(
    appSrc.includes('if (currentSiteRootRef.current !== targetRoot) return;'),
  );
  assert.ok(appSrc.includes('setInstallError(null);'));

  const seoSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/SeoPanel.tsx'),
    'utf8',
  );
  assert.ok(seoSrc.includes('listRequestIdRef'));
  assert.ok(seoSrc.includes('readRequestIdRef'));
  assert.ok(seoSrc.includes('if (readRequestIdRef.current !== reqId) return;'));
  assert.ok(seoSrc.includes('if (listRequestIdRef.current !== reqId) return;'));

  const contentSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/ContentPanel.tsx'),
    'utf8',
  );
  assert.ok(contentSrc.includes('loadRequestIdRef'));
  assert.ok(contentSrc.includes('openRequestIdRef'));
  assert.ok(
    contentSrc.includes('if (loadRequestIdRef.current !== reqId) return;'),
  );
  assert.ok(
    contentSrc.includes('if (openRequestIdRef.current !== reqId) return;'),
  );
  assert.ok(contentSrc.includes('setOpenFile(null);'));
});

const {
  writeResponsiveStyle: writeResponsiveStylesM10,
  parseResponsiveCss: parseResponsiveCssM10,
} = await import('../src/main/responsive-css.ts');
const { readPageSeo: readSeoEntryM14, writePageSeo: saveSeoEntryM14 } =
  await import('../src/main/seo.ts');
const { addPiece: addPieceM15, LIBRARY: LIBRARY_M15 } =
  await import('../src/main/library.ts');

test('M10: responsive-css preserves compound selectors and does not resurrect rules outside managed markers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m10-'));
  fs.mkdirSync(path.join(dir, 'cauldron'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    "---\nimport '../../cauldron/responsive.css';\n---\n<html><head></head><body><slot /></body></html>\n",
    'utf8',
  );
  const initialCss = [
    '/* Managed by Cauldron responsive layer edits. Plain CSS; safe to edit or keep without Cauldron. */',
    '',
    '@media (max-width: 768px) {',
    '  body [data-cauldron-r="r-demo01"] { color: red; }',
    '  [data-cauldron-r="r-out001"] { padding: 4px; }',
    '}',
    '',
    '/* cauldron:responsive:start */',
    '@media (max-width: 768px) {',
    '  [data-cauldron-r="r-demo02"] {',
    '    font-size: 18px !important;',
    '  }',
    '}',
    '/* cauldron:responsive:end */',
    '',
  ].join('\n');
  const cssPath = path.join(dir, 'cauldron/responsive.css');
  fs.writeFileSync(cssPath, initialCss, 'utf8');

  const parsed = parseResponsiveCssM10(initialCss);
  assert.equal(
    parsed.tablet['r-out001'],
    undefined,
    'outside-marker rule must not be parsed as managed',
  );
  assert.equal(
    parsed.tablet['r-demo01'],
    undefined,
    'compound selector must not be parsed as managed',
  );
  assert.equal(parsed.tablet['r-demo02']?.['font-size'], '18px');

  const res = writeResponsiveStylesM10(dir, 'r-demo02', 'tablet', {
    'font-size': '20px',
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = fs.readFileSync(cssPath, 'utf8');
  assert.ok(
    after.includes('body [data-cauldron-r="r-demo01"] { color: red; }'),
    after,
  );
  assert.equal(
    after.includes('@media (max-width: 768px) {\n  body\n}'),
    false,
    after,
  );
  const managedStart = after.indexOf('/* cauldron:responsive:start */');
  const managedEnd = after.indexOf('/* cauldron:responsive:end */');
  const managedBlock = after.slice(managedStart, managedEnd);
  assert.equal(managedBlock.includes('r-out001'), false, managedBlock);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M11 & M12: content.ts infers schema-less ISO dates, prioritizes z.array, supports z.coerce, and handles CRLF', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m11-m12-'));
  fs.mkdirSync(path.join(dir, 'src/content/notes'), { recursive: true });
  const noteFile = path.join(dir, 'src/content/notes/first.md');
  fs.writeFileSync(
    noteFile,
    '---\r\ntitle: Hello\r\ndate: 2026-11-28\r\ncount: 42\r\n---\r\nBody text.\r\n',
    'utf8',
  );

  const cols = content.readCollections(dir);
  assert.equal(cols.length, 1);
  const byName = Object.fromEntries(cols[0].fields.map((f) => [f.name, f]));
  assert.equal(byName.date?.type, 'date', JSON.stringify(byName));
  assert.equal(byName.count?.type, 'number', JSON.stringify(byName));

  const entry = content.readEntry(dir, 'src/content/notes/first.md');
  assert.equal('hash' in entry, true);
  assert.equal(entry.frontmatter, true);
  assert.equal(entry.values.date, '2026-11-28');

  const saved = content.saveEntry(
    dir,
    'src/content/notes/first.md',
    entry.hash,
    {
      field: 'date',
      value: '2026-12-01',
      schemaHash: entry.schemaHash,
    },
  );
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const diskText = fs.readFileSync(noteFile, 'utf8');
  assert.ok(
    diskText.includes('date: 2026-12-01\r\n'),
    JSON.stringify(diskText),
  );

  // Schema with z.array(z.number()), z.array(z.enum(...)), and z.coerce.date()
  fs.writeFileSync(
    path.join(dir, 'src/content.config.ts'),
    [
      'const notes = defineCollection({',
      '  schema: z.object({',
      '    scores: z.array(z.number()),',
      "    tags: z.array(z.enum(['a', 'b'])),",
      '    publishedAt: z.coerce.date(),',
      '  }),',
      '});',
    ].join('\n'),
    'utf8',
  );
  const schemaCols = content.readCollections(dir);
  const schemaByName = Object.fromEntries(
    schemaCols[0].fields.map((f) => [f.name, f]),
  );
  assert.equal(schemaByName.scores?.type, 'list', JSON.stringify(schemaByName));
  assert.equal(schemaByName.tags?.type, 'list', JSON.stringify(schemaByName));
  assert.equal(
    schemaByName.tags?.options,
    undefined,
    JSON.stringify(schemaByName),
  );
  assert.equal(
    schemaByName.publishedAt?.type,
    'date',
    JSON.stringify(schemaByName),
  );

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M13: History.writtenSince excludes undone post-run edits and includes manual Undo of pre-run edits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m13-'));
  const fileA = path.join(dir, 'a.astro');
  const fileB = path.join(dir, 'b.astro');
  fs.writeFileSync(fileA, '<h1>A1</h1>\n', 'utf8');
  fs.writeFileSync(fileB, '<h1>B0</h1>\n', 'utf8');

  const hist = new History();
  // Pre-run edit on fileA (A0 -> A1)
  hist.record({
    file: fileA,
    location: { file: fileA, line: 1, column: 1, name: 'h1' },
    operation: { kind: 'text', value: 'A1' },
    before: '<h1>A0</h1>\n',
    after: '<h1>A1</h1>\n',
    beforeHash: hashOf('<h1>A0</h1>\n'),
    afterHash: hashOf('<h1>A1</h1>\n'),
    label: 'pre-run',
  });

  const runStart = Date.now() + 5;
  while (Date.now() < runStart) {
    // wait 5ms so timestamps are strictly ordered
  }

  // Post-run edit on fileB (B0 -> B1), then immediately undone
  fs.writeFileSync(fileB, '<h1>B1</h1>\n', 'utf8');
  hist.record({
    file: fileB,
    location: { file: fileB, line: 1, column: 1, name: 'h1' },
    operation: { kind: 'text', value: 'B1' },
    before: '<h1>B0</h1>\n',
    after: '<h1>B1</h1>\n',
    beforeHash: hashOf('<h1>B0</h1>\n'),
    afterHash: hashOf('<h1>B1</h1>\n'),
    label: 'post-run',
  });
  const undoB = hist.undo();
  assert.equal('change' in undoB, true);

  // Manual Undo of pre-run edit on fileA (A1 -> A0) during the run
  const undoA = hist.undo();
  assert.equal('change' in undoA, true);

  const writes = hist.writtenSince(runStart);
  assert.equal(
    writes.some((w) => w.file === fileB),
    false,
    `undone post-run edit must not appear in writtenSince: ${JSON.stringify(writes)}`,
  );
  const aWrite = writes.find((w) => w.file === fileA);
  assert.ok(
    aWrite,
    `manual Undo of pre-run edit must appear in writtenSince: ${JSON.stringify(writes)}`,
  );
  assert.equal(aWrite.beforeHash, hashOf('<h1>A1</h1>\n'));
  assert.equal(aWrite.afterHash, hashOf('<h1>A0</h1>\n'));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M14: SEO locks string-concatenation props and ignores commented-out head tags', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m14-'));
  fs.mkdirSync(path.join(dir, 'src/layouts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });

  fs.writeFileSync(
    path.join(dir, 'src/layouts/Base.astro'),
    [
      '---',
      'interface Props { title?: string; description?: string; }',
      'const { title, description } = Astro.props;',
      '---',
      '<html><head>',
      '  <title>{title}</title>',
      '  {description && <meta name="description" content={description} />}',
      '</head><body><slot /></body></html>',
      '',
    ].join('\n'),
    'utf8',
  );
  fs.writeFileSync(
    path.join(dir, 'src/pages/concat.astro'),
    [
      '---',
      "import Base from '../layouts/Base.astro';",
      '---',
      '<Base title={"Home" + " | " + "Site"} description="Real desc"><main /></Base>',
      '',
    ].join('\n'),
    'utf8',
  );
  const concatEntry = readSeoEntryM14(dir, 'src/pages/concat.astro');
  assert.equal('fields' in concatEntry, true);
  assert.ok(
    typeof concatEntry.fields.title.locked === 'string' &&
      concatEntry.fields.title.locked.length > 0,
    `string concatenation must be locked: ${JSON.stringify(concatEntry.fields.title)}`,
  );
  assert.equal(concatEntry.fields.description.locked, undefined);
  assert.equal(concatEntry.fields.description.value, 'Real desc');

  const commentedPage = path.join(dir, 'src/pages/commented.astro');
  fs.writeFileSync(
    commentedPage,
    [
      '---',
      '---',
      '<html><head>',
      '  <!-- <title>Commented Title</title> -->',
      '  <!-- <meta name="description" content="Commented Desc" /> -->',
      '  <title>Live Title</title>',
      '</head><body><main /></body></html>',
      '',
    ].join('\n'),
    'utf8',
  );
  const commEntry = readSeoEntryM14(dir, 'src/pages/commented.astro');
  assert.equal('fields' in commEntry, true);
  assert.equal(commEntry.fields.title.value, 'Live Title');
  assert.equal(commEntry.fields.description.value, '');

  const saveRes = saveSeoEntryM14(
    dir,
    'src/pages/commented.astro',
    commEntry.hash,
    {
      title: 'Updated Title',
      description: 'Fresh Desc',
    },
  );
  assert.equal(saveRes.ok, true, JSON.stringify(saveRes));
  const afterComm = fs.readFileSync(commentedPage, 'utf8');
  assert.ok(
    afterComm.includes('<!-- <title>Commented Title</title> -->'),
    afterComm,
  );
  assert.ok(afterComm.includes('<title>Updated Title</title>'), afterComm);
  assert.ok(
    afterComm.includes('<meta name="description" content="Fresh Desc" />'),
    afterComm,
  );

  // Frontmatter JS string containing '<!--' must not hide real <head> markup.
  const fmCommentPage = path.join(dir, 'src/pages/fm-comment.astro');
  fs.writeFileSync(
    fmCommentPage,
    [
      '---',
      "const commentStart = '<!--';",
      '---',
      '<html><head>',
      '  <title>Frontmatter Safe Title</title>',
      '</head><body><!-- real body comment --></body></html>',
      '',
    ].join('\n'),
    'utf8',
  );
  const fmEntry = readSeoEntryM14(dir, 'src/pages/fm-comment.astro');
  assert.equal('fields' in fmEntry, true);
  assert.equal(fmEntry.fields.title.value, 'Frontmatter Safe Title');
  const fmSave = saveSeoEntryM14(
    dir,
    'src/pages/fm-comment.astro',
    fmEntry.hash,
    {
      title: 'Frontmatter Updated Title',
    },
  );
  assert.equal(fmSave.ok, true, JSON.stringify(fmSave));
  const afterFm = fs.readFileSync(fmCommentPage, 'utf8');
  assert.ok(
    afterFm.includes('<title>Frontmatter Updated Title</title>'),
    afterFm,
  );
  assert.equal((afterFm.match(/<head\b/gi) ?? []).length, 1, afterFm);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M15: addPiece reuses CRLF frontmatter and imports after a BOM and blank lines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m15-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const page = path.join(dir, 'src/pages/index.astro');
  fs.writeFileSync(
    page,
    "\uFEFF\r\n \t\r\n---\r\nconst title = 'Home';\r\n---\r\n<main><h1>{title}</h1></main>\r\n",
    'utf8',
  );
  const pieceId = LIBRARY_M15.find((item) => item.codeAllowed).id;
  const res = addPieceM15(dir, { pieceId, page: '/', mode: 'add' });
  assert.equal(res.ok, true, JSON.stringify(res));
  const repeat = addPieceM15(dir, { pieceId, page: '/', mode: 'add' });
  assert.equal(repeat.ok, true, JSON.stringify(repeat));
  const after = fs.readFileSync(page, 'utf8');
  assert.ok(after.startsWith('\uFEFF\r\n \t\r\n---\r\n'), after);
  assert.equal((after.match(/^import /gm) ?? []).length, 1, after);
  const fenceMatches = after.match(/^---\r?$/gm) ?? [];
  assert.equal(
    fenceMatches.length,
    2,
    `expected exactly 2 frontmatter fences, found ${fenceMatches.length}:\n${after}`,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('M16: duplicatePageSection returns extraWrites for cauldron/responsive.css and sharedAction tracks them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m16-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'cauldron'), { recursive: true });
  const page = path.join(dir, 'src/pages/index.astro');
  const pageText = [
    '---',
    '---',
    '<main><section data-cauldron-r="r-demo01"><h2>Hero</h2></section></main>',
    '',
  ].join('\n');
  fs.writeFileSync(page, pageText, 'utf8');
  const cssPath = path.join(dir, 'cauldron/responsive.css');
  fs.writeFileSync(
    cssPath,
    [
      '/* Managed by Cauldron responsive layer edits. Plain CSS; safe to edit or keep without Cauldron. */',
      '',
      '/* cauldron:responsive:start */',
      '@media (max-width: 768px) {',
      '  [data-cauldron-r="r-demo01"] {',
      '    padding: 12px !important;',
      '  }',
      '}',
      '/* cauldron:responsive:end */',
      '',
    ].join('\n'),
    'utf8',
  );

  const dupRes = duplicatePageSection(dir, '/', 0, hashOf(pageText));
  assert.equal(dupRes.ok, true, JSON.stringify(dupRes));
  assert.ok(
    Array.isArray(dupRes.extraWrites) && dupRes.extraWrites.length === 1,
    `expected extraWrites with responsive.css: ${JSON.stringify(dupRes)}`,
  );
  assert.equal(dupRes.extraWrites[0].file, cssPath);
  assert.notEqual(
    dupRes.extraWrites[0].beforeHash,
    dupRes.extraWrites[0].afterHash,
  );

  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.ok(indexSrc.includes('for (const extra of extraWrites)'));
  assert.ok(
    indexSrc.includes('claimCheckedForRun(state.agentRunId, extra.file)'),
  );

  fs.rmSync(dir, { recursive: true, force: true });
});

const {
  parseVercelUrl: parseVercelUrlM8,
  parseGitHubPagesUrl: parseGitHubPagesUrlM8,
} = await import('../src/main/publishing.ts');
const {
  firstExisting: firstExistingM9,
  parseLoginShellPathOutput: parseLoginShellPathOutputM9,
} = await import('../src/main/runtime.ts');

test('M5: taste-check wraps the entire debugger session in try/finally so detach always runs', () => {
  const tasteSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/taste-check.ts'),
    'utf8',
  );
  const attachIdx = tasteSrc.indexOf(
    "window.webContents.debugger.attach('1.3');",
  );
  const domEnableIdx = tasteSrc.indexOf("sendCommand('DOM.enable')");
  const tryIdx = tasteSrc.indexOf('try {', attachIdx);
  const detachIdx = tasteSrc.indexOf('window.webContents.debugger.detach();');
  assert.ok(attachIdx !== -1 && tryIdx > attachIdx && tryIdx < domEnableIdx);
  assert.ok(detachIdx > domEnableIdx);
  assert.ok(
    tasteSrc.includes(
      'if (!window.isDestroyed() && window.webContents.debugger.isAttached())',
    ),
  );
});

test('M6 & M7: compare frames use per-frame partitions and preview/compare guard ERR_ABORTED retries with loadSeq', () => {
  const compareSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/preview-compare.ts'),
    'utf8',
  );
  assert.ok(
    compareSrc.includes('partition: `cauldron-preview-compare-${id}`'),
    'compare frames must each have their own session partition',
  );
  assert.equal(
    compareSrc.includes("partition: 'cauldron-preview-compare'"),
    false,
  );
  assert.ok(
    compareSrc.includes('private loadSeq = new Map<CompareFrameId, number>()'),
  );
  assert.ok(compareSrc.includes('if (this.loadSeq.get(id) !== token) return;'));

  const previewSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/preview.ts'),
    'utf8',
  );
  assert.ok(previewSrc.includes('private loadSeq = 0;'));
  assert.ok(previewSrc.includes('const token = ++this.loadSeq;'));
  assert.ok(previewSrc.includes('if (this.loadSeq !== token) return;'));
});

test('M8: parseVercelUrl handles colon labels and parseGitHubPagesUrl preserves custom CNAME domains', () => {
  assert.equal(
    parseVercelUrlM8(
      'Inspect: https://vercel.com/team/app\nPreview: https://preview-abc.vercel.app\nProduction: https://prod-site.vercel.app',
    ),
    'https://prod-site.vercel.app',
  );
  assert.equal(
    parseVercelUrlM8(
      'Production: https://prod-site.vercel.app\nAliased: https://custom.example.com',
    ),
    'https://custom.example.com',
  );
  assert.equal(
    parseGitHubPagesUrlM8('{"html_url":"https://billyhaddad.au/"}'),
    'https://billyhaddad.au/',
  );
  assert.equal(
    parseGitHubPagesUrlM8('https://docs.example.org/\n'),
    'https://docs.example.org/',
  );
  assert.equal(
    parseGitHubPagesUrlM8('https://github.com/cre8tivoz/cauldron'),
    undefined,
  );
  assert.equal(
    parseGitHubPagesUrlM8('Live at https://cre8tivoz.github.io/cauldron/'),
    'https://cre8tivoz.github.io/cauldron/',
  );
});

test('M9: runtime skips executable directories, strips login shell banners, and supports fish/fnm/volta/mise', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m9-'));
  const subDir = path.join(dir, 'node');
  fs.mkdirSync(subDir);
  const realBin = path.join(dir, 'real-node');
  fs.writeFileSync(realBin, '#!/bin/sh\necho ok\n', { mode: 0o755 });

  assert.equal(
    firstExistingM9([subDir, realBin]),
    realBin,
    'firstExisting must skip executable directories',
  );

  const noisyOutput = `Welcome to zsh!\n__CAULDRON_PATH_START__${dir}:/definitely-not-a-dir-cauldron__CAULDRON_PATH_END__\nMOTD footer\n`;
  assert.deepEqual(parseLoginShellPathOutputM9(noisyOutput), [dir]);

  const runtimeSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/runtime.ts'),
    'utf8',
  );
  assert.ok(runtimeSrc.includes('fnm/node-versions'));
  assert.ok(runtimeSrc.includes('mise/installs/node'));
  assert.ok(runtimeSrc.includes('.volta/bin/node'));
  assert.ok(runtimeSrc.includes("string join ':' $PATH"));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M1: finishAgentRun keeps state.agent busy during teardown and guards buildError by site root', () => {
  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const fnStart = indexSrc.indexOf('async function finishAgentRun(');
  const fnEnd = indexSrc.indexOf('function undoLast(', fnStart);
  assert.ok(fnStart !== -1 && fnEnd > fnStart);
  const body = indexSrc.slice(fnStart, fnEnd);
  assert.ok(body.includes('state.agent = { cancel: () => {} };'));
  assert.ok(body.includes('} finally {'));
  assert.ok(body.includes('if (state.site?.root === site.root) {'));
});

test('M2: quit handlers cancel all detached child trees immediately and prepareDependencies suppresses post-done progress', () => {
  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.ok(indexSrc.includes('state.agent?.cancel(true);'));
  assert.ok(indexSrc.includes('state.prepare?.cancel(true);'));
  assert.ok(indexSrc.includes('state.installPackages?.cancel(true);'));

  const depsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/dependencies.ts'),
    'utf8',
  );
  const prepStart = depsSrc.indexOf('export function prepareDependencies(');
  const prepEnd = depsSrc.indexOf('const SOURCE_RESOLVE_EXTS =', prepStart);
  assert.ok(prepStart !== -1 && prepEnd > prepStart);
  const prepBody = depsSrc.slice(prepStart, prepEnd);
  assert.ok(prepBody.includes("detached: process.platform !== 'win32'"));
  assert.ok(prepBody.includes('if (finished) return;'));
  assert.ok(prepBody.includes('if (finished || cancelled) return;'));
  assert.ok(
    depsSrc.includes('cancel: (immediate?: boolean) => cancelFn(immediate)'),
    'startInstallMissingPackages must forward immediate cancellation flag',
  );
});

test('M3: runAction edit actions return structured errors instead of throwing on missing file or directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-m3-'));
  fs.mkdirSync(path.join(dir, 'src/pages/subdir.astro'), { recursive: true });

  const missingRes = runAction(dir, {
    action: 'editElementText',
    target: { file: 'src/pages/missing.astro', line: 1, column: 1, name: 'h1' },
    baseHash: 'abc',
    value: 'Hello',
  });
  assert.equal(missingRes.ok, false, JSON.stringify(missingRes));
  assert.ok(missingRes.problem);

  const dirRes = runAction(dir, {
    action: 'editElementAttribute',
    target: { file: 'src/pages/subdir.astro', line: 1, column: 1, name: 'h1' },
    baseHash: 'abc',
    name: 'id',
    value: 'hero',
  });
  assert.equal(dirRes.ok, false, JSON.stringify(dirRes));
  assert.ok(dirRes.problem);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('M4: test userData, mock keychain, and test AI base URL are gated behind TEST_OVERRIDES_ENABLED', () => {
  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.ok(
    indexSrc.includes(
      'const TEST_OVERRIDES_ENABLED = !app.isPackaged || E2E_HARNESS_ENABLED;',
    ),
  );
  assert.ok(
    indexSrc.includes(
      'if (TEST_OVERRIDES_ENABLED && process.env.CAULDRON_TEST_USER_DATA)',
    ),
  );
  assert.ok(
    indexSrc.includes(
      'return TEST_OVERRIDES_ENABLED && process.env.CAULDRON_TEST_USER_DATA',
    ),
  );
  assert.ok(
    indexSrc.includes(
      'Refusing to run a background test against a production package',
    ),
    'packaged production binary must fail closed if driven by a background test',
  );
});

test('Issue #94: library grid gives cards room for multiple columns and full-width frames', () => {
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const panel = fs.readFileSync(
    path.join(repoRoot, 'src/components/LibraryPanel.tsx'),
    'utf8',
  );
  assert.ok(
    panel.includes('<div className="library-browser" data-view={view}>'),
    'LibraryPanel must expose data-view so grid and list size their columns cleanly',
  );
  assert.ok(
    panel.includes('libraryCardDimensions('),
    'LibraryPanel must size passive card specimens to match each card frame aspect ratio',
  );
  const gridBrowser = css.slice(
    css.indexOf(".library-browser[data-view='grid']"),
    css.indexOf('}', css.indexOf(".library-browser[data-view='grid']")),
  );
  assert.ok(
    gridBrowser.includes('minmax(440px'),
    'grid view must reserve enough width for multiple 190px+ columns',
  );
  const card = css.slice(
    css.indexOf('.library-card {'),
    css.indexOf('}', css.indexOf('.library-card {')),
  );
  assert.ok(
    card.includes('width: 100%'),
    '.library-card must stretch to fill its grid cell rather than shrink-wrapping',
  );
  const frame = css.slice(
    css.indexOf('.library-card-frame {'),
    css.indexOf('}', css.indexOf('.library-card-frame {')),
  );
  assert.ok(
    frame.includes('overflow: hidden'),
    '.library-card-frame must clip its passive specimen to the frame bounds',
  );
});

test('Issue #95: macOS traffic lights stay inside the 68px rail and clear the rail logo', () => {
  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const posMatch = indexSrc.match(
    /trafficLightPosition:\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+)\s*\}/,
  );
  assert.ok(posMatch, 'trafficLightPosition must be configured');
  const x = Number(posMatch[1]);
  const y = Number(posMatch[2]);
  // macOS traffic-light group is ~52px wide and ~12px tall; keep inside 68px rail × 48px band.
  assert.ok(
    x >= 8 && x + 52 <= 67,
    `traffic lights x=${x} must fit in 68px rail`,
  );
  assert.ok(
    y >= 12 && y + 12 <= 40,
    `traffic lights y=${y} must sit inside 48px band`,
  );

  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const railRule = css.slice(
    css.indexOf('.rail {'),
    css.indexOf('}', css.indexOf('.rail {')),
  );
  assert.ok(
    railRule.includes('calc(48px +'),
    '.rail top padding must reserve the 48px traffic-light clearance',
  );
});

test('Issue #96: consistent screen-to-screen flow, switcher menu, and unsaved-edit guards', () => {
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
  const topBar = fs.readFileSync(
    path.join(repoRoot, 'src/components/TopBar.tsx'),
    'utf8',
  );
  assert.equal(
    app.includes('rail-mark-btn'),
    false,
    'Cauldron logo on the rail is a non-interactive brand mark',
  );
  assert.match(
    topBar,
    /DropdownMenu/,
    'TopBar project button must be a real DropdownMenu switcher',
  );
  assert.match(
    topBar,
    /showStageModes = view === 'build'/,
    'Edit | Preview stage switch belongs only on build (Editor)',
  );
  assert.match(
    app,
    /targetPage=\{libraryTargetPage \?\? currentPage\}/,
    'App forwards targetPage to LibraryPanel',
  );
  assert.match(
    app,
    /projectMenuOpen/,
    'modalBlockingPreview must hide native preview while project menu is open',
  );
  assert.match(
    app,
    /confirmLeaveView/,
    'leaving Content or SEO with unsaved edits must prompt for confirmation',
  );
  assert.match(
    app,
    /view === 'build'[\s\S]{0,600}<NoSiteGate/,
    'Editor must show NoSiteGate when no site is open',
  );
  for (const file of [
    'ContentPanel.tsx',
    'DesignPanel.tsx',
    'LibraryPanel.tsx',
    'PublishPanel.tsx',
    'QualityPanel.tsx',
    'SeoPanel.tsx',
  ]) {
    const src = fs.readFileSync(
      path.join(repoRoot, 'src/components', file),
      'utf8',
    );
    assert.ok(
      src.includes('← Back to '),
      `${file} must use standardized "← Back to ..." action`,
    );
    assert.equal(
      src.includes('← Back to the site'),
      false,
      `${file} must not use legacy "← Back to the site" wording`,
    );
  }

  const contentPanel = fs.readFileSync(
    path.join(repoRoot, 'src/components/ContentPanel.tsx'),
    'utf8',
  );
  assert.match(
    contentPanel,
    /return \(\) => onUnsavedChange\(false\)/,
    'ContentPanel unmount cleanup must clear the dirty flag to false',
  );
  assert.match(
    contentPanel,
    /pendingDraftWritesRef/,
    'ContentPanel must await pending draft writes before removing discarded drafts',
  );
  assert.match(
    contentPanel,
    /content:\$\{openFile\}:/,
    'ContentPanel discard cleanup must scope removal to the open entry',
  );
  assert.match(
    app,
    /discardAndLeaveView/,
    'App must remove stored content drafts when discarding unsaved screen edits',
  );
  assert.match(
    app,
    /recentProjectsProblem/,
    'App must track and surface recent projects loading errors',
  );
  const libraryPanel = fs.readFileSync(
    path.join(repoRoot, 'src/components/LibraryPanel.tsx'),
    'utf8',
  );
  assert.match(
    libraryPanel,
    /onBack\(lastAddedPage \?\? page\)/,
    'LibraryPanel View in Editor CTA must forward the inserted page route',
  );
});

const { differsOnlyOnce, parseTag } = await import('../src/main/edit.ts');
const { applyEdit: applyEditL6 } = await import('../src/main/edit.ts');
const { findClosingTag } = await import('../src/main/edit.ts');

test('L6: differsOnlyOnce rejects disjoint and out-of-bounds edits', () => {
  assert.equal(differsOnlyOnce('<p>Hello</p>', '<p>World</p>'), true);
  assert.equal(differsOnlyOnce('<p>Same</p>', '<p>Same</p>'), true);
  assert.equal(
    differsOnlyOnce(
      '<p style="color: red; margin: 0">Hi</p>',
      '<p style="color: blue; margin: 4px">Hi</p>',
    ),
    true,
  );
  assert.equal(
    differsOnlyOnce(
      '<h1>First</h1>\n<p>Unchanged middle</p>\n<footer>Second</footer>',
      '<h1>Updated</h1>\n<p>Unchanged middle</p>\n<footer>Changed</footer>',
    ),
    false,
  );
  assert.equal(
    differsOnlyOnce(
      '<h1>First</h1><p>Keep</p><footer>Second</footer>',
      '<h1>Updated</h1><p>Keep</p><footer>Changed</footer>',
    ),
    false,
  );
  assert.equal(
    differsOnlyOnce('<img alt="A"><img alt="B">', '<img alt="C"><img alt="D">'),
    false,
  );
  assert.equal(
    differsOnlyOnce(
      '<!-- <i title=" -->\n<img alt="A"><img alt="B">',
      '<!-- <i title=" -->\n<img alt="C"><img alt="D">',
    ),
    false,
  );
  assert.equal(
    differsOnlyOnce(
      '<p title="old <limit A">Hi</p>',
      '<p title="new <limit B">Hi</p>',
      { start: 0, end: '<p title="old <limit A">Hi</p>'.length },
    ),
    true,
  );
  assert.equal(
    differsOnlyOnce('<p>Hello</p><p>Other</p>', '<p>Hello</p><p>Edited</p>', {
      start: 0,
      end: '<p>Hello</p>'.length,
    }),
    false,
  );
});

test('L6: parseTag skips strings and comments inside spread braces', () => {
  const withQuotedBrace =
    '<Card {...{ label: "a } b", note: \'}\', tpl: `}` }} class="hero">Hello</Card>';
  const tag1 = parseTag(withQuotedBrace, 0);
  assert.ok(tag1, 'expected tag with quoted "}" inside spread to parse');
  assert.equal(tag1.name, 'Card');
  assert.equal(tag1.attributes.length, 2);
  assert.equal(
    tag1.attributes[0].name,
    '{...{ label: "a } b", note: \'}\', tpl: `}` }}',
  );
  assert.equal(tag1.attributes[1].name, 'class');
  assert.equal(tag1.attributes[1].value, 'hero');

  const withCommentBrace =
    '<Card {.../* } */ { a: 1 } // }\n} data-ok="yes">Hi</Card>';
  const tag2 = parseTag(withCommentBrace, 0);
  assert.ok(tag2, 'expected tag with "}" inside comments in spread to parse');
  assert.equal(tag2.attributes.length, 2);
  assert.equal(tag2.attributes[1].name, 'data-ok');
  assert.equal(tag2.attributes[1].value, 'yes');

  const unclosed = '<Card {...{ label: "x" class="broken">Hi</Card>';
  assert.equal(parseTag(unclosed, 0), null);

  const ofDiv = '<Card {...{ ratio: of / 2 }}>Hi</Card>';
  const tag3 = parseTag(ofDiv, 0);
  assert.ok(tag3, 'expected spread with `of / 2` division to parse');
  assert.equal(tag3.attributes.length, 1);

  const memberDiv = '<Card {...{ ratio: obj.in / 2 }}>Hi</Card>';
  const tag4 = parseTag(memberDiv, 0);
  assert.ok(tag4, 'expected spread with `obj.in / 2` division to parse');
  assert.equal(tag4.attributes.length, 1);

  const regexSpread = '<Card {...{ pattern: /}/ }} class="ok">Hi</Card>';
  const tag5 = parseTag(regexSpread, 0);
  assert.ok(tag5, 'expected spread with regex literal to parse');
  assert.equal(tag5.attributes.length, 2);
  assert.equal(tag5.attributes[1].name, 'class');
  assert.equal(tag5.attributes[1].value, 'ok');

  const postfixDiv = '<div data-x={count++ / 2} class="ok">Hi</div>';
  const tag6 = parseTag(postfixDiv, 0);
  assert.ok(tag6, 'expected postfix ++ before `/` to parse as division');
  assert.equal(tag6.attributes.length, 2);
  assert.equal(tag6.attributes[1].name, 'class');
  assert.equal(tag6.attributes[1].value, 'ok');

  const unicodeDiv = '<div data-x={π / 2} class="ok">Hi</div>';
  const tag7 = parseTag(unicodeDiv, 0);
  assert.ok(tag7, 'expected Unicode identifier before `/` to parse');
  assert.equal(tag7.attributes.length, 2);
  assert.equal(tag7.attributes[1].name, 'class');
  assert.equal(tag7.attributes[1].value, 'ok');

  const crComment = '<div data-x={1 // comment\r} class="ok">Hi</div>';
  const tag8 = parseTag(crComment, 0);
  assert.ok(tag8, 'expected CR line terminator in // comment to close expr');
  assert.equal(tag8.attributes.length, 2);
  assert.equal(tag8.attributes[1].name, 'class');
  assert.equal(tag8.attributes[1].value, 'ok');

  const nonNullDiv = '<div data-x={value! / 2} class="ok">Hi</div>';
  const tag9 = parseTag(nonNullDiv, 0);
  assert.ok(tag9, 'expected TS postfix `!` before `/` to parse');
  assert.equal(tag9.attributes.length, 2);
  assert.equal(tag9.attributes[1].name, 'class');
  assert.equal(tag9.attributes[1].value, 'ok');
});

test('L6: applyEdit handles nested templates and new style', () => {
  const nestedTpl =
    '<div data-label={`outer ${`}>tail`}`} class="keep">Hi</div>';
  const nestedRes = applyEditL6(
    nestedTpl,
    { file: 'page.astro', line: 1, column: 1, name: 'div' },
    { kind: 'attribute', name: 'class', value: 'new' },
    {},
  );
  assert.equal(nestedRes.ok, true);
  const expectedNested =
    '<div data-label={`outer ${`}>tail`}`} class="new">Hi</div>';
  assert.equal(nestedRes.text, expectedNested);

  const unicodeRes = applyEditL6(
    '<div data-x={π / 2} class="ok">Hi</div>',
    { file: 'page.astro', line: 1, column: 1, name: 'div' },
    { kind: 'attribute', name: 'class', value: 'new' },
    {},
  );
  assert.equal(unicodeRes.ok, true);
  assert.equal(unicodeRes.text, '<div data-x={π / 2} class="new">Hi</div>');

  const nnRes = applyEditL6(
    '<div data-x={value! / 2} class="ok">Hi</div>',
    { file: 'page.astro', line: 1, column: 1, name: 'div' },
    { kind: 'attribute', name: 'class', value: 'new' },
    {},
  );
  assert.equal(nnRes.ok, true);
  assert.equal(nnRes.text, '<div data-x={value! / 2} class="new">Hi</div>');

  const styleRes = applyEditL6(
    '<p>Hello</p>',
    { file: 'page.astro', line: 1, column: 1, name: 'p' },
    { kind: 'style', properties: { color: 'red' } },
    {},
  );
  assert.equal(styleRes.ok, true);
  assert.equal(styleRes.text, '<p style="color: red">Hello</p>');
});

test('L4: insertPageSection inserts inside layout wrapper on sectionless page', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-l4-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const aboutPath = path.join(dir, 'src/pages/about.astro');
  const initial = [
    '---',
    "import Base from '../layouts/Base.astro';",
    '---',
    '<Base title="About">',
    '  <h1>About</h1>',
    '</Base>',
    '',
    '<style>',
    '  h1 { color: red; }',
    '</style>',
    '',
  ].join('\n');
  fs.writeFileSync(aboutPath, initial, 'utf8');

  const res = insertPageSection(
    dir,
    '/about',
    -1,
    '<section class="intro"><h2>Hello</h2></section>',
    hashOf(initial),
  );
  assert.equal(res.ok, true);
  assert.equal(res.sections.length, 1);
  const updated = fs.readFileSync(aboutPath, 'utf8');
  const sectionIdx = updated.indexOf('<section class="intro">');
  const baseCloseIdx = updated.indexOf('</Base>');
  assert.ok(sectionIdx !== -1, 'expected inserted section in file');
  assert.ok(baseCloseIdx !== -1, 'expected </Base> to remain in file');
  assert.ok(
    sectionIdx < baseCloseIdx,
    'expected section to be inserted before </Base>, not after it',
  );
});

test('L4: sectionless insert ignores expressions/comments/siblings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-l4-edge-'));
  fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
  const insert = (slug, initial) => {
    const file = path.join(dir, 'src/pages', `${slug}.astro`);
    fs.writeFileSync(file, initial, 'utf8');
    const res = insertPageSection(
      dir,
      `/${slug}`,
      -1,
      '<section class="added"><h2>Hi</h2></section>',
      hashOf(initial),
    );
    assert.equal(res.ok, true);
    return fs.readFileSync(file, 'utf8');
  };

  // Expressions, JSX comments, and HTML comments after </Base>
  const trailing = [
    '<Base title="A">',
    '  <h1>Hi</h1>',
    '</Base>',
    '{"</Base>"}',
    '{/* } </Base> */}',
    '<!-- </Base> -->',
    '',
  ].join('\n');
  const out1 = insert('trailing', trailing);
  const sec1 = out1.indexOf('<section class="added">');
  const base1 = out1.indexOf('</Base>');
  assert.ok(sec1 !== -1 && sec1 < base1, 'insert before real </Base>');
  assert.ok(out1.includes('{"</Base>"}'));
  assert.ok(out1.includes('{/* } </Base> */}'));
  assert.ok(out1.includes('<!-- </Base> -->'));

  // Nested component inside non-container after </Base>
  const sibling = '<Base></Base><div><Badge></Badge></div>\n';
  const out2 = insert('sibling', sibling);
  const expectedSibling = [
    '<Base><section class="added"><h2>Hi</h2></section>',
    '</Base><div><Badge></Badge></div>',
    '',
  ].join('\n');
  assert.equal(out2, expectedSibling);

  // <main> inside <Base>
  const mainWrap = '<Base><main><h1>About</h1></main></Base>\n';
  const out3 = insert('main-wrap', mainWrap);
  assert.ok(
    out3.indexOf('<section class="added">') < out3.indexOf('</main>'),
    'expected insert inside <main> before </main>',
  );

  // Plain HTML page with <head> and <body>
  const plainHtml = [
    '<!doctype html>',
    '<html><head><title>Hi</title></head>',
    '<body><h1>Hi</h1></body></html>',
    '',
  ].join('\n');
  const out4 = insert('plain', plainHtml);
  assert.ok(
    out4.indexOf('<section class="added">') < out4.indexOf('</body>'),
    'expected insert inside <body> before </body>',
  );

  // CRLF frontmatter before <Base>
  const crlf = [
    '---',
    "import Base from '../layouts/Base.astro';",
    '---',
    '<Base><h1>Hi</h1></Base>',
    '',
  ].join('\r\n');
  const out5 = insert('crlf', crlf);
  assert.ok(
    out5.indexOf('<section class="added">') < out5.indexOf('</Base>'),
    'expected insert inside <Base> with CRLF frontmatter',
  );

  // Lowercase <base> stays void while PascalCase <Base> keeps its closing tag
  const baseVoidHtml = '<Base><base href="/"><h1>Hi</h1></Base>\n';
  const out6 = insert('void-base', baseVoidHtml);
  assert.ok(
    out6.indexOf('<section class="added">') < out6.indexOf('</Base>'),
    'expected insert before </Base> when page contains <base>',
  );
  const voidBaseTag = parseTag('<base href="/">', 0);
  assert.ok(voidBaseTag);
  assert.equal(findClosingTag('<base href="/">', voidBaseTag), null);
  const compBaseTag = parseTag(baseVoidHtml, 0);
  assert.ok(compBaseTag);
  const compClose = findClosingTag(baseVoidHtml, compBaseTag);
  assert.ok(compClose);
  assert.equal(baseVoidHtml.slice(compClose.start, compClose.end), '</Base>');

  // Descend into ordinary HTML wrappers to reach <main>
  const wrappedMain = '<Base><div><main><h1>Hi</h1></main></div></Base>\n';
  const out7 = insert('wrapped-main', wrappedMain);
  assert.ok(
    out7.indexOf('<section class="added">') < out7.indexOf('</main>'),
    'expected insert inside <main> wrapped in <div>',
  );

  // Apostrophes inside JSX text in expression blocks do not act as quotes
  const jsxExpr = "<Base><main>{true && <p>It's ready</p>}</main></Base>\n";
  const out8 = insert('jsx-expr', jsxExpr);
  assert.ok(
    out8.indexOf('<section class="added">') < out8.indexOf('</main>'),
    'expected insert inside <main> with JSX apostrophe expression',
  );

  const fragExpr = "<Base><main>{true && <>It's fine</>}</main></Base>\n";
  const out9 = insert('frag-expr', fragExpr);
  assert.ok(
    out9.indexOf('<section class="added">') < out9.indexOf('</main>'),
    'expected insert inside <main> with JSX fragment apostrophe',
  );

  // Dotted member components inside expressions preserve outer closing bounds
  const memberComp =
    '<Form>{true && <Form.Input>Text</Form.Input>}</Form>\n<p>Tail</p>\n';
  const memberFile = path.join(dir, 'src/pages/member-comp.astro');
  fs.writeFileSync(memberFile, memberComp, 'utf8');
  const formTag = parseTag(memberComp, 0);
  assert.ok(formTag);
  const formClose = findClosingTag(memberComp, formTag);
  assert.ok(formClose);
  assert.equal(
    memberComp.slice(0, formClose.end),
    '<Form>{true && <Form.Input>Text</Form.Input>}</Form>',
  );
  const afterMember = insertPageSection(
    dir,
    '/member-comp',
    0,
    '<section class="after"><h2>Next</h2></section>',
    hashOf(memberComp),
  );
  assert.equal(afterMember.ok, true);
  const memberUpdated = fs.readFileSync(memberFile, 'utf8');
  assert.ok(
    memberUpdated.indexOf('</Form>') <
      memberUpdated.indexOf('<section class="after">'),
    'expected insert after outer </Form>, not before </Form.Input>',
  );

  // Bitwise << shift operator is tokenized before JSX dispatch
  const shiftRes = applyEditL6(
    '<p data-mask={1 <<p}>Hi</p>',
    { file: 'page.astro', line: 1, column: 1, name: 'p' },
    { kind: 'text', value: 'Bye' },
    { text: 'Hi' },
  );
  assert.equal(shiftRes.ok, true);
  assert.equal(shiftRes.text, '<p data-mask={1 <<p}>Bye</p>');

  // Deep alternating expression/JSX nesting is bounded without stack overflow
  const deepNested = '{<div>'.repeat(200) + 'x' + '</div>}'.repeat(200);
  const deepTag = parseTag(`<Base data-x={${deepNested}}>Hi</Base>`, 0);
  assert.ok(deepTag === null || deepTag.name === 'Base');

  const unclosedBacktrack = '<Base data-x={' + '{<div>'.repeat(24);
  const startMs = Date.now();
  assert.equal(parseTag(unclosedBacktrack, 0), null);
  assert.ok(Date.now() - startMs < 500, 'expected bounded O(N) scan time');
});

test('Issue #79 (L13): AssetTray & PageOutline accessibility', () => {
  const tray = fs.readFileSync(
    path.join(repoRoot, 'src/components/AssetTray.tsx'),
    'utf8',
  );
  const outline = fs.readFileSync(
    path.join(repoRoot, 'src/components/PageOutline.tsx'),
    'utf8',
  );
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const app = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');

  // AssetTray dropzone keyboard semantics, non-nested input, reset, & errors
  assert.match(tray, /role="button"/);
  assert.match(tray, /tabIndex=\{0\}/);
  assert.match(tray, /e\.key === 'Enter' \|\| e\.key === ' '/);
  assert.match(tray, /e\.currentTarget\.value = ''/);
  assert.match(tray, /reader\.onerror/);
  assert.ok(
    tray.indexOf('type="file"') < tray.indexOf('role="button"'),
    'hidden file input sits outside the role="button" dropzone',
  );
  assert.match(css, /\[role='button'\]:focus-visible/);

  // PageOutline accessible names, expanded state, and anchor keyboard submit
  assert.match(outline, /aria-label="Close section picker"/);
  assert.match(outline, /aria-label="Page to outline"/);
  assert.match(outline, /aria-label=\{`Move \$\{sec\.name\} up`\}/);
  assert.match(outline, /aria-label=\{`Move \$\{sec\.name\} down`\}/);
  assert.match(outline, /aria-label=\{`Duplicate \$\{sec\.name\}`\}/);
  assert.match(outline, /aria-label=\{`Set anchor for \$\{sec\.name\}`\}/);
  assert.match(outline, /aria-expanded=\{isEditingAnchor\}/);
  assert.match(outline, /aria-label=\{`Delete \$\{sec\.name\}`\}/);
  assert.match(outline, /aria-label=\{`Anchor ID for \$\{sec\.name\}`\}/);
  assert.match(outline, /aria-label=\{`Save anchor for \$\{sec\.name\}`\}/);
  assert.match(outline, /e\.nativeEvent\.isComposing/);
  assert.match(outline, /anchorButtonRefs\.current/);

  // App resets libraryTargetPage on site change and passes it to LibraryPanel
  assert.match(
    app,
    /if \(isNewSite \|\| !next\.site\)[\s\S]{0,400}setLibraryTargetPage\(null\)/,
  );
  assert.match(app, /targetPage=\{libraryTargetPage \?\? currentPage\}/);
});

test('Issue #119: Inspector uses ARIA tablist semantics, keyboard navigation, and theme tokens', () => {
  const inspector = fs.readFileSync(
    path.join(repoRoot, 'src/components/Inspector.tsx'),
    'utf8',
  );
  const assetTray = fs.readFileSync(
    path.join(repoRoot, 'src/components/AssetTray.tsx'),
    'utf8',
  );
  const pageOutline = fs.readFileSync(
    path.join(repoRoot, 'src/components/PageOutline.tsx'),
    'utf8',
  );
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');

  assert.match(inspector, /role="tablist"/);
  assert.match(inspector, /aria-label="Inspector"/);
  assert.match(inspector, /<Button[\s\S]*?role="tab"/);
  assert.match(inspector, /role="tab"/);
  assert.match(inspector, /aria-selected=\{selected\}/);
  assert.match(
    inspector,
    /aria-controls=\{`\$\{tabsId\}-panel-\$\{item\.id\}`\}/,
  );
  for (const id of ['element', 'outline', 'assets']) {
    assert.ok(
      inspector.includes(`id={\`\${tabsId}-panel-${id}\`}`),
      `Inspector renders tabpanel ${id} for aria-controls`,
    );
    assert.ok(
      inspector.includes(`aria-labelledby={\`\${tabsId}-tab-${id}\`}`),
      `Inspector associates tabpanel ${id} back to its tab`,
    );
  }
  assert.match(inspector, /role="tabpanel"/);
  assert.match(inspector, /aria-labelledby=/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
    assert.ok(inspector.includes(key), `Inspector handles ${key}`);
  }
  assert.ok(
    inspector.includes(
      '<h3 className="inspector-section-heading">Settings</h3>',
    ),
    'Settings uses semantic h3 heading matching Styles',
  );

  for (const [name, src] of [
    ['Inspector.tsx', inspector],
    ['AssetTray.tsx', assetTray],
    ['PageOutline.tsx', pageOutline],
  ]) {
    for (const legacy of [
      '#3182ce',
      'rgba(49, 130, 206',
      'rgba(18, 18, 18, 0.82)',
      'rgba(255,255,255,0.04)',
      'rgba(255,255,255,0.08)',
    ]) {
      assert.equal(
        src.includes(legacy),
        false,
        `${name} must not contain legacy color ${legacy}`,
      );
    }
  }

  assert.match(
    css,
    /\.asset-coming-soon-overlay \{[\s\S]*?color-mix\(in oklab, var\(--panel\) 88%, transparent\)/,
    'AssetTray Coming Soon overlay uses theme-aware color-mix backdrop',
  );
  assert.match(
    pageOutline,
    /onScroll=\{\(\)\s*=>\s*\{\s*if\s*\(dragRef\.current\)\s*cancelDrag\(true\);/,
    'PageOutline cancels an active drag when the drawer scrolls',
  );

  const tabIndicator = css.slice(
    css.indexOf(".inspector-nav-tab[aria-selected='true']::after {"),
    css.indexOf(
      '}',
      css.indexOf(".inspector-nav-tab[aria-selected='true']::after {"),
    ),
  );
  assert.match(tabIndicator, /border-block-end:\s*2px solid var\(--accent\)/);
  assert.match(
    css,
    /@media \(forced-colors:\s*active\)[\s\S]*?\.inspector-nav-tab\[aria-selected='true'\]::after[\s\S]*?border-block-end-color:\s*Highlight/,
  );
  const groupTitle = css.slice(
    css.indexOf('.inspector-token-group-title {'),
    css.indexOf('}', css.indexOf('.inspector-token-group-title {')),
  );
  assert.match(groupTitle, /color:\s*var\(--muted\)/);
  assert.equal(groupTitle.includes('var(--faint)'), false);
});

test('#128 async test failures are reported by name and counted', () => {
  const source = fs.readFileSync(new URL(import.meta.url), 'utf8');
  const harness = source.slice(
    source.indexOf('function test(name, run)'),
    source.indexOf('function test(name, run)') + 800,
  );
  assert.match(harness, /pendingTests\.push\(/);
  // Match the executable top-level statements (they start a line), never the
  // search text inside this test.
  const awaitAt = source.search(/^await Promise\.all\(pendingTests\);$/m);
  const exitAt = source.search(/^process\.exitCode = failures \? 1 : 0;$/m);
  assert.ok(awaitAt > 0, 'the pending tests are awaited at top level');
  assert.ok(exitAt > awaitAt, 'awaited before the exit code is set');
});

test('#120 colour utilities in app chrome name a colour the theme defines', () => {
  // A Tailwind class for a colour the theme doesn't define compiles to nothing,
  // silently: `bg-accent-soft` left selected items with no fill. The theme's
  // colours are the `--color-*` names in src/design/tailwind.css.
  const theme = fs.readFileSync(
    path.join(repoRoot, 'src/design/tailwind.css'),
    'utf8',
  );
  const colours = new Set(
    [...theme.matchAll(/--color-([\w-]+):/g)].map((m) => m[1]),
  );
  const builtIn = /^(transparent|current|inherit|white|black)$/;
  // Classes index.css defines itself (`.outline-row`) aren't utilities.
  const legacy = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  const dir = path.join(repoRoot, 'src/components');
  const unknown = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const m of text.matchAll(
      /(?<![\w-])(?:[\w-]+:)*(?:bg|text|border|ring|outline|fill|stroke)-((?:[a-z]+-)*[a-z]+)(?:\/\d+)?(?=[\s`'"}])/g,
    )) {
      const name = m[1];
      if (colours.has(name) || builtIn.test(name)) continue;
      const bare = m[0].replace(/^(?:[\w-]+:)+/, '');
      if (legacy.includes(`.${bare}`)) continue;
      // Non-colour utilities that share the prefixes.
      if (
        /^(xs|sm|base|lg|xl|left|right|center|justify|start|end|none|solid|dashed|dotted|double|hidden|collapse|separate|offset|inset|clip|wrap|nowrap|balance|pretty|ellipsis|y|x|t|b|l|r|s|e|fixed|local|scroll|cover|contain|auto|top|bottom|repeat|no-repeat|origin|transparent)$/.test(
          name,
        ) ||
        /^\d/.test(name)
      )
        continue;
      unknown.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(unknown, [], 'every colour utility names a theme colour');
});

test('#120 PageOutline uses the shared Button and lucide icons, with no inline pixel styles', () => {
  const src = fs.readFileSync(
    path.join(repoRoot, 'src/components/PageOutline.tsx'),
    'utf8',
  );
  assert.doesNotMatch(src, /<button[\s>]/, 'PageOutline has no raw <button>');
  for (const glyph of ['▲', '▼', '⧉', '☰', '⤺', '＋', '✕'])
    assert.equal(
      src.includes(glyph),
      false,
      `PageOutline must not use the ${glyph} glyph as an icon`,
    );
  assert.match(src, /from 'lucide-react'/);
  assert.match(src, /import \{ Button \} from '\.\/ui\/button'/);
  assert.doesNotMatch(src, /style=\{\{/);
  assert.match(
    src,
    /You can undo with Undo or ⌘Z\./,
    'the remove prompt names Undo in words',
  );
  const css = fs.readFileSync(path.join(repoRoot, 'src/index.css'), 'utf8');
  for (const cls of [
    '.page-outline-drawer {',
    '.outline-row {',
    '.outline-insert-box {',
    '.outline-row-actions {',
  ])
    assert.ok(css.includes(cls), `PageOutline layout for ${cls} lives in CSS`);
});

await test('#147 inline style removal preserves tag boundaries and rejects unsafe CSS characters', async () => {
  const { applyEdit } = await import('../src/main/edit.ts');

  // Tightly packed attribute before style must not lose its closing quote
  const packed = '<div class="a"style="color: red">Hi</div>\n';
  const packedRes = applyEdit(
    packed,
    { file: 'index.astro', line: 1, column: 34, name: 'div' },
    { kind: 'style', properties: { color: '' } },
    { attributes: { style: 'color: red' } },
  );
  assert.equal(packedRes.ok, true);
  assert.equal(packedRes.text, '<div class="a">Hi</div>\n');

  // Multiline tag with style on its own line must not eat the newline
  const multiline = '<div class="a"\nstyle="color: red">Hi</div>\n';
  const multilineRes = applyEdit(
    multiline,
    { file: 'index.astro', line: 1, column: 1, name: 'div' },
    { kind: 'style', properties: { color: '' } },
    { attributes: { style: 'color: red' } },
  );
  assert.equal(multilineRes.ok, true);
  assert.equal(multilineRes.text, '<div class="a"\n>Hi</div>\n');

  // Values containing ;, {, or } are refused cleanly
  for (const bad of ['red; background: blue', 'red { color: green }', 'red}']) {
    const res = applyEdit(
      '<p>Hello</p>\n',
      { file: 'index.astro', line: 1, column: 3, name: 'p' },
      { kind: 'style', properties: { color: bad } },
      { attributes: { style: '' } },
    );
    assert.equal(res.ok, false, `must reject unsafe style value: ${bad}`);
  }
});

await test('#147 startDevServer terminates its process group and untracks PID only on exit', async () => {
  const { startDevServer } = await import('../src/main/site.ts');
  const tmpSite = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-dev-tree-'));
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-dev-data-'));
  const prevUserData = globalThis.__cauldronUserData;
  globalThis.__cauldronUserData = tmpData;
  const startedServers = [];
  try {
    const binDir = path.join(tmpSite, 'node_modules', '.bin');
    fs.mkdirSync(binDir, { recursive: true });
    const grandchildPidFile = path.join(tmpSite, 'grandchild.pid');
    const fakeAstro = path.join(binDir, 'astro');
    fs.writeFileSync(
      fakeAstro,
      `#!/bin/sh
sleep 30 &
echo $! > "${grandchildPidFile}"
echo "Local http://127.0.0.1:4399/"
wait
`,
      { mode: 0o755 },
    );

    const started = await startDevServer(
      {
        root: tmpSite,
        name: 'dev-tree-test',
        astroVersion: '5.0.0',
        packageManager: 'npm',
        hasDependencies: true,
      },
      () => {},
    );
    assert.equal('problem' in started, false, 'fake dev server should start');
    if ('problem' in started) return;
    startedServers.push(started);

    const trackedFile = path.join(tmpData, 'preview-servers.json');
    assert.ok(fs.existsSync(trackedFile), 'tracked PID file should exist');
    const grandchildPid = Number(
      fs.readFileSync(grandchildPidFile, 'utf8').trim(),
    );
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0);

    const exited = new Promise((resolve) =>
      started.process.once('exit', () => resolve(true)),
    );
    started.stop();
    await exited;

    // After exit, PID is untracked and grandchild is terminated
    const remaining = JSON.parse(fs.readFileSync(trackedFile, 'utf8'));
    assert.equal(
      remaining.some((entry) => entry.pid === started.process.pid),
      false,
      'PID must be untracked once the dev server exits',
    );
    if (process.platform !== 'win32') {
      const isGrandchildRunning = () => {
        try {
          process.kill(grandchildPid, 0);
        } catch {
          return false;
        }
        if (process.platform === 'linux') {
          try {
            const stat = fs.readFileSync(`/proc/${grandchildPid}/stat`, 'utf8');
            const afterComm = stat.slice(stat.lastIndexOf(')') + 2);
            if (afterComm.startsWith('Z')) return false;
          } catch {
            return false;
          }
        }
        return true;
      };
      let grandchildAlive = true;
      for (let i = 0; i < 15; i += 1) {
        if (!isGrandchildRunning()) {
          grandchildAlive = false;
          break;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(
        grandchildAlive,
        false,
        'detached process-group kill must terminate dev server grandchildren',
      );
    }
    // Resistant-descendant case: leader exits on SIGTERM while a grandchild
    // ignores SIGTERM; SIGKILL escalation must still kill the process group.
    if (process.platform !== 'win32') {
      const resistantPidFile = path.join(tmpSite, 'resistant.pid');
      const resistantReadyFile = path.join(tmpSite, 'resistant.ready');
      const resistantScript = path.join(tmpSite, 'resistant-child.cjs');
      fs.writeFileSync(
        resistantScript,
        `const fs = require('node:fs');
process.on('SIGTERM', () => {});
fs.writeFileSync(${JSON.stringify(resistantReadyFile)}, 'ready');
setInterval(() => {}, 1000);
`,
      );
      fs.writeFileSync(
        fakeAstro,
        `#!/bin/sh
node "${resistantScript}" &
echo $! > "${resistantPidFile}"
echo "Local http://127.0.0.1:4398/"
wait
`,
        { mode: 0o755 },
      );
      const startedResistant = await startDevServer(
        {
          root: tmpSite,
          name: 'dev-tree-resistant',
          astroVersion: '5.0.0',
          packageManager: 'npm',
          hasDependencies: true,
        },
        () => {},
        { killGraceMs: 250 },
      );
      assert.equal(
        'problem' in startedResistant,
        false,
        'resistant-descendant fake dev server should start',
      );
      if (!('problem' in startedResistant)) {
        startedServers.push(startedResistant);
        const resistantPid = Number(
          fs.readFileSync(resistantPidFile, 'utf8').trim(),
        );
        assert.ok(Number.isInteger(resistantPid) && resistantPid > 0);
        for (let i = 0; i < 40 && !fs.existsSync(resistantReadyFile); i += 1) {
          await new Promise((r) => setTimeout(r, 50));
        }
        assert.ok(
          fs.existsSync(resistantReadyFile),
          'resistant descendant must install SIGTERM handler before stop()',
        );
        const leaderExited = new Promise((resolve) =>
          startedResistant.process.once('exit', () => resolve(true)),
        );
        startedResistant.stop();
        await leaderExited;

        const isResistantRunning = () => {
          try {
            process.kill(resistantPid, 0);
          } catch {
            return false;
          }
          if (process.platform === 'linux') {
            try {
              const stat = fs.readFileSync(
                `/proc/${resistantPid}/stat`,
                'utf8',
              );
              const afterComm = stat.slice(stat.lastIndexOf(')') + 2);
              if (afterComm.startsWith('Z')) return false;
            } catch {
              return false;
            }
          }
          return true;
        };
        let resistantAlive = true;
        for (let i = 0; i < 30; i += 1) {
          if (!isResistantRunning()) {
            resistantAlive = false;
            break;
          }
          await new Promise((r) => setTimeout(r, 50));
        }
        assert.equal(
          resistantAlive,
          false,
          'SIGKILL escalation must terminate SIGTERM-ignoring descendants even after leader exits',
        );
      }
    }
  } finally {
    for (const srv of startedServers) {
      srv.stop();
      if (srv.process.exitCode === null && srv.process.signalCode === null) {
        await Promise.race([
          new Promise((resolve) => srv.process.once('exit', resolve)),
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ]);
      }
    }
    globalThis.__cauldronUserData = prevUserData;
    fs.rmSync(tmpSite, { recursive: true, force: true });
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

// The probe test temporarily replaces the shared Electron window factory.
test('#147 History.recordGroup undoes and redoes multi-file transactions atomically and refuses partial conflict', () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-history-group-'),
  );
  try {
    const cssFile = path.join(root, 'src', 'styles', 'responsive.css');
    const pageFile = path.join(root, 'src', 'pages', 'index.astro');
    fs.mkdirSync(path.dirname(cssFile), { recursive: true });
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });

    const pageInitial = '---\n---\n<main><h1>Hello</h1></main>\n';
    const pageWithImport =
      '---\nimport "../styles/responsive.css";\n---\n<main><h1>Hello</h1></main>\n';
    const pageWithAttr =
      '---\nimport "../styles/responsive.css";\n---\n<main><h1 data-cauldron-r="r1">Hello</h1></main>\n';
    const cssContent =
      '@media (max-width: 768px) { [data-cauldron-r="r1"] { color: red; } }\n';

    fs.writeFileSync(cssFile, cssContent);
    fs.writeFileSync(pageFile, pageWithAttr);

    const history = new History();
    const loc = { file: pageFile, line: 4, column: 7, name: 'h1' };
    history.recordGroup([
      {
        file: cssFile,
        location: loc,
        operation: { kind: 'style', properties: { color: 'red' } },
        before: '',
        after: cssContent,
        beforeHash: '',
        afterHash: hashOf(cssContent),
        label: 'tablet style on <h1>',
        created: true,
        root,
      },
      {
        file: pageFile,
        location: loc,
        operation: { kind: 'style', properties: { color: 'red' } },
        before: pageInitial,
        after: pageWithImport,
        beforeHash: hashOf(pageInitial),
        afterHash: hashOf(pageWithImport),
        label: 'tablet style on <h1>',
        root,
      },
      {
        file: pageFile,
        location: loc,
        operation: { kind: 'attribute', name: 'data-cauldron-r', value: 'r1' },
        before: pageWithImport,
        after: pageWithAttr,
        beforeHash: hashOf(pageWithImport),
        afterHash: hashOf(pageWithAttr),
        label: 'tablet style on <h1>',
        root,
      },
    ]);

    assert.deepEqual(history.state(), { canUndo: true, canRedo: false });

    // Conflict in one file must refuse the entire group without touching any file.
    const conflictedCss = `${cssContent}/* outside edit */\n`;
    fs.writeFileSync(cssFile, conflictedCss);
    const blockedUndo = history.undo();
    assert.ok(
      'problem' in blockedUndo,
      'undo refuses when created file changed',
    );
    assert.equal(
      fs.readFileSync(pageFile, 'utf8'),
      pageWithAttr,
      'page file untouched on blocked group undo',
    );
    assert.equal(
      fs.readFileSync(cssFile, 'utf8'),
      conflictedCss,
      'css file untouched on blocked group undo',
    );
    assert.deepEqual(history.state(), { canUndo: true, canRedo: false });

    // Restore clean state: one undo reverts all 3 entries together.
    fs.writeFileSync(cssFile, cssContent);
    const undone = history.undo();
    assert.ok(!('problem' in undone), 'grouped undo succeeds');
    assert.equal(
      fs.existsSync(cssFile),
      false,
      'created css file deleted by grouped undo',
    );
    assert.equal(
      fs.readFileSync(pageFile, 'utf8'),
      pageInitial,
      'page file restored across both edits in group',
    );
    assert.deepEqual(history.state(), { canUndo: false, canRedo: true });

    // Conflict on redo (created file reappeared) refuses the whole group cleanly.
    fs.writeFileSync(cssFile, '/* stray */');
    const blockedRedo = history.redo();
    assert.ok(
      'problem' in blockedRedo,
      'redo refuses when created file already exists',
    );
    assert.equal(
      fs.readFileSync(pageFile, 'utf8'),
      pageInitial,
      'page file untouched on blocked group redo',
    );
    assert.deepEqual(history.state(), { canUndo: false, canRedo: true });

    // Remove stray file: one redo reapplies all 3 entries together.
    fs.rmSync(cssFile);
    const redone = history.redo();
    assert.ok(!('problem' in redone), 'grouped redo succeeds');
    assert.equal(
      fs.readFileSync(cssFile, 'utf8'),
      cssContent,
      'css file recreated by grouped redo',
    );
    assert.equal(
      fs.readFileSync(pageFile, 'utf8'),
      pageWithAttr,
      'page file re-edited by grouped redo',
    );
    assert.deepEqual(history.state(), { canUndo: true, canRedo: false });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('#147 writePageSeo rolls back layout write if page write fails', async () => {
  const { writePageSeo } = await import('../src/main/seo.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-seo-rollback-'));
  const lockedDir = path.join(root, 'src', 'pages', 'locked');
  try {
    const layoutDir = path.join(root, 'src', 'layouts');
    fs.mkdirSync(layoutDir, { recursive: true });
    fs.mkdirSync(lockedDir, { recursive: true });

    const layoutFile = path.join(layoutDir, 'Base.astro');
    const layoutInitial = `---
interface Props {
  title?: string;
}
const { title = 'Site' } = Astro.props;
---
<html><head><title>{title}</title></head><body><slot /></body></html>
`;
    const pageFile = path.join(lockedDir, 'index.astro');
    const pageInitial = `---
import Base from '../../layouts/Base.astro';
---
<Base title="Home"><main>Hi</main></Base>
`;
    fs.writeFileSync(layoutFile, layoutInitial);
    fs.writeFileSync(pageFile, pageInitial);
    const baseHash = hashOf(pageInitial);

    // Make page directory read-only so layout write succeeds but page write fails.
    fs.chmodSync(lockedDir, 0o555);
    const res = writePageSeo(root, 'src/pages/locked/index.astro', baseHash, {
      title: 'Updated Home',
      description: 'A page description that requires layout support',
    });
    assert.equal(
      res.ok,
      false,
      'writePageSeo fails when page directory is read-only',
    );
    assert.equal(
      fs.readFileSync(layoutFile, 'utf8'),
      layoutInitial,
      'layout file must be rolled back when page write fails',
    );
    assert.equal(
      fs.readFileSync(pageFile, 'utf8'),
      pageInitial,
      'page file remains unchanged',
    );
  } finally {
    try {
      fs.chmodSync(lockedDir, 0o755);
    } catch {
      // ignore
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('#147 Runs.undo rolls back earlier restored files when a later file write fails', () => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-runs-rollback-'),
  );
  const lockedDir = path.join(root, 'src', 'pages', 'locked');
  try {
    const pagesDir = path.join(root, 'src', 'pages');
    fs.mkdirSync(lockedDir, { recursive: true });

    const fileA = path.join(pagesDir, 'a.astro');
    const fileB = path.join(lockedDir, 'b.astro');
    const beforeA = '<h1>Before A</h1>\n';
    const beforeB = '<h1>Before B</h1>\n';
    const afterA = '<h1>After A</h1>\n';
    const afterB = '<h1>After B</h1>\n';
    fs.writeFileSync(fileA, beforeA);
    fs.writeFileSync(fileB, beforeB);

    const runs = new Runs();
    const runId = runs.start(root, 'test-agent', 'Update A and B').id;
    fs.writeFileSync(fileA, afterA);
    fs.writeFileSync(fileB, afterB);
    const finished = runs.finish(root, runId, { claimed: [fileA, fileB] });
    assert.ok(finished, 'run finished cleanly');

    // Lock second file's directory so restoring A succeeds and restoring B throws EACCES.
    fs.chmodSync(lockedDir, 0o555);
    const undoRes = runs.undo(root, runId);
    assert.equal(
      undoRes.ok,
      false,
      'Runs.undo fails when intermediate file cannot be written',
    );
    assert.equal(
      fs.readFileSync(fileA, 'utf8'),
      afterA,
      'earlier restored file A must be rolled back to its post-run content',
    );
    assert.equal(
      fs.readFileSync(fileB, 'utf8'),
      afterB,
      'file B remains at its post-run content',
    );
  } finally {
    try {
      fs.chmodSync(lockedDir, 0o755);
    } catch {
      // ignore
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('#147 writeResponsiveStyle rolls back responsive.css if layout wiring fails and index.ts groups multi-file history', async () => {
  const { RESPONSIVE_CSS_REL, writeResponsiveStyle } =
    await import('../src/main/responsive-css.ts');
  for (const scenario of [
    'new',
    'existing',
    'removed-new',
    'removed-existing',
  ]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-resp-wire-'));
    const layout = path.join(root, 'src', 'layouts', 'Base.astro');
    const css = path.join(root, RESPONSIVE_CSS_REL);
    const existing = scenario.endsWith('existing');
    const removed = scenario.startsWith('removed');
    const initial = Buffer.concat([
      Buffer.from('/* legacy '),
      Buffer.from([0xff]),
      Buffer.from(' */\n'),
    ]);
    const rename = fs.renameSync;
    try {
      fs.mkdirSync(path.dirname(layout), { recursive: true });
      fs.writeFileSync(
        layout,
        '---\n---\n<html><body><slot /></body></html>\n',
      );
      if (existing) {
        fs.mkdirSync(path.dirname(css), { recursive: true });
        fs.writeFileSync(css, initial);
      }
      fs.renameSync = (from, to) => {
        if (to === layout) {
          if (removed) fs.rmSync(css);
          throw new Error('injected layout write failure');
        }
        return rename(from, to);
      };
      const result = writeResponsiveStyle(root, 'r-test', 'tablet', {
        color: 'red',
      });
      assert.equal(result.ok, false);
      assert.match(result.problem, /injected layout write failure/);
      assert.equal(
        /Rollback could not restore/.test(result.problem),
        existing && removed,
      );
      if (existing && !removed) assert.deepEqual(fs.readFileSync(css), initial);
      else assert.equal(fs.existsSync(css), false);
    } finally {
      fs.renameSync = rename;
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  const { applyResponsiveStyleTransaction } =
    await import('../src/main/responsive-css.ts');
  const { History, rebaseLocationForReplay } =
    await import('../src/main/history.ts');
  const { hashOf } = await import('../src/main/files.ts');

  for (const mode of ['return-fail', 'throw']) {
    for (const scenario of ['restore', 'retry', 'external', 'missing']) {
      const txRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), 'cauldron-resp-tag-'),
      );
      const pageDir = path.join(txRoot, 'src', 'pages');
      try {
        fs.mkdirSync(pageDir, { recursive: true });
        const txPage = path.join(pageDir, 'index.astro');
        const css = path.join(txRoot, RESPONSIVE_CSS_REL);
        const txPageInitial = Buffer.concat([
          Buffer.from('---\nimport x from "x"; // '),
          Buffer.from([0xff]),
          Buffer.from('\n---\n<h1>Hello</h1>\n'),
        ]);
        fs.writeFileSync(txPage, txPageInitial);
        const history = new History();
        let external;
        const tx = applyResponsiveStyleTransaction({
          siteRoot: txRoot,
          responsiveId: 'r-tag-fail',
          breakpoint: 'tablet',
          properties: { color: 'blue' },
          targetFile: txPage,
          needsTag: true,
          buildWriteEntry: (write, recovery) => ({
            file: write.file,
            location: { file: txPage, line: 4, column: 1, name: 'h1' },
            operation: { kind: 'style', properties: { color: 'blue' } },
            before: write.before,
            after: write.after,
            beforeHash: write.beforeHash,
            afterHash: write.afterHash,
            label: 'tablet style on <h1>',
            created: write.created,
            root: txRoot,
            ...(recovery
              ? { rollback: { beforeBytes: write.beforeBytes } }
              : {}),
          }),
          writeTag: () => {
            const written = fs.readFileSync(txPage, 'utf8');
            assert.match(written, /import .*cauldron\/responsive\.css/);
            if (scenario === 'restore') {
              fs.rmSync(css); // Confirmed absent is already restored for a new file.
            } else if (scenario === 'retry') {
              fs.chmodSync(pageDir, 0o555);
            } else if (scenario === 'external') {
              // Different bytes decode to the same text as the transaction's write.
              const [head, tail] = written.split('\uFFFD');
              external = Buffer.concat([
                Buffer.from(head),
                Buffer.from([0xfe]),
                Buffer.from(tail),
              ]);
              assert.equal(external.toString('utf8'), written);
              fs.writeFileSync(txPage, external);
            } else {
              fs.rmSync(txPage); // A pre-existing file is not restored by deletion.
            }
            if (mode === 'throw') throw new Error('simulated tag write throw');
            return { ok: false, problem: 'simulated tag write failure' };
          },
          recordGroup: (entries) => history.recordGroup(entries),
        });

        assert.equal(tx.ok, false);
        assert.match(
          tx.problem,
          mode === 'throw'
            ? /simulated tag write throw/
            : /simulated tag write failure/,
        );
        assert.equal(fs.existsSync(css), false);
        if (scenario === 'restore') {
          assert.deepEqual(fs.readFileSync(txPage), txPageInitial);
          assert.equal(history.state().canUndo, false);
        } else {
          assert.match(
            tx.problem,
            /Rollback could not restore: src[/\\]pages[/\\]index\.astro/,
          );
          if (scenario === 'retry') {
            assert.deepEqual(
              history.list().map((entry) => entry.file),
              [txPage],
            );
            assert.ok(
              'problem' in history.undo(),
              'Undo must remain available after an I/O error',
            );
            fs.chmodSync(pageDir, 0o755);
            assert.ok(!('problem' in history.undo()));
            assert.deepEqual(fs.readFileSync(txPage), txPageInitial);
            assert.deepEqual(history.state(), {
              canUndo: false,
              canRedo: false,
            });
          } else {
            assert.deepEqual(
              history.list(),
              [],
              'conflicted/missing files must not be pushed onto Undo',
            );
            if (external) assert.deepEqual(fs.readFileSync(txPage), external);
            else assert.equal(fs.existsSync(txPage), false);
          }
        }
      } finally {
        if (fs.existsSync(pageDir)) fs.chmodSync(pageDir, 0o755);
        fs.rmSync(txRoot, { recursive: true, force: true });
      }
    }
  }

  // An outside insertion moves the replayed import below the selected heading.
  // Rebasing by the original recorded edit would shift the heading incorrectly.
  const replayRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-replay-'));
  try {
    const file = path.join(replayRoot, 'index.astro');
    const location = { file, line: 1, column: 1, name: 'h1' };
    const heading = '<h1>Outside heading</h1>\n';
    const before = '---\n---\n<h1>Original</h1>\n';
    const after =
      "---\nimport '../cauldron/responsive.css';\n---\n<h1>Original</h1>\n";
    fs.writeFileSync(file, heading + after);
    const history = new History();
    history.record({
      file,
      location,
      operation: { kind: 'style', properties: {} },
      before,
      after,
      beforeHash: hashOf(before),
      afterHash: hashOf(after),
      label: 'Responsive import',
    });
    const undone = history.undo();
    assert.ok(!('problem' in undone));
    const [undoReplay] = undone.files;
    assert.deepEqual(undoReplay, {
      file,
      before: heading + after,
      after: heading + before,
    });
    assert.equal(
      rebaseLocationForReplay(location, heading + after, undoReplay)?.line,
      1,
    );
    assert.equal(
      rebaseLocationForReplay(
        { ...location, line: 5 },
        heading + after,
        undoReplay,
      )?.line,
      4,
    );
    assert.equal(rebaseLocationForReplay(location, after, undoReplay), null);

    const redone = history.redo();
    assert.ok(!('problem' in redone));
    assert.equal(
      rebaseLocationForReplay(
        { ...location, line: 4 },
        heading + before,
        redone.files[0],
      )?.line,
      5,
    );
    assert.equal(
      rebaseLocationForReplay(location, heading.repeat(2), {
        file,
        before: heading.repeat(2),
        after: heading,
      }),
      null,
      'identical adjacent elements have ambiguous identity',
    );
    assert.equal(
      rebaseLocationForReplay(location, heading + before, {
        file,
        before: heading + before,
        after: before,
      }),
      null,
      'a removed heading must clear the selection',
    );
  } finally {
    fs.rmSync(replayRoot, { recursive: true, force: true });
  }

  // Behavioral test: History preserves raw non-UTF-8 bytes on rollback.
  const rawRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-hist-raw-'));
  const rawLockedDir = path.join(rawRoot, 'locked');
  try {
    fs.mkdirSync(rawLockedDir, { recursive: true });
    const rawFile = path.join(rawRoot, 'page.astro');
    const secondFile = path.join(rawLockedDir, 'other.astro');
    const rawInitial = Buffer.concat([
      Buffer.from('<!-- legacy '),
      Buffer.from([0xff]),
      Buffer.from(' -->\n<h1>After</h1>\n'),
    ]);
    const rawBeforeText = Buffer.concat([
      Buffer.from('<!-- legacy '),
      Buffer.from([0xff]),
      Buffer.from(' -->\n<h1>Before</h1>\n'),
    ]).toString('utf8');
    fs.writeFileSync(rawFile, rawInitial);
    fs.writeFileSync(secondFile, '<p>after</p>\n');

    const { hashOf } = await import('../src/main/files.ts');
    const hist = new History();
    hist.recordGroup([
      {
        file: secondFile,
        location: { file: secondFile, line: 1, column: 1, name: 'p' },
        operation: { kind: 'text', text: 'after' },
        before: '<p>before</p>\n',
        after: '<p>after</p>\n',
        beforeHash: hashOf('<p>before</p>\n'),
        afterHash: hashOf('<p>after</p>\n'),
        label: 'Group',
        root: rawRoot,
      },
      {
        file: rawFile,
        location: { file: rawFile, line: 2, column: 1, name: 'h1' },
        operation: { kind: 'text', text: 'After' },
        before: rawBeforeText,
        after: rawInitial.toString('utf8'),
        beforeHash: hashOf(rawBeforeText),
        afterHash: hashOf(rawInitial.toString('utf8')),
        label: 'Group',
        root: rawRoot,
      },
    ]);

    fs.chmodSync(rawLockedDir, 0o555);
    const undoRes = hist.undo();
    assert.equal(
      'problem' in undoRes,
      true,
      'undo fails when second file cannot write',
    );
    assert.equal(
      Buffer.compare(fs.readFileSync(rawFile), rawInitial),
      0,
      'rollback must restore exact original bytes including raw 0xff',
    );
  } finally {
    try {
      fs.chmodSync(rawLockedDir, 0o755);
    } catch {
      // ignore
    }
    fs.rmSync(rawRoot, { recursive: true, force: true });
  }

  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.match(
    indexSrc,
    /function writeResponsiveSelection[\s\S]*?applyResponsiveStyleTransaction[\s\S]*?state\.history\.recordGroup\(entries\);/,
  );
  assert.match(
    indexSrc,
    /handle\(\s*'cauldron:seo-save'[\s\S]*?state\.history\.recordGroup\(/,
  );
  assert.match(
    indexSrc,
    /function undoLast[\s\S]*?refreshSelectionFromDisk\(result\.files\)/,
  );
});

test('#171 LibraryPanel retains replaceTarget only on matching baseHash and cauldron:add-piece skips runs.finish on failure', async () => {
  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/LibraryPanel.tsx'),
    'utf8',
  );
  assert.match(
    panelSrc,
    /hash\s*&&\s*hash\s*===\s*target\.baseHash[\s\S]*?\?\s*target\s*:\s*null/,
    'LibraryPanel retains replaceTarget only when reloaded hash matches target.baseHash',
  );
  assert.doesNotMatch(
    panelSrc,
    /\{\s*\.\.\.target,\s*baseHash:\s*hash\s*\}/,
    'LibraryPanel must not overwrite target.baseHash on reload',
  );

  const mainSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.match(
    mainSrc,
    /const result = addPiece\(site\.root, payload\);\s*if \(!result\.ok\)\s*\{\s*state\.runs\.fail\(run\.id, result\.problem\);\s*return result;\s*\}\s*const finished = state\.runs\.finish\(/,
    'cauldron:add-piece skips runs.finish when addPiece fails before writing',
  );

  const { Runs } = await import('../src/main/runs.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-171-runs-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
    const page = path.join(dir, 'src/pages/index.astro');
    fs.writeFileSync(page, '---\n---\n<main><h1>Initial</h1></main>\n');
    const runs = new Runs();
    const run = runs.start(dir, 'library', 'Add glow-action');
    fs.writeFileSync(page, '---\n---\n<main><h1>External edit</h1></main>\n');
    runs.fail(run.id, 'Stale baseHash');
    assert.equal(run.status, 'failed');
    assert.equal(
      run.files.length,
      0,
      'failing a refused run without finish() does not attribute external edits',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#171 resolvePageFile, readPageSections, and addPiece share one resolver and reject ambiguous routes', async () => {
  const { addPiece, resolvePageFile, resolvePageFileResult } =
    await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-171-route-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/pages/about'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/components'), { recursive: true });
    const flatFile = path.join(dir, 'src/pages/about.astro');
    const dirFile = path.join(dir, 'src/pages/about/index.astro');
    fs.writeFileSync(
      flatFile,
      '---\nimport Hero from "../components/Hero.astro";\n---\n<main><Hero /></main>\n',
    );
    fs.writeFileSync(
      dirFile,
      '---\nimport Banner from "../components/Banner.astro";\n---\n<main><Banner /></main>\n',
    );
    fs.writeFileSync(
      path.join(dir, 'src/components/Hero.astro'),
      '<section>Hero</section>\n',
    );
    fs.writeFileSync(
      path.join(dir, 'src/components/Banner.astro'),
      '<section>Banner</section>\n',
    );

    assert.equal(resolvePageFile(dir, '/about/'), null);
    const ambiguous = resolvePageFileResult(dir, '/about/');
    assert.equal(ambiguous.ok, false);
    assert.match(ambiguous.problem, /Multiple page files match/);

    const sectionsRes = readPageSections(dir, '/about/');
    assert.equal(sectionsRes.ok, false);
    assert.match(sectionsRes.problem ?? '', /Multiple page files match/);

    const addRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/about/',
      mode: 'add',
    });
    assert.equal(addRes.ok, false);
    assert.match(addRes.problem ?? '', /Multiple page files match/);

    fs.unlinkSync(flatFile);
    assert.equal(resolvePageFile(dir, '/about/'), dirFile);
    const okSections = readPageSections(dir, '/about/');
    assert.equal(okSections.ok, true);
    assert.equal(okSections.file, 'src/pages/about/index.astro');
    const okAdd = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/about/',
      mode: 'add',
    });
    assert.equal(okAdd.ok, true);
    assert.equal(okAdd.page, 'src/pages/about/index.astro');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#148 frontmatterOpening preserves BOM, leading blank lines, and trailing spaces on ---', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-148-bom-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
    const page = path.join(dir, 'src/pages/index.astro');
    fs.writeFileSync(
      page,
      '\uFEFF\n  \n---   \nconst title = "Hi";\n---\n<main><section><h1>{title}</h1></section></main>\n',
    );
    const bomAdd = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'add',
    });
    assert.equal(bomAdd.ok, true);
    assert.match(
      fs.readFileSync(page, 'utf8'),
      /^\uFEFF\n  \n---   \nimport /,
      'frontmatterOpening preserves BOM, leading blank lines, and trailing spaces on ---',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#117 & #118 Editorial Diptych (Galleries) and Split Action Bar (Buttons) meet catalogue rules', async () => {
  const { EXTENDED_LIBRARY } = await import('../src/main/library-pieces.ts');
  const diptych = EXTENDED_LIBRARY.find((p) => p.id === 'editorial-diptych');
  assert.ok(diptych, 'editorial-diptych exists in EXTENDED_LIBRARY');
  assert.equal(diptych.category, 'Galleries');
  assert.equal(diptych.needsScript, false);
  assert.doesNotMatch(diptych.markup, /<h1\b/i, 'gallery piece avoids h1');
  assert.match(diptych.markup, /<h2\b/i, 'gallery piece uses h2');
  assert.match(diptych.markup, /<h3\b/i, 'gallery items use h3');
  assert.match(diptych.styles, /@media \(max-width: 768px\)/);
  assert.match(diptych.styles, /prefers-reduced-motion: reduce/);

  const splitBtn = EXTENDED_LIBRARY.find((p) => p.id === 'split-cta-button');
  assert.ok(splitBtn, 'split-cta-button exists in EXTENDED_LIBRARY');
  assert.equal(splitBtn.category, 'Buttons');
  assert.equal(splitBtn.needsScript, false);
  assert.doesNotMatch(splitBtn.markup, /<h1\b/i, 'button piece avoids h1');
  assert.match(splitBtn.markup, /c-btn c-btn-primary/);
  assert.match(splitBtn.markup, /c-btn c-btn-secondary/);
  assert.match(splitBtn.styles, /:focus-visible/);
  assert.match(splitBtn.styles, /prefers-reduced-motion: reduce/);
});

await Promise.all(pendingTests);

test('cancelling a quality build waits for a resistant build descendant', async () => {
  if (process.platform === 'win32') return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-build-abort-'));
  const controller = new AbortController();
  const writes = path.join(root, 'writes');
  const writerPidFile = path.join(root, 'writer.pid');
  let writerPid = null;
  const isPidRunning = (pid) => {
    try {
      process.kill(pid, 0);
    } catch {
      return false;
    }
    if (process.platform === 'linux') {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const afterComm = stat.slice(stat.lastIndexOf(')') + 2);
        if (afterComm.startsWith('Z')) return false;
      } catch {
        return false;
      }
    }
    return true;
  };
  try {
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { build: 'node build.cjs' } }),
    );
    fs.writeFileSync(
      path.join(root, 'build.cjs'),
      `const { spawn } = require('node:child_process');
spawn(process.execPath, ['writer.cjs'], { stdio: 'ignore' });
setInterval(() => {}, 1000);`,
    );
    fs.writeFileSync(
      path.join(root, 'writer.cjs'),
      `const { appendFileSync, writeFileSync } = require('node:fs');
process.on('SIGTERM', () => {});
writeFileSync('writer.pid', String(process.pid));
appendFileSync('writes', '.');
const interval = setInterval(() => appendFileSync('writes', '.'), 25);
setTimeout(() => clearInterval(interval), 8000);`,
    );
    const run = checkSite({
      root,
      direction: null,
      pages: ['/'],
      signal: controller.signal,
    });
    const rejected = assert.rejects(run, { name: 'AbortError' });
    try {
      for (
        let attempt = 0;
        attempt < 100 &&
        (!fs.existsSync(writes) || !fs.existsSync(writerPidFile));
        attempt++
      ) {
        await delay(50);
      }
      assert.ok(fs.existsSync(writes), 'the build descendant started writing');
      writerPid = Number(fs.readFileSync(writerPidFile, 'utf8').trim());
      assert.ok(
        Number.isInteger(writerPid) && writerPid > 0,
        'writer descendant PID recorded',
      );
    } finally {
      controller.abort();
      await rejected;
    }
    let descendantAlive = true;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (!isPidRunning(writerPid)) {
        descendantAlive = false;
        break;
      }
      await delay(50);
    }
    assert.equal(
      descendantAlive,
      false,
      'resistant build descendant must have exited after cancellation settles',
    );
    const count = fs.statSync(writes).size;
    await delay(200);
    assert.equal(
      fs.statSync(writes).size,
      count,
      'no writes after the build settles',
    );
  } finally {
    if (writerPid && isPidRunning(writerPid)) {
      try {
        process.kill(writerPid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

let browserWindowFactoryQueue = Promise.resolve();
function withMockBrowserWindowFactory(factory, run) {
  const next = browserWindowFactoryQueue.then(async () => {
    const previous = globalThis.__cauldronBrowserWindowFactory;
    globalThis.__cauldronBrowserWindowFactory = factory;
    try {
      return await run();
    } finally {
      globalThis.__cauldronBrowserWindowFactory = previous;
    }
  });
  browserWindowFactoryQueue = next.catch(() => {});
  return next;
}

test('#147 checkSite confines pages and probe navigation to the built site origin', async () => {
  const { resolveQualityPageUrl } = await import('../src/main/quality.ts');
  const base = 'http://127.0.0.1:4321/';
  assert.equal(resolveQualityPageUrl('/', base), 'http://127.0.0.1:4321/');
  assert.equal(
    resolveQualityPageUrl('/about', base),
    'http://127.0.0.1:4321/about',
  );
  assert.equal(
    resolveQualityPageUrl('blog/post', base),
    'http://127.0.0.1:4321/blog/post',
  );
  for (const bad of [
    'https://evil.example/steal',
    'http://169.254.169.254/latest/meta-data/',
    '//evil.example/path',
    'file:///etc/passwd',
    'javascript:alert(1)',
    '\\evil.example\\path',
  ]) {
    assert.equal(
      resolveQualityPageUrl(bad, base),
      null,
      `must reject off-origin page input: ${bad}`,
    );
  }

  // Behavioural check: off-origin page is never loaded, and off-origin redirect
  // or committed URL is blocked before PAGE_PROBE executes.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-origin-'));
  const loadedUrls = [];
  let executedJs = 0;
  let willNavigateListener = null;
  let destroyed = false;
  try {
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        scripts: { build: `node -e "require('node:fs').mkdirSync('dist')"` },
      }),
    );
    await withMockBrowserWindowFactory(
      () => ({
        webContents: {
          setWindowOpenHandler() {},
          on(event, fn) {
            if (event === 'will-navigate') willNavigateListener = fn;
          },
          getURL() {
            return 'https://evil.example/redirected';
          },
          async executeJavaScript() {
            executedJs += 1;
            return {};
          },
          session: {
            setPermissionCheckHandler() {},
            setPermissionRequestHandler() {},
          },
        },
        setContentSize() {},
        async loadURL(url) {
          loadedUrls.push(url);
        },
        isDestroyed: () => destroyed,
        destroy: () => {
          destroyed = true;
        },
      }),
      async () => {
        const report = await checkSite({
          root,
          direction: null,
          pages: ['https://evil.example/secret', '/'],
        });
        assert.equal(report.built, true);
        assert.equal(
          loadedUrls.some((u) => u.includes('evil.example')),
          false,
          'off-origin page URL must never be passed to loadURL',
        );
        assert.equal(
          executedJs,
          0,
          'PAGE_PROBE must not execute when loaded URL drifted off-origin',
        );
        assert.ok(
          willNavigateListener,
          'will-navigate guard must be registered',
        );
        let prevented = false;
        willNavigateListener(
          {
            preventDefault() {
              prevented = true;
            },
          },
          'https://evil.example/other',
        );
        assert.equal(
          prevented,
          true,
          'will-navigate must block off-origin targets',
        );
      },
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('cancelling a quality probe skips the remaining widths and pages', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-probe-abort-'));
  const controller = new AbortController();
  const progress = [];
  let destroyed = false;
  try {
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        scripts: { build: `node -e "require('node:fs').mkdirSync('dist')"` },
      }),
    );
    await withMockBrowserWindowFactory(
      () => ({
        webContents: {
          setWindowOpenHandler() {},
          session: {
            setPermissionCheckHandler() {},
            setPermissionRequestHandler() {},
          },
        },
        setContentSize() {},
        async loadURL() {
          controller.abort();
        },
        isDestroyed: () => destroyed,
        destroy: () => {
          destroyed = true;
        },
      }),
      async () => {
        await assert.rejects(
          checkSite({
            root,
            direction: null,
            pages: ['/', '/next'],
            onProgress: (line) => progress.push(line),
            signal: controller.signal,
          }),
          { name: 'AbortError' },
        );
        assert.equal(
          progress.filter((line) => line.startsWith('Checking')).length,
          1,
        );
        assert.ok(destroyed, 'the inspection window was cleaned up');
      },
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('#147 BYOK run_quality dispatch, IPC shapes, previewCompare teardown, and server socket cleanup', () => {
  const indexSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  const preloadSrc = fs.readFileSync(
    path.join(repoRoot, 'src/preload.ts'),
    'utf8',
  );
  const mcpSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/mcp.ts'),
    'utf8',
  );
  const qualitySrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/quality.ts'),
    'utf8',
  );

  // BYOK callKeyTool intercepts run_quality via mcpQualityRun, and finishAgentRun drains qualityInFlight
  assert.match(
    indexSrc,
    /async function callKeyTool[\s\S]*?if \(name === 'run_quality'\)[\s\S]*?mcpQualityRun\(\{ pages \}, signal, 'byok'\)/,
  );
  assert.match(
    indexSrc,
    /async function finishAgentRun[\s\S]*?await drainByokQualityInFlight\(\);[\s\S]*?await reloadPreview\(\);[\s\S]*?await drainByokQualityInFlight\(\);[\s\S]*?buildSiteAsync\(site\.root\)/,
  );
  // Both BYOK/MCP and manual quality-run share the single qualityInFlight gate
  assert.match(
    indexSrc,
    /handle\([\s\S]*?'cauldron:quality-run'[\s\S]*?runGatedQualityCheck\('manual'/,
  );
  // requireSite includes ok: false
  assert.match(
    indexSrc,
    /function requireSite\(\): Site \| \{ ok: false; problem: string \}/,
  );
  // repo-state fallback returns full typed shape
  assert.match(
    indexSrc,
    /handle\('cauldron:repo-state'[\s\S]*?isRepo: false,[\s\S]*?branch: '',[\s\S]*?hasRemote: false,[\s\S]*?remote: null,[\s\S]*?lastCommit: '',[\s\S]*?unpushed: 0,/,
  );
  // writeResponsiveSelection conflict returns diskText
  assert.match(
    indexSrc,
    /conflict: \{[\s\S]*?file: relativeFile\(selection\.location\.file\),[\s\S]*?diskText: disk\.text,/,
  );
  // window.on('closed') destroys previewCompare alongside preview
  assert.match(
    indexSrc,
    /window\.on\('closed'[\s\S]*?state\.preview\.destroy\(\);[\s\S]*?state\.previewCompare\.destroy\(\);/,
  );
  // preload forwards writeWranglerConfig on deployCloudflare
  assert.match(
    preloadSrc,
    /deployCloudflare:[\s\S]*?writeWranglerConfig: options\?\.writeWranglerConfig/,
  );
  // local servers close keep-alive connections on shutdown
  assert.match(mcpSrc, /server\.closeAllConnections\?\.\(\);/);
  assert.match(qualitySrc, /server\.closeAllConnections\?\.\(\);/);
});

test('#148 inlineLibraryPiece and insertPageSection preserve <script> once per page for interactive pieces', async () => {
  const { inlineLibraryPiece } = await import('../src/main/library.ts');
  for (const pieceId of ['command-palette', 'coverflow']) {
    const piece = inlineLibraryPiece(pieceId);
    assert.ok(
      piece?.script && piece.script.length > 0,
      `${pieceId} exposes script`,
    );

    const dir = fs.mkdtempSync(
      path.join(os.tmpdir(), `cauldron-148-${pieceId}-`),
    );
    try {
      const pageFile = path.join(dir, 'src/pages/index.astro');
      fs.mkdirSync(path.dirname(pageFile), { recursive: true });
      const initial =
        '---\r\n---\r\n<main>\r\n  <section><h1>Start</h1></section>\r\n</main>\r\n';
      fs.writeFileSync(pageFile, initial);

      const first = insertPageSection(
        dir,
        '/',
        0,
        { pieceId },
        hashOf(initial),
      );
      assert.equal(first.ok, true);
      const afterFirst = fs.readFileSync(pageFile, 'utf8');
      assert.equal(
        afterFirst.split('<script>').length - 1,
        1,
        `${pieceId} appends one <script>`,
      );
      assert.ok(
        afterFirst.includes(piece.script),
        `${pieceId} script body is preserved`,
      );

      const second = insertPageSection(
        dir,
        '/',
        0,
        { pieceId },
        hashOf(afterFirst),
      );
      assert.equal(second.ok, true);
      const afterSecond = fs.readFileSync(pageFile, 'utf8');
      assert.equal(
        afterSecond.split('<script>').length - 1,
        1,
        `${pieceId} does not duplicate <script> on second insert`,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  assert.equal(inlineLibraryPiece('glow-cta')?.script, undefined);
});

test('#148 placeOnPage inserts before outer layout closing tag rather than inner unindented component', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-148-place-'));
  try {
    const pageFile = path.join(dir, 'src/pages/index.astro');
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });
    fs.writeFileSync(
      pageFile,
      [
        '---',
        'import Base from "../layouts/Base.astro";',
        'import Feature from "../components/Feature.astro";',
        '---',
        '<Base title="Home">',
        '<Feature>',
        '  <h2>Inner</h2>',
        '</Feature>',
        '</Base>',
        '',
      ].join('\n'),
    );
    const res = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'add',
    });
    assert.equal(res.ok, true);
    const text = fs.readFileSync(pageFile, 'utf8');
    const featureClose = text.indexOf('</Feature>');
    const placed = text.indexOf('<Softlightbutton />');
    const baseClose = text.indexOf('</Base>');
    assert.ok(
      featureClose < placed && placed < baseClose,
      'placed after </Feature> and before </Base>',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#148 findLibraryReplacement skips frontmatter/comments, matches paired tags, and addPiece cleans indented/semicolon-less imports', async () => {
  const { addPiece, findLibraryReplacement } =
    await import('../src/main/library.ts');
  const sample = [
    '\uFEFF',
    '---',
    '  import OldHero from "../components/OldHero.astro"',
    '// <OldHero /> in frontmatter comment',
    '---',
    '<!-- <OldHero /> in html comment -->',
    '<OldHero title="A > B"><p>Body</p></OldHero>',
  ].join('\n');
  const found = findLibraryReplacement(sample, 'OldHero');
  assert.ok(found, 'finds paired tag after frontmatter and comments');
  assert.equal(found[0], '<OldHero title="A > B"><p>Body</p></OldHero>');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-148-replace-'));
  try {
    const pageFile = path.join(dir, 'src/pages/index.astro');
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });
    fs.writeFileSync(pageFile, sample + '\n');
    const res = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'replace',
      replaceSelector: 'OldHero',
    });
    assert.equal(res.ok, true);
    const updated = fs.readFileSync(pageFile, 'utf8');
    assert.match(updated, /<Softlightbutton \/>/);
    assert.doesNotMatch(updated, /import OldHero from/);
    assert.match(updated, /<!-- <OldHero \/> in html comment -->/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#148 placeOnPage excludes trailing comments and script/style blocks from layout selection', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-148-place-comment-'),
  );
  try {
    const pageFile = path.join(dir, 'src/pages/index.astro');
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });
    fs.writeFileSync(
      pageFile,
      [
        '---',
        'import Base from "../layouts/Base.astro";',
        '---',
        '<Base title="Home">',
        '<Feature>',
        '  <h2>Inner</h2>',
        '</Feature>',
        '</Base>',
        '<!--',
        '</Example>',
        '-->',
        '<script>',
        'const tpl = `',
        '</ScriptTag>',
        '`;',
        '</script>',
        '',
      ].join('\n'),
    );
    const res = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'add',
    });
    assert.equal(res.ok, true);
    const text = fs.readFileSync(pageFile, 'utf8');
    const featureClose = text.indexOf('</Feature>');
    const placed = text.indexOf('<Softlightbutton />');
    const baseClose = text.indexOf('</Base>');
    assert.ok(
      featureClose < placed && placed < baseClose,
      'placed inside </Base>, not inside trailing comment or script block',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#148 addPiece keeps replaced component import when still referenced in frontmatter or template expressions', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'cauldron-148-keep-import-'),
  );
  try {
    // 1. Frontmatter alias reference with semicolon-less import
    const aliasPage = path.join(dir, 'src/pages/alias.astro');
    fs.mkdirSync(path.dirname(aliasPage), { recursive: true });
    fs.writeFileSync(
      aliasPage,
      [
        '---',
        'import OldHero from "../components/OldHero.astro"',
        'const Component = OldHero;',
        '---',
        '<OldHero />',
        '<Component />',
        '',
      ].join('\n'),
    );
    const aliasRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/alias/',
      mode: 'replace',
      replaceSelector: 'OldHero',
    });
    assert.equal(aliasRes.ok, true);
    const aliasUpdated = fs.readFileSync(aliasPage, 'utf8');
    assert.match(aliasUpdated, /<Softlightbutton \/>/);
    assert.match(
      aliasUpdated,
      /import OldHero from "\.\.\/components\/OldHero\.astro"/,
      'keeps import referenced by frontmatter alias',
    );

    // 2. Template expression reference with paired replacement
    const exprPage = path.join(dir, 'src/pages/expr.astro');
    fs.writeFileSync(
      exprPage,
      [
        '---',
        'import OldCard from "../components/OldCard.astro";',
        '---',
        '<OldCard><p>Old</p></OldCard>',
        '<div data-has={Boolean(OldCard)}></div>',
        '',
      ].join('\n'),
    );
    const exprRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/expr/',
      mode: 'replace',
      replaceSelector: 'OldCard',
    });
    assert.equal(exprRes.ok, true);
    const exprUpdated = fs.readFileSync(exprPage, 'utf8');
    assert.match(exprUpdated, /<Softlightbutton \/>/);
    assert.match(
      exprUpdated,
      /import OldCard from "\.\.\/components\/OldCard\.astro";/,
      'keeps import referenced in template expression',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#148 placeOnPage preserves inline content before </main>/</body> and skips quoted <script> in expressions', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-148-place-r2-'));
  try {
    // 1. <style> immediately before </main> on the same line
    const mainPage = path.join(dir, 'src/pages/main-inline.astro');
    fs.mkdirSync(path.dirname(mainPage), { recursive: true });
    fs.writeFileSync(
      mainPage,
      '<main>\n<style>.owner { color: red; }</style></main>\n',
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/main-inline/',
        mode: 'add',
      }).ok,
      true,
    );
    const mainText = fs.readFileSync(mainPage, 'utf8');
    assert.ok(
      mainText.includes('<style>.owner { color: red; }</style>'),
      'preserves style block immediately before </main>',
    );
    assert.ok(
      mainText.indexOf('<Softlightbutton />') < mainText.indexOf('</main>'),
      'places component before </main>',
    );

    // 2. Comment immediately before </body> on the same line
    const bodyPage = path.join(dir, 'src/pages/body-inline.astro');
    fs.writeFileSync(bodyPage, '<body>\n<!-- keep me --></body>\n');
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/body-inline/',
        mode: 'add',
      }).ok,
      true,
    );
    const bodyText = fs.readFileSync(bodyPage, 'utf8');
    assert.ok(
      bodyText.includes('<!-- keep me -->'),
      'preserves comment immediately before </body>',
    );
    assert.ok(
      bodyText.indexOf('<Softlightbutton />') < bodyText.indexOf('</body>'),
      'places component before </body>',
    );

    // 3. Quoted '<script>' inside an Astro expression must not mask </Base>
    const exprPage = path.join(dir, 'src/pages/expr-script.astro');
    fs.writeFileSync(
      exprPage,
      [
        '---',
        'import Base from "../layouts/Base.astro";',
        '---',
        '<Base>',
        "<pre>{'<script>'}</pre>",
        '</Base>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/expr-script/',
        mode: 'add',
      }).ok,
      true,
    );
    const exprText = fs.readFileSync(exprPage, 'utf8');
    assert.ok(
      exprText.indexOf('<Softlightbutton />') < exprText.indexOf('</Base>'),
      'places component inside </Base> despite quoted <script> expression',
    );

    // 4. Template literal interpolation in frontmatter keeps replaced component import
    const interpPage = path.join(dir, 'src/pages/interp.astro');
    fs.writeFileSync(
      interpPage,
      [
        '---',
        'import OldHero from "../components/OldHero.astro";',
        'const label = `${OldHero.name}`;',
        '---',
        '<OldHero />',
        '<p>{label}</p>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/interp/',
        mode: 'replace',
        replaceSelector: 'OldHero',
      }).ok,
      true,
    );
    const interpText = fs.readFileSync(interpPage, 'utf8');
    assert.match(
      interpText,
      /import OldHero from "\.\.\/components\/OldHero\.astro";/,
      'keeps import referenced inside template literal interpolation',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#145 index.css keeps :root at default rem size and preview/preload.ts repositions pill and restores outline', () => {
  const indexCss = fs.readFileSync(
    path.join(repoRoot, 'src/index.css'),
    'utf8',
  );
  const rootMatch = /:root\s*\{([^}]*)\}/.exec(indexCss);
  assert.ok(rootMatch, ':root block present in src/index.css');
  assert.doesNotMatch(
    rootMatch[1],
    /\bfont-size\s*:/,
    ':root must not shrink Tailwind rem utilities with a custom font-size',
  );
  const bodyMatch = /\bbody\s*\{([^}]*)\}/.exec(indexCss);
  assert.ok(bodyMatch, 'body block present in src/index.css');
  assert.match(
    bodyMatch[1],
    /\bfont-size:\s*14px;/,
    'body preserves 14px base text size for legacy styles',
  );

  const preloadSrc = fs.readFileSync(
    path.join(repoRoot, 'src/preview/preload.ts'),
    'utf8',
  );
  assert.match(
    preloadSrc,
    /window\.addEventListener\('scroll',\s*\(\)\s*=>\s*positionSelectionPill\(\),/,
    'scroll repositions pill in place instead of rebuilding Shadow DOM',
  );
  assert.match(
    preloadSrc,
    /window\.addEventListener\('resize',\s*\(\)\s*=>\s*positionSelectionPill\(\),/,
    'resize repositions pill in place instead of rebuilding Shadow DOM',
  );
  assert.match(
    preloadSrc,
    /ipcRenderer\.on\('preview:mode'[\s\S]*?selectedEl\.setAttribute\('data-cauldron-selected', '1'\);[\s\S]*?renderSelectionPill\(\);/,
    're-enabling picking restores data-cauldron-selected outline',
  );
});

test('#165 addPiece rejects stale or empty baseHash on replace without touching files, and succeeds with matching hash', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const { hashOf } = await import('../src/main/files.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-165-hash-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/components'), { recursive: true });
    const pageFile = path.join(dir, 'src/pages/index.astro');
    const initial = [
      '---',
      "import Card from '../components/Card.astro';",
      '---',
      '<main>',
      '  <Card />',
      '</main>',
      '',
    ].join('\n');
    fs.writeFileSync(pageFile, initial);
    const staleHash = hashOf(initial);

    // Concurrent external edit shifts the first <Card />
    const shifted = [
      '---',
      "import Card from '../components/Card.astro';",
      '---',
      '<main>',
      '  <Card title="New" />',
      '  <Card />',
      '</main>',
      '',
    ].join('\n');
    fs.writeFileSync(pageFile, shifted);

    const staleRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'replace',
      replaceSelector: 'Card',
      baseHash: staleHash,
    });
    assert.equal(staleRes.ok, false, 'stale baseHash must be rejected');
    assert.match(staleRes.problem ?? '', /changed/i);
    assert.equal(fs.readFileSync(pageFile, 'utf8'), shifted);
    assert.equal(
      fs.existsSync(path.join(dir, 'src/components/Softlightbutton.astro')),
      false,
      'stale replace must not create component file',
    );

    const emptyRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'replace',
      replaceSelector: 'Card',
      baseHash: '',
    });
    assert.equal(emptyRes.ok, false, 'empty baseHash must be rejected');
    assert.equal(fs.readFileSync(pageFile, 'utf8'), shifted);

    const freshRes = addPiece(dir, {
      pieceId: 'glow-action',
      page: '/',
      mode: 'replace',
      replaceSelector: 'Card',
      baseHash: hashOf(shifted),
    });
    assert.equal(freshRes.ok, true, 'fresh baseHash must succeed');
    assert.equal(
      fs.existsSync(path.join(dir, 'src/components/Softlightbutton.astro')),
      true,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#165 LibraryPanel captures pageSections hash and passes baseHash on replace', () => {
  const panelSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/LibraryPanel.tsx'),
    'utf8',
  );
  assert.match(
    panelSrc,
    /pageSections\(page\)[\s\S]*?result\.hash/,
    'LibraryPanel stores hash from pageSections',
  );
  assert.match(
    panelSrc,
    /window\.cauldron\.addPiece\(\{[\s\S]*?baseHash:\s*mode === 'replace'/,
    'LibraryPanel passes baseHash on replace mode',
  );
  assert.match(
    panelSrc,
    /if \(!result\.ok\)\s*\{[\s\S]*?if \(mode === 'replace'\)\s*\{[\s\S]*?refreshCatalogue/,
    'LibraryPanel refreshes section catalogue when replace fails',
  );

  const mainSrc = fs.readFileSync(
    path.join(repoRoot, 'src/main/index.ts'),
    'utf8',
  );
  assert.match(
    mainSrc,
    /handle\(\s*'cauldron:add-piece'[\s\S]*?payload\.mode === 'replace' && !payload\.baseHash/,
    'cauldron:add-piece IPC requires baseHash for replace',
  );
});

test('#168 addPiece handles JSX apostrophes in expressions, ignores </main>/</body> in expressions, and skips regex literals in stripJsComments', async () => {
  const { addPiece } = await import('../src/main/library.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-168-edge-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/pages'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'src/components'), { recursive: true });

    // 1. Embedded JSX/Astro markup with apostrophe inside {...} before trailing <script>
    const jsxExprPage = path.join(dir, 'src/pages/jsx-expr.astro');
    fs.writeFileSync(
      jsxExprPage,
      [
        '---',
        "import Base from '../layouts/Base.astro';",
        '---',
        '<Base>',
        "  {true && <p>don't</p>}",
        '  <script>',
        '    // </Base> inside trailing script must stay masked',
        '  </script>',
        '</Base>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, { pieceId: 'glow-action', page: '/jsx-expr/', mode: 'add' })
        .ok,
      true,
    );
    const jsxExprText = fs.readFileSync(jsxExprPage, 'utf8');
    assert.match(
      jsxExprText,
      /<\/script>\s*<Softlightbutton \/>\s*<\/Base>/,
      'places component before </Base>, not misled by apostrophe in {true && <p>don\x27t</p>}',
    );

    // 2. Quoted </main> and </body> inside {...} expressions do not capture placeOnPage
    const quotedTagsPage = path.join(dir, 'src/pages/quoted-tags.astro');
    fs.writeFileSync(
      quotedTagsPage,
      [
        '---',
        "import Base from '../layouts/Base.astro';",
        '---',
        '<Base>',
        "  <p>{'</main>'}</p>",
        "  <p>{'</body>'}</p>",
        '</Base>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/quoted-tags/',
        mode: 'add',
      }).ok,
      true,
    );
    const quotedTagsText = fs.readFileSync(quotedTagsPage, 'utf8');
    assert.match(
      quotedTagsText,
      /<p>\{'<\/body>'\}<\/p>\s*<Softlightbutton \/>\s*<\/Base>/,
      'places component before </Base> rather than inside {\x27</main>\x27} or {\x27</body>\x27}',
    );

    // 3. Statement-position regex after `if (...)` inside expression does not hide </main>
    const condRegexPage = path.join(dir, 'src/pages/cond-regex.astro');
    fs.writeFileSync(
      condRegexPage,
      [
        '<main>',
        "  {(() => { if (true) /'/.test('x'); return null; })()}",
        '</main>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/cond-regex/',
        mode: 'add',
      }).ok,
      true,
    );
    const condRegexText = fs.readFileSync(condRegexPage, 'utf8');
    assert.match(
      condRegexText,
      /<Softlightbutton \/>\s*<\/main>/,
      'places component inside <main> even when expression has statement-position regex with apostrophe',
    );

    // 4. Separate regex fixtures (no trailing comment to mask a broken scanner)
    const regexCases = [
      {
        slug: 'regex-slash-star',
        lines: ['const reSlashStar = /[/*]/;', 'const Component = OldHero;'],
        label: 'keeps import after /[/*]/ without trailing */',
      },
      {
        slug: 'regex-double-slash',
        lines: ['const reDoubleSlash = /\\/\\//; const Component = OldHero;'],
        label: 'keeps import on same line after /\\/\\//',
      },
      {
        slug: 'postfix-non-null-div',
        lines: [
          'const n: number | undefined = 6;',
          "const ratio = n! / 2; /* ' */",
          "const s = '/*';",
          'const Component = OldHero;',
        ],
        label: 'keeps import when postfix ! / 2 is division, not regex',
      },
    ];
    for (const c of regexCases) {
      const f = path.join(dir, `src/pages/${c.slug}.astro`);
      fs.writeFileSync(
        f,
        [
          '---',
          'import OldHero from "../components/OldHero.astro";',
          ...c.lines,
          '---',
          '<OldHero />',
          '<Component />',
          '',
        ].join('\n'),
      );
      assert.equal(
        addPiece(dir, {
          pieceId: 'glow-action',
          page: `/${c.slug}/`,
          mode: 'replace',
          replaceSelector: 'OldHero',
        }).ok,
        true,
      );
      assert.match(
        fs.readFileSync(f, 'utf8'),
        /import OldHero from "\.\.\/components\/OldHero\.astro";/,
        c.label,
      );
    }

    // 5. Template interpolation with `return /[//]/` keeps import
    const interpRegexPage = path.join(dir, 'src/pages/interp-regex.astro');
    fs.writeFileSync(
      interpRegexPage,
      [
        '---',
        'import OldHero from "../components/OldHero.astro";',
        'const label = `${(() => { return /[//]/.test("") ? OldHero.name : ""; })()}`;',
        '---',
        '<OldHero />',
        '<p>{label}</p>',
        '',
      ].join('\n'),
    );
    assert.equal(
      addPiece(dir, {
        pieceId: 'glow-action',
        page: '/interp-regex/',
        mode: 'replace',
        replaceSelector: 'OldHero',
      }).ok,
      true,
    );
    assert.match(
      fs.readFileSync(interpRegexPage, 'utf8'),
      /import OldHero from "\.\.\/components\/OldHero\.astro";/,
      'keeps import when return /[//]/ appears inside template interpolation',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

await Promise.all(pendingTests);
process.exitCode = failures ? 1 : 0;
