import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const repo = path.resolve(new URL('..', import.meta.url).pathname);
const exe = path.join(
  repo,
  'out',
  'Cauldron-darwin-arm64',
  'Cauldron.app',
  'Contents',
  'MacOS',
  'Cauldron',
);
if (!fs.existsSync(exe)) {
  console.error(
    'Harness-enabled packaged binary not found at ' +
      exe +
      ' (run CAULDRON_BUNDLE_E2E=1 npm run package).',
  );
  process.exit(1);
}

const outDir = path.join(repo, 'out', 'visual-verification');
fs.mkdirSync(outDir, { recursive: true });

const PORT = 9225;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cauldron-screens-'));
const testUserData = path.join(work, 'userdata');
const fixtureSite = path.join(work, 'sunday-table');
fs.mkdirSync(testUserData, { recursive: true });
fs.mkdirSync(path.join(fixtureSite, 'src', 'pages'), { recursive: true });
fs.writeFileSync(
  path.join(fixtureSite, 'src', 'pages', 'index.astro'),
  '<html lang="en"><head><title>Sunday Table</title></head><body><main><h1>Sunday Table</h1><p>Seasonal dining and neighbourhood supper club.</p></main></body></html>\n',
);
fs.writeFileSync(
  path.join(fixtureSite, 'package.json'),
  JSON.stringify({
    name: 'sunday-table',
    type: 'module',
    scripts: { dev: 'astro dev' },
    dependencies: { astro: '6.4.8' },
  }),
);

const env = {
  ...process.env,
  PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
  CAULDRON_BACKGROUND_TEST: '1',
  CAULDRON_TEST_USER_DATA: testUserData,
};

const child = spawn(exe, [`--remote-debugging-port=${PORT}`], {
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', (d) => process.stdout.write(`[app] ${d}`));
child.stderr.on('data', (d) => process.stdout.write(`[app:err] ${d}`));

async function connectCdp(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find(
        (t) => t.type === 'page' && t.title === 'Cauldron',
      );
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          ws.addEventListener('open', resolve, { once: true });
          ws.addEventListener('error', reject, { once: true });
        });
        let idCounter = 1;
        const pending = new Map();
        ws.addEventListener('message', (event) => {
          const msg = JSON.parse(event.data);
          if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
          }
        });
        const send = (method, params = {}) =>
          new Promise((resolve, reject) => {
            const id = idCounter++;
            pending.set(id, { resolve, reject });
            ws.send(JSON.stringify({ id, method, params }));
          });
        return {
          ws,
          send,
          evaluate: async (expression) => {
            const result = await send('Runtime.evaluate', {
              expression,
              returnByValue: true,
              awaitPromise: true,
            });
            if (result.exceptionDetails) {
              throw new Error(
                result.exceptionDetails.exception?.description ?? 'exception',
              );
            }
            return result.result?.value;
          },
          screenshot: async (filePath) => {
            const shot = await send('Page.captureScreenshot', {
              format: 'png',
            });
            fs.writeFileSync(filePath, Buffer.from(shot.data, 'base64'));
            console.log(`Captured screenshot: ${filePath}`);
          },
        };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('CDP connection failed');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const cdp = await connectCdp();
  await cdp.send('Page.enable');
  await sleep(1000);

  // Set window size for desktop view (1440x900)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  });

  const waitUntil = async (expr, label, timeoutMs = 15000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await cdp.evaluate(`Boolean(${expr})`)) return;
      await sleep(250);
    }
    throw new Error(`Timed out waiting for ${label}`);
  };

  // Open the fixture Astro site via ProjectHome before capturing views
  await waitUntil(
    `document.querySelector('[aria-label="Path of the existing project folder"]')`,
    'ProjectHome path input',
  );
  await cdp.evaluate(`(() => {
    const input = document.querySelector('[aria-label="Path of the existing project folder"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(fixtureSite)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await cdp.evaluate(`(() => {
    const openBtn = [...document.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Open by path',
    );
    if (!openBtn) throw new Error('Open by path button not found');
    openBtn.click();
  })()`);
  // Unprepared fixtures pause on ProjectHome with an install-consent button.
  // Accept it when shown, then wait for the installed site workspace to open.
  await waitUntil(
    `Boolean(document.querySelector('.publish-cta-btn')) || [...document.querySelectorAll('button')].some((b) => !b.disabled && b.textContent.trim() === 'Install dependencies and open')`,
    'workspace or install dependencies prompt',
  );
  const clickedInstall = await cdp.evaluate(`(() => {
    const installBtn = [...document.querySelectorAll('button')].find(
      (b) => !b.disabled && b.textContent.trim() === 'Install dependencies and open',
    );
    if (!installBtn) return false;
    installBtn.click();
    return true;
  })()`);
  await waitUntil(
    `document.querySelector('.publish-cta-btn')`,
    'open site workspace',
    clickedInstall ? 300000 : 15000,
  );

  // Switch to build view
  await cdp.evaluate(`
    (() => {
      const sitesBtn = document.querySelector('button[title="Editor"]');
      if (sitesBtn) sitesBtn.click();
    })()
  `);
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '1-workspace.png'));

  // Switch to Design directions
  await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('button[title="Design directions"]');
      if (btn) btn.click();
    })()
  `);
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '2-design-directions.png'));

  // Switch to Components
  await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('button[title="Components"]');
      if (btn) btn.click();
    })()
  `);
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '3-components.png'));

  // Switch to Content
  await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('button[title="Content"]');
      if (btn) btn.click();
    })()
  `);
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '4-content.png'));

  // Switch to Quality
  await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('button[title="Quality checks"]');
      if (btn) btn.click();
    })()
  `);
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '5-quality.png'));

  // Switch to Publishing
  const publishClicked = await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('.publish-cta-btn');
      if (!btn) return false;
      btn.click();
      return true;
    })()
  `);
  if (!publishClicked) {
    throw new Error(
      'Publishing capture failed: .publish-cta-btn is not rendered without an open site.',
    );
  }
  await sleep(800);
  await cdp.screenshot(path.join(outDir, '6-publishing.png'));

  console.log('All 6 screens captured successfully!');
} finally {
  child.kill('SIGTERM');
  setTimeout(() => child.kill('SIGKILL'), 2000).unref();
  fs.rmSync(work, { recursive: true, force: true });
}
