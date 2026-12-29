import { useEffect, useRef, useState } from 'react';
import type { CauldronAiProvider, CauldronAiStatus } from '../cauldron-types';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';

const PROVIDERS: Array<{
  id: Exclude<CauldronAiProvider, 'anthropic'>;
  label: string;
  hint: string;
  modelPlaceholder: string;
  modelHint: string;
}> = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    hint: 'One key for models from Anthropic, OpenAI, Google and others.',
    modelPlaceholder: 'anthropic/claude-sonnet-5.6',
    modelHint:
      'Try anthropic/claude-sonnet-5.6, anthropic/claude-opus-5.6, openai/gpt-6.3-astra, or google/gemini-4-carbon.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    hint: 'GPT models.',
    modelPlaceholder: 'gpt-6.3-astra',
    modelHint: 'Try gpt-6.3-astra or gpt-6.2-sol.',
  },
  {
    id: 'ollama',
    label: 'Ollama (on this computer)',
    hint: 'Free and offline. Needs Ollama running; no key.',
    modelPlaceholder: 'qwen3',
    modelHint: 'Try qwen3 or llama3.2 (must be pulled in Ollama).',
  },
];

/**
 * Settings for the "Your AI key" agent. The key is handed to the Rust backend
 * (OS keychain) once and never comes back: this panel only learns whether one is saved.
 */
export function AiKeySettings({ disabled }: { disabled: boolean }) {
  const [status, setStatus] = useState<CauldronAiStatus | null>(null);
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  // Open until the person closes it, so a confirmation never vanishes on save.
  const [open, setOpen] = useState<boolean | null>(null);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const statusRef = useRef<CauldronAiStatus | null>(null);
  const modelRef = useRef('');
  const pendingModelSaveRef = useRef<{
    provider: CauldronAiProvider;
    model: string;
    promise: Promise<boolean>;
  } | null>(null);

  const commitStatus = (next: CauldronAiStatus, syncModelInput = true) => {
    statusRef.current = next;
    setStatus(next);
    if (syncModelInput) {
      modelRef.current = next.settings.model;
      setModel(next.settings.model);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    window.cauldron
      .aiStatus()
      .then((next) => {
        if (!active) return;
        setLoadError(null);
        commitStatus(next);
        setOpen(
          next.settings.provider === 'anthropic' ||
            !next.keys[next.settings.provider],
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          `Could not load AI key settings: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  if (!status) {
    if (!loadError) return null;
    return (
      <div className="ai-key-settings">
        <div className="ai-key-note bad" role="alert">
          {loadError}
        </div>
      </div>
    );
  }
  const provider = status.settings.provider;
  const isLegacyAnthropic = provider === 'anthropic';
  const info = PROVIDERS.find((item) => item.id === provider) ?? PROVIDERS[0];
  const takesKey = provider !== 'ollama';
  const saved = status.keys[provider];

  const apply = (
    result:
      | { ok: true; status: CauldronAiStatus }
      | { ok: false; problem: string },
    good?: string,
    syncModelInput = true,
  ) => {
    if (!mountedRef.current) return;
    if (result.ok) {
      commitStatus(result.status, syncModelInput);
      if (good) setNote({ text: good, good: true });
    } else setNote({ text: result.problem, good: false });
  };

  const flushModelSave = (
    targetProvider: CauldronAiProvider,
    rawModel: string,
    showSavedNote: boolean,
  ): Promise<boolean> => {
    const trimmed = rawModel.trim();
    const current = statusRef.current;
    if (!current || current.settings.provider !== targetProvider) {
      return Promise.resolve(false);
    }
    const existing = pendingModelSaveRef.current;
    if (
      existing &&
      existing.provider === targetProvider &&
      existing.model === trimmed
    ) {
      return existing.promise;
    }
    if (!existing && trimmed === current.settings.model) {
      return Promise.resolve(true);
    }

    const prior = existing?.promise ?? null;
    const promise = (async () => {
      try {
        if (prior) {
          await prior.catch(() => false);
        }
        if (
          !mountedRef.current ||
          statusRef.current?.settings.provider !== targetProvider
        ) {
          return false;
        }
        if (statusRef.current.settings.model === trimmed) {
          return true;
        }
        const result = await window.cauldron.aiSettings({
          provider: targetProvider,
          model: rawModel,
        });
        if (
          !mountedRef.current ||
          statusRef.current?.settings.provider !== targetProvider
        ) {
          return false;
        }
        if (result.ok) {
          const stillMatchesDraft = modelRef.current.trim() === trimmed;
          apply(
            result,
            showSavedNote && stillMatchesDraft ? 'Model saved.' : undefined,
            stillMatchesDraft,
          );
        } else {
          apply(result);
        }
        return result.ok;
      } catch (error: unknown) {
        console.error('Could not save model setting:', error);
        if (mountedRef.current) {
          setNote({
            text: error instanceof Error ? error.message : String(error),
            good: false,
          });
        }
        return false;
      }
    })();

    const entry = { provider: targetProvider, model: trimmed, promise };
    pendingModelSaveRef.current = entry;
    void promise.finally(() => {
      if (pendingModelSaveRef.current === entry) {
        pendingModelSaveRef.current = null;
      }
    });
    return promise;
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch (error: unknown) {
      if (mountedRef.current) {
        setNote({
          text: error instanceof Error ? error.message : String(error),
          good: false,
        });
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  return (
    <details
      className="ai-key-settings"
      open={open ?? (isLegacyAnthropic || !saved)}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {isLegacyAnthropic
          ? 'Legacy Anthropic settings · switch to OpenRouter'
          : `${info.label} · ${status.settings.model} · ${
              saved ? (takesKey ? 'key saved' : 'no key needed') : 'no key yet'
            }`}
      </summary>

      {isLegacyAnthropic ? (
        <>
          <p className="hint">
            Your saved settings still point to legacy Anthropic (
            <code>{status.settings.model}</code>). Direct Anthropic API keys are
            retired in favour of OpenRouter — or pick{' '}
            <strong>Claude Code</strong> in the agent menu. Nothing has been
            changed automatically.
          </p>
          <div className="ai-key-actions">
            <Button
              type="button"
              disabled={disabled || busy}
              onClick={() =>
                void run(async () =>
                  apply(
                    await window.cauldron.aiSettings({
                      provider: 'openrouter',
                      model: '',
                    }),
                    'Switched to OpenRouter defaults.',
                  ),
                )
              }
            >
              Switch to OpenRouter
            </Button>
            {status.keys.anthropic ? (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={disabled || busy}
                onClick={() =>
                  void run(async () =>
                    apply(
                      await window.cauldron.aiRemoveKey('anthropic'),
                      'Old Anthropic key removed.',
                    ),
                  )
                }
              >
                Remove old Anthropic key
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <label className="ai-key-field">
            <span>Provider</span>
            <Select
              value={provider}
              disabled={disabled || busy}
              onValueChange={(value) =>
                void run(async () =>
                  apply(
                    await window.cauldron.aiSettings({
                      provider: value,
                      model: '',
                    }),
                  ),
                )
              }
            >
              <SelectTrigger aria-label="AI provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROVIDERS.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <p className="hint">{info.hint}</p>

          <label className="ai-key-field">
            <span>Model</span>
            <Input
              aria-label="Model id"
              value={model}
              placeholder={info.modelPlaceholder}
              spellCheck={false}
              disabled={disabled || busy}
              onChange={(event) => {
                modelRef.current = event.target.value;
                setModel(event.target.value);
              }}
              onBlur={() => {
                // Do not set busy on blur, otherwise clicking Test directly from
                // the model input disables the button before its click fires.
                void flushModelSave(provider, model, true);
              }}
            />
          </label>
          <p className="hint">{info.modelHint}</p>

          {takesKey ? (
            <label className="ai-key-field">
              <span>Key</span>
              <Input
                aria-label={`${info.label} key`}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={key}
                placeholder={
                  saved ? 'Saved in your keychain' : 'Paste your key'
                }
                disabled={disabled || busy}
                onChange={(event) => setKey(event.target.value)}
              />
            </label>
          ) : null}

          <div className="ai-key-actions">
            {takesKey ? (
              <Button
                type="button"
                disabled={disabled || busy || !key.trim()}
                onClick={() =>
                  void run(async () => {
                    const result = await window.cauldron.aiSaveKey(
                      provider,
                      key,
                    );
                    if (result.ok) setKey('');
                    apply(result, 'Key saved in your keychain.');
                  })
                }
              >
                Save key
              </Button>
            ) : null}
            <Button
              variant="outline"
              type="button"
              disabled={disabled || busy || !saved}
              onClick={() =>
                void run(async () => {
                  const modelSaved = await flushModelSave(
                    provider,
                    model,
                    false,
                  );
                  if (!modelSaved) return;
                  const result = await window.cauldron.aiTest();
                  setNote(
                    result.ok
                      ? {
                          text: `${info.label} answered. Ready to go.`,
                          good: true,
                        }
                      : {
                          text: result.problem ?? 'The test failed.',
                          good: false,
                        },
                  );
                })
              }
            >
              {busy ? 'Working…' : 'Test'}
            </Button>
            {takesKey && saved ? (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                disabled={disabled || busy}
                onClick={() =>
                  void run(async () =>
                    apply(
                      await window.cauldron.aiRemoveKey(provider),
                      'Key removed.',
                    ),
                  )
                }
              >
                Remove key
              </Button>
            ) : null}
          </div>

          {!status.keychain && takesKey ? (
            <p className="notice bad">
              This computer has no keychain Cauldron can use, so keys cannot be
              saved.
            </p>
          ) : null}
        </>
      )}

      {note ? (
        <p className={`notice ${note.good ? 'good' : 'bad'}`} role="status">
          {note.text}
        </p>
      ) : null}
    </details>
  );
}
