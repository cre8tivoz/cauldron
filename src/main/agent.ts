import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DesignDirection } from './directions';
import { generatedSiteStandards } from './directions';
import { tasteRulesText } from './tastes';
import { childEnvForTools, resolveToolPath } from './runtime';

/** The .env of the Hermes profile Cauldron runs (ticket 20). */
export function hermesEnvFile(): string {
  return (
    process.env.CAULDRON_HERMES_ENV_FILE ??
    path.join(os.homedir(), '.hermes', 'profiles', 'cauldron', '.env')
  );
}

/**
 * Hermes's shared gateway rereads a profile's .env on a timer (every 30 s),
 * so a changed connection takes a while to reach it. Observed up to 78 s.
 */
export const HERMES_PICKUP_MS = 90_000;
let hermesConnectionChangedAt = 0;

/** How much longer a Hermes job should wait for the connection to be picked up. */
export function hermesPickupWaitMs(now = Date.now()): number {
  return Math.max(0, hermesConnectionChangedAt + HERMES_PICKUP_MS - now);
}

/**
 * Set CAULDRON_MCP_URL and CAULDRON_MCP_CODE in the Cauldron Hermes profile's
 * .env, replacing earlier values and leaving every other line untouched.
 * Does nothing when the profile does not exist (Hermes is not set up) or the
 * values are already there. Returns whether the file changed.
 */
export function writeHermesConnection(url: string, code: string): boolean {
  const file = hermesEnvFile();
  if (!fs.existsSync(path.dirname(file))) return false;
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const kept = before
    .split('\n')
    .filter(
      (line) =>
        !line.startsWith('CAULDRON_MCP_URL=') &&
        !line.startsWith('CAULDRON_MCP_CODE='),
    );
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
  kept.push(`CAULDRON_MCP_URL=${url}`, `CAULDRON_MCP_CODE=${code}`, '');
  const after = kept.join('\n');
  if (after === before) return false;
  const temp = `${file}.cauldron-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(temp, after, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
  hermesConnectionChangedAt = Date.now();
  return true;
}

/** Remove CAULDRON_MCP_URL and CAULDRON_MCP_CODE from the Hermes profile .env on close/quit. */
export function clearHermesConnection(): boolean {
  const file = hermesEnvFile();
  if (!fs.existsSync(file)) return false;
  const before = fs.readFileSync(file, 'utf8');
  const kept = before
    .split('\n')
    .filter(
      (line) =>
        !line.startsWith('CAULDRON_MCP_URL=') &&
        !line.startsWith('CAULDRON_MCP_CODE='),
    );
  const after = kept.join('\n');
  if (after === before) return false;
  const temp = `${file}.cauldron-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(temp, after, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
  return true;
}

/** Strict allowlist for CLI session/thread IDs so agent stdout cannot inject flags on resume. */
export const SAFE_SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function isSafeSessionId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_SESSION_ID_RE.test(value);
}

/** `key` is the built-in chat on the person's own AI key (WDL-243, ai-agent.ts). */
export type AgentTool = 'claude' | 'codex' | 'hermes' | 'key';

export type AgentEvent =
  | { type: 'session'; sessionId: string }
  | { type: 'text'; text: string; delta?: boolean }
  | { type: 'tool'; name: string; paths?: string[] }
  | { type: 'status'; text: string }
  | { type: 'done'; text: string }
  | { type: 'error'; text: string };

export type AgentHandle = { cancel: (immediate?: boolean) => void };

export type PromptContext = {
  request: string;
  /** The agent carrying the job: each one is offered the actions differently. */
  tool?: AgentTool;
  siteName: string;
  direction: DesignDirection | null;
  selection: {
    file: string;
    line: number;
    column: number;
    name: string;
    text: string;
  } | null;
  catalogue: Array<{ name: string; what: string }>;
};

/**
 * The agent's instructions: what the site is, what it must look like, what it may
 * change, and what was selected. Taste rules and the direction go on every job
 * (plan 4.1 and 4.2), before the agent does anything.
 */
export function buildPrompt(context: PromptContext): string {
  const direction = context.direction;
  const directionBlock = direction
    ? `## This site's design direction: ${direction.name}

${direction.character}

Colours: ${Object.entries(direction.colours)
        .map(([name, value]) => `${name} ${value}`)
        .join(', ')}
Display font: ${direction.fonts.display.family}. Body font: ${direction.fonts.body.family}.${direction.fonts.detail ? ` Detail mono: ${direction.fonts.detail.family}.` : ''}
Type sizes (rem): ${direction.typeScale.map((size) => size / 16).join(', ')}
Spacing steps (rem): ${direction.spacing.map((step) => step / 16).join(', ')}
Radii (px): ${direction.radii.join(', ')}
Motion: ${direction.motion.quick} and ${direction.motion.settle}, ${direction.motion.easing}, nothing under prefers-reduced-motion.

### Structure — build to this, not to a generic layout
- Density and grid: ${direction.structure.density}
- Display type: ${direction.structure.displayType}
- Surfaces and depth: ${direction.structure.surfaces}
- States: ${direction.structure.states}
- Mobile: ${direction.structure.mobile}

The full document is in cauldron/DESIGN.md and the CSS variables are in cauldron/tokens.css.
cauldron/tokens.css already loads the direction's Google Fonts stylesheet and defines var(--cauldron-font-display) and var(--cauldron-font-body)${direction.fonts.detail ? ' (and var(--cauldron-font-detail))' : ''}. Import cauldron/tokens.css in your CSS (for example @import '../../cauldron/tokens.css'; in src/styles/global.css) and use those CSS variables directly.
Never import @fontsource/... or any other npm package not listed in package.json.
Use the read_design action (not read_source) to read cauldron/DESIGN.md and cauldron/tokens.css.
To check the site after a change, use the run_quality action: it builds the site and reports Cauldron's own findings for the touched pages. Do not install or launch a browser (Playwright, Puppeteer or similar) to check this site - run_quality already renders the real output on your behalf.
Use var(--cauldron-c-…), var(--cauldron-size-…), var(--cauldron-space-…) and var(--cauldron-radius-…) for every colour, size,
spacing and corner. Do not hard-code any of them.
Sizes and spacing are rem against a 16px root: leave html font-size at its default and put size tokens on body and text elements, never on html.
DESIGN.md measures the safe colour pairs: small text needs 4.5:1, large text 3:1, and button labels 4.5:1 against their fill.
Watch out for: ${direction.watch}`
    : 'No design direction has been chosen for this site yet.';

  const standardsBlock = `\n${generatedSiteStandards}\n`;

  const selectionBlock = context.selection
    ? `## What is selected right now

<${context.selection.name}> in ${context.selection.file} at line ${context.selection.line}:${context.selection.column}.
Its text reads: ${JSON.stringify(context.selection.text)}`
    : 'Nothing is selected.';

  const catalogue = context.catalogue
    .map((action) => `- ${action.name}: ${action.what}`)
    .join('\n');

  // Ticket 23: Codex 0.152 does not put MCP tools in the tool list the model is
  // shown. It offers them inside its own script tool, as
  // tools.mcp__cauldron__<action>, and ALL_TOOLS lists them. A real Codex job
  // once saw no top-level cauldron tools, took the brief's "if the actions are
  // not offered" wording at face value, made no call at all and reported the
  // connection missing. Say where they are, and only allow that report after a
  // look.
  const reachBlock =
    context.tool === 'codex'
      ? `Codex offers them inside its script tool (the one that runs JavaScript), as
tools.mcp__cauldron__<action>; ALL_TOOLS lists every one. Look there before you conclude
that anything is missing.
`
      : '';
  const missingBlock =
    context.tool === 'codex'
      ? ` If the actions are still not there once you have
looked, say plainly that Cauldron's connection is missing and say what you looked at; then stop:
do not substitute another way of editing and do not report the job as done.`
      : ` If the actions are not offered to you, say plainly that Cauldron's connection is missing and
stop: do not substitute another way of editing and do not report the job as done.`;

  return `You are working inside a real Astro site through Cauldron, a design-aware desktop builder.
Site: ${context.siteName}. The site's own files are the truth, and the person is watching a live preview.

${directionBlock}
${standardsBlock}
## Taste rules — these are not optional
${tasteRulesText()}

When the direction deliberately breaks one of these, the direction wins; say so in your reply and
explain the risk in one sentence.

## What you may use
The same actions the interface uses. They reach you as tools on Cauldron's own connection (the
server called cauldron), so call them as tools — for example edit_css_rule or edit_element_style:
${catalogue}
${reachBlock}
Make every change through those actions. Do not open, click or otherwise drive the Cauldron
desktop app's own interface — the person is already using it, and it is not a way to edit the
site.${missingBlock}

Prefer editing the site's existing files with its own tokens and components over adding new
libraries. Do not install packages without saying so first.

${selectionBlock}

## The job
${context.request}

When you finish, reply with a short summary: which files you changed, and anything you deliberately
did not do.`;
}

/**
 * A tool call, with any file paths it names (Claude's Edit, Write, MultiEdit and
 * NotebookEdit tools). A run treats these as the agent's own files (plan 2.2).
 */
function toolEvent(name: string, input: unknown): AgentEvent {
  const paths: string[] = [];
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const key of ['file_path', 'notebook_path']) {
      const value = (input as Record<string, unknown>)[key];
      if (typeof value === 'string' && value) paths.push(value);
    }
  }
  return paths.length > 0
    ? { type: 'tool', name, paths }
    : { type: 'tool', name };
}

function normaliseClaude(line: string): AgentEvent[] {
  const events: AgentEvent[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return events;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return events;
  const item = parsed as {
    type?: string;
    subtype?: string;
    session_id?: string;
    result?: string;
    api_error?: string;
    api_error_status?: number;
    error?: string;
    message?: {
      content?: Array<{
        type?: string;
        text?: string;
        name?: string;
        input?: unknown;
      }>;
    };
  };

  if (isSafeSessionId(item.session_id))
    events.push({ type: 'session', sessionId: item.session_id });
  // Claude and Hermes both send plain text events, with slightly different shapes.
  if (
    item.type === 'text' &&
    typeof (item as { text?: string }).text === 'string'
  ) {
    events.push({
      type: 'text',
      text: (item as { text: string }).text,
      delta: true,
    });
  }
  if (
    item.type === 'tool_use' &&
    typeof (item as { name?: string }).name === 'string'
  )
    events.push(
      toolEvent(
        (item as { name: string }).name,
        (item as { input?: unknown }).input,
      ),
    );
  if (item.type === 'assistant' && item.message?.content) {
    for (const block of item.message.content) {
      if (block.type === 'text' && block.text)
        events.push({ type: 'text', text: block.text });
      if (block.type === 'tool_use' && block.name)
        events.push(toolEvent(block.name, block.input));
    }
  }
  if (item.type === 'result') {
    const asText = (item as { text?: string }).text;
    const exitCode = (item as { exit_code?: number }).exit_code;
    if (typeof exitCode === 'number' && exitCode !== 0) {
      events.push({
        type: 'error',
        text:
          asText || item.error || `The agent stopped with code ${exitCode}.`,
      });
      return events;
    }
    // Claude reports a failed turn (an expired login, a refused API call) as
    // subtype "success" with is_error true and exit code 0. It did not do the
    // work, so it never becomes a successful run.
    if ((item as { is_error?: boolean }).is_error === true) {
      events.push({
        type: 'error',
        text:
          item.result ||
          asText ||
          item.error ||
          'The agent reported an error and did not finish the job.',
      });
      return events;
    }
    if (
      typeof asText === 'string' &&
      !item.api_error &&
      (!item.subtype || item.subtype === 'success')
    ) {
      events.push({ type: 'done', text: asText });
      return events;
    }
    // A finished turn that reports an API error never did the work: say so.
    if (item.api_error || (item.subtype && item.subtype !== 'success')) {
      events.push({
        type: 'error',
        text: item.result || item.api_error || 'The agent could not run.',
      });
      return events;
    }
    if (typeof item.result === 'string')
      events.push({ type: 'done', text: item.result });
  }
  return events;
}

function normaliseJsonLines(line: string): AgentEvent[] {
  const events: AgentEvent[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return events;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return events;
  const item = parsed as Record<string, unknown> & {
    msg?: Record<string, unknown>;
    session_id?: string;
  };
  if (isSafeSessionId(item.session_id))
    events.push({ type: 'session', sessionId: item.session_id });

  if (item.type === 'thread.started' && isSafeSessionId(item.thread_id))
    events.push({ type: 'session', sessionId: item.thread_id });
  const nested =
    item.item && typeof item.item === 'object'
      ? (item.item as Record<string, unknown>)
      : null;
  const message = (item.item ?? item.msg ?? item) as Record<string, unknown>;
  const type = String(message.type ?? item.type ?? '');
  // Codex reports its own notices as a finished item of type "error". They are
  // not a failed turn, so they are shown, never treated as one.
  const notice = nested !== null && type.includes('error');
  if (type.includes('session') && isSafeSessionId(message.id)) {
    events.push({ type: 'session', sessionId: message.id });
  }
  const text =
    (typeof message.message === 'string' && message.message) ||
    (typeof message.text === 'string' && message.text) ||
    (typeof message.content === 'string' && message.content) ||
    '';
  if (text && !notice) events.push({ type: 'text', text });
  const name = (typeof message.name === 'string' && message.name) || '';
  const paths = Array.isArray(message.paths)
    ? (message.paths as string[])
    : typeof message.path === 'string'
      ? [message.path]
      : [];
  if (name)
    events.push(
      paths.length ? { type: 'tool', name, paths } : { type: 'tool', name },
    );
  // Codex reports each MCP tool call as its own item, named by server and tool.
  if (
    type === 'mcp_tool_call' &&
    String(message.status ?? '') !== 'in_progress'
  ) {
    const label =
      [message.server, message.tool]
        .filter(
          (part): part is string => typeof part === 'string' && Boolean(part),
        )
        .join('.') || 'mcp';
    events.push({ type: 'tool', name: label });
    if (String(message.status ?? '') === 'failed')
      events.push({
        type: 'status',
        text: `${label} failed. ${
          (message.error as { message?: string } | null)?.message ?? ''
        }`.trim(),
      });
  }
  if (notice)
    events.push({
      type: 'status',
      text: text || 'Codex reported a problem.',
    });
  else if (type.includes('error') || type.includes('failed'))
    events.push({
      type: 'error',
      text:
        text ||
        (item.error as { message?: string } | undefined)?.message ||
        'The agent reported an error.',
    });
  return events;
}

/** Maximum runtime for a single spawned agent process before Cauldron stops it. */
export const DEFAULT_AGENT_TIMEOUT_MS = 10 * 60 * 1000;

export function runAgent(options: {
  tool: AgentTool;
  root: string;
  prompt: string;
  sessionId?: string;
  mcp?: { url: string; code: string };
  timeoutMs?: number;
  onEvent: (event: AgentEvent) => void;
}): AgentHandle {
  const { tool, root, prompt, onEvent } = options;
  const sessionId = isSafeSessionId(options.sessionId)
    ? options.sessionId
    : undefined;
  const effectiveTimeoutMs = options.timeoutMs ?? DEFAULT_AGENT_TIMEOUT_MS;

  if (tool === 'key')
    throw new Error('The key agent runs through runKeyAgent, not a command.');

  let command: string;
  let args: string[];
  let tempMcpConfigPath: string | null = null;

  if (tool === 'claude') {
    command = 'claude';
    args = [
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'acceptEdits',
    ];
    if (options.mcp) {
      // Keep the per-session MCP access code out of process argv by writing a
      // 0600 temporary config file cleaned up when the child exits.
      tempMcpConfigPath = path.join(
        os.tmpdir(),
        `cauldron-mcp-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`,
      );
      fs.writeFileSync(
        tempMcpConfigPath,
        JSON.stringify({
          mcpServers: {
            cauldron: {
              type: 'http',
              url: options.mcp.url,
              headers: { 'x-cauldron-code': options.mcp.code },
            },
          },
        }),
        { encoding: 'utf8', mode: 0o600, flag: 'wx' },
      );
      args.push(
        '--mcp-config',
        tempMcpConfigPath,
        '--allowedTools',
        'mcp__cauldron__*',
      );
    }
    if (sessionId) args.push('--resume', sessionId);
  } else if (tool === 'codex') {
    command = 'codex';
    // Codex takes its MCP servers as config, and config overrides on the command
    // line apply to this run only, so the Cauldron connection never goes into
    // the person's own Codex configuration (plan 3.3). Pass the header secret
    // via env_http_headers + CAULDRON_MCP_CODE so it never appears in argv.
    const connection = options.mcp
      ? [
          '-c',
          `mcp_servers.cauldron.url=${JSON.stringify(options.mcp.url)}`,
          '-c',
          'mcp_servers.cauldron.env_http_headers={ "x-cauldron-code" = "CAULDRON_MCP_CODE" }',
          // A busy app (a build, a measurement) must not make the connection
          // look broken: Codex drops a server it could not reach in time, and
          // then the job silently runs without Cauldron's actions.
          '-c',
          'mcp_servers.cauldron.startup_timeout_sec=60',
          // codex exec has nobody to answer an approval prompt, so the
          // Cauldron actions are pre-approved for this run only.
          '-c',
          'mcp_servers.cauldron.default_tools_approval_mode="approve"',
        ]
      : [];
    args = [
      'exec',
      prompt,
      '--json',
      ...connection,
      '-C',
      root,
      '--skip-git-repo-check',
      '--sandbox',
      'workspace-write',
    ];
    if (sessionId)
      args = [
        'exec',
        'resume',
        sessionId,
        prompt,
        '--json',
        ...connection,
        // `codex exec resume` has no `--sandbox` or `-C` CLI flag, so keep
        // the workspace-write safety boundary via `-c` overrides + `cwd: root`.
        '-c',
        'sandbox_mode="workspace-write"',
        '-c',
        `sandbox_workspace_write.writable_roots=${JSON.stringify([root])}`,
        '--skip-git-repo-check',
      ];
  } else {
    command = 'hermes';
    // Ticket 20: Hermes needs its own profile (the one set up for Cauldron) so
    // the site's action connection is offered, exactly like Claude's --mcp-config.
    args = [
      '-p',
      'cauldron',
      'chat',
      '-q',
      prompt,
      '--format',
      'stream-json',
      '-Q',
    ];
    if (sessionId) args.push('--resume', sessionId);
  }

  // Harness hook (ticket 18): record the exact command line a job used, so a
  // proof run can show the brief the agent really carried. Off unless asked.
  if (process.env.CAULDRON_AGENT_ARGS_LOG)
    fs.appendFileSync(
      process.env.CAULDRON_AGENT_ARGS_LOG,
      `${JSON.stringify({ tool, command, args, sessionId: sessionId ?? null })}\n`,
    );
  // GUI launch: bare names rely on a terminal PATH that the app does not have.
  // Resolve the real installed binary, and hand every child a PATH that puts
  // the resolved directories first so sibling shebang tools still run.
  const cleanupTempMcpConfig = () => {
    if (!tempMcpConfigPath) return;
    const toDelete = tempMcpConfigPath;
    tempMcpConfigPath = null;
    try {
      fs.unlinkSync(toDelete);
    } catch {
      // Best-effort cleanup of temp MCP config file.
    }
  };
  const resolvedCommand = resolveToolPath(command);
  if (!resolvedCommand) {
    cleanupTempMcpConfig();
    onEvent({
      type: 'error',
      text: `${command} could not be found. It is not installed, or it is installed somewhere Cauldron could not resolve (check ~/.local/bin and your shell's PATH). Nothing was sent to any provider.`,
    });
    return { cancel: () => {} };
  }
  const env: NodeJS.ProcessEnv = childEnvForTools({
    ...process.env,
    FORCE_COLOR: '0',
    NO_COLOR: '1',
  });
  if (tool === 'codex' && options.mcp) {
    env.CAULDRON_MCP_CODE = options.mcp.code;
  }
  // The profile's Cauldron entry stays dormant until these two are set (plan 3.3).
  if (tool === 'hermes' && options.mcp) {
    env.CAULDRON_MCP_URL = options.mcp.url;
    env.CAULDRON_MCP_CODE = options.mcp.code;
    // Hermes only reads a profile's values from that profile's own .env (its
    // shared gateway never takes them from the launching process), so the
    // site's connection is written there before the job starts.
    writeHermesConnection(options.mcp.url, options.mcp.code);
  }

  const child: ChildProcess = spawn(resolvedCommand, args, {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });

  const parse = tool === 'codex' ? normaliseJsonLines : normaliseClaude;
  let terminal: Extract<AgentEvent, { type: 'done' | 'error' }> | null = null;
  let saidSomething = '';
  let buffer = '';
  let cancelled = false;
  let timedOut = false;
  let finished = false;
  let killTimer: ReturnType<typeof setTimeout> | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  const signalTree = (signal: NodeJS.Signals) => {
    try {
      if (process.platform !== 'win32' && child.pid) {
        process.kill(-child.pid, signal);
        return;
      }
    } catch {
      // Fall through to direct child kill if process group already exited.
    }
    try {
      child.kill(signal);
    } catch {
      // Child already exited.
    }
  };

  const finish = (code: number | null) => {
    if (finished) return;
    cleanupTempMcpConfig();
    consume(buffer);
    buffer = '';
    finished = true;
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (killTimer) clearTimeout(killTimer);
    if (settleTimer) clearTimeout(settleTimer);
    if (cancelled) onEvent({ type: 'error', text: 'Cancelled.' });
    else if (timedOut) {
      onEvent({
        type: 'error',
        text: `${command} timed out after ${Math.ceil(effectiveTimeoutMs / 1000)} s and was stopped.`,
      });
    } else if (terminal?.type === 'error') onEvent(terminal);
    else if (code !== 0)
      onEvent({
        type: 'error',
        text: `${command} stopped with code ${code ?? 'unknown'}. ${stderr.trim()}`,
      });
    else
      onEvent(
        terminal ?? {
          type: 'done',
          text: saidSomething || `${command} finished.`,
        },
      );
  };

  const killChild = (immediate = false) => {
    signalTree('SIGTERM');
    if (killTimer) clearTimeout(killTimer);
    if (settleTimer) clearTimeout(settleTimer);
    if (immediate) {
      signalTree('SIGKILL');
      child.stdout?.destroy();
      child.stderr?.destroy();
      finish(child.exitCode);
      return;
    }
    killTimer = setTimeout(() => {
      signalTree('SIGKILL');
      // A descendant that inherited stdout/stderr may keep pipes open briefly
      // or outlive the main PID; close pipes and settle so the job cannot hang.
      child.stdout?.destroy();
      child.stderr?.destroy();
      finish(child.exitCode);
    }, 2000);
    killTimer.unref();
  };

  const timeoutTimer =
    effectiveTimeoutMs > 0 && Number.isFinite(effectiveTimeoutMs)
      ? setTimeout(() => {
          if (cancelled || finished || child.exitCode !== null) return;
          timedOut = true;
          killChild();
        }, effectiveTimeoutMs)
      : null;
  timeoutTimer?.unref();
  const consume = (line: string) => {
    if (finished || !line.trim()) return;
    const events = parse(line);
    for (const event of events) {
      if (event.type === 'done' || event.type === 'error') {
        if (terminal?.type !== 'error') terminal = event;
      } else {
        if (event.type === 'text')
          saidSomething = event.delta ? saidSomething + event.text : event.text;
        onEvent(event);
      }
    }
  };
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    if (finished) return;
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) consume(line);
  });
  child.stderr?.setEncoding('utf8');
  let stderr = '';
  child.stderr?.on('data', (chunk: string) => {
    if (finished) return;
    stderr = (stderr + chunk).slice(-2000);
    if (chunk.trim()) onEvent({ type: 'status', text: chunk.trim() });
  });
  child.on('error', (error) => {
    terminal = {
      type: 'error',
      text: `${command} could not start: ${error.message}`,
    };
  });
  child.on('exit', (code) => {
    if (finished) return;
    if ((timedOut || cancelled) && !settleTimer) {
      settleTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(code);
      }, 250);
      settleTimer.unref();
    }
  });
  // close follows stdout/stderr draining; a result event is not proof the process exited.
  child.on('close', (code) => {
    finish(code);
  });

  return {
    cancel: (immediate = false) => {
      if (finished) return;
      if (cancelled) {
        if (immediate) killChild(true);
        return;
      }
      cancelled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      killChild(immediate);
    },
  };
}
