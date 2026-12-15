import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import electron from 'electron';
import { writeFileAtomic } from './files';
import { childEnvForTools } from './runtime';

export type PackageManager = 'npm' | 'pnpm' | 'yarn';

export type Site = {
  root: string;
  name: string;
  astroVersion: string;
  packageManager: PackageManager;
  hasDependencies: boolean;
  missingPackages?: string[];
  buildError?: string | null;
};

export type SiteSummary = Site;

export type Problem = { problem: string; detail: string };

function detectPackageManager(root: string): PackageManager {
  // A project's own packageManager declaration is honoured (new Cauldron
  // projects declare pnpm); lockfiles decide when there is no declaration.
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as { packageManager?: string };
    const declared = pkg.packageManager?.split('@')[0];
    if (declared === 'pnpm' || declared === 'yarn' || declared === 'npm')
      return declared;
  } catch {
    // Unreadable manifest: fall back to lockfiles.
  }
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function astroVersionOf(root: string): string | null {
  // The installed version is the truth; package.json can ask for anything.
  try {
    const pkg = JSON.parse(
      fs.readFileSync(
        path.join(root, 'node_modules/astro/package.json'),
        'utf8',
      ),
    ) as { version?: string };
    if (pkg.version) return pkg.version;
  } catch {
    // Not installed: fall back to what package.json asks for.
  }
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const asked = pkg.dependencies?.astro ?? pkg.devDependencies?.astro;
    return asked ?? null;
  } catch {
    return null;
  }
}

export function detectSite(root: string): Site | Problem {
  if (!fs.existsSync(root)) {
    return {
      problem: 'That folder does not exist. Check the path and try again.',
      detail: root,
    };
  }
  if (!fs.statSync(root).isDirectory()) {
    return {
      problem: 'That path is a file, not a folder.',
      detail: root,
    };
  }
  if (!fs.existsSync(path.join(root, 'package.json'))) {
    return {
      problem: 'This folder has no package.json, so it is not an Astro site.',
      detail: root,
    };
  }

  const astroVersion = astroVersionOf(root);
  const hasConfig = ['mjs', 'js', 'mts', 'ts', 'cjs'].some((ext) =>
    fs.existsSync(path.join(root, `astro.config.${ext}`)),
  );
  const hasPages = fs.existsSync(path.join(root, 'src/pages'));

  if (!astroVersion && !hasConfig) {
    return {
      problem:
        'This folder is not an Astro site. It has no astro dependency or config.',
      detail: root,
    };
  }

  if (!hasPages) {
    return {
      problem:
        'This looks like Astro, but there is no src/pages folder to preview.',
      detail: root,
    };
  }

  return {
    root,
    name: path.basename(root),
    astroVersion: astroVersion ?? 'unknown',
    packageManager: detectPackageManager(root),
    hasDependencies: fs.existsSync(path.join(root, 'node_modules/astro')),
  };
}

export type DevServer = {
  url: string;
  port: number;
  process: ChildProcess;
  stop: () => void;
};

type TrackedDevServer = {
  pid: number;
  root: string;
  port?: number;
  startedAt: number;
  processStart?: string;
};

const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)\/?/;
const activeServerPids = new Set<number>();

function userDataDir(): string | null {
  const override = (globalThis as { __cauldronUserData?: string })
    .__cauldronUserData;
  if (override) return override;
  const api = electron as unknown as {
    app?: { getPath(name: string): string };
    default?: { app?: { getPath(name: string): string } };
  };
  const app = api.app ?? api.default?.app;
  try {
    return app ? app.getPath('userData') : null;
  } catch {
    return null;
  }
}

function previewServersFile(): string | null {
  const base = userDataDir();
  return base ? path.join(base, 'preview-servers.json') : null;
}

function readTrackedServers(file: string): TrackedDevServer[] {
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is TrackedDevServer =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof (entry as TrackedDevServer).pid === 'number' &&
        Number.isInteger((entry as TrackedDevServer).pid) &&
        (entry as TrackedDevServer).pid > 0 &&
        typeof (entry as TrackedDevServer).root === 'string',
    );
  } catch (error) {
    console.error('Tracked preview server list could not be read:', error);
    return [];
  }
}

function writeTrackedServers(file: string, entries: TrackedDevServer[]): void {
  try {
    writeFileAtomic(file, JSON.stringify(entries, null, 2));
  } catch (error) {
    console.error('Tracked preview server list could not be saved:', error);
  }
}

/** Persist a spawned preview PID so a hard crash (SIGKILL) leaves it cleanable on next launch. */
export function recordDevServerPid(
  pid: number,
  root: string,
  port?: number,
): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  const file = previewServersFile();
  if (!file) return;
  const identity = readProcessIdentity(pid);
  const existing = readTrackedServers(file).filter(
    (entry) => entry.pid !== pid,
  );
  existing.push({
    pid,
    root,
    ...(typeof port === 'number' && Number.isInteger(port) && port > 0
      ? { port }
      : {}),
    startedAt: Date.now(),
    ...(identity?.startTime ? { processStart: identity.startTime } : {}),
  });
  writeTrackedServers(file, existing);
}

/** Forget a tracked preview PID after clean exit or explicit stop. */
export function removeDevServerPid(pid: number): void {
  activeServerPids.delete(pid);
  const file = previewServersFile();
  if (!file || !fs.existsSync(file)) return;
  const existing = readTrackedServers(file);
  const next = existing.filter((entry) => entry.pid !== pid);
  if (next.length !== existing.length) writeTrackedServers(file, next);
}

function readProcessIdentity(
  pid: number,
): { args: string; startTime: string | null } | null {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return null;
  if (process.platform === 'win32') return null;
  try {
    const args = execFileSync('ps', ['-ww', '-p', String(pid), '-o', 'args='], {
      encoding: 'utf8',
      timeout: 2000,
    }).trim();
    if (!args) return null;
    const startTime = execFileSync(
      'ps',
      ['-ww', '-p', String(pid), '-o', 'lstart='],
      {
        encoding: 'utf8',
        timeout: 2000,
        env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
      },
    ).trim();
    return { args, startTime: startTime || null };
  } catch {
    return null;
  }
}

function readProcessCwd(pid: number): string | null {
  try {
    if (process.platform === 'linux') {
      return fs.readlinkSync(`/proc/${pid}/cwd`);
    }
    if (process.platform === 'darwin') {
      const out = execFileSync(
        'lsof',
        ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'],
        { encoding: 'utf8', timeout: 2000 },
      );
      const line = out.split('\n').find((item) => item.startsWith('n'));
      return line ? line.slice(1) : null;
    }
  } catch {
    return null;
  }
  return null;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

function canonicalRoot(root: string): string {
  try {
    return fs.realpathSync(root);
  } catch {
    return path.resolve(root);
  }
}

function isOwnedAstroProcess(
  entry: TrackedDevServer,
  identity: { args: string; startTime: string | null },
  cwd: string | null,
): boolean {
  // 1. Creation identity: process start timestamp must match when recorded.
  if (!identity.startTime || !Number.isFinite(entry.startedAt)) return false;
  if (entry.processStart && identity.startTime !== entry.processStart) {
    return false;
  }
  const startMs = Date.parse(`${identity.startTime} UTC`);
  if (Number.isNaN(startMs) || Math.abs(startMs - entry.startedAt) > 10_000) {
    return false;
  }

  // 2. Executable and flags: must be an Astro dev server bound for Cauldron.
  const args = identity.args;
  const astroBin = path.join(entry.root, 'node_modules/.bin/astro');
  const hasAstroCommand =
    args.includes(astroBin) ||
    /(?:^|[/\s])astro(?:\.(?:mjs|js|cjs))?(?:\s|$)/i.test(args);
  const hasDevFlags =
    /\bdev\b/.test(args) && /--host(?:=|\s+)127\.0\.0\.1(?:\s|$)/.test(args);
  if (!hasAstroCommand || !hasDevFlags) return false;
  if (
    typeof entry.port === 'number' &&
    !new RegExp(`--port(?:=|\\s+)${entry.port}(?:\\s|$)`).test(args)
  ) {
    return false;
  }

  // 3. Site ownership: arguments or working directory must point to this site.
  const expectedRoot = canonicalRoot(entry.root);
  const realCwd = cwd ? canonicalRoot(cwd) : null;
  return (
    args.includes(entry.root) ||
    args.includes(expectedRoot) ||
    realCwd === expectedRoot
  );
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isProcessAlive(pid);
}

/** Stop any orphaned Astro preview servers left behind by an earlier Cauldron crash. */
export async function cleanupOrphanedDevServers(): Promise<number> {
  const file = previewServersFile();
  if (!file || !fs.existsSync(file)) return 0;
  const entries = readTrackedServers(file);
  if (entries.length === 0) return 0;

  const remaining: TrackedDevServer[] = [];
  let cleaned = 0;

  for (const entry of entries) {
    if (activeServerPids.has(entry.pid)) {
      remaining.push(entry);
      continue;
    }
    const identity = readProcessIdentity(entry.pid);
    if (!identity) {
      // Process no longer exists: prune entry without signaling.
      continue;
    }
    const cwd = readProcessCwd(entry.pid);
    if (!isOwnedAstroProcess(entry, identity, cwd)) {
      // PID was reused or belongs to another tool/site: prune without killing.
      continue;
    }
    try {
      process.kill(entry.pid, 'SIGTERM');
      const exited = await waitForExit(entry.pid, 600);
      if (!exited) {
        process.kill(entry.pid, 'SIGKILL');
        await waitForExit(entry.pid, 200);
      }
      cleaned += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ESRCH') {
        console.error(
          `Could not clean up orphaned preview server (pid ${entry.pid}):`,
          error,
        );
        remaining.push(entry);
      }
    }
  }

  writeTrackedServers(file, remaining);
  return cleaned;
}

function tryBindPort(port: number): Promise<number | null> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => {
      resolve(null);
    });
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      const resolved =
        address && typeof address === 'object' ? address.port : null;
      server.close(() => resolve(resolved));
    });
  });
}

/** Prefer port 4321 when free, otherwise allocate an available ephemeral port. */
export async function findFreePort(preferred = 4321): Promise<number> {
  if (preferred > 0) {
    const first = await tryBindPort(preferred);
    if (first !== null) return first;
  }
  const ephemeral = await tryBindPort(0);
  return ephemeral ?? preferred;
}

/**
 * Starts the site's own Astro dev server. Returns as soon as it prints its address.
 * Anything it needs installed first is reported, never installed silently.
 */
export async function startDevServer(
  site: Site,
  onOutput: (line: string) => void,
  options?: { killGraceMs?: number },
): Promise<DevServer | Problem> {
  if (!site.hasDependencies) {
    return {
      problem:
        'This site has not had its packages installed yet, so its preview cannot start.',
      detail: `Run "${site.packageManager} install" in ${site.root}, then open it again.`,
    };
  }

  const astroBin = path.join(site.root, 'node_modules/.bin/astro');
  if (!fs.existsSync(astroBin)) {
    return {
      problem: 'The site has no Astro command available.',
      detail: `Expected ${astroBin}. Run "${site.packageManager} install" and try again.`,
    };
  }

  await cleanupOrphanedDevServers();
  const chosenPort = await findFreePort(4321);

  return new Promise((resolve) => {
    // A GUI launch has no terminal PATH; the astro shebang needs a real Node.
    // Astro 7+ detects agent environments and attempts to auto-daemonize with a
    // detached process unless ASTRO_DEV_BACKGROUND is set.
    const env = childEnvForTools({
      ...process.env,
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      ASTRO_DEV_BACKGROUND: '1',
      ASTRO_PREVIEW_BACKGROUND: '1',
    });
    const detached = process.platform !== 'win32';
    const child = spawn(
      astroBin,
      ['dev', '--host', '127.0.0.1', '--port', String(chosenPort)],
      {
        cwd: site.root,
        env,
        detached,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const pid = child.pid;
    if (pid) {
      activeServerPids.add(pid);
      recordDevServerPid(pid, site.root, chosenPort);
    }

    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const killGraceMs = options?.killGraceMs ?? 2000;
    const clearKillTimer = () => {
      if (killTimer) {
        clearTimeout(killTimer);
        killTimer = undefined;
      }
    };
    const isGroupAlive = () => {
      if (detached && pid) {
        try {
          process.kill(-pid, 0);
          return true;
        } catch (error) {
          return (error as NodeJS.ErrnoException)?.code === 'EPERM';
        }
      }
      return child.exitCode === null && child.signalCode === null;
    };
    const killTree = (signal: NodeJS.Signals) => {
      if (detached && pid) {
        try {
          process.kill(-pid, signal);
          return;
        } catch {
          // Fall through to direct child.kill when the process group is gone.
        }
      }
      try {
        child.kill(signal);
      } catch {
        // Ignore ESRCH on already-exited children.
      }
    };
    const terminate = () => {
      if (!isGroupAlive()) {
        clearKillTimer();
        return;
      }
      killTree('SIGTERM');
      if (!killTimer) {
        killTimer = setTimeout(() => {
          killTimer = undefined;
          if (isGroupAlive()) {
            killTree('SIGKILL');
          }
        }, killGraceMs);
        killTimer.unref();
      }
    };
    const untrack = () => {
      if (!isGroupAlive()) clearKillTimer();
      if (pid) removeDevServerPid(pid);
    };
    const finish = (result: DevServer | Problem) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(result);
    };

    const onLine = (raw: string) => {
      // oxlint-disable-next-line no-control-regex -- Astro may emit ANSI colour codes.
      const line = raw.replace(/\u001b\[[0-9;]*m/g, '').trimEnd();
      if (!line) return;
      onOutput(line);
      if (/already running|already in use/i.test(line)) {
        terminate();
        finish({
          problem:
            'Another dev server is already running on that port. Close any other Astro dev server running for this site and try starting the preview again.',
          detail: line,
        });
        return;
      }
      const match = LOCAL_URL.exec(line);
      if (match && !settled) {
        const port = Number(match[1]);
        finish({
          url: `http://127.0.0.1:${port}/`,
          port,
          process: child,
          stop: () => {
            terminate();
          },
        });
      }
    };

    const pump = (stream: NodeJS.ReadableStream | null) => {
      if (!stream) return;
      let buffer = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) onLine(line);
      });
    };
    pump(child.stdout);
    pump(child.stderr);

    child.on('error', (error) => {
      untrack();
      finish({
        problem: 'The Astro dev server could not start.',
        detail: error.message,
      });
    });

    child.on('exit', (code) => {
      untrack();
      finish({
        problem: 'The Astro dev server stopped before it was ready.',
        detail: `It exited with code ${code ?? 'unknown'}.`,
      });
    });

    timer = setTimeout(() => {
      if (settled) return;
      terminate();
      finish({
        problem: 'The Astro dev server took too long to start.',
        detail: 'Nothing was ready after 60 seconds.',
      });
    }, 60000).unref();
  });
}
