import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import * as React from 'react';
import { cn } from '../../lib/utils';
import { useTrackOverlayOpen } from './preview-overlay';

const DialogFocusContext =
  React.createContext<React.RefObject<HTMLElement | null> | null>(null);

function captureActiveElement(): HTMLElement | null {
  if (
    typeof document !== 'undefined' &&
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
  ) {
    return document.activeElement;
  }
  return null;
}

function Dialog({
  onOpenChange,
  hidePreview = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & {
  hidePreview?: boolean;
}) {
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const prevOpenRef = React.useRef(false);
  const defaultOpenInitializedRef = React.useRef(false);

  // Capture focus when a controlled dialog (including always-mounted dialogs
  // like VersionDrawer and ProjectHome) transitions to open, or when a
  // conditional dialog mounts already open, before Radix FocusScope steals focus.
  if (props.open !== undefined) {
    if (props.open && !prevOpenRef.current) {
      previousFocusRef.current = captureActiveElement();
    }
    prevOpenRef.current = props.open;
  } else if (!defaultOpenInitializedRef.current) {
    defaultOpenInitializedRef.current = true;
    if (props.defaultOpen) {
      previousFocusRef.current = captureActiveElement();
      prevOpenRef.current = true;
    }
  }

  const handleOpenChange = useTrackOverlayOpen({
    open: props.open,
    defaultOpen: props.defaultOpen,
    onOpenChange: (nextOpen) => {
      if (nextOpen && !prevOpenRef.current) {
        previousFocusRef.current = captureActiveElement();
      }
      prevOpenRef.current = nextOpen;
      onOpenChange?.(nextOpen);
    },
    enabled: hidePreview,
  });
  return (
    <DialogFocusContext.Provider value={previousFocusRef}>
      <DialogPrimitive.Root
        data-slot="dialog"
        {...props}
        onOpenChange={handleOpenChange}
      />
    </DialogFocusContext.Provider>
  );
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn('fixed inset-0 z-50 bg-black/50', className)}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  side = 'center',
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  side?: 'center' | 'right';
}) {
  const previousFocusRef = React.useContext(DialogFocusContext);
  const sideClass =
    side === 'right'
      ? 'fixed top-0 right-0 z-50 grid h-full w-full max-w-md gap-4 overflow-y-auto border-l border-border bg-background p-5 text-foreground shadow-lg'
      : 'fixed top-1/2 left-1/2 z-50 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-border bg-background p-5 text-foreground shadow-lg';
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-side={side}
        className={cn(sideClass, className)}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (event.defaultPrevented) return;
          const target = previousFocusRef?.current ?? null;
          if (previousFocusRef) previousFocusRef.current = null;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <DialogPrimitive.Close
            data-slot="dialog-close-button"
            className="absolute top-3 right-3 rounded-sm p-1 text-faint outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-1.5', className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        'flex flex-col-reverse gap-2 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        'font-display text-base font-semibold tracking-tight text-foreground',
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
