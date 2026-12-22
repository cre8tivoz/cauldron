import type { AgentEvent, AgentHandle } from './agent';
import type { AiProvider, AiSettings } from './ai-keys';

/**
 * The built-in chat on the person's own AI key (WDL-243). Runs in the main
 * process, so the key never reaches the renderer, and it edits the site only
 * through the same checked actions Antigravity, Codex, Hermes and Claude get
 * over Cauldron's MCP connection. Every change is therefore part of a run,
 * and undoable.
 *
 * Uses standard `fetch()` directly against each provider's HTTP API — zero
 * Vercel AI SDK or provider SDK dependencies.
 */

export const PROVIDER_BASE_URLS: Record<AiProvider, string> = {
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://localhost:11434/v1',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
};

export type ModelMessage = {
  role: 'user' | 'assistant' | 'tool';
  content: string | null | Array<Record<string, unknown>>;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
};

export type LanguageModel = {
  provider: AiProvider;
  model: string;
  baseURL: string;
  apiKey: string | null;
  headers: Record<string, string>;
  fetch: typeof globalThis.fetch;
};

export type ModelOptions = {
  /** Injected in tests; production uses the platform fetch. */
  fetch?: typeof globalThis.fetch;
  /** Packaged-app acceptance only: point every provider at a local stand-in. */
  baseURL?: string;
};

export function createModel(
  settings: AiSettings,
  key: string | null,
  options: ModelOptions = {},
): LanguageModel {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const baseURL = (
    options.baseURL ?? PROVIDER_BASE_URLS[settings.provider]
  ).replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/cre8tivoz/cauldron';
    headers['X-Title'] = 'Cauldron';
    if (key) headers.Authorization = `Bearer ${key}`;
  } else if (settings.provider === 'openai') {
    if (key) headers.Authorization = `Bearer ${key}`;
  } else if (settings.provider === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) headers['x-api-key'] = key;
  }
  // Ollama never receives an external API key.
  return {
    provider: settings.provider,
    model: settings.model,
    baseURL,
    apiKey: settings.provider === 'ollama' ? null : key,
    headers,
    fetch: fetchImpl,
  };
}

export type AiFailure =
  | 'authorization'
  | 'credits'
  | 'rate-limit'
  | 'connection'
  | 'model'
  | 'unknown';

/** Only structured provider evidence is classified; exception text is never shown. */
export function classifyAiFailure(error: unknown): AiFailure {
  const seen = new Set<object>();
  const pending: unknown[] = [error];
  while (pending.length) {
    const value = pending.pop();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    const e = value as {
      statusCode?: unknown;
      status?: unknown;
      cause?: unknown;
      lastError?: unknown;
      errors?: unknown;
      code?: unknown;
    };
    const status = typeof e.statusCode === 'number' ? e.statusCode : e.status;
    if (status === 401 || status === 403) return 'authorization';
    if (status === 402) return 'credits';
    if (status === 429) return 'rate-limit';
    if (status === 404) return 'model';
    if (
      typeof status === 'number' &&
      (status === 0 || (status >= 500 && status <= 599))
    )
      return 'connection';
    if (
      e.code === 'ECONNREFUSED' ||
      e.code === 'ECONNRESET' ||
      e.code === 'ENOTFOUND' ||
      e.code === 'ETIMEDOUT'
    )
      return 'connection';
    pending.push(e.cause, e.lastError);
    if (Array.isArray(e.errors)) pending.push(...e.errors);
  }
  return 'unknown';
}

export function aiFailureCopy(failure: AiFailure, provider: string): string {
  switch (failure) {
    case 'authorization':
      return `${provider} did not accept the key. Check it in the agent settings, or paste a new one.`;
    case 'credits':
      return `${provider} needs more credit on your account for this request.`;
    case 'rate-limit':
      return `${provider}'s request limit was reached. Wait a minute, or choose another model.`;
    case 'model':
      return `${provider} does not recognise that model id. Check the spelling in the agent settings.`;
    case 'connection':
      return `Cauldron could not reach ${provider}. Check your connection${provider.startsWith('Ollama') ? ' and that Ollama is running' : ''}.`;
    default:
      return 'The AI request could not finish. Anything it already changed is in this run, and can be undone.';
  }
}

export type ToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type ToolResult = { ok: boolean; text: string };

export const KEY_AGENT_MAX_STEPS = 24;

/**
 * Key agent history is kept per site *and* provider. Switching provider
 * starts a fresh conversation, so context handled by one provider (say a
 * local Ollama model) is never replayed to another (a hosted API).
 */
export function keyHistoryKey(root: string, provider: string): string {
  return JSON.stringify([root, provider]);
}

/** Turns kept per site: enough for follow-ups, bounded for cost. */
export const KEY_HISTORY_LIMIT = 40;

/**
 * Keep the last `limit` messages, starting at a person's message so a tool
 * result is never sent without the tool call that asked for it.
 */
export function trimHistory(
  messages: ModelMessage[],
  limit = KEY_HISTORY_LIMIT,
): ModelMessage[] {
  const kept = messages.slice(-limit);
  const start = kept.findIndex((message) => message.role === 'user');
  if (start >= 0) return kept.slice(start);
  const lastUser = messages.findLastIndex((message) => message.role === 'user');
  return lastUser < 0 ? [] : messages.slice(lastUser);
}

type PendingCall = { id: string; name: string; args: string };

async function readOpenAiSse(
  response: Response,
  signal: AbortSignal,
  onText: (delta: string) => void,
): Promise<{ text: string; calls: PendingCall[] }> {
  const body = response.body;
  if (!body) {
    const json = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    const msg = json.choices?.[0]?.message;
    const text = msg?.content ?? '';
    if (text) onText(text);
    const calls = (msg?.tool_calls ?? []).map((c, idx) => ({
      id: c.id ?? `call_${idx}`,
      name: c.function?.name ?? '',
      args: c.function?.arguments ?? '{}',
    }));
    return { text, calls };
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let text = '';
  const calls: PendingCall[] = [];

  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx = buf.indexOf('\n');
      while (idx >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload && payload !== '[DONE]') {
            let chunk: {
              error?: { code?: number; message?: string };
              choices?: Array<{
                finish_reason?: string | null;
                delta?: {
                  content?: string;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
              }>;
            } | null = null;
            try {
              chunk = JSON.parse(payload);
            } catch {
              chunk = null;
            }
            if (chunk?.error) {
              throw Object.assign(new Error('Mid-stream provider error'), {
                status:
                  typeof chunk.error.code === 'number'
                    ? chunk.error.code
                    : undefined,
              });
            }
            const firstChoice = chunk?.choices?.[0];
            if (firstChoice?.finish_reason === 'error') {
              throw new Error('Mid-stream provider error');
            }
            const delta = firstChoice?.delta;
            if (typeof delta?.content === 'string' && delta.content.length) {
              text += delta.content;
              onText(delta.content);
            }
            if (Array.isArray(delta?.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const i = typeof tc.index === 'number' ? tc.index : 0;
                while (calls.length <= i) {
                  calls.push({ id: '', name: '', args: '' });
                }
                if (tc.id) calls[i].id = tc.id;
                if (tc.function?.name) calls[i].name += tc.function.name;
                if (tc.function?.arguments)
                  calls[i].args += tc.function.arguments;
              }
            }
          }
        }
        idx = buf.indexOf('\n');
      }
    }
  } finally {
    reader.releaseLock();
  }
  return { text, calls: calls.filter((c) => c.name.length > 0) };
}

function endpointFor(model: LanguageModel): string {
  return model.provider === 'anthropic'
    ? `${model.baseURL}/messages`
    : `${model.baseURL}/chat/completions`;
}

export function runKeyAgent(options: {
  model: LanguageModel;
  providerLabel: string;
  prompt: string;
  tools: ToolDefinition[];
  call: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<ToolResult>;
  onEvent: (event: AgentEvent) => void;
  maxSteps?: number;
  /** Earlier turns with this site, so follow-ups make sense (like --resume). */
  history?: ModelMessage[];
  /** Called once a turn completes, with the conversation to keep. */
  onComplete?: (messages: ModelMessage[]) => void;
}): AgentHandle {
  const controller = new AbortController();
  let settled = false;
  const finish = (event: AgentEvent) => {
    if (settled) return;
    settled = true;
    options.onEvent(event);
  };

  const openaiTools = options.tools.map((def) => ({
    type: 'function',
    function: {
      name: def.name,
      description: def.description,
      parameters: def.inputSchema,
    },
  }));

  const conversation: ModelMessage[] = [
    ...(options.history ?? []),
    { role: 'user', content: options.prompt },
  ];
  const maxSteps = options.maxSteps ?? KEY_AGENT_MAX_STEPS;

  void (async () => {
    let reply = '';
    try {
      for (let step = 0; step < maxSteps; step += 1) {
        controller.signal.throwIfAborted();
        const url = endpointFor(options.model);
        const body =
          options.model.provider === 'anthropic'
            ? {
                model: options.model.model,
                max_tokens: 4096,
                messages: conversation.map((m) => ({
                  role: m.role === 'tool' ? 'user' : m.role,
                  content:
                    typeof m.content === 'string'
                      ? m.content
                      : JSON.stringify(m.content ?? ''),
                })),
                stream: true,
              }
            : {
                model: options.model.model,
                messages: conversation,
                stream: true,
                ...(openaiTools.length ? { tools: openaiTools } : {}),
              };

        const response = await options.model.fetch(url, {
          method: 'POST',
          headers: options.model.headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw Object.assign(new Error(`HTTP ${response.status}`), {
            status: response.status,
          });
        }

        const stepResult = await readOpenAiSse(
          response,
          controller.signal,
          (delta) => {
            if (settled) return;
            reply += delta;
            options.onEvent({ type: 'text', text: delta, delta: true });
          },
        );

        if (stepResult.calls.length === 0) {
          conversation.push({ role: 'assistant', content: stepResult.text });
          options.onComplete?.(trimHistory(conversation));
          finish({ type: 'done', text: reply });
          return;
        }

        conversation.push({
          role: 'assistant',
          content: stepResult.text || null,
          tool_calls: stepResult.calls.map((c, i) => ({
            id: c.id || `call_${step}_${i}`,
            type: 'function',
            function: { name: c.name, arguments: c.args || '{}' },
          })),
        });

        for (let i = 0; i < stepResult.calls.length; i += 1) {
          controller.signal.throwIfAborted();
          const tc = stepResult.calls[i];
          const callId = tc.id || `call_${step}_${i}`;
          let parsedArgs: Record<string, unknown> = {};
          try {
            const val = JSON.parse(tc.args || '{}');
            if (val && typeof val === 'object' && !Array.isArray(val)) {
              parsedArgs = val as Record<string, unknown>;
            }
          } catch {
            parsedArgs = {};
          }
          options.onEvent({
            type: 'tool',
            name: tc.name,
            ...(typeof parsedArgs.file === 'string'
              ? { paths: [parsedArgs.file] }
              : {}),
          });
          const toolResult = await options.call(
            tc.name,
            parsedArgs,
            controller.signal,
          );
          conversation.push({
            role: 'tool',
            tool_call_id: callId,
            content: toolResult.text,
          });
        }
      }

      options.onComplete?.(trimHistory(conversation));
      finish({ type: 'done', text: reply });
    } catch (error) {
      if (controller.signal.aborted) {
        finish({ type: 'error', text: 'Cancelled.' });
        return;
      }
      const failure = classifyAiFailure(error);
      console.error(`Key agent failed: ${failure}`);
      finish({
        type: 'error',
        text: aiFailureCopy(failure, options.providerLabel),
      });
    }
  })();

  return { cancel: () => controller.abort() };
}

/** One tiny request that proves the key, the model id and the route all work. */
export async function testModel(
  model: LanguageModel,
  providerLabel: string,
): Promise<{ ok: true } | { ok: false; failure: AiFailure; problem: string }> {
  try {
    const url = endpointFor(model);
    const body =
      model.provider === 'anthropic'
        ? {
            model: model.model,
            max_tokens: 16,
            messages: [
              { role: 'user', content: 'Reply with the single word: ready' },
            ],
          }
        : {
            model: model.model,
            max_tokens: 16,
            stream: false,
            messages: [
              { role: 'user', content: 'Reply with the single word: ready' },
            ],
          };

    const response = await model.fetch(url, {
      method: 'POST',
      headers: model.headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw Object.assign(new Error(`HTTP ${response.status}`), {
        status: response.status,
      });
    }
    return { ok: true };
  } catch (error) {
    const failure = classifyAiFailure(error);
    return {
      ok: false,
      failure,
      problem: aiFailureCopy(failure, providerLabel),
    };
  }
}
