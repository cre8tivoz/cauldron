import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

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
    setActiveIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const release = useCallback((id: symbol) => {
    setActiveIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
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

/** Whether any Radix portal overlay is currently open above the app chrome. */
export function usePreviewOverlayOpen(): boolean {
  return useContext(PreviewOverlayContext)?.overlayOpen ?? false;
}

/**
 * Register a mounted Radix `*Content` portal as covering the native preview.
 * Pass `active = !forceMount` when a primitive supports `forceMount`.
 */
export function usePreviewOverlay(active = true): void {
  const ctx = useContext(PreviewOverlayContext);

  useLayoutEffect(() => {
    if (!ctx || !active) return;
    const id = Symbol('preview-overlay');
    ctx.acquire(id);
    return () => ctx.release(id);
  }, [ctx, active]);
}
