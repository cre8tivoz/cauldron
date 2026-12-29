import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { PREVIEW_VIEWPORTS, type PreviewViewport } from '../preview-viewport';
import {
  COMPARE_WIDTHS,
  computeCompareFrames,
  minimumStageWidth,
  slotsFitCompare,
} from '../preview-compare';
import { Plus, RotateCw } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Toggle } from './ui/toggle';
import { usePreviewOverlayOpen } from './ui/preview-overlay';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { normalizeSiteRoute } from '../status-bar';

type Props = {
  stageRef: RefObject<HTMLDivElement | null>;
  site: CauldronSite | null;
  running: boolean;
  currentPage: string;
  pages: Array<{ page: string; file: string }>;
  viewport: PreviewViewport;
  onViewportChange: (viewport: PreviewViewport) => void;
  compare: boolean;
  modalBlocking?: boolean;
  /** The page menu opens over the native preview, which must hide meanwhile. */
  onCompareChange: (compare: boolean) => void;
  onOpenPage: (pageRoute: string) => void;
  onNewPage: (page: {
    path: string;
    title: string;
  }) => Promise<boolean> | boolean;
  onReload: () => void;
  onOpen: () => void;
};

/**
 * The preview itself is a separate, locked-down view that sits over this area.
 * This element only reserves the space and reports where it is.
 *
 * Compare mode is the same idea three times over: each column is an empty slot
 * the native views are placed over, measured here so a window resize only ever
 * moves native views rather than round-tripping through React state.
 */
export function PreviewStage({
  stageRef,
  site,
  running,
  currentPage,
  pages,
  viewport,
  onViewportChange,
  compare,
  modalBlocking = false,
  onCompareChange,
  onOpenPage,
  onNewPage,
  onReload,
  onOpen,
}: Props) {
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  // Three true widths need about 630px of stage because compare zoom stops
  // below a quarter. Under that the native frames would be wider than their
  // columns and could not be clipped by CSS, so the stage asks for room instead.
  const [tooNarrow, setTooNarrow] = useState(false);
  const [compareProblem, setCompareProblem] = useState<string | null>(null);
  const [makingPage, setMakingPage] = useState(false);
  const [pagePath, setPagePath] = useState('');
  const [pageTitle, setPageTitle] = useState('');
  const [creatingPage, setCreatingPage] = useState(false);
  const pagePathRef = useRef<HTMLInputElement | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    setMakingPage(false);
    setPagePath('');
    setPageTitle('');
    setCompareProblem(null);
  }, [site?.root]);

  useEffect(() => {
    if (makingPage) pagePathRef.current?.focus();
  }, [makingPage]);

  const addPage = async () => {
    const trimmedPath = pagePath.trim();
    if (creatingPage || trimmedPath === '') return;
    setCreatingPage(true);
    try {
      const ok = await onNewPage({
        path: trimmedPath,
        title: pageTitle.trim(),
      });
      if (ok && aliveRef.current) {
        setMakingPage(false);
        setPagePath('');
        setPageTitle('');
      }
    } finally {
      if (aliveRef.current) setCreatingPage(false);
    }
  };

  // A ref, not state in reportFrames' deps: a new reportFrames would re-run
  // the compare effect, whose cleanup sends no frames and destroys the views.
  const overlayOpen = usePreviewOverlayOpen();
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;

  const syncFrames = useCallback((frames: unknown, clearErrorOnOk: boolean) => {
    void window.cauldron
      .setCompareFrames(frames)
      .then((ok) => {
        if (!aliveRef.current) return;
        if (!ok) {
          const msg = 'Could not update compare width previews.';
          console.error(`[preview] ${msg}`);
          setCompareProblem(msg);
        } else if (clearErrorOnOk) {
          setCompareProblem(null);
        }
      })
      .catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error);
        console.error('[preview] Failed to update compare frames:', error);
        if (aliveRef.current) {
          setCompareProblem(`Could not update compare width previews: ${msg}`);
        }
      });
  }, []);

  const reportFrames = useCallback(() => {
    if (modalBlocking) {
      syncFrames([], false);
      return;
    }
    const stage = stageRef.current;
    const fits = !stage || stage.clientWidth >= minimumStageWidth();
    setTooNarrow(!fits);
    if (!fits) {
      // No frames at all: leaving stale views up would overlap the panels.
      syncFrames([], false);
      return;
    }
    const measuredSlots = slotRefs.current.map((slot) => {
      if (!slot) return null;
      const rect = slot.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      };
    });
    if (
      measuredSlots.every((slot) => slot !== null) &&
      !slotsFitCompare(measuredSlots)
    ) {
      setTooNarrow(true);
      syncFrames([], false);
      return;
    }
    syncFrames(
      computeCompareFrames(measuredSlots).map((frame) =>
        overlayOpenRef.current ? { ...frame, hidden: true } : frame,
      ),
      true,
    );
  }, [modalBlocking, stageRef, syncFrames]);

  // Radix portals drop over the compare views: hide them (keeping their page
  // state) while any portal is open, without re-running the teardown effect.
  useEffect(() => {
    if (compare && running && !modalBlocking) reportFrames();
  }, [overlayOpen, compare, running, modalBlocking, reportFrames]);

  useEffect(() => {
    if (!compare || !running || modalBlocking) {
      if (!compare) setCompareProblem(null);
      syncFrames([], false);
      return;
    }
    reportFrames();
    const observer = new ResizeObserver(reportFrames);
    // Always observe the outer stage so collapsing a sidebar recovers from
    // `tooNarrow` even while the individual slot nodes are unmounted.
    const stage = stageRef.current;
    if (stage) observer.observe(stage);
    const slots = slotRefs.current.filter((slot): slot is HTMLDivElement =>
      Boolean(slot),
    );
    for (const slot of slots) observer.observe(slot);
    window.addEventListener('resize', reportFrames);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', reportFrames);
      syncFrames([], false);
    };
  }, [
    compare,
    running,
    modalBlocking,
    tooNarrow,
    reportFrames,
    stageRef,
    syncFrames,
  ]);

  const normalizedCurrentPage = normalizeSiteRoute(currentPage);
  const normalizedPages = pages.map((entry) => ({
    ...entry,
    page: normalizeSiteRoute(entry.page),
  }));
  const routeOptions = normalizedPages.some(
    (entry) => entry.page === normalizedCurrentPage,
  )
    ? normalizedPages
    : [{ page: normalizedCurrentPage, file: '' }, ...normalizedPages];

  return (
    <div className="stage-wrap">
      {site ? (
        <>
          <div
            className="stage-toolbar"
            role="toolbar"
            aria-label="Preview controls"
          >
            <div className="stage-toolbar-left">
              <Select
                value={normalizedCurrentPage}
                disabled={!running}
                onValueChange={onOpenPage}
              >
                <Tooltip hidePreview={false}>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <SelectTrigger
                        size="sm"
                        className="mono w-auto max-w-[170px]"
                        aria-label="Current page"
                      >
                        <SelectValue />
                      </SelectTrigger>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    Switch preview page
                  </TooltipContent>
                </Tooltip>
                <SelectContent>
                  {routeOptions.map((entry) => (
                    <SelectItem key={entry.page} value={entry.page}>
                      {entry.page}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Tooltip hidePreview={false}>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="New page"
                    aria-expanded={makingPage}
                    className="aria-expanded:border-accent-border aria-expanded:bg-violet-soft aria-expanded:text-violet"
                    onClick={() => setMakingPage((open) => !open)}
                  >
                    <Plus size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Create a new page</TooltipContent>
              </Tooltip>
            </div>

            <div className="stage-toolbar-center">
              <ToggleGroup
                type="single"
                value={viewport}
                onValueChange={(next) => {
                  if (next) onViewportChange(next as PreviewViewport);
                }}
                disabled={compare}
                aria-label="Preview width"
              >
                {PREVIEW_VIEWPORTS.map((preset) => (
                  <ToggleGroupItem key={preset.id} value={preset.id}>
                    {preset.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <Toggle
                type="button"
                variant="outline"
                className="ml-1 text-xs"
                pressed={compare}
                onPressedChange={(next) => onCompareChange(next)}
              >
                Compare widths
              </Toggle>
            </div>

            <div className="stage-toolbar-right">
              <Tooltip hidePreview={false}>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      onClick={onReload}
                      disabled={!running}
                      aria-label="Reload preview"
                    >
                      <RotateCw size={14} />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">Reload preview</TooltipContent>
              </Tooltip>
            </div>
          </div>

          {makingPage ? (
            <form
              className="stage-new-page-bar"
              onSubmit={(event) => {
                event.preventDefault();
                addPage();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setMakingPage(false);
                }
              }}
            >
              <Input
                ref={pagePathRef}
                className="h-7 w-[150px] bg-panel text-[12.5px]"
                placeholder="about"
                value={pagePath}
                onChange={(event) => setPagePath(event.target.value)}
                aria-label="Page address"
              />
              <Input
                className="h-7 w-[150px] bg-panel text-[12.5px]"
                placeholder="Page title"
                value={pageTitle}
                onChange={(event) => setPageTitle(event.target.value)}
                aria-label="Page title"
              />
              <Button
                type="submit"
                disabled={creatingPage || pagePath.trim() === ''}
              >
                {creatingPage ? 'Adding…' : 'Add page'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => setMakingPage(false)}
              >
                Cancel
              </Button>
            </form>
          ) : null}
        </>
      ) : null}
      <div
        className={compare ? 'stage stage-compared' : 'stage'}
        ref={stageRef}
      >
        {compareProblem ? (
          <div
            className="notice bad"
            role="alert"
            style={{ margin: '8px 12px 0' }}
          >
            {compareProblem}
          </div>
        ) : null}
        {!running ? (
          <div className="stage-empty">
            <h2>{site ? 'Preview is stopped' : 'No site open'}</h2>
            <p className="hint">
              {site
                ? 'Start the preview from the status bar below to see the site.'
                : 'Open an Astro folder to begin.'}
            </p>
            {!site ? (
              <Button type="button" onClick={onOpen}>
                Open site
              </Button>
            ) : null}
          </div>
        ) : null}
        {compare && running && tooNarrow ? (
          <div className="stage-empty">
            <h2>Not enough room to compare</h2>
            <p className="hint">
              Three true widths need about {Math.round(minimumStageWidth())}px
              of preview. Widen the window or close a side panel.
            </p>
          </div>
        ) : null}
        {compare && running && !tooNarrow ? (
          <div className="stage-compare">
            {COMPARE_WIDTHS.map((preset, index) => (
              <div className="stage-compare-col" key={preset.id}>
                <div className="stage-compare-head">
                  <span className="stage-compare-name">{preset.label}</span>
                  <span className="stage-compare-width">{preset.width}px</span>
                </div>
                <div
                  className="stage-compare-slot"
                  ref={(node) => {
                    slotRefs.current[index] = node;
                  }}
                />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
