// Mounted-control lifecycle test for Radix PreviewOverlayProvider (#150).
// Bundles the real PreviewOverlayProvider, PreviewStage, Select, DropdownMenu,
// Popover, and Tooltip wrappers with esbuild, mounts them inside an Electron
// BrowserWindow (no packaged .app needed), and verifies over real DOM events:
//   1. Initial closed render — preview bounds stay non-zero and compare frames
//      are not hidden.
//   2. Opening each control — preview hides (width: 0, height: 0) and compare
//      frames report hidden: true.
//   3. Closing each control — preview and compare frames restore without
//      tearing down compare views (no empty setCompareFrames([]) calls).
// Run: xvfb-run -a npm run test:preview-overlay  (or npm run test:preview-overlay on macOS)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';

const repo = path.resolve(new URL('..', import.meta.url).pathname);
const electronBin = path.join(
  repo,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'electron.cmd' : 'electron',
);

if (!fs.existsSync(electronBin)) {
  console.error(
    `Electron binary not found at ${electronBin}. Run npm ci first.`,
  );
  process.exit(1);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-overlay-test-'));
const userDataDir = path.join(work, 'user-data');
fs.mkdirSync(userDataDir, { recursive: true });
const entryFile = path.join(work, 'entry.tsx');
const bundleFile = path.join(work, 'bundle.js');
const htmlFile = path.join(work, 'index.html');
const mainFile = path.join(work, 'main.cjs');

fs.writeFileSync(
  entryFile,
  `import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  PreviewOverlayProvider,
  usePreviewOverlayOpen,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/preview-overlay.tsx'))};
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/select.tsx'))};
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/dropdown-menu.tsx'))};
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/popover.tsx'))};
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/dialog.tsx'))};
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from ${JSON.stringify(path.join(repo, 'src/components/ui/tooltip.tsx'))};
import { PreviewStage } from ${JSON.stringify(path.join(repo, 'src/components/PreviewStage.tsx'))};

type Bounds = { x: number; y: number; width: number; height: number };
type CompareFrame = { left: number; top: number; width: number; height: number; hidden?: boolean };

const log: { bounds: Bounds[]; compareCalls: CompareFrame[][] } = {
  bounds: [],
  compareCalls: [],
};

(window as unknown as { __overlayLog: typeof log }).__overlayLog = log;
(window as unknown as { cauldron: unknown }).cauldron = {
  setPreviewBounds: async (b: Bounds) => {
    log.bounds.push(b);
  },
  setCompareFrames: async (frames: CompareFrame[]) => {
    log.compareCalls.push(frames);
  },
  on: () => () => undefined,
};

function Harness() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const overlayOpen = usePreviewOverlayOpen();
  const [selectVal, setSelectVal] = useState('desktop');
  const [compare, setCompare] = useState(true);

  // Mirror App.tsx single-preview bounds hide/restore behaviour.
  useEffect(() => {
    const bounds: Bounds = overlayOpen
      ? { x: 0, y: 0, width: 0, height: 0 }
      : { x: 100, y: 80, width: 900, height: 600 };
    void window.cauldron.setPreviewBounds(bounds);
  }, [overlayOpen]);

  return (
    <TooltipProvider delayDuration={0}>
      <div style={{ width: 1440, height: 900, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', gap: 12, padding: 8 }}>
          <Select value={selectVal} onValueChange={setSelectVal}>
            <SelectTrigger id="test-select" aria-label="Test select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="desktop">Desktop</SelectItem>
              <SelectItem value="mobile">Mobile</SelectItem>
            </SelectContent>
          </Select>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button id="test-menu-trigger" type="button">Open menu</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Item one</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Popover>
            <PopoverTrigger asChild>
              <button id="test-popover-trigger" type="button">Open popover</button>
            </PopoverTrigger>
            <PopoverContent>
              <p>Popover body</p>
            </PopoverContent>
          </Popover>

          <Tooltip>
            <TooltipTrigger asChild>
              <button id="test-tooltip-trigger" type="button">Hover me</button>
            </TooltipTrigger>
            <TooltipContent>Tooltip text</TooltipContent>
          </Tooltip>

          <Dialog>
            <DialogTrigger asChild>
              <button id="test-dialog-trigger" type="button">Open dialog</button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Test dialog</DialogTitle>
              <DialogDescription>Dialog body</DialogDescription>
            </DialogContent>
          </Dialog>
        </div>

        <div style={{ flex: 1, width: 1440, height: 760, position: 'relative' }}>
          <PreviewStage
            stageRef={stageRef}
            siteName="Test Site"
            url="http://127.0.0.1:4321/"
            running={true}
            viewport="desktop"
            compare={compare}
            pages={[{ page: '/', file: 'src/pages/index.astro' }]}
            currentPage="/"
            pickMode={false}
            mode="preview"
            onModeChange={() => undefined}
            onViewportChange={() => undefined}
            onCompareChange={setCompare}
            onNavigate={() => undefined}
            onPickModeChange={() => undefined}
            modalBlocking={false}
          />
        </div>
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <PreviewOverlayProvider>
    <Harness />
  </PreviewOverlayProvider>,
);
`,
);

await build({
  entryPoints: [entryFile],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  absWorkingDir: repo,
  nodePaths: [path.join(repo, 'node_modules')],
  outfile: bundleFile,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  logLevel: 'silent',
});

fs.writeFileSync(
  htmlFile,
  `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body { margin: 0; }
      .stage { width: 100%; height: 760px; }
      .stage-compare { display: flex; width: 100%; height: 100%; gap: 8px; }
      .stage-compare-col { flex: 1; display: flex; flex-direction: column; min-width: 0; }
      .stage-compare-slot { flex: 1; min-height: 300px; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script src="./bundle.js"></script>
  </body>
</html>
`,
);

fs.writeFileSync(
  mainFile,
  `const { app, BrowserWindow } = require('electron');

const htmlFile = process.argv[process.argv.length - 1];

app.setPath('userData', ${JSON.stringify(userDataDir)});
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('no-sandbox');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  const failures = [];
  let passed = 0;
  const check = (name, ok, detail = '') => {
    if (ok) {
      passed++;
      console.log('ok - ' + name);
    } else {
      failures.push(name + (detail ? ': ' + detail : ''));
      console.error('FAIL - ' + name + (detail ? ': ' + detail : ''));
    }
  };

  try {
    await win.loadFile(htmlFile);
    await sleep(300);

    const readLog = () =>
      win.webContents.executeJavaScript('window.__overlayLog');
    const clearLog = () =>
      win.webContents.executeJavaScript(
        'window.__overlayLog.bounds.length = 0; window.__overlayLog.compareCalls.length = 0;',
      );

    // 1. Initial closed render
    const initial = await readLog();
    const lastInitBounds = initial.bounds.at(-1);
    const lastInitFrames = initial.compareCalls.at(-1);
    check(
      'initial closed render keeps preview bounds non-zero',
      Boolean(lastInitBounds && lastInitBounds.width > 0 && lastInitBounds.height > 0),
      JSON.stringify(lastInitBounds),
    );
    check(
      'initial closed render leaves compare frames visible',
      Boolean(
        Array.isArray(lastInitFrames) &&
          lastInitFrames.length > 0 &&
          lastInitFrames.every((f) => !f.hidden),
      ),
      JSON.stringify(lastInitFrames),
    );

    const controls = [
      {
        name: 'Select',
        openExpr: \`document.getElementById('test-select').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))\`,
        closeExpr: \`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))\`,
      },
      {
        name: 'DropdownMenu',
        openExpr: \`document.getElementById('test-menu-trigger').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))\`,
        closeExpr: \`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))\`,
      },
      {
        name: 'Popover',
        openExpr: \`document.getElementById('test-popover-trigger').click()\`,
        closeExpr: \`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))\`,
      },
      {
        name: 'Tooltip',
        openExpr: \`(() => { const el = document.getElementById('test-tooltip-trigger'); el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })); el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, pointerType: 'mouse' })); })()\`,
        closeExpr: \`(() => { const el = document.getElementById('test-tooltip-trigger'); el.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false, pointerType: 'mouse' })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()\`,
      },
      {
        name: 'Dialog',
        openExpr: \`document.getElementById('test-dialog-trigger').click()\`,
        closeExpr: \`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))\`,
      },
    ];

    for (const control of controls) {
      await clearLog();
      await win.webContents.executeJavaScript(control.openExpr);
      await sleep(200);
      const opened = await readLog();
      const openBounds = opened.bounds.at(-1);
      const openFrames = opened.compareCalls.at(-1);
      check(
        control.name + ' opening hides preview bounds (0x0)',
        Boolean(openBounds && openBounds.width === 0 && openBounds.height === 0),
        JSON.stringify(openBounds),
      );
      check(
        control.name + ' opening hides compare frames without tearing them down',
        Boolean(
          Array.isArray(openFrames) &&
            openFrames.length > 0 &&
            openFrames.every((f) => f.hidden === true) &&
            opened.compareCalls.every((call) => call.length > 0),
        ),
        JSON.stringify(opened.compareCalls),
      );

      await clearLog();
      await win.webContents.executeJavaScript(control.closeExpr);
      await sleep(200);
      const closed = await readLog();
      const closeBounds = closed.bounds.at(-1);
      const closeFrames = closed.compareCalls.at(-1);
      check(
        control.name + ' closing restores non-zero preview bounds',
        Boolean(closeBounds && closeBounds.width > 0 && closeBounds.height > 0),
        JSON.stringify(closeBounds),
      );
      check(
        control.name + ' closing restores compare frames without tearing them down',
        Boolean(
          Array.isArray(closeFrames) &&
            closeFrames.length > 0 &&
            closeFrames.every((f) => !f.hidden) &&
            closed.compareCalls.every((call) => call.length > 0),
        ),
        JSON.stringify(closed.compareCalls),
      );
    }

    console.log(passed + ' passed, ' + failures.length + ' failed');
    app.exit(failures.length ? 1 : 0);
  } catch (err) {
    console.error(err);
    app.exit(1);
  }
});
`,
);

try {
  const child = spawn(electronBin, [mainFile, htmlFile], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
  });
  const code = await new Promise((resolve) => {
    child.on('exit', (exitCode) => resolve(exitCode ?? 1));
    child.on('error', () => resolve(1));
  });
  process.exitCode = code;
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
