import {
  ChevronDown,
  ChevronUp,
  Copy,
  GripVertical,
  Hash,
  Plus,
  Undo2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  computeDropMarkerY,
  computeDropTarget,
  type DropTarget,
  type ItemRect,
} from '../canvas-drag';
import { normalizeSiteRoute } from '../status-bar';
import { Button } from './ui/button';
import { Input } from './ui/input';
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
  currentPage?: string;
  onNavigateToLibrary?: (targetPage: string) => void;
};

const QUICK_SECTION_PIECES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'editorial-intro', label: 'Editorial intro' },
  { id: 'editorial-hero', label: 'Editorial hero' },
  { id: 'bento-grid', label: 'Bento grid' },
  { id: 'stepper', label: 'Process stepper' },
  { id: 'pricing-ticket', label: 'Pricing ticket' },
];

export function PageOutline({
  site,
  currentPage = '/',
  onNavigateToLibrary,
}: Props) {
  const [page, setPage] = useState(() => normalizeSiteRoute(currentPage));
  const [pages, setPages] = useState<Array<{ page: string; file: string }>>([]);
  const [sections, setSections] = useState<CauldronPageSection[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingAnchorIndex, setEditingAnchorIndex] = useState<number | null>(
    null,
  );
  const [anchorValue, setAnchorValue] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [currentHash, setCurrentHash] = useState<string | null>(null);
  const [insertingAtIndex, setInsertingAtIndex] = useState<number | null>(null);
  const [quickPieces, setQuickPieces] =
    useState<ReadonlyArray<{ id: string; label: string }>>(
      QUICK_SECTION_PIECES,
    );
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const pageRef = useRef<string>(page);
  pageRef.current = page;
  const siteRootRef = useRef<string | null>(site?.root ?? null);
  siteRootRef.current = site?.root ?? null;
  const mountedRef = useRef(true);
  const loadRequestRef = useRef(0);
  const mutationReqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const anchorButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const anchorEditorRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    fromIndex: number;
    rects: ItemRect[];
    target: DropTarget | null;
    handle: HTMLButtonElement;
  } | null>(null);

  useEffect(() => {
    setPage(normalizeSiteRoute(currentPage));
  }, [currentPage]);

  useEffect(() => {
    void window.cauldron
      .library()
      .then((res) => {
        const available = new Set(
          res.pieces.filter((p) => p.codeAllowed).map((p) => p.id),
        );
        const filtered = QUICK_SECTION_PIECES.filter((item) =>
          available.has(item.id),
        );
        if (filtered.length > 0) setQuickPieces(filtered);
      })
      .catch((error) => {
        console.error('Could not load library pieces for outline:', error);
        setMessage(
          `Could not load library pieces: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }, []);

  const loadSections = useCallback(async (targetPage: string) => {
    const requestId = ++loadRequestRef.current;
    setLoading(true);
    setMessage(null);
    setSections([]);
    setCurrentHash(null);
    setEditingAnchorIndex(null);
    setAnchorValue('');
    setInsertingAtIndex(null);
    try {
      const res = await window.cauldron.pageSections(targetPage);
      if (loadRequestRef.current !== requestId) return;
      if (res.ok && res.sections) {
        setSections(res.sections);
        setCurrentHash(res.hash ?? null);
      } else {
        setSections([]);
        setCurrentHash(null);
        setMessage(res.problem ?? 'Could not read page sections.');
      }
    } catch (e) {
      if (loadRequestRef.current !== requestId) return;
      setSections([]);
      setCurrentHash(null);
      setMessage(String(e));
    } finally {
      if (loadRequestRef.current === requestId) {
        setLoading(false);
      }
    }
  }, []);

  const pagesRequestRef = useRef(0);

  const refreshPages = useCallback(() => {
    const requestId = ++pagesRequestRef.current;
    if (!site?.root) {
      setPages([]);
      return;
    }
    window.cauldron
      .runAction({ action: 'listPages' })
      .then((res) => {
        if (pagesRequestRef.current !== requestId) return;
        const listed = res as {
          pages?: Array<{ page: string; file: string }>;
        };
        if (listed.pages) {
          setPages(
            listed.pages.map((entry) => ({
              ...entry,
              page: normalizeSiteRoute(entry.page),
            })),
          );
        }
      })
      .catch((error) => {
        if (pagesRequestRef.current !== requestId) return;
        console.error('Could not list pages for outline:', error);
        setMessage(
          `Could not list pages: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }, [site?.root]);

  useEffect(() => {
    refreshPages();
    return () => {
      pagesRequestRef.current += 1;
    };
  }, [refreshPages]);

  useEffect(() => {
    let active = true;
    void window.cauldron
      .state()
      .then((s) => {
        if (active) setCanUndo(s.history?.canUndo ?? false);
      })
      .catch((error) => {
        console.error('Could not load undo state for outline:', error);
      });
    const offHistory = window.cauldron.on(
      'cauldron:history',
      (payload: never) => {
        const next = payload as { canUndo: boolean; canRedo: boolean };
        setCanUndo(next.canUndo);
        refreshPages();
        if (pageRef.current) void loadSections(pageRef.current);
      },
    );
    const offAgentDone = window.cauldron.on('cauldron:agent-done', () => {
      refreshPages();
    });
    return () => {
      active = false;
      offHistory();
      offAgentDone();
    };
  }, [loadSections, refreshPages]);

  useEffect(() => {
    setEditingAnchorIndex(null);
    setAnchorValue('');
    setInsertingAtIndex(null);
    if (page) {
      void loadSections(page);
    }
  }, [loadSections, page, site?.root]);

  const updateAfterMutation = async (res: {
    ok: boolean;
    file?: string;
    hash?: string;
    sections?: CauldronPageSection[];
    problem?: string;
  }) => {
    if (res.ok && res.sections) {
      setSections(res.sections);
      if (res.hash) setCurrentHash(res.hash);
      setEditingAnchorIndex(null);
      setAnchorValue('');
      setInsertingAtIndex(null);
    } else {
      setMessage(res.problem ?? 'Action failed.');
    }
  };

  const runOutlineEdit = async (
    action: (baseHash: string) => Promise<{
      ok: boolean;
      file?: string;
      hash?: string;
      sections?: CauldronPageSection[];
      problem?: string;
    }>,
  ): Promise<boolean> => {
    if (!currentHash) {
      setMessage('Read the page before editing.');
      return false;
    }
    const originSite = site?.root ?? null;
    const originPage = pageRef.current;
    const loadGen = loadRequestRef.current;
    const mutReq = ++mutationReqRef.current;
    const isStale = () =>
      !mountedRef.current ||
      siteRootRef.current !== originSite ||
      pageRef.current !== originPage ||
      loadRequestRef.current !== loadGen;
    setLoading(true);
    setMessage(null);
    try {
      const res = await action(currentHash);
      if (isStale()) return false;
      await updateAfterMutation(res);
      return res.ok;
    } catch (e) {
      if (isStale()) return false;
      setMessage(String(e));
      return false;
    } finally {
      if (!isStale() && mutationReqRef.current === mutReq) {
        setLoading(false);
      }
    }
  };

  const undo = async () => {
    if (!canUndo || loading) return;
    setLoading(true);
    setMessage(null);
    try {
      const res = await window.cauldron.undo();
      if (!res.ok) setMessage(res.problem ?? 'Nothing could be undone.');
    } catch (e) {
      setMessage(String(e));
    } finally {
      setLoading(false);
    }
  };

  const move = useCallback(
    async (fromIndex: number, toIndex: number) => {
      if (toIndex < 0 || toIndex >= sections.length || fromIndex === toIndex) {
        return;
      }
      const movedName = sections[fromIndex]?.name ?? 'Section';
      const ok = await runOutlineEdit((baseHash) =>
        window.cauldron.reorderPageSections({
          page,
          fromIndex,
          toIndex,
          baseHash,
        }),
      );
      if (ok) {
        setLiveAnnouncement(`Moved ${movedName} to position ${toIndex + 1}.`);
      }
    },
    [page, sections, currentHash],
  );

  const clearDragVisuals = useCallback(() => {
    document.documentElement.classList.remove('cauldron-outline-dragging');
    const listEl = listRef.current;
    if (listEl) {
      delete listEl.dataset.drop;
      listEl.style.removeProperty('--drop-x');
      listEl.style.removeProperty('--drop-y');
      listEl.style.removeProperty('--drop-w');
    }
    setDraggingIndex(null);
  }, []);

  const cancelDrag = useCallback(
    (announce: boolean) => {
      const active = dragRef.current;
      if (!active) return;
      dragRef.current = null;
      if (active.handle.hasPointerCapture(active.pointerId)) {
        active.handle.releasePointerCapture(active.pointerId);
      }
      clearDragVisuals();
      if (announce) setLiveAnnouncement('Section reorder cancelled.');
    },
    [clearDragVisuals],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dragRef.current) {
        event.preventDefault();
        cancelDrag(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (dragRef.current) cancelDrag(false);
    };
  }, [cancelDrag]);

  const onDragHandleDown = (
    index: number,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (loading || sections.length < 2) return;
    if (event.button !== 0 || dragRef.current) return;
    const rects: ItemRect[] = sections.map((_, idx) => {
      const el = rowRefs.current[idx];
      if (!el) return { top: 0, height: 0 };
      const r = el.getBoundingClientRect();
      return { top: r.top, height: r.height };
    });
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      fromIndex: index,
      rects,
      target: null,
      handle,
    };
    setDraggingIndex(index);
    document.documentElement.classList.add('cauldron-outline-dragging');
  };

  const onDragHandleMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const target = computeDropTarget(
      event.clientY,
      active.rects,
      active.fromIndex,
    );
    active.target = target;
    const listEl = listRef.current;
    if (!listEl) return;
    if (!target) {
      delete listEl.dataset.drop;
      return;
    }
    const listRect = listEl.getBoundingClientRect();
    const markerY = computeDropMarkerY(target.insertSlot, active.rects);
    listEl.style.setProperty('--drop-x', `${Math.round(listRect.left)}px`);
    listEl.style.setProperty('--drop-y', `${markerY}px`);
    listEl.style.setProperty('--drop-w', `${Math.round(listRect.width)}px`);
    listEl.dataset.drop = '1';
  };

  const onDragHandleUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    dragRef.current = null;
    if (active.handle.hasPointerCapture(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
    clearDragVisuals();
    if (active.target && active.target.toIndex !== active.fromIndex) {
      void move(active.fromIndex, active.target.toIndex);
    }
  };

  const onDragHandleCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    cancelDrag(true);
  };

  const remove = async (sectionIndex: number) => {
    if (
      !confirm(
        `Remove "${sections[sectionIndex]?.name}" from this page? You can undo with Undo or ⌘Z.`,
      )
    )
      return;
    await runOutlineEdit((baseHash) =>
      window.cauldron.deletePageSection({
        page,
        sectionIndex,
        baseHash,
      }),
    );
  };

  const duplicate = async (sectionIndex: number) => {
    await runOutlineEdit((baseHash) =>
      window.cauldron.duplicatePageSection({
        page,
        sectionIndex,
        baseHash,
      }),
    );
  };

  const insert = async (afterIndex: number, pieceId: string) => {
    setInsertingAtIndex(null);
    await runOutlineEdit((baseHash) =>
      window.cauldron.insertPageSection({
        page,
        afterIndex,
        pieceId,
        baseHash,
      }),
    );
  };

  const saveAnchor = async (sectionIndex: number) => {
    const ok = await runOutlineEdit((baseHash) =>
      window.cauldron.setPageSectionAnchor({
        page,
        sectionIndex,
        anchorId: anchorValue.trim(),
        baseHash,
      }),
    );
    if (ok) {
      if (anchorEditorRef.current?.contains(document.activeElement)) {
        anchorButtonRefs.current[sectionIndex]?.focus();
      }
      setEditingAnchorIndex(null);
    }
  };

  const renderInsertDivider = (slotIndex: number) => {
    const isInserting = insertingAtIndex === slotIndex;
    const insertLabel =
      slotIndex === -1
        ? 'Add section here at top'
        : `Add section here after ${sections[slotIndex]?.name || 'section'}`;

    if (isInserting) {
      return (
        <div key={`insert-box-${slotIndex}`} className="outline-insert-box">
          <div className="outline-insert-head">
            <span className="outline-insert-title">
              Insert section{' '}
              {slotIndex === -1
                ? 'at top'
                : `after ${sections[slotIndex]?.name || 'section'}`}
            </span>
            <Tooltip hidePreview={false}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close section picker"
                  onClick={() => setInsertingAtIndex(null)}
                >
                  <X size={14} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Close section picker</TooltipContent>
            </Tooltip>
          </div>
          <div className="outline-insert-pieces">
            {quickPieces.map((piece) => (
              <Button
                key={piece.id}
                variant="outline"
                size="sm"
                type="button"
                onClick={() => void insert(slotIndex, piece.id)}
              >
                {piece.label}
              </Button>
            ))}
            {onNavigateToLibrary && (
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => {
                  setInsertingAtIndex(null);
                  onNavigateToLibrary(page);
                }}
              >
                From library…
              </Button>
            )}
          </div>
        </div>
      );
    }

    return (
      <div key={`insert-chip-${slotIndex}`} className="outline-insert-divider">
        <Tooltip hidePreview={false}>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 rounded-full border border-dashed border-hairline px-2.5 text-[10px] font-normal text-muted"
              onClick={() => setInsertingAtIndex(slotIndex)}
              aria-label={insertLabel}
            >
              <Plus size={12} />
              <span>Add section here</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Add section here</TooltipContent>
        </Tooltip>
      </div>
    );
  };

  return (
    <div
      className="page-outline-drawer"
      onScroll={() => {
        if (dragRef.current) cancelDrag(true);
      }}
    >
      <div className="page-outline-head">
        <div className="page-outline-title-group">
          <span className="page-outline-title">Page Structure</span>
          <span className="page-outline-count">{sections.length} blocks</span>
          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="page-outline-undo"
                  disabled={!canUndo || loading}
                  onClick={() => void undo()}
                >
                  <Undo2 size={14} />
                  <span>Undo</span>
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>Undo last change (⌘Z)</TooltipContent>
          </Tooltip>
        </div>
        {pages.length > 1 && (
          <Select
            value={page}
            onValueChange={(value) => setPage(normalizeSiteRoute(value))}
          >
            <SelectTrigger
              size="sm"
              aria-label="Page to outline"
              className="w-auto"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(pages.some((p) => p.page === page)
                ? pages
                : [{ page, file: '' }, ...pages]
              ).map((p) => (
                <SelectItem key={p.page} value={p.page}>
                  {p.page}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {message && (
        <div className="notice page-outline-notice" role="alert">
          {message}
        </div>
      )}

      <div ref={listRef} className="outline-sections-list">
        {renderInsertDivider(-1)}

        {sections.length === 0 ? (
          <p className="hint page-outline-empty">
            {loading ? 'Reading structure…' : 'No sections detected.'}
          </p>
        ) : (
          sections.map((sec, idx) => {
            const isEditingAnchor = editingAnchorIndex === idx;
            const isDragging = draggingIndex === idx;
            return (
              <div key={sec.index} className="outline-section">
                <div
                  ref={(node) => {
                    rowRefs.current[idx] = node;
                  }}
                  className={
                    isDragging
                      ? 'outline-row outline-row-dragging'
                      : 'outline-row'
                  }
                >
                  <div className="outline-row-main">
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="outline-drag-handle size-5"
                            aria-label={`Drag to reorder ${sec.name}`}
                            disabled={loading || sections.length < 2}
                            onPointerDown={(e) => onDragHandleDown(idx, e)}
                            onPointerMove={onDragHandleMove}
                            onPointerUp={onDragHandleUp}
                            onPointerCancel={onDragHandleCancel}
                          >
                            <GripVertical size={12} />
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Drag to reorder section</TooltipContent>
                    </Tooltip>
                    <div className="outline-row-text">
                      <div className="outline-row-title">
                        <span className="outline-row-name">{sec.name}</span>
                        {sec.anchorId && (
                          <span className="outline-row-anchor">
                            #{sec.anchorId}
                          </span>
                        )}
                      </div>
                      {sec.preview && (
                        <span className="outline-row-preview">
                          {sec.preview}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="outline-row-actions">
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-5"
                            aria-label={`Move ${sec.name} up`}
                            disabled={idx === 0 || loading}
                            onClick={() => void move(idx, idx - 1)}
                          >
                            <ChevronUp size={12} />
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Move up</TooltipContent>
                    </Tooltip>
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-5"
                            aria-label={`Move ${sec.name} down`}
                            disabled={idx === sections.length - 1 || loading}
                            onClick={() => void move(idx, idx + 1)}
                          >
                            <ChevronDown size={12} />
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Move down</TooltipContent>
                    </Tooltip>
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-5"
                            aria-label={`Duplicate ${sec.name}`}
                            disabled={loading}
                            onClick={() => void duplicate(idx)}
                          >
                            <Copy size={12} />
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Duplicate section</TooltipContent>
                    </Tooltip>
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <Button
                          ref={(node) => {
                            anchorButtonRefs.current[idx] = node;
                          }}
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="size-5"
                          aria-label={`Set anchor for ${sec.name}`}
                          aria-expanded={isEditingAnchor}
                          onClick={() => {
                            setEditingAnchorIndex(isEditingAnchor ? null : idx);
                            setAnchorValue(sec.anchorId ?? '');
                          }}
                        >
                          <Hash size={12} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Set anchor tag</TooltipContent>
                    </Tooltip>
                    <Tooltip hidePreview={false}>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="size-5"
                            aria-label={`Delete ${sec.name}`}
                            disabled={loading}
                            onClick={() => void remove(idx)}
                          >
                            <X size={12} />
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>Delete section</TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                {isEditingAnchor && (
                  <div ref={anchorEditorRef} className="outline-anchor-editor">
                    <Input
                      type="text"
                      aria-label={`Anchor ID for ${sec.name}`}
                      placeholder="anchor-id (e.g. services)"
                      value={anchorValue}
                      onChange={(e) => setAnchorValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter' && !loading) {
                          e.preventDefault();
                          void saveAnchor(idx);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          anchorButtonRefs.current[idx]?.focus();
                          setEditingAnchorIndex(null);
                        }
                      }}
                      className="h-6 flex-1 min-w-0 rounded-[3px] px-2 text-[11px]"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      aria-label={`Save anchor for ${sec.name}`}
                      disabled={loading}
                      onClick={() => void saveAnchor(idx)}
                    >
                      Save #
                    </Button>
                  </div>
                )}

                {renderInsertDivider(idx)}
              </div>
            );
          })
        )}
      </div>

      {onNavigateToLibrary && (
        <Button
          type="button"
          variant="outline"
          className="outline-library-cta"
          onClick={() => onNavigateToLibrary(page)}
        >
          <Plus size={14} />
          <span>Add component from library</span>
        </Button>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </div>
    </div>
  );
}
