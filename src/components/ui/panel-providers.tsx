import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';

type TriggerProps = {
  ref?: Ref<HTMLElement>;
  onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  onMouseEnter?: (event: ReactMouseEvent<HTMLElement>) => void;
  onMouseLeave?: (event: ReactMouseEvent<HTMLElement>) => void;
  onFocus?: (event: React.FocusEvent<HTMLElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLElement>) => void;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: 'menu' | 'dialog' | boolean;
  'aria-controls'?: string;
  'aria-describedby'?: string;
};

export type Trigger = ReactElement<TriggerProps>;
type Align = 'start' | 'center' | 'end';

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Clone the trigger so it keeps its own handlers, ref and DOM position. */
function withTrigger(
  child: Trigger,
  setNode: (node: HTMLElement | null) => void,
  extra: TriggerProps,
): Trigger {
  return cloneElement(child, {
    ref: (node: HTMLElement | null) => {
      setNode(node);
      const own = child.props.ref;
      if (typeof own === 'function') own(node);
      else if (own) (own as { current: HTMLElement | null }).current = node;
    },
    ...extra,
  });
}

/** Fixed position under the trigger; recomputed on open, resize and scroll. */
function useAnchor(open: boolean, node: HTMLElement | null, align: Align) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !node) {
      setPos(null);
      return;
    }
    const place = () => {
      const rect = node.getBoundingClientRect();
      const left =
        align === 'center'
          ? rect.left + rect.width / 2
          : align === 'end'
            ? rect.right
            : rect.left;
      setPos({ left, top: rect.bottom + 6 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, node, align]);
  return pos;
}

/** An open/close panel anchored to a trigger: menu and popover share it. */
function usePanel(align: Align) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);
  const pos = useAnchor(open, node, align);

  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) node?.focus();
  };

  // Escape and outside-pointer dismissal.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (node?.contains(target) || panel.current?.contains(target)) return;
      close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close(true);
    };
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('keydown', onKey);
    };
  });

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [open]);

  return { setNode, open, setOpen, panel, pos, close };
}

let lastHidden = 0;

export function Tooltip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: {
  label: string;
  shortcut?: string;
  side?: 'top' | 'bottom';
  children: Trigger;
}) {
  const id = useId();
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  const show = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    // 150ms on first hover, 90ms when retargeting between tools.
    const wait = Date.now() - lastHidden < 400 ? 90 : 150;
    timer.current = window.setTimeout(() => setOpen(true), wait);
  };
  const hide = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    if (open) lastHidden = Date.now();
    setOpen(false);
  };
  useEffect(() => () => hide(), []);
  useEffect(() => {
    if (!open) return;
    const onScroll = () => hide();
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [open]);

  const rect = open && node ? node.getBoundingClientRect() : null;
  return (
    <>
      {withTrigger(children, setNode, {
        onMouseEnter: (event) => {
          children.props.onMouseEnter?.(event);
          show();
        },
        onMouseLeave: (event) => {
          children.props.onMouseLeave?.(event);
          hide();
        },
        onFocus: (event) => {
          children.props.onFocus?.(event);
          show();
        },
        onBlur: (event) => {
          children.props.onBlur?.(event);
          hide();
        },
        onKeyDown: (event) => {
          children.props.onKeyDown?.(event);
          if (event.key === 'Escape') hide();
        },
        'aria-describedby': open ? id : undefined,
      })}
      {rect
        ? createPortal(
            <div
              className="ui-tooltip"
              id={id}
              role="tooltip"
              data-side={side}
              style={{
                left: rect.left + rect.width / 2,
                top: side === 'bottom' ? rect.bottom + 6 : rect.top - 6,
              }}
            >
              <span>{label}</span>
              {shortcut ? (
                <span className="ui-tooltip__shortcut">{shortcut}</span>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export type MenuItemSpec = {
  label: string;
  onSelect: () => void;
  shortcut?: string;
  disabled?: boolean;
};

export function DropdownMenu({
  trigger,
  items,
  align = 'start',
  label,
}: {
  trigger: Trigger;
  items: MenuItemSpec[];
  align?: Align;
  label: string;
}) {
  const id = useId();
  const { setNode, open, setOpen, panel, pos, close } = usePanel(align);

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const options = Array.from(
      panel.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not(:disabled)',
      ) ?? [],
    );
    if (options.length === 0) return;
    const index = options.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      options[(index + 1) % options.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      options[(index - 1 + options.length) % options.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      options[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      options[options.length - 1].focus();
    }
  };

  return (
    <>
      {withTrigger(trigger, setNode, {
        onClick: (event) => {
          trigger.props.onClick?.(event);
          setOpen((value) => !value);
        },
        onKeyDown: (event) => {
          trigger.props.onKeyDown?.(event);
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          setOpen(true);
        },
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
      })}
      {open && pos
        ? createPortal(
            <div
              ref={panel}
              id={id}
              role="menu"
              aria-label={label}
              className="ui-surface ui-menu"
              data-align={align}
              style={{ left: pos.left, top: pos.top }}
              onKeyDown={onKeyDown}
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className="ui-menu__item"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onSelect();
                    close(true);
                  }}
                >
                  <span>{item.label}</span>
                  {item.shortcut ? (
                    <span className="ui-menu__shortcut">{item.shortcut}</span>
                  ) : null}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function Popover({
  trigger,
  children,
  align = 'start',
  label,
}: {
  trigger: Trigger;
  children: ReactNode;
  align?: Align;
  label: string;
}) {
  const id = useId();
  const { setNode, open, setOpen, panel, pos } = usePanel(align);
  return (
    <>
      {withTrigger(trigger, setNode, {
        onClick: (event) => {
          trigger.props.onClick?.(event);
          setOpen((value) => !value);
        },
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
      })}
      {open && pos
        ? createPortal(
            <div
              ref={panel}
              id={id}
              role="dialog"
              aria-label={label}
              className="ui-surface ui-popover"
              data-align={align}
              style={{ left: pos.left, top: pos.top }}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const restore = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      const nodes = Array.from(
        panel.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (nodes.length === 0) return;
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === nodes[0]) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        nodes[0].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      restore?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="ui-dialog-overlay"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="ui-surface ui-dialog"
      >
        <h2 className="ui-dialog__title" id={id}>
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}
