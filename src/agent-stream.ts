export type AgentTool = 'antigravity' | 'codex' | 'hermes' | 'key' | 'claude';

/** Locked agent picker order: Antigravity first, Claude Code last. */
export const AGENT_TOOL_ORDER: readonly AgentTool[] = [
  'antigravity',
  'codex',
  'hermes',
  'key',
  'claude',
];

export const AGENT_TOOL_LABELS: Record<AgentTool, string> = {
  antigravity: 'Antigravity',
  codex: 'Codex',
  hermes: 'Hermes',
  key: 'Your AI key',
  claude: 'Claude Code',
};

/** Formats any saved run tool slug (`antigravity`, `openrouter`, `key`, etc.). */
export function agentToolLabel(tool: string): string {
  if (tool === 'openrouter') return 'OpenRouter';
  return AGENT_TOOL_LABELS[tool as AgentTool] ?? tool;
}

export type AgentStreamLine = {
  kind: 'agent' | 'tool' | 'status' | 'error';
  text: string;
  paths?: string[];
};

export type AgentTurn = {
  runId?: string;
  prompt: string;
  lines: AgentStreamLine[];
};

export type AgentStreamState = {
  /** Completed exchanges, oldest first. The live fields below hold the turn in flight. */
  turns: AgentTurn[];
  lines: AgentStreamLine[];
  running: boolean;
  activePrompt: string | null;
  message: string | null;
  /** Monotonic counter bumped only when a new user request starts. */
  requestNonce: number;
};

export const INITIAL_AGENT_STREAM: AgentStreamState = {
  turns: [],
  lines: [],
  running: false,
  activePrompt: null,
  message: null,
  requestNonce: 0,
};

/** Resets live stream state when a new agent request starts. */
export function beginAgentStream(
  state: AgentStreamState,
  promptText: string,
): AgentStreamState {
  return {
    turns: state.turns,
    lines: [],
    running: true,
    activePrompt: promptText,
    message: null,
    requestNonce: state.requestNonce + 1,
  };
}

/** Stops the running indicator and records a startup error message. */
export function failAgentStream(
  state: AgentStreamState,
  problem: string,
): AgentStreamState {
  return {
    ...state,
    running: false,
    activePrompt: state.lines.length === 0 ? null : state.activePrompt,
    message: problem,
  };
}

/** Applies a single incremental agent IPC event to the shared stream state. */
export function applyAgentStreamEvent(
  state: AgentStreamState,
  event: CauldronAgentEvent,
): AgentStreamState {
  if (event.type === 'session' || event.type === 'done') return state;
  if (event.type === 'error') {
    return {
      ...state,
      running: false,
      lines: [...state.lines, { kind: 'error', text: event.text }],
    };
  }
  if (event.type === 'tool') {
    return {
      ...state,
      lines: [
        ...state.lines,
        {
          kind: 'tool',
          text: `Using ${event.name}`,
          ...(event.paths && event.paths.length > 0
            ? { paths: event.paths }
            : {}),
        },
      ],
    };
  }
  if (event.type === 'status') {
    return {
      ...state,
      lines: [...state.lines, { kind: 'status', text: event.text }],
    };
  }
  const last = state.lines.at(-1);
  if (event.delta && last?.kind === 'agent') {
    return {
      ...state,
      lines: [
        ...state.lines.slice(0, -1),
        { kind: 'agent', text: last.text + event.text },
      ],
    };
  }
  return {
    ...state,
    lines: [...state.lines, { kind: 'agent', text: event.text }],
  };
}

/** Marks the active stream finished and captures the completion note. */
export function finishAgentStream(
  state: AgentStreamState,
  note: string,
  runId?: string,
): AgentStreamState {
  const turn: AgentTurn | null = state.activePrompt
    ? {
        ...(runId ? { runId } : {}),
        prompt: state.activePrompt,
        lines: state.lines,
      }
    : null;
  return {
    ...state,
    turns: turn ? [...state.turns, turn] : state.turns,
    running: false,
    lines: [],
    activePrompt: null,
    message: note,
  };
}
