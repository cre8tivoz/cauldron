#!/usr/bin/env node
// Builds the unsigned macOS .app bundle (unless --skip-build is passed) and
// packages it as Cauldron-darwin-arm64-<version>.zip using ditto.
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readJson(relPath) {
  const full = path.join(repoRoot, relPath);
  return JSON.parse(readFileSync(full, 'utf8'));
}

function readWorkspaceCargoVersion() {
  const cargoToml = readFileSync(path.join(repoRoot, 'Cargo.toml'), 'utf8');
  const sectionMatch = cargoToml.match(
    /\[workspace\.package\]([\s\S]*?)(?:\n\[|$)/,
  );
  if (!sectionMatch) {
    return null;
  }
  const versionMatch = sectionMatch[1].match(/^\s*version\s*=\s*"([^"]+)"/m);
  return versionMatch ? versionMatch[1] : null;
}

const pkg = readJson('package.json');
const tauriConf = readJson('src-tauri/tauri.conf.json');
const cargoVersion = readWorkspaceCargoVersion();

const version = pkg.version;
const productName = pkg.productName || tauriConf.productName || 'Cauldron';

if (!version || !tauriConf.version || !cargoVersion) {
  fail(
    `Missing version in package.json (${version}), src-tauri/tauri.conf.json (${tauriConf.version}), or Cargo.toml (${cargoVersion}).`,
  );
}
if (version !== tauriConf.version || version !== cargoVersion) {
  fail(
    `Version mismatch: package.json=${version}, src-tauri/tauri.conf.json=${tauriConf.version}, Cargo.toml=${cargoVersion}. Align all three before packaging.`,
  );
}

if (process.platform !== 'darwin') {
  fail(
    'Mac release zip packaging must be run on macOS (ditto and .app bundling are macOS-only).',
  );
}

const skipBuild = process.argv.includes('--skip-build');
if (!skipBuild) {
  execSync('cargo tauri build --bundles app', {
    cwd: repoRoot,
    stdio: 'inherit',
  });
}

const targetDir = process.env.CARGO_TARGET_DIR
  ? path.resolve(repoRoot, process.env.CARGO_TARGET_DIR)
  : path.join(repoRoot, 'target');

const candidates = [
  path.join(targetDir, 'release', 'bundle', 'macos', `${productName}.app`),
  path.join(
    targetDir,
    'aarch64-apple-darwin',
    'release',
    'bundle',
    'macos',
    `${productName}.app`,
  ),
];

const appPath = candidates.find((candidate) => existsSync(candidate));
if (!appPath) {
  fail(
    `Could not find ${productName}.app. Checked:\n${candidates.map((c) => `  - ${c}`).join('\n')}`,
  );
}

const zipName = `${productName}-darwin-arm64-${version}.zip`;
const zipPath = path.join(path.dirname(appPath), zipName);
rmSync(zipPath, { force: true });

execFileSync(
  'ditto',
  ['-c', '-k', '--sequesterRsrc', '--keepParent', appPath, zipPath],
  { cwd: repoRoot, stdio: 'inherit' },
);

const size = statSync(zipPath).size;
const sha256 = createHash('sha256').update(readFileSync(zipPath)).digest('hex');

console.log(`Created ${zipPath}`);
console.log(`  Size:   ${size} bytes`);
console.log(`  SHA256: ${sha256}`);
