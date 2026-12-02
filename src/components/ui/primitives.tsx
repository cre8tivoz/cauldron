import * as CollapsiblePrimitive from '@radix-ui/react-collapsible';
import { ChevronDownIcon } from '../Icons';
import { cn } from '../../lib/utils';

/**
 * Presentational primitives for Cauldron's panels. These are structural
 * divs-only components: the interactive machinery (focus management,
 * keyboard nav, escape handling) lives in the Radix-backed ./ui components.
 */

/** A full-width collapsible section header for inspector panels. */
export function PanelSection({
  title,
  defaultOpen = true,
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root> & {
  title: string;
  defaultOpen?: boolean;
}) {
  return (
    <CollapsiblePrimitive.Root
      defaultOpen={defaultOpen}
      className={cn('inspector-accordion-section', className)}
      {...props}
    >
      <CollapsiblePrimitive.Trigger
        className="group inspector-section-heading"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          fontSize: 11,
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--text)',
          marginBottom: 8,
          width: '100%',
        }}
      >
        {title}
        <ChevronDownIcon
          size={12}
          className="transition-transform group-data-[state=open]:rotate-180"
        />
      </CollapsiblePrimitive.Trigger>
      <CollapsiblePrimitive.Content>{children}</CollapsiblePrimitive.Content>
    </CollapsiblePrimitive.Root>
  );
}

/** An empty-state block: icon, one hint line, optional action. */
export function EmptyState({
  icon,
  hint,
  action,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  icon: React.ReactNode;
  hint: string;
  action?: React.ReactNode;
}) {
  return (
    <div className={cn('inspector-empty-state', className)} {...props}>
      <span className="inspector-empty-icon" aria-hidden="true">
        {icon}
      </span>
      <p className="hint">{hint}</p>
      {action}
    </div>
  );
}

/** A labeled property row. */
export function Row({
  label,
  htmlFor,
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  label: string;
  htmlFor?: string;
}) {
  return (
    <div className={cn('field inspector-prop-row', className)} {...props}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** A status pill with a colored dot, for the status bar. */
export function StatusPill({
  running,
  className,
  children,
  ...props
}: React.ComponentProps<'span'> & { running: boolean }) {
  return (
    <span className={cn('status-live', className)} {...props}>
      <span
        className={`status-dot ${running ? 'green' : 'muted'}`}
        aria-hidden="true"
      >
        {running ? '●' : '○'}
      </span>
      {children}
    </span>
  );
}
