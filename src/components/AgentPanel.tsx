import { useEffect, useRef, useState } from 'react';
import { Fragment } from 'react';
import {
  AGENT_TOOL_LABELS,
  type AgentStreamState,
  type AgentTool,
  type AgentTurn,
} from '../agent-stream';
import { AlertTriangle, CheckCircle2, File, Sparkles } from 'lucide-react';
import { AiKeySettings } from './AiKeySettings';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';

type Props = {
  site: CauldronSite | null;
  direction: CauldronDirectionSummary | null;
  onOpenDesign: () => void;
  selection?: CauldronSelection | null;
  tool: AgentTool;
  onToolChange: (tool: AgentTool) => void;
  runs: CauldronRun[];
  stream: AgentStreamState;
  onMessage: (message: string | null) => void;
  onRefreshRuns: () => Promise<void>;
  onSend: (
    tool: AgentTool,
    request: string,
  ) => Promise<{ ok: boolean; problem?: string }>;
  installingPackages?: boolean;
  onInstallMissingPackages?: () => Promise<{ ok: boolean; problem?: string }>;
};

/** One completed exchange: the prompt the person sent and the agent's reply. */
function TurnExchange({ turn }: { turn: AgentTurn }) {
  return (
    <div className="agent-turn">
      <div className="chat-bubble-user">
        <span className="bubble-avatar" aria-hidden="true">
          👤
        </span>
        <div className="bubble-content">
          <p>{turn.prompt}</p>
        </div>
      </div>
      {turn.lines.length > 0 ? (
        <div className="chat-bubble-agent">
          <div className="agent-bubble-header">
            <span className="agent-avatar" aria-hidden="true">
              <Sparkles size={14} />
            </span>
            <strong>Finished</strong>
          </div>
          <div className="agent-transcript-lines">
            {turn.lines.map((line, lineIndex) => (
              <div
                key={`${lineIndex}-${line.kind}`}
                className={`agent-line line-${line.kind}`}
              >
                {line.kind === 'tool' ? '✓ ' : ''}
                {line.text}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The conversational agent column: run Claude Code, Codex, or Hermes with the
 * selected element as context. Every job is rendered as a clean conversation
 * card with prompt bubbles, live progress, changed file pills, and run summary cards.
 */
const AGENT_STARTER_PROMPTS = [
  'Tighten hero spacing and typography',
  'Add a testimonials section',
  'Check mobile layout and contrast',
] as const;

export function AgentPanel({
  site,
  direction,
  onOpenDesign,
  selection,
  tool,
  onToolChange,
  runs,
  stream,
  onMessage,
  onRefreshRuns,
  onSend,
  installingPackages = false,
  onInstallMissingPackages,
}: Props) {
  const [request, setRequest] = useState('');
  const [showing, setShowing] = useState<string | null>(null);
  const transcript = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const prefillPrompt = (promptText: string) => {
    setRequest(promptText);
    composerRef.current?.focus();
  };

  const { turns, lines, running, activePrompt, message } = stream;

  // One chronological transcript: each run card renders its own exchange
  // right after it when the stream kept one.  arrives newest first
  // (RunStore.list reverses), so the transcript reverses it to read
  // oldest to newest, matching issue #84.
  const chronologicalRuns = [...runs].reverse();
  const spent = new Set<AgentTurn>();

  useEffect(() => {
    transcript.current?.scrollTo({ top: transcript.current.scrollHeight });
  }, [turns.length, lines, running]);

  const send = async () => {
    if (!site || request.trim() === '' || running) return;
    const promptText = request.trim();
    setRequest('');
    await onSend(tool, promptText);
  };

  const toggle = async (run: CauldronRun) => {
    const next = showing === run.id ? null : run.id;
    await window.cauldron.highlight(run.id, next !== null);
    setShowing(next);
  };

  const undoRun = async (run: CauldronRun) => {
    const result = await window.cauldron.undoRun(run.id);
    if (result.ok) {
      onMessage('Run undone.');
      await onRefreshRuns();
      return;
    }
    onMessage(
      result.clashes && result.clashes.length > 0
        ? `${result.problem} ${result.clashes.join(', ')}`
        : (result.problem ?? 'That run could not be undone.'),
    );
  };

  const openChangedPage = async (pageRoute: string) => {
    const result = await window.cauldron.openPreviewPage(pageRoute);
    if (!result.ok) {
      onMessage(result.problem ?? `Could not open ${pageRoute}.`);
    }
  };

  return (
    <div className="agent-column-container">
      {/* 1. Header & Active Direction Subheader */}
      <div className="agent-header-block">
        <div className="agent-header-row">
          <span className="agent-eyebrow">AGENT</span>
          <Select
            value={tool}
            onValueChange={(value) => onToolChange(value as AgentTool)}
            disabled={running}
          >
            <SelectTrigger size="sm" aria-label="Agent tool" className="w-auto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="claude">Claude Code</SelectItem>
              <SelectItem value="codex">Codex</SelectItem>
              <SelectItem value="hermes">Hermes</SelectItem>
              <SelectItem value="key">Your AI key</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {direction ? (
          <div className="agent-direction-subhead">
            <Tooltip hidePreview={false}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto justify-start px-0 py-0 text-[13px] font-normal text-foreground hover:bg-transparent hover:text-violet"
                  onClick={onOpenDesign}
                >
                  Building to <strong>{direction.name}</strong>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Change design direction</TooltipContent>
            </Tooltip>
            <span className="agent-direction-fonts">
              {direction.fonts.display} · {direction.fonts.body}
            </span>
          </div>
        ) : (
          <div className="agent-direction-subhead">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto justify-start px-0 py-0 text-[13px] font-normal text-foreground hover:bg-transparent hover:text-violet"
              onClick={onOpenDesign}
            >
              Choose a design direction
            </Button>
          </div>
        )}
        {tool === 'key' ? <AiKeySettings disabled={running} /> : null}
      </div>

      {/* 2. Unified Conversation & Run Stream */}
      <div
        className="agent-stream-pane pane-body"
        ref={transcript}
        aria-live="polite"
      >
        {!site ? <p className="hint">Open a site to work on it.</p> : null}

        {message ? (
          <div className="notice" role="status">
            {message}
          </div>
        ) : null}

        {/* Existing Runs list rendered as conversational cards */}
        <div className="runs-section">
          {runs.length === 0 &&
          turns.length === 0 &&
          !running &&
          !activePrompt ? (
            <div className="agent-welcome-card">
              <span className="welcome-sparkle">✳</span>
              <h4>Ask Cauldron’s Agent</h4>
              <p>
                Describe what to refine, adjust typography or add new sections.
                Changes are checked after each run. You can undo a run unless
                its files were later changed outside the run.
              </p>
              {site && direction ? (
                <div
                  className="agent-starter-chips"
                  role="group"
                  aria-label="Suggested prompts"
                >
                  {AGENT_STARTER_PROMPTS.map((suggestion) => (
                    <Button
                      key={suggestion}
                      variant="outline"
                      size="sm"
                      className="justify-start"
                      onClick={() => prefillPrompt(suggestion)}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {chronologicalRuns.map((run) => {
            const pairedTurn = turns.find(
              (turn) => turn.prompt === run.prompt && !spent.has(turn),
            );
            if (pairedTurn) spent.add(pairedTurn);
            const hasClashes = run.problems && run.problems.length > 0;
            const isFailed = run.status === 'failed' || hasClashes;
            const deletedFiles = new Set(run.deletedFiles ?? []);
            const cssChanges = run.cssChanges ?? [];
            const otherPages = run.otherPages ?? [];
            const backupMissing =
              run.files.length > 0 &&
              !run.note.includes('Undone.') &&
              run.undoAvailable === false;
            const undoDisabled =
              (run.status !== 'finished' && run.status !== 'failed') ||
              run.files.length === 0 ||
              run.note.includes('Undone.') ||
              backupMissing;

            return (
              <Fragment key={run.id}>
                <div className={`run-card ${isFailed ? 'run-card-error' : ''}`}>
                  {/* Run summary badge */}
                  <div className="run-card-header">
                    <span className="run-status-icon">
                      {isFailed ? (
                        <AlertTriangle size={16} color="var(--danger)" />
                      ) : (
                        <CheckCircle2 size={16} color="#38a169" />
                      )}
                    </span>
                    <div className="run-title-group">
                      <strong>
                        {run.note ||
                          `${AGENT_TOOL_LABELS[run.tool as AgentTool] || run.tool} run`}
                      </strong>
                      <span className="run-meta-text">
                        {run.status} · {run.files.length} file
                        {run.files.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>

                  {hasClashes ? (
                    <div className="notice bad" role="alert">
                      <strong>Problems encountered:</strong>
                      <ul>
                        {run.problems?.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {run.directEdits && run.directEdits.length > 0 ? (
                    <div className="notice" role="status">
                      Edited outside Cauldron’s checked actions (
                      <span className="mono">{run.directEdits.join(', ')}</span>
                      ) — stale-file guards were skipped for{' '}
                      {run.directEdits.length === 1
                        ? 'that file'
                        : 'those files'}
                      .
                    </div>
                  ) : null}

                  {/* Changed file pills (including deleted whole files) */}
                  {run.files.length > 0 ? (
                    <div className="run-file-pills">
                      {run.files.map((file) => (
                        <span
                          key={file}
                          className={`file-pill${deletedFiles.has(file) ? ' file-pill-removed' : ''}`}
                        >
                          <File size={13} />
                          {deletedFiles.has(file) ? (
                            <span>Deleted:</span>
                          ) : null}
                          <span className="mono">{file}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {/* Highlighted removed elements */}
                  {run.highlighted.some((item) => item.removed) ? (
                    <ul className="hint removed-elements-list">
                      {run.highlighted
                        .filter((item) => item.removed)
                        .map((item, index) => (
                          <li key={`${item.file}:${item.loc}:${index}`}>
                            {item.label}
                          </li>
                        ))}
                    </ul>
                  ) : null}

                  {/* Stylesheet and Astro CSS rule changes */}
                  {cssChanges.length > 0 ? (
                    <ul className="hint run-css-changes-list">
                      {cssChanges.map((change, index) => (
                        <li key={`${change.file}:${change.selector}:${index}`}>
                          <span className="mono">{change.file}</span> ·{' '}
                          <code className="mono">{change.selector}</code> (
                          {change.status})
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {/* Other changed pages with quick open buttons */}
                  {otherPages.length > 0 ? (
                    <div className="run-other-pages">
                      <span className="run-meta-text">
                        Other pages changed:
                      </span>
                      {otherPages.map((entry) => (
                        <Button
                          key={entry.page}
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => void openChangedPage(entry.page)}
                        >
                          Open {entry.page}
                        </Button>
                      ))}
                    </div>
                  ) : null}

                  {/* Missing packages action */}
                  {site?.missingPackages && site.missingPackages.length > 0 ? (
                    <div className="notice-actions" style={{ marginBottom: 6 }}>
                      <Button
                        type="button"
                        disabled={installingPackages}
                        onClick={async () => {
                          if (!onInstallMissingPackages) return;
                          const result = await onInstallMissingPackages();
                          if (!result.ok && result.problem) {
                            onMessage(result.problem);
                          }
                        }}
                      >
                        {installingPackages
                          ? 'Installing…'
                          : `Install missing packages (${site.missingPackages.join(', ')})`}
                      </Button>
                    </div>
                  ) : null}

                  {/* Action buttons */}
                  <div className="run-actions-row">
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => void toggle(run)}
                      aria-pressed={showing === run.id}
                      disabled={run.highlighted.length === 0}
                    >
                      {showing === run.id ? 'Hide changes' : 'Show changes'}
                    </Button>
                    {backupMissing ? (
                      <Tooltip hidePreview={false}>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button
                              variant="ghost"
                              size="sm"
                              type="button"
                              onClick={() => void undoRun(run)}
                              disabled={undoDisabled}
                            >
                              Undo this run
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          Pre-run backup is not available for this run.
                        </TooltipContent>
                      </Tooltip>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => void undoRun(run)}
                        disabled={undoDisabled}
                      >
                        Undo this run
                      </Button>
                    )}
                  </div>
                </div>
                {pairedTurn ? <TurnExchange turn={pairedTurn} /> : null}
              </Fragment>
            );
          })}
        </div>
        {/* Exchanges whose run card has not rendered yet (or that never
            produced a run) still belong at the end of the transcript. */}
        {turns
          .filter((turn) => !spent.has(turn))
          .map((turn, index) => (
            <TurnExchange key={`turn-${index}`} turn={turn} />
          ))}

        {/* Live / Active run output */}
        {activePrompt ? (
          <div className="chat-bubble-user">
            <span className="bubble-avatar" aria-hidden="true">
              👤
            </span>
            <div className="bubble-content">
              <p>{activePrompt}</p>
            </div>
          </div>
        ) : null}

        {running || lines.length > 0 ? (
          <div className="chat-bubble-agent">
            <div className="agent-bubble-header">
              <span className="agent-avatar" aria-hidden="true">
                <Sparkles size={14} />
              </span>
              <strong>{AGENT_TOOL_LABELS[tool] || 'Agent'}</strong>
              <span className="agent-state-pill">
                {running ? 'Thinking…' : 'Finished'}
              </span>
            </div>

            <div className="agent-transcript-lines">
              {lines.map((line, index) => (
                <div
                  key={`${index}-${line.kind}`}
                  className={`agent-line line-${line.kind}`}
                >
                  {line.kind === 'tool' ? '✓ ' : ''}
                  {line.text}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* 3. Docked Bottom Composer */}
      <div className="agent-docked-composer">
        {selection ? (
          <div className="composer-context-chip">
            <span className="mono">
              &lt;{selection.name}&gt; · {selection.file.split('/').pop()}
            </span>
          </div>
        ) : null}

        <label htmlFor="agent-request" className="composer-label">
          Ask for something
        </label>
        <Textarea
          ref={composerRef}
          id="agent-request"
          rows={3}
          className="resize-none"
          value={request}
          onChange={(event) => setRequest(event.target.value)}
          placeholder="Ask for something"
          disabled={!direction || running}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void send();
            }
          }}
        />

        <div className="composer-actions-bar">
          {running ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void window.cauldron.agentCancel()}
            >
              Cancel
            </Button>
          ) : null}
          <span className="spacer" />
          <Button
            onClick={() => void send()}
            disabled={!direction || running || request.trim() === ''}
          >
            <span aria-hidden="true">➤</span>
            <span>{running ? 'Working…' : 'Send to agent'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
