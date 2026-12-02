import { useId, useState, type ReactNode } from 'react';

function Chevron() {
  return (
    <svg
      className="ui-panel-section__chevron"
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Row({
  label,
  children,
  trailing,
  modified = false,
}: {
  label: string;
  children: ReactNode;
  trailing?: ReactNode;
  modified?: boolean;
}) {
  return (
    <div className={modified ? 'ui-row ui-row--modified' : 'ui-row'}>
      <span className="ui-row__label" title={label}>
        {label}
      </span>
      <div className="ui-row__control">{children}</div>
      {trailing ? <div className="ui-row__trailing">{trailing}</div> : null}
    </div>
  );
}

export function PanelSection({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = `${useId()}-body`;
  return (
    <section className="ui-panel-section" data-open={open}>
      <button
        type="button"
        className="ui-panel-section__head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((value) => !value)}
      >
        <Chevron />
        <span>{title}</span>
      </button>
      <div className="ui-panel-section__body" id={bodyId}>
        <div className="ui-panel-section__inner" inert={!open}>
          {children}
        </div>
      </div>
    </section>
  );
}

export function EmptyState({
  icon,
  children,
  action,
}: {
  icon?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="ui-empty">
      {icon ? (
        <span className="ui-empty__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className="ui-empty__text">{children}</p>
      {action}
    </div>
  );
}

export function StatusPill({
  tone = 'off',
  children,
}: {
  tone?: 'live' | 'off';
  children: ReactNode;
}) {
  return (
    <span className="ui-status-pill" data-tone={tone}>
      <span className="ui-status-pill__dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function CountBadge({
  count,
  tone = 'neutral',
  label,
}: {
  count: number;
  tone?: 'neutral' | 'accent';
  label?: string;
}) {
  if (count <= 0) return null;
  return (
    <span className="ui-count-badge" data-tone={tone} aria-label={label}>
      {count}
    </span>
  );
}

export function Metadata({ children }: { children: ReactNode }) {
  return <span className="ui-meta">{children}</span>;
}
