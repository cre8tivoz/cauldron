import { Fragment, useRef, useState } from 'react';
import {
  AGENT_TOOL_LABELS,
  AGENT_TOOL_ORDER,
  agentToolLabel,
  type AgentStreamLine,
  type AgentStreamState,
  type AgentTool,
  type AgentTurn,
} from '../agent-stream';
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  File,
  Sparkles,
} from 'lucide-react';
import { AiKeySettings } from './AiKeySettings';
import { HermesSetupNotice } from './HermesSetupNotice';
import { Button } from './ui/button';
import {
  Bubble,
  Marker,
  Message,
  MessageAvatar,
  MessageHeader,
  MessageScroller,
  StreamingMarkdown,
  ToolTrace,
  type ToolTraceStep,
} from './ui/chat';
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

type RenderSegment =
  | { kind: 'trace'; steps: ToolTraceStep[] }
  | { kind: 'agent'; text: string }
  | { kind: 'error'; text: string };

/** Groups contiguous status/tool steps into collapsible traces between markdown blocks. */
function segmentLines(lines: AgentStreamLine[]): RenderSegment[] {
  const segments: RenderSegment[] = [];
  for (const line of lines) {
    if (line.kind === 'tool' || line.kind === 'status') {
      const prev = segments.at(-1);
      const step: ToolTraceStep = {
        kind: line.kind,
        text: line.text,
        ...(line.paths ? { paths: line.paths } : {}),
      };
      if (prev && prev.kind === 'trace') {
        prev.steps.push(step);
      } else {
        segments.push({ kind: 'trace', steps: [step] });
      }
    } else if (line.kind === 'agent') {
      const prev = segments.at(-1);
      if (prev && prev.kind === 'agent') {
        prev.text = `${prev.text}\n\n${line.text}`;
      } else {
        segments.push({ kind: 'agent', text: line.text });
      }
    } else {
      segments.push({ kind: 'error', text: line.text });
    }
  }
  return segments;
}

function AssistantStreamContent({
  lines,
  streaming,
}: {
  lines: AgentStreamLine[];
  streaming: boolean;
}) {
  const segments = segmentLines(lines);
  if (segments.length === 0) {
    return streaming ? <Marker shimmer>Thinking…</Marker> : null;
  }

  let lastAgentIdx = -1;
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i].kind === 'agent') {
      lastAgentIdx = i;
      break;
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      {segments.map((seg, index) => {
        if (seg.kind === 'trace') {
          return (
            <ToolTrace
              key={`trace-${index}`}
              steps={seg.steps}
              streaming={streaming && index === segments.length - 1}
              defaultOpen={streaming}
            />
          );
        }
        if (seg.kind === 'error') {
          return (
            <Marker key={`err-${index}`} tone="error">
              {seg.text}
            </Marker>
          );
        }
        return (
          <StreamingMarkdown
            key={`md-${index}`}
            content={seg.text}
            streaming={streaming && index === lastAgentIdx}
          />
        );
      })}
    </div>
  );
}

/** One completed exchange: the prompt the person sent and the agent's reply. */
function TurnExchange({ turn }: { turn: AgentTurn }) {
  return (
    <div className="flex flex-col gap-2.5">
      <Message from="user">
        <Bubble variant="user" className="flex items-start gap-2.5">
          <MessageAvatar from="user" className="mt-0.5" />
          <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] leading-[1.45] text-foreground">
            {turn.prompt}
          </p>
        </Bubble>
      </Message>
      {turn.lines.length > 0 ? (
        <Message from="assistant">
          <Bubble variant="assistant" className="flex flex-col gap-2">
            <MessageHeader>
              <MessageAvatar from="assistant" />
              <span>Reply</span>
              <Marker className="ml-auto">Finished</Marker>
            </MessageHeader>
            <AssistantStreamContent lines={turn.lines} streaming={false} />
          </Bubble>
        </Message>
      ) : null}
    </div>
  );
}

/**
 * The conversational agent column: run Antigravity, Codex, Hermes, OpenRouter/BYOK,
 * or Claude Code with the selected element as context.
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
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const prefillPrompt = (promptText: string) => {
    setRequest(promptText);
    composerRef.current?.focus();
  };

  const { turns, lines, running, activePrompt, message } = stream;

  // One chronological transcript: each run card renders its own exchange
  // right after it when the stream kept one. `runs` arrives newest first
  // (RunStore.list reverses), so the transcript reverses it to read
  // oldest to newest, matching issue #84.
  const chronologicalRuns = [...runs].reverse();
  const spent = new Set<AgentTurn>();

  const streamFollowKey = `${turns.length}:${lines.length}:${lines.at(-1)?.text.length ?? 0}:${running ? 1 : 0}`;
  const streamResetKey = stream.requestNonce;

  const send = async () => {
    if (!site || request.trim() === '' || running) return;
    const promptText = request.trim();
    setRequest('');
    const outcome = await onSend(tool, promptText);
    if (!outcome.ok) {
      setRequest((current) => (current === '' ? promptText : current));
    }
  };

  const toggle = async (run: CauldronRun) => {
    const next = showing === run.id ? null : run.id;
    try {
      const ok = await window.cauldron.highlight(run.id, next !== null);
      if (!ok) {
        console.error(`[agent] Highlight returned false for run ${run.id}.`);
        onMessage('Could not highlight changes for that run.');
        return;
      }
      setShowing(next);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error(`[agent] Highlight failed for run ${run.id}:`, error);
      onMessage(`Could not highlight changes: ${msg}`);
    }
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
              {AGENT_TOOL_ORDER.map((item) => (
                <SelectItem key={item} value={item}>
                  {AGENT_TOOL_LABELS[item]}
                </SelectItem>
              ))}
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
        {tool === 'hermes' ? <HermesSetupNotice disabled={running} /> : null}
      </div>

      {/* 2. Unified Conversation & Run Stream */}
      <MessageScroller
        className="pane-body"
        aria-live="polite"
        followKey={streamFollowKey}
        resetKey={streamResetKey}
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
              <Sparkles
                className="mx-auto mb-2 size-5 text-violet"
                aria-hidden="true"
              />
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
            const pairedTurn =
              turns.find((turn) => turn.runId === run.id && !spent.has(turn)) ??
              turns.find(
                (turn) =>
                  !turn.runId && turn.prompt === run.prompt && !spent.has(turn),
              );
            if (pairedTurn) spent.add(pairedTurn);
            const hasClashes = run.problems && run.problems.length > 0;
            const isFailed = run.status === 'failed' || hasClashes;
            const presentFiles = run.files ?? [];
            const seenFiles = new Set(presentFiles);
            const deletedFilesList = (run.deletedFiles ?? []).filter(
              (f) => !seenFiles.has(f),
            );
            const allFiles = [...presentFiles, ...deletedFilesList];
            const deletedFiles = new Set(run.deletedFiles ?? []);
            const cssChanges = run.cssChanges ?? [];
            const otherPages = run.otherPages ?? [];
            const isUndone =
              run.note === 'Undone.' || run.note.endsWith(' Undone.');
            const backupMissing =
              allFiles.length > 0 && !isUndone && run.undoAvailable === false;
            const undoDisabled =
              (run.status !== 'finished' && run.status !== 'failed') ||
              allFiles.length === 0 ||
              isUndone ||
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
                        {run.note || `${agentToolLabel(run.tool)} run`}
                      </strong>
                      <span className="run-meta-text">
                        {run.status} · {allFiles.length} file
                        {allFiles.length === 1 ? '' : 's'}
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
                  {allFiles.length > 0 ? (
                    <div className="run-file-pills">
                      {allFiles.map((file) => (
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
                      disabled={!run.highlighted.some((item) => !item.removed)}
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
          <Message from="user">
            <Bubble variant="user" className="flex items-start gap-2.5">
              <MessageAvatar from="user" className="mt-0.5" />
              <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap break-words text-[13px] leading-[1.45] text-foreground">
                {activePrompt}
              </p>
            </Bubble>
          </Message>
        ) : null}

        {running || lines.length > 0 ? (
          <Message from="assistant">
            <Bubble variant="assistant" className="flex flex-col gap-2">
              <MessageHeader>
                <MessageAvatar from="assistant" />
                <span>{AGENT_TOOL_LABELS[tool] || 'Agent'}</span>
                <Marker shimmer={running} className="ml-auto">
                  {running ? 'Thinking…' : 'Finished'}
                </Marker>
              </MessageHeader>
              <AssistantStreamContent lines={lines} streaming={running} />
            </Bubble>
          </Message>
        ) : null}
      </MessageScroller>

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
            <ArrowUp className="size-3.5" aria-hidden="true" />
            <span>{running ? 'Working…' : 'Send to agent'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
