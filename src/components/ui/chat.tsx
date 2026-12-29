import {
  Fragment,
  type ComponentProps,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Collapsible from '@radix-ui/react-collapsible';
import {
  AlertCircle,
  ArrowDown,
  Check,
  ChevronRight,
  Copy,
  Sparkles,
  User,
  Wrench,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './button';

const STICK_THRESHOLD_PX = 48;

export interface MessageScrollerProps extends ComponentProps<'div'> {
  /** Signal that changes when streamed output grows or a new turn begins. */
  followKey?: unknown;
  /** Signal that resets stick-to-bottom when the user sends a new prompt. */
  resetKey?: unknown;
}

/**
 * Shadcn-style conversation scroll container (`MessageScroller` pattern):
 * - Auto-follows streamed replies while pinned near the bottom.
 * - Respects manual upward scrolling so reading earlier messages never jumps.
 * - Surfaces a clean "Jump to latest" button when detached from the bottom.
 */
export function MessageScroller({
  className,
  children,
  followKey,
  resetKey,
  ...props
}: MessageScrollerProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);
  const [detached, setDetached] = useState(false);

  const isNearBottom = useCallback((el: HTMLDivElement): boolean => {
    return (
      el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_THRESHOLD_PX
    );
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = viewportRef.current;
    if (!el) return;
    pinnedRef.current = true;
    setDetached(false);
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const handleScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const pinned = isNearBottom(el);
    pinnedRef.current = pinned;
    setDetached(!pinned);
  }, [isNearBottom]);

  // Re-pin when the user submits a new prompt.
  useEffect(() => {
    scrollToBottom('auto');
  }, [resetKey, scrollToBottom]);

  // Follow streamed updates only while pinned.
  useEffect(() => {
    if (pinnedRef.current) {
      const el = viewportRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
      }
    }
  }, [followKey]);

  // Also follow intrinsic content growth (code blocks, expanded sections).
  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (pinnedRef.current && viewportRef.current) {
        viewportRef.current.scrollTo({
          top: viewportRef.current.scrollHeight,
          behavior: 'auto',
        });
      }
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      data-slot="message-scroller-shell"
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <div
        ref={viewportRef}
        data-slot="message-scroller"
        onScroll={handleScroll}
        className={cn(
          'scroll-fade min-h-0 flex-1 overflow-y-auto px-[14px] py-[14px]',
          className,
        )}
        {...props}
      >
        <div
          ref={contentRef}
          data-slot="message-scroller-content"
          className="flex flex-col gap-[14px]"
        >
          {children}
        </div>
      </div>

      {detached ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => scrollToBottom('smooth')}
            className="pointer-events-auto h-7 gap-1.5 bg-background/95 px-2.5 text-[11.5px] shadow-sm backdrop-blur-sm"
            aria-label="Jump to latest message"
          >
            <ArrowDown className="size-3.5" aria-hidden="true" />
            <span>Latest</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export interface MessageProps extends ComponentProps<'article'> {
  from: 'user' | 'assistant';
}

/** A single message row in the conversation transcript. */
export function Message({ from, className, children, ...props }: MessageProps) {
  return (
    <article
      data-slot="message"
      data-from={from}
      className={cn('flex flex-col gap-1.5', className)}
      {...props}
    >
      {children}
    </article>
  );
}

export interface MessageAvatarProps extends ComponentProps<'span'> {
  from: 'user' | 'assistant';
}

/** Crisp Lucide avatar badge for user or assistant messages (no emoji fallbacks). */
export function MessageAvatar({
  from,
  className,
  ...props
}: MessageAvatarProps) {
  return (
    <span
      data-slot="message-avatar"
      aria-hidden="true"
      className={cn(
        'inline-flex size-5 shrink-0 items-center justify-center rounded-md',
        from === 'user'
          ? 'bg-violet-soft text-violet'
          : 'bg-secondary text-violet',
        className,
      )}
      {...props}
    >
      {from === 'user' ? (
        <User className="size-3" />
      ) : (
        <Sparkles className="size-3" />
      )}
    </span>
  );
}

export function MessageHeader({
  className,
  children,
  ...props
}: ComponentProps<'header'>) {
  return (
    <header
      data-slot="message-header"
      className={cn(
        'flex items-center gap-2 text-[12.5px] font-semibold text-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </header>
  );
}

export interface BubbleProps extends ComponentProps<'div'> {
  variant?: 'user' | 'assistant';
}

/** Message surface container matching Cauldron's light/dark tokens. */
export function Bubble({
  variant = 'assistant',
  className,
  children,
  ...props
}: BubbleProps) {
  return (
    <div
      data-slot="bubble"
      data-variant={variant}
      className={cn(
        'rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-[1.5] text-foreground',
        variant === 'user'
          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
          : 'border-[var(--hairline)] bg-[var(--panel-sunken)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface MarkerProps extends ComponentProps<'div'> {
  shimmer?: boolean;
  tone?: 'default' | 'muted' | 'error';
}

/** Status or live streaming marker with optional `shimmer` animation. */
export function Marker({
  shimmer = false,
  tone = 'muted',
  className,
  children,
  ...props
}: MarkerProps) {
  return (
    <div
      data-slot="marker"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 text-[11.5px] leading-snug',
        tone === 'error'
          ? 'text-[var(--danger)]'
          : tone === 'default'
            ? 'text-foreground'
            : 'text-muted-foreground',
        shimmer && 'chat-shimmer',
        className,
      )}
      {...props}
    >
      {tone === 'error' ? (
        <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </div>
  );
}

export interface ToolTraceStep {
  kind: 'tool' | 'status';
  text: string;
  paths?: string[];
}

export interface ToolTraceProps {
  steps: ToolTraceStep[];
  streaming?: boolean;
  defaultOpen?: boolean;
  className?: string;
}

/**
 * Collapsible tool & status trace built on `@radix-ui/react-collapsible`.
 * Shows live progress while streaming and collapses cleanly once settled.
 */
export function ToolTrace({
  steps,
  streaming = false,
  defaultOpen,
  className,
}: ToolTraceProps) {
  const [open, setOpen] = useState(defaultOpen ?? streaming);

  // Expand automatically while live so status lines stay visible during runs.
  useEffect(() => {
    if (streaming) setOpen(true);
  }, [streaming]);

  if (steps.length === 0) return null;

  const toolCount = steps.filter((s) => s.kind === 'tool').length;
  const latest = steps.at(-1);
  const summaryLabel = streaming
    ? (latest?.text ?? 'Working…')
    : toolCount > 0
      ? `${toolCount} tool ${toolCount === 1 ? 'action' : 'actions'}`
      : `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={setOpen}
      data-slot="tool-trace"
      className={cn(
        'my-1.5 rounded-[8px] border border-[var(--hairline)] bg-[var(--panel)]/65',
        className,
      )}
    >
      <Collapsible.Trigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 transition-transform duration-150',
              open && 'rotate-90',
            )}
            aria-hidden="true"
          />
          <Wrench className="size-3 shrink-0" aria-hidden="true" />
          <span className={cn('truncate', streaming && 'chat-shimmer')}>
            {summaryLabel}
          </span>
        </button>
      </Collapsible.Trigger>
      <Collapsible.Content className="border-t border-[var(--hairline)] px-2.5 py-2">
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[11.5px]">
          {steps.map((step, index) => (
            <li
              key={`${index}-${step.kind}`}
              className="flex items-start gap-1.5 text-muted-foreground"
            >
              {step.kind === 'tool' ? (
                <Check
                  className="mt-0.5 size-3 shrink-0 text-[#38a169]"
                  aria-hidden="true"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="mt-[6px] size-1.5 shrink-0 rounded-full bg-muted-foreground/50"
                />
              )}
              <div className="min-w-0 flex-1">
                <span className="break-words text-foreground/90">
                  {step.text}
                </span>
                {step.paths && step.paths.length > 0 ? (
                  <div className="mt-0.5 flex flex-wrap gap-1 font-mono text-[10.5px] text-muted-foreground">
                    {step.paths.map((p) => (
                      <span
                        key={p}
                        className="rounded border border-[var(--hairline)] bg-[var(--panel-sunken)] px-1.5 py-0.5"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

type MarkdownBlock =
  | { type: 'code'; lang: string; code: string; closed: boolean }
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; text: string };

function parseStreamingMarkdown(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  const parseFenceStart = (rawLine: string) => {
    const match = rawLine.match(/^(`{3,})([^`]*)$/);
    if (!match) return null;
    const len = match[1].length;
    const info = (match[2] ?? '').trim();
    const lang = info.split(/\s+/)[0] ?? '';
    return { len, lang };
  };

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (tolerates unclosed fence mid-stream, 4+ backticks, and info metadata).
    const fence = parseFenceStart(line);
    if (fence) {
      const closeRe = new RegExp(`^\`{${fence.len},}\\s*$`);
      const codeLines: string[] = [];
      let closed = false;
      i += 1;
      while (i < lines.length) {
        if (closeRe.test(lines[i])) {
          closed = true;
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({
        type: 'code',
        lang: fence.lang,
        code: codeLines.join('\n'),
        closed,
      });
      continue;
    }

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1].length as 1 | 2 | 3,
        text: heading[2].trim(),
      });
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, '').trim());
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, '').trim());
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph: collect contiguous non-blank plain lines.
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !parseFenceStart(lines[i]) &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    if (para.length > 0) {
      blocks.push({ type: 'paragraph', text: para.join('\n') });
    } else {
      // Defensive advance: never spin if an unrecognized line stops the paragraph loop.
      blocks.push({ type: 'paragraph', text: line });
      i += 1;
    }
  }

  return blocks;
}

/** Renders safe inline markdown (`code`, **bold**, *italic*, and https links). */
function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={key++}>{text.slice(lastIndex, match.index)}</Fragment>,
      );
    }
    const raw = match[0];
    if (raw.startsWith('`')) {
      nodes.push(
        <code
          key={key++}
          className="rounded border border-[var(--hairline)] bg-[var(--panel)] px-1 py-0.5 font-mono text-[11.5px]"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('*')) {
      nodes.push(<em key={key++}>{raw.slice(1, -1)}</em>);
    } else if (match[2] && match[3]) {
      nodes.push(
        <a
          key={key++}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-violet underline underline-offset-2 hover:opacity-85"
        >
          {match[2]}
        </a>,
      );
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle',
  );
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copyCode = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      await navigator.clipboard.writeText(code);
      setCopyState('copied');
      timerRef.current = setTimeout(() => setCopyState('idle'), 1600);
    } catch (error) {
      console.error('Could not copy code block to clipboard:', error);
      setCopyState('failed');
      timerRef.current = setTimeout(() => setCopyState('idle'), 2500);
    }
  };

  return (
    <div
      data-slot="code-block"
      className="my-2 overflow-hidden rounded-[8px] border border-[var(--hairline)] bg-[var(--panel)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--hairline)] px-2.5 py-1 text-[10.5px] text-muted-foreground">
        <span className="font-mono uppercase tracking-wider">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void copyCode()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Copy code"
        >
          {copyState === 'copied' ? (
            <>
              <Check className="size-3 text-[#38a169]" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : copyState === 'failed' ? (
            <>
              <AlertCircle
                className="size-3 text-[var(--danger)]"
                aria-hidden="true"
              />
              <span>Copy failed</span>
            </>
          ) : (
            <>
              <Copy className="size-3" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="m-0 overflow-x-auto p-2.5 font-mono text-[11.5px] leading-[1.5] text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export interface StreamingMarkdownProps {
  content: string;
  streaming?: boolean;
  className?: string;
}

/**
 * Safe, zero-dependency streaming markdown renderer built for chat replies.
 * Handles incomplete fences and inline syntax mid-stream without layout thrash.
 */
export function StreamingMarkdown({
  content,
  streaming = false,
  className,
}: StreamingMarkdownProps) {
  const blocks = useMemo(() => parseStreamingMarkdown(content), [content]);

  return (
    <div
      data-slot="streaming-markdown"
      className={cn(
        'flex flex-col gap-2 break-words text-[12.5px] leading-[1.55] text-foreground',
        className,
      )}
    >
      {blocks.map((block, index) => {
        const isLast = index === blocks.length - 1;
        const caret =
          streaming && isLast ? (
            <span
              aria-hidden="true"
              className="chat-stream-caret ml-0.5 inline-block h-[13px] w-[2px] align-text-bottom bg-accent"
            />
          ) : null;

        if (block.type === 'code') {
          return <CodeBlock key={index} lang={block.lang} code={block.code} />;
        }
        if (block.type === 'heading') {
          const headingClass =
            block.level === 1
              ? 'text-[14px] font-semibold leading-snug'
              : block.level === 2
                ? 'text-[13.5px] font-semibold leading-snug'
                : 'text-[12.5px] font-semibold leading-snug';
          return (
            <p key={index} className={cn('m-0 text-foreground', headingClass)}>
              {renderInline(block.text)}
              {caret}
            </p>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={index} className="m-0 flex flex-col gap-1 pl-4">
              {block.items.map((item, idx) => (
                <li key={idx}>
                  {renderInline(item)}
                  {idx === block.items.length - 1 ? caret : null}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={index} className="m-0 flex flex-col gap-1 pl-4">
              {block.items.map((item, idx) => (
                <li key={idx}>
                  {renderInline(item)}
                  {idx === block.items.length - 1 ? caret : null}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={index} className="m-0 whitespace-pre-wrap">
            {renderInline(block.text)}
            {caret}
          </p>
        );
      })}
    </div>
  );
}
