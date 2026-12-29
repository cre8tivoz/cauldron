import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TopBar,
  type StageMode,
  type WorkspaceView,
} from './components/TopBar';
import { Button } from './components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog';
import { usePreviewOverlayOpen } from './components/ui/preview-overlay';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from './components/ui/tooltip';
import { AgentPanel } from './components/AgentPanel';
import { Inspector } from './components/Inspector';
import { PreviewStage } from './components/PreviewStage';
import { Splitter } from './components/Splitter';
import { StatusBar } from './components/StatusBar';
import { DesignPanel } from './components/DesignPanel';
import {
  ContentPanel,
  type ContentDiscardResult,
} from './components/ContentPanel';
import { SeoPanel } from './components/SeoPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { QualityPanel } from './components/QualityPanel';
import { PublishPanel } from './components/PublishPanel';
import { ProjectHome } from './components/ProjectHome';
import { NoSiteGate } from './components/NoSiteGate';
import {
  CauldronMark,
  ComponentsIcon,
  ContentIcon,
  DesignIcon,
  QualityIcon,
  ProjectsIcon,
  SeoIcon,
  SitesIcon,
} from './components/Icons';
import {
  DRAFT_SAVE_DELAY_MS,
  clearDraftSchedule,
  noteDraftChange,
  type DraftSchedule,
} from './draft-schedule';
import {
  describeDraftBanner,
  draftKeysForOperation,
  selectionDraftValue,
} from './draft-restore';
import { mergeProblemMessages } from './problems';
import { computePreviewBounds, type PreviewViewport } from './preview-viewport';
import type { EditingLayer } from './responsive-layer';
import { previewRouteFromUrl } from './status-bar';
import {
  INITIAL_AGENT_STREAM,
  applyAgentStreamEvent,
  beginAgentStream,
  failAgentStream,
  finishAgentStream,
  type AgentStreamState,
  type AgentTool,
} from './agent-stream';

type PreviewState = { running: boolean; url: string | null };

const AGENT_MIN = 320;
const AGENT_MAX = 620;
const AGENT_DEFAULT = 400;
const INSPECTOR_MIN = 260;
const INSPECTOR_MAX = 460;
const INSPECTOR_DEFAULT = 310;

function isTextInputFocused(): boolean {
  if (!document.hasFocus()) return false;
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type.toLowerCase();
    return ![
      'button',
      'submit',
      'reset',
      'checkbox',
      'radio',
      'file',
      'image',
      'range',
      'color',
    ].includes(type);
  }
  return false;
}

function ConfirmDialog({
  title,
  body,
  cancelLabel,
  confirmLabel,
  busy = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  busy?: boolean;
  keepOpenOnConfirm?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{body}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="sm:justify-start">
          <Button
            variant="default"
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function App() {
  const [site, setSite] = useState<CauldronSite | null>(null);
  const currentSiteRootRef = useRef<string | null>(null);
  const [preview, setPreview] = useState<PreviewState>({
    running: false,
    url: null,
  });
  const currentPage = previewRouteFromUrl(preview.url);
  const [previewViewport, setPreviewViewport] =
    useState<PreviewViewport>('desktop');
  const [compareWidths, setCompareWidths] = useState(false);
  // Deliberately separate from previewViewport (WDL-244): switching preview
  // width or Compare widths never silently turns on breakpoint overrides.
  const [editingLayer, setEditingLayer] = useState<EditingLayer>('base');
  const [selection, setSelection] = useState<CauldronSelection | null>(null);
  const [drafts, setDrafts] = useState<CauldronDraft[]>([]);
  const [status, setStatus] = useState('Ready');
  const [problem, setProblem] = useState<string | null>(null);
  // Every failure also goes to the console (rule 4).
  useEffect(() => {
    if (problem) console.error(problem);
  }, [problem]);
  const [conflict, setConflict] = useState<{
    file: string;
    reason: string;
    operation: unknown;
    selectionId: string | null;
  } | null>(null);
  const [picking, setPicking] = useState(true);
  const [view, setView] = useState<WorkspaceView>('projects');
  const [designReturnView, setDesignReturnView] = useState<'build' | 'quality'>(
    'build',
  );
  const [libraryTargetPage, setLibraryTargetPage] = useState<string | null>(
    null,
  );
  const [direction, setDirection] = useState<CauldronDirectionSummary | null>(
    null,
  );
  const [installingPackages, setInstallingPackages] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const installRequestIdRef = useRef(0);
  const [busy, setBusy] = useState(false);
  const [agentWidth, setAgentWidth] = useState(AGENT_DEFAULT);
  const [inspectorWidth, setInspectorWidth] = useState(INSPECTOR_DEFAULT);
  const [agentCollapsed, setAgentCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  // Edit shows the working rail; Preview is the site alone, with an exit
  // affordance in the same toggle (and Escape) so nobody gets trapped.
  const [stageMode, setStageMode] = useState<StageMode>('edit');
  const [agentTool, setAgentTool] = useState<AgentTool>('antigravity');
  const [agentRuns, setAgentRuns] = useState<CauldronRun[]>([]);
  const [agentStream, setAgentStream] =
    useState<AgentStreamState>(INITIAL_AGENT_STREAM);
  const [sitePages, setSitePages] = useState<
    Array<{ page: string; file: string }>
  >([]);

  const refreshSitePages = useCallback(async () => {
    const targetRoot = currentSiteRootRef.current;
    try {
      const res = (await window.cauldron.runAction({
        action: 'listPages',
      })) as {
        ok?: boolean;
        pages?: Array<{ page: string; file: string }>;
      };
      if (currentSiteRootRef.current !== targetRoot) return;
      if (Array.isArray(res.pages)) {
        setSitePages(res.pages);
      } else {
        setSitePages([]);
      }
    } catch {
      if (currentSiteRootRef.current !== targetRoot) return;
      setSitePages([]);
    }
  }, []);

  const refreshAgentRuns = useCallback(async () => {
    const targetRoot = currentSiteRootRef.current;
    const fetchedRuns = await window.cauldron.runs();
    if (currentSiteRootRef.current !== targetRoot) return;
    setAgentRuns(fetchedRuns);
  }, []);

  const undoRunById = useCallback(
    async (id: string) => {
      const result = await window.cauldron.undoRun(id);
      if (!result.ok) {
        setProblem(result.problem ?? 'That change could not be undone.');
        return;
      }
      await refreshAgentRuns();
      if (site?.root) void window.cauldron.reloadPreview();
    },
    [refreshAgentRuns, site?.root],
  );

  const installMissingPackages = useCallback(async (): Promise<{
    ok: boolean;
    problem?: string;
  }> => {
    if (!site || !site.missingPackages || site.missingPackages.length === 0) {
      return { ok: false, problem: 'No missing packages to install.' };
    }
    const targetRoot = site.root;
    const reqId = ++installRequestIdRef.current;
    setInstallingPackages(true);
    setInstallError(null);
    try {
      const res = await window.cauldron.installMissingPackages(
        site.missingPackages,
      );
      if (currentSiteRootRef.current !== targetRoot) {
        return { ok: false };
      }
      if (!res.ok) {
        const problemText = res.problem || res.log || 'Installation failed.';
        setInstallError(problemText);
        return { ok: false, problem: problemText };
      }
      if (res.site) {
        setSite(res.site);
      }
      return { ok: true };
    } catch (err) {
      const problemText = err instanceof Error ? err.message : String(err);
      if (currentSiteRootRef.current === targetRoot) {
        setInstallError(problemText);
      }
      return { ok: false, problem: problemText };
    } finally {
      if (installRequestIdRef.current === reqId) {
        setInstallingPackages(false);
      }
    }
  }, [site]);

  const setAgentMessage = useCallback((message: string | null) => {
    setAgentStream((current) => ({ ...current, message }));
  }, []);

  const sendAgentRequest = useCallback(
    async (
      selectedTool: AgentTool,
      rawPrompt: string,
    ): Promise<{ ok: boolean; problem?: string }> => {
      const promptText = rawPrompt.trim();
      if (!site) return { ok: false, problem: 'Open a site first.' };
      if (!promptText) return { ok: false, problem: 'Enter a request first.' };
      setAgentTool(selectedTool);
      setAgentCollapsed(false);
      setAgentStream((current) => beginAgentStream(current, promptText));
      try {
        const result = await window.cauldron.agentSend({
          tool: selectedTool,
          request: promptText,
        });
        if (!result.ok) {
          const problemText = result.problem ?? 'The agent could not start.';
          setAgentStream((current) => failAgentStream(current, problemText));
          return { ok: false, problem: problemText };
        }
        return { ok: true };
      } catch (error) {
        const problemText = `The agent could not start: ${
          error instanceof Error ? error.message : String(error)
        }`;
        setAgentStream((current) => failAgentStream(current, problemText));
        return { ok: false, problem: problemText };
      }
    },
    [site],
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftSchedule = useRef<DraftSchedule>(clearDraftSchedule());
  const draftValues = useRef<Map<string, CauldronDraft>>(new Map());
  const draftGen = useRef<Map<string, number>>(new Map());
  const draftSiteRoot = useRef<string | null>(null);
  const recoveryDraftKeys = useRef<Set<string>>(new Set());
  // Edits typed in the window that have not reached recovery storage yet, so
  // publishing can refuse them (plan 5.1).
  const [unsavedEdits, setUnsavedEdits] = useState(0);
  const [contentUnsaved, setContentUnsaved] = useState(false);
  const contentDiscardDraftsRef = useRef<
    ((root: string) => Promise<ContentDiscardResult>) | null
  >(null);
  const [seoUnsaved, setSeoUnsaved] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [recentProjects, setRecentProjects] = useState<CauldronRecent[]>([]);
  const [recentProjectsProblem, setRecentProjectsProblem] = useState<
    string | null
  >(null);
  const [confirmDiscardDrafts, setConfirmDiscardDrafts] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState<{
    root: string;
    clearStoredDrafts: boolean;
  } | null>(null);
  const [discardingLeave, setDiscardingLeave] = useState(false);
  const [confirmLeaveView, setConfirmLeaveView] = useState<{
    nextView: WorkspaceView;
    focusNewForm?: boolean;
    designReturn?: 'build' | 'quality';
    libraryPage?: string | null;
  } | null>(null);
  const [draftResetVersion, setDraftResetVersion] = useState(0);
  const [inspectorResetNonce, setInspectorResetNonce] = useState(0);
  const [historyState, setHistoryState] = useState<{
    canUndo: boolean;
    canRedo: boolean;
  }>({ canUndo: false, canRedo: false });
  const undoRef = useRef<() => Promise<void>>(async () => {});
  const redoRef = useRef<() => Promise<void>>(async () => {});

  // Load whatever the app already knows, then follow it.
  useEffect(() => {
    let mounted = true;
    let directionReq = 0;
    const initialDirectionReq = ++directionReq;
    void window.cauldron
      .direction()
      .then((next) => {
        if (mounted && directionReq === initialDirectionReq) {
          setDirection(next);
        }
      })
      .catch((error: unknown) => {
        console.error('Could not load initial direction:', error);
        if (mounted && directionReq === initialDirectionReq) {
          const message = `Could not load initial direction: ${
            error instanceof Error ? error.message : String(error)
          }`;
          setProblem((current) => mergeProblemMessages(current, message));
        }
      });

    void window.cauldron
      .state()
      .then((state) => {
        if (!mounted) return;
        setSite(state.site);
        if (state.site) {
          currentSiteRootRef.current = state.site.root;
        }
        if (state.direction !== undefined) {
          directionReq += 1;
          setDirection(state.direction);
        }
        setPreview({ running: state.running, url: state.url });
        setSelection(state.selection);
        if (state.history) setHistoryState(state.history);
        else if (state.selection) setHistoryState(state.selection.history);
        recoveryDraftKeys.current = new Set(
          state.drafts.map((draft) => draft.key),
        );
        setDrafts(state.drafts);
        if (state.status.length > 0)
          setStatus(state.status[state.status.length - 1]);
        if (state.problem) {
          setProblem((current) =>
            mergeProblemMessages(current, state.problem ?? null),
          );
        }
      })
      .catch((error: unknown) => {
        console.error('Could not load initial state:', error);
        if (mounted) {
          const message = `Could not load initial state: ${
            error instanceof Error ? error.message : String(error)
          }`;
          setProblem((current) => mergeProblemMessages(current, message));
        }
      });

    const offSite = window.cauldron.on('cauldron:site', (payload: never) => {
      const next = payload as {
        site: CauldronSite | null;
        drafts: CauldronDraft[];
        direction?: CauldronDirectionSummary | null;
        recovered?: boolean;
        history?: { canUndo: boolean; canRedo: boolean };
      };
      const isNewSite =
        Boolean(next.site) && next.site?.root !== currentSiteRootRef.current;
      currentSiteRootRef.current = next.site?.root ?? null;
      const incoming = next.drafts ?? [];
      if (next.recovered || isNewSite || !next.site) {
        recoveryDraftKeys.current = new Set(incoming.map((draft) => draft.key));
        if (draftTimer.current) clearTimeout(draftTimer.current);
        draftTimer.current = null;
        draftSchedule.current = clearDraftSchedule();
        draftValues.current.clear();
        draftSiteRoot.current = null;
        setUnsavedEdits(0);
        setContentUnsaved(false);
        setConfirmDiscardDrafts(false);
      } else {
        const present = new Set(incoming.map((draft) => draft.key));
        recoveryDraftKeys.current = new Set(
          [...recoveryDraftKeys.current].filter((key) => present.has(key)),
        );
      }
      setSite(next.site);
      setDrafts(incoming);
      if (next.direction !== undefined) {
        directionReq += 1;
        setDirection(next.direction);
      } else {
        const targetRoot = next.site?.root ?? null;
        const req = ++directionReq;
        void window.cauldron
          .direction()
          .then((dir) => {
            if (
              mounted &&
              directionReq === req &&
              currentSiteRootRef.current === targetRoot
            ) {
              setDirection(dir);
            }
          })
          .catch((error: unknown) => {
            console.error('Could not refresh site direction:', error);
            if (
              mounted &&
              directionReq === req &&
              currentSiteRootRef.current === targetRoot
            ) {
              const message = `Could not refresh site direction: ${
                error instanceof Error ? error.message : String(error)
              }`;
              setProblem((current) => mergeProblemMessages(current, message));
            }
          });
      }
      setSelection(null);
      if (next.recovered || isNewSite || !next.site) {
        setProblem(null);
      }
      setConflict(null);
      if (isNewSite || !next.site) {
        setVersionHistoryOpen(false);
        setProjectMenuOpen(false);
        setConfirmOpen(null);
        setConfirmLeaveView(null);
        setLibraryTargetPage(null);
        setContentUnsaved(false);
        setSeoUnsaved(false);
        setEditingLayer('base');
        setInstallError(null);
        setAgentStream(INITIAL_AGENT_STREAM);
        setHistoryState(next.history ?? { canUndo: false, canRedo: false });
      } else if (next.history) {
        setHistoryState(next.history);
      }
      if (isNewSite) {
        setStageMode('edit');
        setView('build');
      }
    });

    const offPreview = window.cauldron.on(
      'cauldron:preview',
      (payload: never) => {
        const next = payload as PreviewState;
        setPreview(next);
      },
    );

    const offStatus = window.cauldron.on(
      'cauldron:status',
      (payload: never) => {
        setStatus(payload as unknown as string);
      },
    );

    const offProblem = window.cauldron.on(
      'cauldron:problem',
      (payload: never) => {
        setProblem((current) =>
          mergeProblemMessages(current, payload as unknown as string),
        );
      },
    );

    const offSelection = window.cauldron.on(
      'cauldron:selection',
      (payload: never) => {
        const next = payload as unknown as CauldronSelection | null;
        setSelection(next);
        setConflict((current) =>
          current && current.selectionId !== (next?.id ?? null)
            ? null
            : current,
        );
      },
    );

    const offDrafts = window.cauldron.on(
      'cauldron:drafts',
      (payload: never) => {
        const next = payload as { drafts: CauldronDraft[] };
        const incoming = next.drafts ?? [];
        const present = new Set(incoming.map((draft) => draft.key));
        recoveryDraftKeys.current = new Set(
          [...recoveryDraftKeys.current].filter((key) => present.has(key)),
        );
        // When no unflushed local timer is pending, prune any flushed keys that
        // were restored or discarded on disk so unsavedEdits stays accurate.
        if (draftTimer.current === null && draftValues.current.size > 0) {
          let pruned = false;
          for (const key of draftValues.current.keys()) {
            if (!present.has(key)) {
              draftValues.current.delete(key);
              pruned = true;
            }
          }
          if (pruned) setUnsavedEdits(draftValues.current.size);
        }
        if (incoming.length === 0) setConfirmDiscardDrafts(false);
        setDrafts(incoming);
      },
    );

    const offMenu = window.cauldron.on('cauldron:menu', (payload: never) => {
      const action = payload as unknown as {
        action:
          | 'new-project'
          | 'open-project'
          | 'project-home'
          | 'undo'
          | 'redo';
        editorFocused?: boolean;
      };
      if (action.action === 'project-home') navigateToRef.current('projects');
      if (action.action === 'new-project') {
        navigateToRef.current('projects', { focusNewForm: true });
      }
      if (action.action === 'open-project') openSiteRef.current();
      if (action.action === 'undo') {
        if (action.editorFocused !== false && isTextInputFocused()) {
          void window.cauldron
            .textUndo()
            .then((ok) => {
              if (!ok) console.error('Could not run text undo.');
            })
            .catch((error: unknown) => {
              const detail =
                error instanceof Error ? error.message : String(error);
              const message = `Could not run text undo: ${detail}`;
              console.error(message, error);
              setProblem((current) => mergeProblemMessages(current, message));
            });
        } else {
          void undoRef.current();
        }
      }
      if (action.action === 'redo') {
        if (action.editorFocused !== false && isTextInputFocused()) {
          void window.cauldron
            .textRedo()
            .then((ok) => {
              if (!ok) console.error('Could not run text redo.');
            })
            .catch((error: unknown) => {
              const detail =
                error instanceof Error ? error.message : String(error);
              const message = `Could not run text redo: ${detail}`;
              console.error(message, error);
              setProblem((current) => mergeProblemMessages(current, message));
            });
        } else {
          void redoRef.current();
        }
      }
    });

    const offHistory = window.cauldron.on(
      'cauldron:history',
      (payload: never) => {
        setHistoryState(
          payload as unknown as { canUndo: boolean; canRedo: boolean },
        );
        if (currentSiteRootRef.current) void refreshSitePages();
      },
    );

    const offAgentEvent = window.cauldron.on(
      'cauldron:agent-event',
      (payload: never) => {
        const event = payload as CauldronAgentEvent;
        setAgentStream((current) => applyAgentStreamEvent(current, event));
      },
    );

    const offAgentDone = window.cauldron.on(
      'cauldron:agent-done',
      (payload: never) => {
        const result = payload as { runId?: string; note: string };
        setAgentStream((current) =>
          finishAgentStream(current, result.note, result.runId),
        );
        void refreshAgentRuns();
        if (currentSiteRootRef.current) void refreshSitePages();
      },
    );

    const onWindowError = (event: ErrorEvent) => {
      const msg = event.error
        ? event.error instanceof Error
          ? event.error.message
          : String(event.error)
        : event.message;
      if (
        !event.error &&
        (msg === 'ResizeObserver loop limit exceeded' ||
          msg ===
            'ResizeObserver loop completed with undelivered notifications')
      ) {
        return;
      }
      setProblem(`Unexpected error: ${msg || 'Unknown renderer error'}`);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : String(reason ?? 'Unknown error');
      setProblem(`Unexpected error: ${msg}`);
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    return () => {
      offSite();
      offPreview();
      offStatus();
      offProblem();
      offSelection();
      offDrafts();
      offMenu();
      offHistory();
      offAgentEvent();
      offAgentDone();
      mounted = false;
      if (draftTimer.current) {
        clearTimeout(draftTimer.current);
        draftTimer.current = null;
        draftSchedule.current = clearDraftSchedule();
        const originatingRoot = draftSiteRoot.current;
        draftSiteRoot.current = null;
        if (draftValues.current.size > 0 && originatingRoot) {
          void window.cauldron
            .mergeDrafts([...draftValues.current.values()], originatingRoot)
            .catch((error: unknown) => {
              console.error('Could not flush pending drafts:', error);
            });
        }
      }
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, [refreshAgentRuns, refreshSitePages]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.key.toLowerCase() !== 'z' ||
        isTextInputFocused()
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) void redoRef.current();
      else void undoRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (view === 'build' || view === 'quality' || !site?.root) {
      void refreshAgentRuns();
    }
  }, [refreshAgentRuns, site?.root, view]);

  useEffect(() => {
    if (site?.root) {
      void refreshSitePages();
    } else {
      setSitePages([]);
    }
  }, [refreshSitePages, site?.root]);

  useEffect(() => {
    if (!projectMenuOpen && !site?.root) return;
    let active = true;
    window.cauldron
      .projectsHome()
      .then((result) => {
        if (!active) return;
        setRecentProjects(result.projects ?? []);
        if (result.problem) {
          console.error(
            'Could not load recent projects for menu:',
            result.problem,
          );
          setRecentProjectsProblem(result.problem);
          if (projectMenuOpen) setProblem(result.problem);
        } else {
          setRecentProjectsProblem(null);
        }
      })
      .catch((error: unknown) => {
        const message = `Could not load recent projects: ${
          error instanceof Error ? error.message : String(error)
        }`;
        console.error('Could not load recent projects for menu:', error);
        if (!active) return;
        setRecentProjectsProblem(message);
        if (projectMenuOpen) setProblem(message);
      });
    return () => {
      active = false;
    };
  }, [projectMenuOpen, site?.root]);

  const modalBlockingPreview = Boolean(
    confirmOpen ||
    confirmDiscardDrafts ||
    confirmLeaveView ||
    versionHistoryOpen ||
    projectMenuOpen,
  );
  const overlayOpen = usePreviewOverlayOpen();
  // Radix portals (Select, DropdownMenu, Popover, Tooltip) drop over the
  // native preview, so the single preview hides while any portal is open.
  // PreviewStage hides (not drops) compare frames itself, so their page state
  // survives a quick look at a menu.
  const previewCovered = modalBlockingPreview || overlayOpen;

  useEffect(() => {
    if (stageMode !== 'preview') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || previewCovered) return;
      if (event.key === 'Escape') setStageMode('edit');
    };
    const offPreviewEscape = window.cauldron.on('cauldron:exit-preview', () =>
      setStageMode('edit'),
    );
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      offPreviewEscape();
    };
  }, [stageMode, previewCovered]);

  // The preview is a separate view laid over the middle column, so it needs the exact rectangle.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const measure = () => {
      const rect = stage.getBoundingClientRect();
      // Compare mode puts three of its own views over this stage, and modal
      // dialogs must not sit underneath a native child view; hide the single
      // preview whenever either is active.
      void window.cauldron.setPreviewBounds(
        compareWidths || previewCovered
          ? { x: 0, y: 0, width: 0, height: 0 }
          : computePreviewBounds(rect, previewViewport),
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [
    agentWidth,
    inspectorWidth,
    agentCollapsed,
    inspectorCollapsed,
    view,
    site?.root,
    preview.running,
    previewViewport,
    compareWidths,
    previewCovered,
  ]);

  useEffect(() => {
    if (view !== 'build' || !site?.root)
      void window.cauldron.setPreviewBounds({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      });
  }, [view, site?.root]);

  useEffect(() => {
    if (!site || !preview.running) return;
    const effectivePicking = picking && stageMode === 'edit';
    void window.cauldron.pickMode(effectivePicking).catch((err) => {
      setProblem(
        `Could not update click-to-select mode: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    });
  }, [picking, stageMode, site, preview.running, preview.url]);

  const queueDraft = useCallback(
    (field: string, value: string) => {
      if (!selection) return;
      const key = `${selection.file}:${selection.line}:${selection.column}:${field}`;
      draftGen.current.set(key, (draftGen.current.get(key) ?? 0) + 1);
      const nextValue = selectionDraftValue(selection, field, value);
      if (nextValue === null) {
        draftValues.current.delete(key);
        setUnsavedEdits(draftValues.current.size);
        if (draftValues.current.size === 0) {
          if (draftTimer.current) clearTimeout(draftTimer.current);
          draftTimer.current = null;
          draftSchedule.current = clearDraftSchedule();
          draftSiteRoot.current = null;
        }
        // Remove only this reverted key so other live or recovered drafts stay intact.
        void window.cauldron.removeDrafts([key]);
        return;
      }
      const targetRoot = currentSiteRootRef.current;
      draftSiteRoot.current = targetRoot;
      draftValues.current.set(key, {
        key,
        file: selection.file,
        line: selection.line,
        column: selection.column,
        name: selection.name,
        field,
        value: nextValue,
        baseHash: selection.baseHash,
        savedAt: Date.now(),
      });
      setUnsavedEdits(draftValues.current.size);
      const next = noteDraftChange(draftSchedule.current, Date.now());
      if (next.dueAt === draftSchedule.current.dueAt) return;
      draftSchedule.current = next;
      draftTimer.current = setTimeout(() => {
        const originatingRoot = draftSiteRoot.current ?? targetRoot;
        const snapshot = [...draftValues.current.values()];
        draftTimer.current = null;
        draftSchedule.current = clearDraftSchedule();
        if (originatingRoot) {
          void window.cauldron
            .mergeDrafts(snapshot, originatingRoot)
            .then((saved) => {
              if (!saved && currentSiteRootRef.current === originatingRoot) {
                const msg =
                  'Could not save crash-recovery drafts. Your edits are still in this window.';
                console.error('[drafts] mergeDrafts returned false');
                setProblem(msg);
              }
            })
            .catch((error: unknown) => {
              if (currentSiteRootRef.current === originatingRoot) {
                const detail =
                  error instanceof Error ? error.message : String(error);
                console.error('[drafts] mergeDrafts failed:', error);
                setProblem(`Could not save crash-recovery drafts: ${detail}`);
              }
            });
        }
      }, DRAFT_SAVE_DELAY_MS);
    },
    [selection],
  );

  const openSiteRef = useRef<() => void>(() => {});

  const [pendingExisting, setPendingExisting] = useState<{
    root: string;
    setup: CauldronDependencySetup;
    problem: string;
  } | null>(null);
  const [newFormSignal, setNewFormSignal] = useState(0);

  const applyNavigation = useCallback(
    (target: {
      nextView: WorkspaceView;
      focusNewForm?: boolean;
      designReturn?: 'build' | 'quality';
      libraryPage?: string | null;
    }) => {
      if (target.nextView !== 'build') setStageMode('edit');
      if (target.nextView === 'design') {
        setDesignReturnView(target.designReturn ?? 'build');
      }
      if (target.nextView === 'library') {
        setLibraryTargetPage(target.libraryPage ?? currentPage);
      }
      setView(target.nextView);
      if (target.focusNewForm) {
        setNewFormSignal((signal) => signal + 1);
      } else {
        setNewFormSignal(0);
      }
    },
    [currentPage],
  );

  const navigateTo = useCallback(
    (
      nextView: WorkspaceView,
      options?: {
        focusNewForm?: boolean;
        designReturn?: 'build' | 'quality';
        libraryPage?: string | null;
      },
    ) => {
      if (nextView === view) {
        if (options?.focusNewForm) {
          setNewFormSignal((signal) => signal + 1);
        }
        if (nextView === 'library' && options?.libraryPage !== undefined) {
          setLibraryTargetPage(options.libraryPage);
        }
        return;
      }
      if (
        (view === 'content' && contentUnsaved) ||
        (view === 'seo' && seoUnsaved)
      ) {
        setConfirmLeaveView({ nextView, ...options });
        return;
      }
      applyNavigation({ nextView, ...options });
    },
    [view, contentUnsaved, seoUnsaved, applyNavigation],
  );
  const navigateToRef = useRef(navigateTo);
  navigateToRef.current = navigateTo;

  const beginOpen = useCallback(
    async (root: string, discardConfirmed = false) => {
      if (busy) return;
      if (
        !discardConfirmed &&
        (unsavedEdits > 0 || contentUnsaved || seoUnsaved)
      ) {
        setConfirmOpen({
          root,
          clearStoredDrafts: unsavedEdits > 0 || contentUnsaved,
        });
        return;
      }
      setBusy(true);
      setProblem(null);
      try {
        const result = await window.cauldron.openSite(root);
        if ('needsConfirm' in result) {
          setConfirmOpen({ root: result.root, clearStoredDrafts: true });
          setProblem(result.problem);
          return;
        }
        if ('needsPreparation' in result) {
          setPendingExisting({
            root,
            setup: result.setup,
            problem: result.problem,
          });
          setView('projects');
          return;
        }
        if ('problem' in result) setProblem(result.problem);
      } catch (error) {
        setProblem(
          `Opening the project failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, unsavedEdits, contentUnsaved, seoUnsaved],
  );
  const beginOpenRef = useRef(beginOpen);
  beginOpenRef.current = beginOpen;

  const discardAndOpen = useCallback(async () => {
    const target = confirmOpen;
    setConfirmOpen(null);
    if (target?.clearStoredDrafts) {
      if (draftTimer.current) {
        clearTimeout(draftTimer.current);
        draftTimer.current = null;
        draftSchedule.current = clearDraftSchedule();
      }
      const originRoot = currentSiteRootRef.current;
      if (originRoot && contentDiscardDraftsRef.current) {
        const contentRes = await contentDiscardDraftsRef.current(originRoot);
        if (!contentRes.ok) {
          const msg =
            contentRes.problem ??
            'Unsaved content drafts could not be discarded.';
          console.error('[drafts]', msg);
          setProblem(msg);
          return;
        }
      }
      let discarded = false;
      try {
        discarded = await window.cauldron.discardDrafts();
      } catch (error) {
        console.error('[drafts] discardDrafts failed:', error);
        setProblem(
          `Could not discard saved recovery drafts: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        return;
      }
      if (!discarded) {
        console.error('[drafts] discardDrafts returned false');
        setProblem(
          'Could not discard saved recovery drafts. Nothing was cleared.',
        );
        return;
      }
      draftValues.current.clear();
      draftSiteRoot.current = null;
      recoveryDraftKeys.current.clear();
      setUnsavedEdits(0);
      setContentUnsaved(false);
      setDrafts([]);
    }
    if (target?.root) void beginOpenRef.current(target.root, true);
  }, [confirmOpen]);

  const choosingFolder = useRef(false);
  const openSite = useCallback(async () => {
    if (busy || choosingFolder.current) return;
    choosingFolder.current = true;
    setProblem(null);
    try {
      const result = await window.cauldron.openSiteDialog();
      if ('picked' in result) {
        await beginOpenRef.current(result.picked);
        return;
      }
      if ('problem' in result) setProblem(result.problem);
    } catch (error) {
      setProblem(
        `Opening the site failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      choosingFolder.current = false;
    }
  }, [busy]);
  openSiteRef.current = openSite;

  const openPath = beginOpen;

  const togglePreview = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = preview.running
        ? await window.cauldron.stopPreview()
        : await window.cauldron.startPreview();
      if (result && typeof result === 'object' && 'problem' in result) {
        setProblem((result as { problem: string }).problem);
      }
    } catch (error) {
      setProblem(
        `The preview could not be ${preview.running ? 'stopped' : 'started'}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      // Always released, or one failed call would lock the toolbar for good.
      setBusy(false);
    }
  }, [preview.running]);

  const pruneDraftKeys = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    for (const key of keys) {
      draftValues.current.delete(key);
    }
    setUnsavedEdits(draftValues.current.size);
    if (draftValues.current.size === 0) {
      if (draftTimer.current) clearTimeout(draftTimer.current);
      draftTimer.current = null;
      draftSchedule.current = clearDraftSchedule();
      draftSiteRoot.current = null;
    }
  }, []);

  const apply = useCallback(
    async (operation: unknown, run: () => Promise<WriteOutcome>) => {
      setProblem(null);
      const targetKeys = draftKeysForOperation(selection, operation);
      const submittedGens = new Map(
        targetKeys.map((k) => [k, draftGen.current.get(k) ?? 0]),
      );
      const result = await run();
      if (result.ok) {
        setConflict(null);
        if (result.selection) setSelection(result.selection);
        const unchangedKeys = targetKeys.filter(
          (k) => (draftGen.current.get(k) ?? 0) === submittedGens.get(k),
        );
        if (unchangedKeys.length > 0) {
          pruneDraftKeys(unchangedKeys);
          await window.cauldron.removeDrafts(unchangedKeys);
        }
        return;
      }
      if (result.conflict) {
        setConflict({
          ...result.conflict,
          operation,
          selectionId: selection?.id ?? null,
        });
        return;
      }
      setProblem(result.problem ?? 'That change could not be saved.');
    },
    [pruneDraftKeys, selection],
  );

  const applyText = useCallback(
    (value: string) =>
      apply({ kind: 'text', value }, () => window.cauldron.applyText(value)),
    [apply],
  );

  const applyAttribute = useCallback(
    (name: string, value: string | null) =>
      apply({ kind: 'attribute', name, value }, () =>
        window.cauldron.applyAttribute(name, value),
      ),
    [apply],
  );

  const applyStyle = useCallback(
    (properties: Record<string, string>, layer?: EditingLayer) => {
      const targetLayer = layer ?? editingLayer;
      return apply({ kind: 'style', properties, layer: targetLayer }, () =>
        window.cauldron.applyStyle(properties, targetLayer),
      );
    },
    [apply, editingLayer],
  );

  const keepMine = useCallback(async () => {
    if (!conflict) return;
    if (conflict.selectionId !== (selection?.id ?? null)) {
      setConflict(null);
      return;
    }
    setProblem(null);
    const targetKeys = draftKeysForOperation(selection, conflict.operation);
    const submittedGens = new Map(
      targetKeys.map((k) => [k, draftGen.current.get(k) ?? 0]),
    );
    const result = await window.cauldron.forceWrite(conflict.operation);
    if (result.ok) {
      setConflict(null);
      if (result.selection) setSelection(result.selection);
      const unchangedKeys = targetKeys.filter(
        (k) => (draftGen.current.get(k) ?? 0) === submittedGens.get(k),
      );
      if (unchangedKeys.length > 0) {
        pruneDraftKeys(unchangedKeys);
        await window.cauldron.removeDrafts(unchangedKeys);
      }
    } else {
      setProblem(result.problem ?? 'That change could not be saved.');
    }
  }, [conflict, pruneDraftKeys, selection]);

  const useDisk = useCallback(async () => {
    const targetKeys = conflict
      ? draftKeysForOperation(selection, conflict.operation)
      : [];
    setConflict(null);
    if (targetKeys.length > 0) {
      pruneDraftKeys(targetKeys);
      await window.cauldron.removeDrafts(targetKeys);
    }
    const next = await window.cauldron.refreshSelection();
    setSelection(next);
    setInspectorResetNonce((n) => n + 1);
  }, [conflict, pruneDraftKeys, selection]);

  const undo = useCallback(async () => {
    const result = await window.cauldron.undo();
    if (!result.ok) setProblem(result.problem ?? 'Nothing could be undone.');
    setConflict(null);
  }, []);
  undoRef.current = undo;

  const redo = useCallback(async () => {
    const result = await window.cauldron.redo();
    if (!result.ok) setProblem(result.problem ?? 'Nothing could be redone.');
    setConflict(null);
  }, []);
  redoRef.current = redo;

  const newPage = useCallback(
    async (page: { path: string; title: string }): Promise<boolean> => {
      try {
        const result = await window.cauldron.newPage(page);
        if ('problem' in result && result.problem) {
          setProblem(result.problem);
          return false;
        }
        void refreshSitePages();
        return true;
      } catch (error) {
        setProblem(
          error instanceof Error ? error.message : 'Could not create the page.',
        );
        return false;
      }
    },
    [refreshSitePages],
  );

  const openPreviewPage = useCallback(async (pageRoute: string) => {
    try {
      const result = await window.cauldron.openPreviewPage(pageRoute);
      if (!result.ok) {
        setProblem(result.problem ?? `Could not open ${pageRoute}.`);
      }
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : `Could not open ${pageRoute}.`,
      );
    }
  }, []);

  const canUndo = historyState.canUndo;
  const canRedo = historyState.canRedo;

  const discardAndLeaveView = useCallback(async () => {
    const target = confirmLeaveView;
    if (!target || discardingLeave) return;
    // The project this discard was asked for. A native Open Project switch can
    // land while the discard is in flight; nothing below may then act on the
    // new project (#106).
    const originRoot = currentSiteRootRef.current;
    if (!originRoot) {
      // No project open, so there are no drafts to discard.
      setConfirmLeaveView(null);
      applyNavigation(target);
      return;
    }
    const switchedProject = () => currentSiteRootRef.current !== originRoot;
    setDiscardingLeave(true);
    try {
      if (view === 'content' && contentDiscardDraftsRef.current) {
        const result = await contentDiscardDraftsRef.current(originRoot);
        if (switchedProject()) {
          console.warn(
            'Discard finished after the project changed; leaving the new project as it is.',
          );
          return;
        }
        if (!result.ok) {
          const msg =
            result.problem ?? 'Unsaved content drafts could not be discarded.';
          console.error(msg);
          setProblem(msg);
          setConfirmLeaveView(null);
          return;
        }
        for (const key of result.keys) {
          recoveryDraftKeys.current.delete(key);
        }
      }
      setConfirmLeaveView(null);
      setContentUnsaved(false);
      setSeoUnsaved(false);
      applyNavigation(target);
    } finally {
      setDiscardingLeave(false);
    }
  }, [applyNavigation, confirmLeaveView, discardingLeave, view]);

  const discardConfirmedDrafts = useCallback(async () => {
    setConfirmDiscardDrafts(false);
    if (draftTimer.current) {
      clearTimeout(draftTimer.current);
      draftTimer.current = null;
      draftSchedule.current = clearDraftSchedule();
    }
    const originRoot = currentSiteRootRef.current;
    if (originRoot && contentDiscardDraftsRef.current) {
      const contentRes = await contentDiscardDraftsRef.current(originRoot);
      if (!contentRes.ok) {
        const msg =
          contentRes.problem ??
          'Unsaved content drafts could not be discarded.';
        console.error('[drafts]', msg);
        setProblem(msg);
        return;
      }
    }
    let discarded = false;
    try {
      discarded = await window.cauldron.discardDrafts();
    } catch (error) {
      console.error('[drafts] discardDrafts failed:', error);
      setProblem(
        `Could not discard saved recovery drafts: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    if (!discarded) {
      console.error('[drafts] discardDrafts returned false');
      setProblem(
        'Could not discard saved recovery drafts. Nothing was cleared.',
      );
      return;
    }
    draftValues.current.clear();
    draftSiteRoot.current = null;
    recoveryDraftKeys.current.clear();
    setUnsavedEdits(0);
    setContentUnsaved(false);
    setDrafts([]);
    setDraftResetVersion((version) => version + 1);
    const next = await window.cauldron.refreshSelection();
    setSelection(next);
  }, []);

  const draftBanner = describeDraftBanner(drafts, recoveryDraftKeys.current);

  // Only what the app actually reported; never placeholder wording.
  const contextualStatus =
    drafts.length > 0
      ? `${status} · ${drafts.length} unsaved draft${drafts.length === 1 ? '' : 's'}`
      : status;

  return (
    <div className="app">
      {/* 1. Left Icon Navigation Rail (68px wide) */}
      <nav className="rail" aria-label="Main tools">
        <div className="rail-mark" aria-hidden="true">
          <CauldronMark size={32} />
        </div>

        {/* The home screen is a place too: say so, and show when you are on it. */}
        <Tooltip hidePreview={false}>
          <TooltipTrigger asChild>
            <button
              className="rail-button"
              type="button"
              aria-current={view === 'projects' ? 'page' : undefined}
              aria-label="Projects"
              onClick={() => navigateTo('projects')}
            >
              <ProjectsIcon size={20} />
              <span className="rail-label">Projects</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Projects</TooltipContent>
        </Tooltip>

        <span className="rail-divider" aria-hidden="true" />

        {/* Everything below works on one site: name it, so the rail reads as
            "these are the tools for Sunrise Bakery", or admits none is open. */}
        <div
          className="rail-site-tools"
          role="group"
          aria-labelledby="rail-site-name"
        >
          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <span
                id="rail-site-name"
                className="rail-site-name"
                data-has-site={site ? 'true' : undefined}
              >
                {site ? site.name : 'No site open'}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right">
              {site ? site.name : 'No site open'}
            </TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'build' ? 'page' : undefined}
                aria-label="Editor"
                onClick={() => navigateTo('build')}
              >
                <SitesIcon size={20} />
                <span className="rail-label">Editor</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Editor</TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'content' ? 'page' : undefined}
                aria-label="Content"
                onClick={() => navigateTo('content')}
              >
                <ContentIcon size={20} />
                <span className="rail-label">Content</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Content</TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'seo' ? 'page' : undefined}
                aria-label="SEO"
                onClick={() => navigateTo('seo')}
              >
                <SeoIcon size={20} />
                <span className="rail-label">SEO</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">SEO</TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'library' ? 'page' : undefined}
                aria-label="Components"
                onClick={() => navigateTo('library')}
              >
                <ComponentsIcon size={20} />
                <span className="rail-label">Components</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Components</TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'design' ? 'page' : undefined}
                aria-label="Design directions"
                onClick={() => navigateTo('design', { designReturn: 'build' })}
              >
                <DesignIcon size={20} />
                <span className="rail-label">Design</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Design directions</TooltipContent>
          </Tooltip>

          <Tooltip hidePreview={false}>
            <TooltipTrigger asChild>
              <button
                className="rail-button"
                type="button"
                aria-current={view === 'quality' ? 'page' : undefined}
                aria-label="Quality checks"
                onClick={() => navigateTo('quality')}
              >
                <QualityIcon size={20} />
                <span className="rail-label">Quality</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">Quality checks</TooltipContent>
          </Tooltip>
        </div>
      </nav>

      {/* Main Workspace Area */}
      <div className="workspace">
        <TopBar
          site={site}
          view={view}
          picking={picking}
          busy={busy}
          canUndo={canUndo}
          canRedo={canRedo}
          agentCollapsed={agentCollapsed}
          inspectorCollapsed={inspectorCollapsed}
          stageMode={stageMode}
          runs={agentRuns}
          recentProjects={recentProjects}
          recentProjectsProblem={recentProjectsProblem}
          projectMenuOpen={projectMenuOpen}
          onProjectMenuOpenChange={setProjectMenuOpen}
          onStageModeChange={setStageMode}
          onUndoRun={(id) => void undoRunById(id)}
          onRefreshRuns={refreshAgentRuns}
          versionHistoryOpen={versionHistoryOpen}
          onVersionHistoryOpenChange={setVersionHistoryOpen}
          onOpen={openSite}
          onOpenPath={(root) => {
            if (site?.root === root) {
              navigateTo('build');
              return;
            }
            void beginOpen(root);
          }}
          onNewProject={() => navigateTo('projects', { focusNewForm: true })}
          onProjects={() => navigateTo('projects')}
          onPublish={() => navigateTo('publish')}
          onUndo={undo}
          onRedo={redo}
          onTogglePick={() => setPicking((current) => !current)}
          onToggleAgent={() => setAgentCollapsed((value) => !value)}
          onToggleInspector={() => setInspectorCollapsed((value) => !value)}
        />

        {/* Shown in every view, not only the Element panel. */}
        {problem ? (
          <div
            className="notice bad"
            role="alert"
            style={{ margin: '8px 12px 0' }}
          >
            {problem}
            <div className="notice-actions">
              <Button
                variant="outline"
                type="button"
                onClick={() => setProblem(null)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        ) : null}

        {site &&
        ((site.missingPackages && site.missingPackages.length > 0) ||
          site.buildError) ? (
          <div
            className="notice bad"
            role="alert"
            style={{ margin: '8px 12px 0' }}
          >
            <strong>
              {site.missingPackages && site.missingPackages.length > 0
                ? 'Missing packages'
                : 'Preview error'}
            </strong>{' '}
            {site.missingPackages && site.missingPackages.length > 0
              ? `Missing packages imported by this site: ${site.missingPackages.join(', ')}.`
              : site.buildError}
            {installError ? (
              <div style={{ marginTop: 4, color: 'var(--danger)' }}>
                {installError}
              </div>
            ) : null}
            <div className="notice-actions">
              {site.missingPackages && site.missingPackages.length > 0 ? (
                <Button
                  variant="default"
                  type="button"
                  disabled={installingPackages}
                  onClick={() => void installMissingPackages()}
                >
                  {installingPackages
                    ? 'Installing packages…'
                    : 'Install missing packages'}
                </Button>
              ) : null}
              {installingPackages ? (
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => void window.cauldron.cancelInstallPackages()}
                >
                  Cancel install
                </Button>
              ) : null}
              <Button
                variant="outline"
                type="button"
                onClick={() => void window.cauldron.reloadPreview()}
              >
                Reload preview
              </Button>
            </div>
          </div>
        ) : null}

        {drafts.length > 0 ? (
          <div
            className="notice"
            role="status"
            style={{ margin: '8px 12px 0' }}
          >
            <strong>{draftBanner.heading}</strong> {draftBanner.detail}
            <div className="notice-actions">
              {drafts.length > 1 ? (
                <Button
                  variant="default"
                  type="button"
                  onClick={async () => {
                    const restoredKeys = drafts.map((draft) => draft.key);
                    const result = await window.cauldron.restoreAllDrafts();
                    if (!result.ok) {
                      setProblem(
                        result.problem ?? 'Some drafts could not be restored.',
                      );
                    } else {
                      pruneDraftKeys(restoredKeys);
                    }
                    if (result.restored > 0) {
                      setDraftResetVersion((version) => version + 1);
                    }
                    const next = await window.cauldron.refreshSelection();
                    setSelection(next);
                  }}
                >
                  Restore all
                </Button>
              ) : null}
              <Button
                variant={drafts.length === 1 ? 'default' : 'outline'}
                type="button"
                onClick={async () => {
                  const [first] = drafts;
                  const result = await window.cauldron.restoreDraft(first);
                  if (!result.ok)
                    setProblem(
                      result.problem ?? 'That draft could not be restored.',
                    );
                  else {
                    pruneDraftKeys([first.key]);
                    setDraftResetVersion((version) => version + 1);
                  }
                  const next = await window.cauldron.refreshSelection();
                  setSelection(next);
                }}
              >
                {drafts.length === 1 ? 'Restore' : 'Restore the first one'}
              </Button>
              <Button
                variant="outline"
                type="button"
                onClick={() => setConfirmDiscardDrafts(true)}
              >
                {drafts.length === 1 ? 'Discard' : 'Discard all'}
              </Button>
            </div>
          </div>
        ) : null}

        {view === 'projects' ? (
          <div className="panes">
            <ProjectHome
              busy={busy}
              onOpenExisting={openSite}
              onOpenPath={openPath}
              pendingExisting={pendingExisting}
              onDismissExisting={() => setPendingExisting(null)}
              focusNewForm={newFormSignal}
            />
          </div>
        ) : (view === 'build' ||
            view === 'publish' ||
            view === 'quality' ||
            view === 'content' ||
            view === 'seo' ||
            view === 'design') &&
          !site?.root ? (
          // These screens are built out of the open site's own files. With no
          // site they used to render live controls that silently failed, which
          // reads exactly like a broken app. Say what is missing instead.
          <div className="panes">
            <NoSiteGate
              feature={
                view === 'build'
                  ? 'Editor'
                  : view === 'publish'
                    ? 'Publishing'
                    : view === 'quality'
                      ? 'Quality checks'
                      : view === 'content'
                        ? 'Content'
                        : view === 'seo'
                          ? 'SEO'
                          : 'Design directions'
              }
              onOpenSite={openSite}
              onNewProject={() =>
                navigateTo('projects', { focusNewForm: true })
              }
            />
          </div>
        ) : view === 'publish' ? (
          <div className="panes">
            <PublishPanel
              site={site}
              unsavedBuffers={
                unsavedEdits + (contentUnsaved ? 1 : 0) + (seoUnsaved ? 1 : 0)
              }
              onBack={() => navigateTo('build')}
            />
          </div>
        ) : view === 'quality' || view === 'build' ? (
          <div className="panes">
            {agentCollapsed ? null : (
              <>
                <div
                  className="agent-pane"
                  style={{
                    display:
                      view === 'build' && stageMode === 'preview'
                        ? 'none'
                        : undefined,
                    width: agentWidth,
                    flex: `0 0 ${agentWidth}px`,
                  }}
                >
                  <AgentPanel
                    site={site}
                    direction={direction}
                    onOpenDesign={() =>
                      navigateTo('design', { designReturn: 'build' })
                    }
                    selection={selection}
                    tool={agentTool}
                    onToolChange={setAgentTool}
                    runs={agentRuns}
                    stream={agentStream}
                    onMessage={setAgentMessage}
                    onRefreshRuns={refreshAgentRuns}
                    onSend={sendAgentRequest}
                    installingPackages={installingPackages}
                    onInstallMissingPackages={installMissingPackages}
                  />
                </div>
                {view === 'build' && stageMode === 'preview' ? null : (
                  <Splitter
                    label="Resize agent column"
                    value={agentWidth}
                    min={AGENT_MIN}
                    max={AGENT_MAX}
                    onSetWidth={setAgentWidth}
                    onReset={() => setAgentWidth(AGENT_DEFAULT)}
                    onResize={(delta) =>
                      setAgentWidth((width) =>
                        Math.min(AGENT_MAX, Math.max(AGENT_MIN, width + delta)),
                      )
                    }
                  />
                )}
              </>
            )}

            {view === 'quality' ? (
              <QualityPanel
                site={site}
                direction={direction}
                onBack={() => navigateTo('build')}
                onOpenDesign={() =>
                  navigateTo('design', { designReturn: 'quality' })
                }
                tool={agentTool}
                onToolChange={setAgentTool}
                agentRunning={agentStream.running}
                onSendToAgent={sendAgentRequest}
              />
            ) : (
              <>
                <PreviewStage
                  stageRef={stageRef}
                  site={site}
                  running={preview.running}
                  currentPage={currentPage}
                  pages={sitePages}
                  viewport={previewViewport}
                  onViewportChange={setPreviewViewport}
                  compare={compareWidths}
                  modalBlocking={modalBlockingPreview}
                  onCompareChange={setCompareWidths}
                  onOpenPage={(route) => void openPreviewPage(route)}
                  onNewPage={newPage}
                  onReload={() => void window.cauldron.reloadPreview()}
                  onOpen={openSite}
                />

                {inspectorCollapsed || stageMode === 'preview' ? null : (
                  <>
                    <Splitter
                      label="Resize element panel"
                      value={inspectorWidth}
                      min={INSPECTOR_MIN}
                      max={INSPECTOR_MAX}
                      onSetWidth={setInspectorWidth}
                      onReset={() => setInspectorWidth(INSPECTOR_DEFAULT)}
                      onResize={(delta) =>
                        setInspectorWidth((width) =>
                          Math.min(
                            INSPECTOR_MAX,
                            Math.max(INSPECTOR_MIN, width - delta),
                          ),
                        )
                      }
                    />
                    <div
                      className="inspector-pane"
                      style={{
                        width: inspectorWidth,
                        flex: `0 0 ${inspectorWidth}px`,
                      }}
                    >
                      <Inspector
                        key={draftResetVersion}
                        site={site}
                        currentPage={currentPage}
                        direction={direction}
                        selection={selection}
                        editingLayer={editingLayer}
                        onEditingLayerChange={setEditingLayer}
                        conflict={conflict}
                        onApplyText={applyText}
                        onApplyAttribute={applyAttribute}
                        onApplyStyle={applyStyle}
                        onKeepMine={keepMine}
                        onUseDisk={useDisk}
                        onDraft={queueDraft}
                        resetVersion={inspectorResetNonce}
                        onNavigateToLibrary={(targetPage) =>
                          navigateTo('library', { libraryPage: targetPage })
                        }
                      />
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        ) : view === 'library' ? (
          <div className="panes">
            <LibraryPanel
              site={site}
              targetPage={libraryTargetPage ?? currentPage}
              onBack={(pageRoute) => {
                if (pageRoute && preview.running) {
                  void openPreviewPage(pageRoute);
                }
                navigateTo('build');
              }}
            />
          </div>
        ) : view === 'content' ? (
          <div className="panes">
            <ContentPanel
              site={site}
              onUnsavedChange={setContentUnsaved}
              onBack={() => navigateTo('build')}
              draftResetVersion={draftResetVersion}
              discardDraftsRef={contentDiscardDraftsRef}
            />
          </div>
        ) : view === 'seo' ? (
          <div className="panes">
            <SeoPanel
              site={site}
              currentPage={currentPage}
              onUnsavedChange={setSeoUnsaved}
              onBack={() => navigateTo('build')}
            />
          </div>
        ) : (
          <div className="panes">
            <DesignPanel
              site={site}
              current={direction}
              returnLabel={
                designReturnView === 'quality' ? 'Quality' : 'Editor'
              }
              onChosen={(chosen) => setDirection(chosen)}
              onBack={() => navigateTo(designReturnView)}
            />
          </div>
        )}

        {confirmLeaveView ? (
          <ConfirmDialog
            title="Unsaved edits on this screen"
            body="Leaving this screen now will discard your unsaved changes. Stay here to save them, or discard and continue."
            cancelLabel="Stay here"
            confirmLabel="Discard and leave"
            busy={discardingLeave}
            keepOpenOnConfirm
            onCancel={() => {
              if (!discardingLeave) setConfirmLeaveView(null);
            }}
            onConfirm={() => void discardAndLeaveView()}
          />
        ) : null}

        {confirmOpen ? (
          <ConfirmDialog
            title="Unsaved edits in this project"
            body="Opening another project now would replace what is on screen. Keep editing to stay here, or discard the unsaved changes and open the other project. Nothing is discarded automatically."
            cancelLabel="Keep editing"
            confirmLabel="Discard changes and open"
            onCancel={() => setConfirmOpen(null)}
            onConfirm={() => void discardAndOpen()}
          />
        ) : null}

        {confirmDiscardDrafts ? (
          <ConfirmDialog
            title="Discard unsaved edits?"
            body={`This will permanently remove ${drafts.length} unsaved ${drafts.length === 1 ? 'draft' : 'drafts'}. Files already saved on disk are not changed.`}
            cancelLabel="Keep drafts"
            confirmLabel="Discard"
            onCancel={() => setConfirmDiscardDrafts(false)}
            onConfirm={() => void discardConfirmedDrafts()}
          />
        ) : null}

        <StatusBar
          message={contextualStatus}
          url={preview.url}
          running={preview.running}
          site={site}
          busy={busy}
          onTogglePreview={() => void togglePreview()}
        />
      </div>
    </div>
  );
}
