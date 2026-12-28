import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  acquireOverlayToken,
  releaseOverlayToken,
  resolveOverlayOpen,
} from '../../preview-overlay-state';

type PreviewOverlayContextValue = {
  overlayOpen: boolean;
  acquire: (id: symbol) => void;
  release: (id: symbol) => void;
};

const PreviewOverlayContext = createContext<PreviewOverlayContextValue | null>(
  null,
);

export function PreviewOverlayProvider({ children }: { children: ReactNode }) {
  const [activeIds, setActiveIds] = useState<Set<symbol>>(() => new Set());

  const acquire = useCallback((id: symbol) => {
    setActiveIds((prev) => acquireOverlayToken(prev, id));
  }, []);

  const release = useCallback((id: symbol) => {
    setActiveIds((prev) => releaseOverlayToken(prev, id));
  }, []);

  const value = useMemo(
    () => ({ overlayOpen: activeIds.size > 0, acquire, release }),
    [activeIds.size, acquire, release],
  );

  return (
    <PreviewOverlayContext.Provider value={value}>
      {children}
    </PreviewOverlayContext.Provider>
  );
}

/** Whether any Radix overlay control is currently open above the app chrome. */
export function usePreviewOverlayOpen(): boolean {
  return useContext(PreviewOverlayContext)?.overlayOpen ?? false;
}

/**
 * Track a Radix Root/Sub control's actual open state (controlled or
 * uncontrolled) and register with PreviewOverlayProvider only while open.
 * Releases automatically on close or unmount.
 */
export function useTrackOverlayOpen({
  open,
  defaultOpen = false,
  onOpenChange,
  enabled = true,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  enabled?: boolean;
}): (nextOpen: boolean) => void {
  const ctx = useContext(PreviewOverlayContext);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = resolveOverlayOpen(open, uncontrolledOpen, enabled);

  useLayoutEffect(() => {
    if (!ctx || !isOpen) return;
    const id = Symbol('preview-overlay');
    ctx.acquire(id);
    return () => ctx.release(id);
  }, [ctx, isOpen]);

  return useCallback(
    (nextOpen: boolean) => {
      if (open === undefined) setUncontrolledOpen(nextOpen);
      onOpenChange?.(nextOpen);
    },
    [open, onOpenChange],
  );
}
