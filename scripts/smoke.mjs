// Builds the Tauri v2 desktop app, then launches it hidden to confirm startup.
import { execSync, spawnSync } from 'node:child_process';
import path from 'node:path';

execSync('npx vite build --config vite.tauri.config.mts', {
  stdio: 'inherit',
});
execSync('cargo build -p cauldron-desktop', { stdio: 'inherit' });

const targetDir = process.env.CARGO_TARGET_DIR || 'target';
const exe = path.join(
  targetDir,
  'debug',
  process.platform === 'win32' ? 'cauldron-desktop.exe' : 'cauldron-desktop',
);
const res = spawnSync(exe, [], {
  env: { ...process.env, CAULDRON_SMOKE: '1' },
  encoding: 'utf8',
  timeout: 60000,
});
process.stdout.write(res.stdout ?? '');
process.stderr.write(res.stderr ?? '');
if (
  res.error ||
  res.status !== 0 ||
  !(res.stdout ?? '').includes('CAULDRON_SMOKE_OK')
) {
  const detail = res.error ? res.error.message : `exit ${res.status}`;
  console.error(`Smoke test failed (${detail}).`);
  process.exit(1);
}
console.log('Smoke test passed: hidden launch printed CAULDRON_SMOKE_OK.');
