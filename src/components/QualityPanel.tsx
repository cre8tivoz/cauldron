import { useState } from 'react';
import {
  AGENT_TOOL_LABELS,
  AGENT_TOOL_ORDER,
  type AgentTool,
} from '../agent-stream';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Play,
  Send,
} from 'lucide-react';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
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
  onBack: () => void;
  onOpenDesign: () => void;
  tool: AgentTool;
  onToolChange: (tool: AgentTool) => void;
  agentRunning: boolean;
  onSendToAgent: (
    tool: AgentTool,
    request: string,
  ) => Promise<{ ok: boolean; problem?: string }>;
};

/**
 * Quality Report:
 * 2-column split layout (N to fix warning rows, tinted with an even border, + expanded Passing checks
 * with checkmark icons on left; Measured table + Design direction swatch card on right).
 */
export function QualityPanel({
  site,
  direction,
  onBack,
  onOpenDesign,
  tool,
  onToolChange,
  agentRunning,
  onSendToAgent,
}: Props) {
  const [report, setReport] = useState<QualityReport | null>(null);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [passesOpen, setPassesOpen] = useState(true);

  const run = async () => {
    setRunning(true);
    setMessage(null);
    try {
      const result = await window.cauldron.qualityRun({});
      setReport(result);
      if (!result.built)
        setMessage(
          'The site does not build, so there is nothing to measure yet.',
        );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const sendFeedback = async () => {
    if (feedback.trim() === '' || agentRunning) return;
    const result = await onSendToAgent(tool, feedback.trim());
    const label = AGENT_TOOL_LABELS[tool] ?? tool;
    setMessage(
      result.ok
        ? `Sent to ${label}. Watch the Agent column on the left for progress, then run the checks again.`
        : (result.problem ?? 'The agent could not start.'),
    );
  };

  const failures =
    report?.findings.filter(
      (finding) => finding.kind === 'measured' && finding.status === 'fail',
    ) ?? [];
  const unverified =
    report?.findings.filter((finding) => finding.kind === 'failure') ?? [];
  const opinions =
    report?.findings.filter((finding) => finding.kind === 'opinion') ?? [];
  const passes =
    report?.findings.filter(
      (finding) => finding.kind === 'measured' && finding.status === 'pass',
    ) ?? [];

  const changeResults = [...failures, ...unverified].filter(
    (finding) => finding.scope === 'change',
  );
  const siteResults = [...failures, ...unverified].filter(
    (finding) => finding.scope !== 'change',
  );

  const renderFailingRow = (finding: QualityFinding) => (
    <div className="notice bad quality-failure-card" key={finding.id}>
      <div className="failure-card-left">
        <AlertTriangle size={18} color="var(--danger)" />
        <div className="failure-title-group">
          <strong className="failure-label">{finding.label}</strong>
          <span className="failure-loc">
            {finding.page ? ` / ${finding.page}` : ''}
            {finding.width ? ` at ${finding.width}px` : ''}
          </span>
        </div>
      </div>
      <div className="failure-card-right hint">{finding.detail}</div>
    </div>
  );

  const directionSwatches = direction?.colours
    ? Object.entries(direction.colours).slice(0, 5)
    : [];

  return (
    <div
      className="pane-body quality-panel-container"
      style={{ overflowY: 'auto', padding: 24 }}
    >
      {/* Top Header & Subheader Bar */}
      <div className="quality-header-bar">
        <div className="quality-title-group">
          <h2 className="quality-heading">Quality</h2>
          <span className="quality-subtitle">
            Checks the real Astro build, page metadata, and design taste rules.
          </span>
          <div className="quality-context-line">
            <span className="quality-site-page">
              {site ? `${site.name} / all pages` : 'No site open'}
            </span>
            <span className="quality-divider" aria-hidden="true">
              ·
            </span>
            <span className="quality-direction-pairing">
              {direction
                ? `${direction.name} · ${direction.fonts.display} + ${direction.fonts.body}`
                : 'No direction chosen'}
            </span>
          </div>
        </div>

        <div className="quality-header-actions">
          <Button
            size="lg"
            type="button"
            onClick={() => void run()}
            disabled={!site || running}
          >
            <Play size={14} aria-hidden="true" />
            <span>{running ? 'Checking…' : 'Run the checks'}</span>
          </Button>
          <Button variant="ghost" size="sm" type="button" onClick={onBack}>
            ← Back to Editor
          </Button>
        </div>
      </div>

      {!site ? (
        <p className="hint" style={{ marginTop: 12 }}>
          Open a site first.
        </p>
      ) : null}

      {!direction && site ? (
        <div className="notice" style={{ marginTop: 12 }}>
          No design direction is set, so type, font and taste checks are
          skipped.
          <div className="notice-actions">
            <Button variant="outline" type="button" onClick={onOpenDesign}>
              Choose a direction
            </Button>
          </div>
        </div>
      ) : null}

      {report && !report.built ? (
        <div className="notice bad" role="alert" style={{ marginTop: 12 }}>
          <strong>
            The site does not build, so there is nothing to measure yet.
          </strong>
          {report.buildLog ? (
            <pre
              className="build-log mono"
              style={{
                marginTop: 8,
                padding: 8,
                background: 'rgba(0, 0, 0, 0.2)',
                borderRadius: 4,
                overflowX: 'auto',
                fontSize: 11,
                lineHeight: 1.4,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                maxHeight: 280,
              }}
            >
              {report.buildLog}
            </pre>
          ) : null}
        </div>
      ) : null}

      {message ? (
        <div className="notice" role="status" style={{ marginTop: 12 }}>
          {message}
        </div>
      ) : null}

      {/* 2-Column Split Body */}
      {report ? (
        <div className="quality-split-layout">
          {/* Left Column: N to fix + Passing checks + Feedback */}
          <div className="quality-main-column">
            {/* N to fix Section */}
            <div className="quality-section-block">
              <h3 className="quality-section-heading">
                {failures.length === 0
                  ? unverified.length
                    ? unverified.length === 1
                      ? '1 check was not run'
                      : `${unverified.length} checks could not run`
                    : 'Everything measured passes'
                  : `${failures.length} to fix`}
              </h3>

              {changeResults.length > 0 ? (
                <div className="quality-failures-group">
                  <h4 className="failures-scope-title">
                    The agent&rsquo;s changes
                  </h4>
                  {changeResults.map(renderFailingRow)}
                </div>
              ) : null}

              {siteResults.length > 0 ? (
                <div className="quality-failures-group">
                  <h4 className="failures-scope-title">The whole site</h4>
                  {siteResults.map(renderFailingRow)}
                </div>
              ) : null}
            </div>

            {/* Passing checks Section (expanded by default) */}
            <div className="quality-section-block">
              <details
                open={passesOpen}
                onToggle={(e) =>
                  setPassesOpen((e.target as HTMLDetailsElement).open)
                }
                className="passing-checks-details"
              >
                <summary className="passing-checks-summary">
                  <ChevronDown size={12} />
                  <strong>Passing checks</strong>
                </summary>

                <ul className="hint passing-checks-list">
                  {passes.map((finding) => (
                    <li key={finding.id} className="passing-check-row">
                      <CheckCircle2 size={16} color="var(--ok)" />
                      <span className="passing-check-text">
                        <strong>{finding.label}</strong>
                        {finding.page ? ` · ${finding.page}` : ''}
                        {finding.width ? ` at ${finding.width}px` : ''} —{' '}
                        {finding.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
              <p className="hint" style={{ marginTop: 6, fontSize: 11 }}>
                Measured results describe this build.
              </p>
            </div>

            {/* Opinions if any */}
            {opinions.length > 0 ? (
              <div className="quality-section-block">
                <h3 className="quality-section-heading">Design opinions</h3>
                <p className="hint" style={{ marginTop: 0 }}>
                  Judgements, not measurements. Nothing here is a pass or a
                  fail.
                </p>
                {opinions.map((finding) => (
                  <div
                    className="notice"
                    key={finding.id}
                    style={{ marginBottom: 8 }}
                  >
                    <strong>{finding.label}</strong>
                    {finding.page ? ` · ${finding.page}` : ''}
                    <div className="hint">{finding.detail}</div>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Feedback for the agent */}
            <div className="quality-feedback-card">
              <h3 className="quality-feedback-title">Feedback for the agent</h3>
              <p className="quality-feedback-subtitle">
                In plain English — “tighter spacing”, “make the header bolder”.
              </p>

              <div className="my-3">
                <Textarea
                  id="quality-feedback"
                  rows={3}
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                  placeholder={
                    direction
                      ? `Fix the navigation overflow at 375px and add useful alt text to the hero photograph. Keep the ${direction.name} design direction.`
                      : 'Fix the navigation overflow at 375px and add useful alt text to the hero photograph.'
                  }
                  className="resize-y"
                />
              </div>

              <div className="quality-feedback-actions-row">
                <Button
                  type="button"
                  onClick={() => void sendFeedback()}
                  disabled={agentRunning || !feedback.trim()}
                >
                  <Send size={14} aria-hidden="true" />
                  <span>Send to the agent</span>
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() =>
                    setFeedback(
                      failures.length === 0
                        ? 'Look over the page and improve anything that feels generic.'
                        : `Please fix these measured problems, one at a time: ${failures
                            .map(
                              (finding) =>
                                `${finding.label} (${finding.detail})`,
                            )
                            .join('; ')}`,
                    )
                  }
                >
                  Use the failing checks
                </Button>

                <Select
                  value={tool}
                  onValueChange={(value) => onToolChange(value as AgentTool)}
                  disabled={agentRunning}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label="Agent to apply the feedback"
                    className="w-auto"
                  >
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

                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => void run()}
                  disabled={running}
                >
                  Run the checks again
                </Button>
              </div>
            </div>
          </div>

          {/* Right Column: Measured Table + Design direction Card */}
          <aside className="quality-sidebar-column">
            {/* Measured Summary Table */}
            <div className="quality-sidebar-card">
              <h3 className="sidebar-card-title">Measured</h3>
              <table className="measured-summary-table">
                <tbody>
                  {report.measured.map((item) => (
                    <tr key={item.label} className="measured-table-row">
                      <td className="measured-row-label">{item.label}</td>
                      <td className="measured-row-value mono">{item.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Design direction Card */}
            {direction ? (
              <div className="quality-sidebar-card design-direction-summary-card">
                <h3 className="sidebar-card-title">Design direction</h3>
                <div className="quality-direction-swatches-row">
                  {directionSwatches.map(([name, value]) => (
                    <span
                      key={name}
                      title={`${name}: ${value}`}
                      className="quality-direction-swatch"
                      style={{ background: value }}
                    />
                  ))}
                </div>
                <strong className="quality-direction-card-title">
                  {direction.name}
                </strong>
                <p className="quality-direction-card-desc">
                  {direction.character}
                </p>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
