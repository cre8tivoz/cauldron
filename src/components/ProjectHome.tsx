import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { directionImages } from '../assets/directions';
import { ensureSpecimenFontsLoaded } from '../lib/specimen-fonts';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

type Props = {
  busy: boolean;
  /** Native folder picker for opening an existing project. */
  onOpenExisting: () => void;
  /** Open a project by folder path (recents, path field, install-and-open). */
  onOpenPath: (root: string) => Promise<unknown>;
  /** An existing project that needs its dependencies installed first. */
  pendingExisting: {
    root: string;
    setup: CauldronDependencySetup;
    problem: string;
  } | null;
  onDismissExisting: () => void;
  /** Bumped by the New Project menu item; focuses the new-project form. */
  focusNewForm: number;
};

type Recent = CauldronRecent;

type StarterVisual = {
  mode: 'split' | 'bleed' | 'blank';
  bg: string;
  ink: string;
  muted: string;
  accent: string;
  ctaBg: string;
  ctaInk: string;
  ctaRadius: string;
  displayFont: string;
  eyebrow: string;
  headline: string;
  cta: string;
  image?: string;
  italic?: boolean;
  uppercase?: boolean;
};

const STARTER_VISUALS: Record<string, StarterVisual> = {
  'sunday-table': {
    mode: 'split',
    bg: '#f8f4e9',
    ink: '#2a1712',
    muted: '#6e5248',
    accent: '#b84b30',
    ctaBg: '#b84b30',
    ctaInk: '#ffffff',
    ctaRadius: '999px',
    displayFont: "'Fraunces', Georgia, serif",
    eyebrow: 'Bakery & Dining',
    headline: 'Sunday\nTable',
    cta: 'Book a table',
    image: directionImages['long-lunch'],
  },
  penta: {
    mode: 'bleed',
    bg: '#111111',
    ink: '#ffffff',
    muted: '#d4d4d8',
    accent: '#e5e5e5',
    ctaBg: '#ffffff',
    ctaInk: '#111111',
    ctaRadius: '0px',
    displayFont: "'Space Grotesk', system-ui, sans-serif",
    eyebrow: 'Visual Practice',
    headline: 'Penta\nStudio',
    cta: 'Selected work',
    image: directionImages.componine,
    uppercase: false,
  },
  'good-trade': {
    mode: 'split',
    bg: '#f0ece3',
    ink: '#23252a',
    muted: '#59544e',
    accent: '#a9714b',
    ctaBg: '#23252a',
    ctaInk: '#ffffff',
    ctaRadius: '2px',
    displayFont: "'Archivo', system-ui, sans-serif",
    eyebrow: 'Craft & Build',
    headline: 'BUILT\nTO LAST',
    cta: 'Get a quote',
    image: directionImages['solid-ground'],
    uppercase: true,
  },
  'the-desk': {
    mode: 'bleed',
    bg: '#1d1b18',
    ink: '#faf8f5',
    muted: '#dcd5ca',
    accent: '#e5e0d8',
    ctaBg: '#faf8f5',
    ctaInk: '#1d1b18',
    ctaRadius: '0px',
    displayFont: "'Bodoni Moda', Georgia, serif",
    eyebrow: 'Essays & Print',
    headline: 'The Desk /\nAtelier',
    cta: 'Read latest',
    image: directionImages['henry-from-online'],
    italic: true,
  },
  minimal: {
    mode: 'blank',
    bg: 'var(--panel-sunken)',
    ink: 'var(--text)',
    muted: 'var(--muted)',
    accent: 'var(--accent)',
    ctaBg: 'var(--primary)',
    ctaInk: 'var(--primary-text)',
    ctaRadius: '4px',
    displayFont: 'var(--font-heading)',
    eyebrow: 'Astro Foundation',
    headline: 'Blank Canvas',
    cta: 'Clean base',
  },
};

function StarterThumbnail({ tpl }: { tpl: CauldronStarterTemplate }) {
  const visual = STARTER_VISUALS[tpl.id] ?? STARTER_VISUALS.minimal;

  return (
    <div
      className={`starter-stage starter-stage-${visual.mode}`}
      style={{ background: visual.bg, color: visual.ink }}
      aria-hidden="true"
    >
      {visual.mode === 'blank' ? (
        <div className="starter-blank-frame">
          <span className="starter-blank-kicker">{visual.eyebrow}</span>
          <span className="starter-blank-title">{visual.headline}</span>
          <span className="starter-blank-sub">Clean Astro starter</span>
        </div>
      ) : null}

      {visual.mode === 'split' ? (
        <div className="starter-split">
          <div className="starter-split-copy">
            <span
              className="starter-stage-eyebrow"
              style={{ color: visual.accent }}
            >
              {visual.eyebrow}
            </span>
            <span
              className="starter-stage-headline"
              style={{
                fontFamily: visual.displayFont,
                textTransform: visual.uppercase ? 'uppercase' : 'none',
              }}
            >
              {visual.headline}
            </span>
          </div>
          {visual.image ? (
            <div className="starter-split-media">
              <img
                className="starter-stage-photo"
                src={visual.image}
                alt=""
                loading="lazy"
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {visual.mode === 'bleed' ? (
        <div className="starter-bleed">
          {visual.image ? (
            <img
              className="starter-stage-photo starter-bleed-photo"
              src={visual.image}
              alt=""
              loading="lazy"
            />
          ) : null}
          <div className="starter-bleed-scrim" />
          <div className="starter-bleed-copy">
            <span className="starter-stage-eyebrow starter-bleed-eyebrow">
              {visual.eyebrow}
            </span>
            <span
              className="starter-stage-headline starter-bleed-headline"
              style={{
                fontFamily: visual.displayFont,
                fontStyle: visual.italic ? 'italic' : 'normal',
                textTransform: visual.uppercase ? 'uppercase' : 'none',
              }}
            >
              {visual.headline}
            </span>
            <span className="starter-bleed-rule" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function borderTint(color: string, alphaHex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? `${color}${alphaHex}` : color;
}

/** Snapshot image or site-palette fallback preview for a recent project card (WDL-174). */
function ProjectCardThumbnail({
  recent,
  disabled,
  onOpen,
}: {
  recent: Recent;
  disabled: boolean;
  onOpen: () => void;
}) {
  const palette = recent.palette;
  const content = recent.thumbnailUrl ? (
    <img
      className="project-card-thumb-img"
      src={recent.thumbnailUrl}
      alt={`Preview of ${recent.name}`}
    />
  ) : (
    <div
      className="project-card-thumb-fallback"
      style={
        palette && !recent.missing
          ? { background: palette.bg, color: palette.ink }
          : undefined
      }
    >
      <div
        className="project-card-wire-nav"
        style={
          palette && !recent.missing
            ? { borderBottomColor: borderTint(palette.line, '55') }
            : undefined
        }
      >
        <span
          className="project-card-wire-dot"
          style={
            palette && !recent.missing
              ? { background: palette.primary }
              : undefined
          }
        />
        <span
          className="project-card-wire-bar"
          style={
            palette && !recent.missing
              ? { background: palette.ink, opacity: 0.45 }
              : undefined
          }
        />
      </div>
      <div className="project-card-wire-body">
        <div
          className="project-card-wire-title"
          style={
            palette && !recent.missing
              ? { background: palette.ink, opacity: 0.8 }
              : undefined
          }
        />
        <div
          className="project-card-wire-sub"
          style={
            palette && !recent.missing
              ? { background: palette.ink, opacity: 0.3 }
              : undefined
          }
        />
        <div className="project-card-wire-cards">
          <span
            style={
              palette && !recent.missing
                ? {
                    background: palette.surface,
                    borderColor: borderTint(palette.line, '66'),
                  }
                : undefined
            }
          />
          <span
            style={
              palette && !recent.missing
                ? {
                    background: palette.surface,
                    borderColor: borderTint(palette.line, '66'),
                  }
                : undefined
            }
          />
        </div>
      </div>
      <span className="project-card-thumb-caption">
        {recent.missing
          ? 'Folder missing'
          : palette
            ? 'Saved palette'
            : 'No direction saved'}
      </span>
    </div>
  );

  if (recent.missing) {
    return (
      <div className="project-card-thumb project-card-thumb-missing">
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className="project-card-thumb project-card-thumb-btn"
      disabled={disabled}
      onClick={onOpen}
      aria-label={`Open ${recent.name}`}
    >
      {content}
    </button>
  );
}
type PrepareState = {
  root: string;
  lines: string[];
  done: boolean;
  ok: boolean;
  problem: string | null;
  /** Open the project as soon as the install finishes. */
  thenOpen: boolean;
};

/**
 * The project home (issue 32): new Astro project, open existing project, and
 * the persisted library of recent projects. Every async action reports its
 * failure here and restores its controls; a failed install leaves the project
 * in the library, recoverable with "Install dependencies" — never a dead end.
 */
export function ProjectHome({
  busy,
  onOpenExisting,
  onOpenPath,
  pendingExisting,
  onDismissExisting,
  focusNewForm,
}: Props) {
  const [recents, setRecents] = useState<Recent[]>([]);
  const [recentsLoaded, setRecentsLoaded] = useState(false);
  const [libraryProblem, setLibraryProblem] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [existingPath, setExistingPath] = useState('');
  const [creating, setCreating] = useState(false);
  const [formProblem, setFormProblem] = useState<string | null>(null);
  const [prepare, setPrepare] = useState<PrepareState | null>(null);
  const [busyRoot, setBusyRoot] = useState<string | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string>('penta');
  const [templates, setTemplates] = useState<CauldronStarterTemplate[]>([]);
  const [templatesProblem, setTemplatesProblem] = useState<string | null>(null);
  const [directions, setDirections] = useState<CauldronDirectionSummary[]>([]);
  const [selectedDirection, setSelectedDirection] =
    useState<string>('the-edit');
  const [directionManuallyChosen, setDirectionManuallyChosen] = useState(false);
  const [newDialogOpen, setNewDialogOpen] = useState(false);
  const nameInput = useRef<HTMLInputElement | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const hasRecents = recents.length > 0;
  const lastConsumedFocusSignalRef = useRef(0);

  // The File > New Project item (⌘N) opens the creation modal when projects
  // already exist, or focuses the inline form on first launch. Wait until
  // recents load and consume each signal once so creating the first project
  // never replays the prompt over the install progress.
  useEffect(() => {
    if (
      !recentsLoaded ||
      focusNewForm <= 0 ||
      focusNewForm === lastConsumedFocusSignalRef.current
    ) {
      return;
    }
    lastConsumedFocusSignalRef.current = focusNewForm;
    if (hasRecents) {
      setNewDialogOpen(true);
    } else {
      nameInput.current?.scrollIntoView({ block: 'nearest' });
      nameInput.current?.focus();
    }
  }, [focusNewForm, recentsLoaded, hasRecents]);

  const refresh = useCallback(() => {
    window.cauldron
      .projectsHome()
      .then((result) => {
        if (!alive.current) return;
        setRecents(result.projects);
        setLibraryProblem(result.problem);
        setRecentsLoaded(true);
      })
      .catch((error: unknown) => {
        if (!alive.current) return;
        setLoadFailed(
          `The project library could not be read: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        setRecentsLoaded(true);
      });
  }, []);
  useEffect(() => {
    ensureSpecimenFontsLoaded();
  }, []);

  useEffect(refresh, [refresh]);

  // The starter list comes only from the Rust backend, so the cards always
  // match what can really be created. If it cannot be read, say so.
  useEffect(() => {
    const failed = (reason: string) => {
      if (!alive.current) return;
      const text = `The starter templates could not be loaded: ${reason}`;
      console.error(`[projects] ${text}`);
      setTemplatesProblem(text);
    };
    window.cauldron
      .starterTemplates()
      .then((items) => {
        if (!alive.current) return;
        if (Array.isArray(items) && items.length > 0) {
          setTemplates(items);
          setSelectedTemplate((cur) =>
            items.some((i) => i.id === cur) ? cur : items[0].id,
          );
        } else failed('the list came back empty.');
      })
      .catch((error: unknown) =>
        failed(error instanceof Error ? error.message : String(error)),
      );
    window.cauldron
      .directions()
      .then((dirs) => {
        if (!alive.current) return;
        if (Array.isArray(dirs) && dirs.length > 0) {
          setDirections(dirs);
        }
      })
      .catch((error: unknown) => {
        console.error('[projects] Could not load design directions:', error);
      });
  }, []);

  // Follow install progress. The event names the project it belongs to, so a
  // stale listener never writes another project's progress into this view.
  useEffect(() => {
    const off = window.cauldron.on('cauldron:prepare-progress', (payload) => {
      const event = payload as unknown as CauldronPrepareEvent;
      if (!alive.current) return;
      setPrepare((current) => {
        if (!current) return null;
        const isMatch =
          current.root === event.root ||
          current.root.replace(/^\/private/, '') ===
            event.root.replace(/^\/private/, '');
        if (!isMatch) return current;
        if (event.type === 'progress')
          return {
            ...current,
            lines: [...current.lines.slice(-80), event.text],
          };
        return {
          ...current,
          done: true,
          ok: event.ok,
          problem: event.problem,
        };
      });
    });
    return off;
  }, []);

  const browseParent = async () => {
    setFormProblem(null);
    try {
      const result = await window.cauldron.chooseProjectParent();
      if (!result.cancelled && result.path) setParent(result.path);
    } catch (error) {
      setFormProblem(
        `The folder chooser failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const create = async () => {
    setFormProblem(null);
    setCreating(true);
    try {
      const result = await window.cauldron.createProject({
        name: name.trim(),
        parent: parent.trim(),
        template: selectedTemplate,
        directionId: selectedDirection,
      });
      if ('ok' in result) {
        setNewDialogOpen(false);
        refresh();
        // Consent was given by pressing "Create and prepare": packages are
        // downloaded and shared through Cauldron's own store. The pending
        // state is set BEFORE the call so a synchronous failure (its done
        // event can arrive before this function resumes) is never lost.
        setPrepare({
          root: result.project.root,
          lines: [],
          done: false,
          ok: false,
          problem: null,
          // A person who just pressed "Create and prepare" expects to end up in
          // their new site, not back on the form wondering what happened.
          thenOpen: true,
        });
        const started = await window.cauldron.prepareDependencies(
          result.project.root,
        );
        if (!started.ok)
          markPrepareFailed(result.project.root, started.problem);
      } else {
        setFormProblem(result.problem);
      }
    } catch (error) {
      setFormProblem(
        `Creating the project failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      setCreating(false);
    }
  };

  const cancelPrepare = async () => {
    try {
      await window.cauldron.cancelPrepare();
    } catch (error) {
      setFormProblem(
        `The install could not be cancelled: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  /**
   * Marks a still-pending prepare as failed when the start call itself
   * reported failure (a synchronous failure races the done event: the event
   * wins if it already arrived, this only fills the gap).
   */
  const markPrepareFailed = (root: string, problem?: string) => {
    setPrepare((current) =>
      current && current.root === root && !current.done
        ? {
            ...current,
            done: true,
            ok: false,
            problem: problem ?? 'The install could not be started.',
          }
        : current,
    );
  };

  /** Install dependencies for a library entry that does not have them yet. */
  const installFor = async (root: string, thenOpen = false) => {
    setFormProblem(null);
    setBusyRoot(root);
    try {
      // Pending state first, for the same synchronous-failure race as create.
      setPrepare({
        root,
        lines: [],
        done: false,
        ok: false,
        problem: null,
        thenOpen,
      });
      const started = await window.cauldron.prepareDependencies(root);
      if (!started.ok) markPrepareFailed(root, started.problem);
    } catch (error) {
      markPrepareFailed(
        root,
        `Preparing dependencies failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      setBusyRoot(null);
    }
  };

  const open = async (root: string) => {
    setFormProblem(null);
    setBusyRoot(root);
    try {
      await onOpenPath(root);
    } finally {
      setBusyRoot(null);
    }
  };

  // The library's install state changes when an install finishes; refresh so
  // each row's "Install dependencies" offer matches reality.
  useEffect(() => {
    if (prepare?.done) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepare?.done]);
  // An install that was started with "install and open" consent continues on
  // its own once it succeeds: the person asked for the project, not for a
  // second button.
  useEffect(() => {
    if (prepare && prepare.done && prepare.ok && prepare.thenOpen) {
      const root = prepare.root;
      setPrepare(null);
      void open(root);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepare?.done, prepare?.ok, prepare?.thenOpen]);

  const remove = async (root: string) => {
    setFormProblem(null);
    try {
      const result = await window.cauldron.removeRecent(root);
      if (!result.ok)
        setFormProblem(result.problem ?? 'The entry could not be removed.');
      refresh();
    } catch (error) {
      setFormProblem(
        `Removing the entry failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const canCreate =
    name.trim() !== '' &&
    parent.trim() !== '' &&
    !creating &&
    !busy &&
    !prepare;
  const canFormEdit = !creating && !busy && !prepare;

  const newProjectFormBody = (
    <>
      {newDialogOpen && formProblem ? (
        <div className="notice" role="alert" style={{ marginBottom: 4 }}>
          {formProblem}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={nameInput}
          className="w-[240px]"
          placeholder="Project name, e.g. Sunrise Bakery"
          value={name}
          disabled={!canFormEdit}
          aria-label="Project name"
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          className="flex-1 min-w-[260px] max-w-[460px]"
          placeholder="Folder to create it in, e.g. /Users/you/Documents"
          value={parent}
          disabled={!canFormEdit}
          aria-label="Location for the new project folder"
          onChange={(event) => setParent(event.target.value)}
        />
        <Button
          variant="outline"
          disabled={!canFormEdit}
          onClick={() => void browseParent()}
        >
          Browse…
        </Button>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          marginTop: 4,
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--text)',
          }}
        >
          Starter Template
        </span>
        <div className="starter-grid">
          {templatesProblem ? (
            <div className="notice" role="alert">
              {templatesProblem}
            </div>
          ) : null}
          {templates.map((tpl) => {
            const active = selectedTemplate === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                aria-pressed={active}
                className={`starter-card${active ? ' starter-card-active' : ''}`}
                onClick={() => {
                  setSelectedTemplate(tpl.id);
                  if (!directionManuallyChosen && tpl.directionId) {
                    setSelectedDirection(tpl.directionId);
                  }
                }}
                disabled={!canFormEdit}
              >
                <div className="starter-card-visual">
                  <StarterThumbnail tpl={tpl} />
                  {active ? (
                    <span className="starter-selected-dot" aria-hidden="true">
                      <Check size={12} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </div>
                <div className="starter-card-meta">
                  <div className="starter-card-top">
                    <span className="starter-card-name">{tpl.name}</span>
                  </div>
                  <div className="starter-card-cat">{tpl.category}</div>
                  <div className="starter-card-footer">
                    <div className="starter-card-swatches" aria-hidden="true">
                      {tpl.swatches.slice(0, 4).map((color, idx) => (
                        <span
                          key={idx}
                          className="starter-card-swatch"
                          style={{ background: color }}
                        />
                      ))}
                    </div>
                    <span className="starter-card-fonts">{tpl.fonts}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {directions.length > 0 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)',
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text)',
            }}
          >
            Design Direction (all {directions.length} available)
          </span>
          <div className="direction-picker-grid">
            {directions.map((dir) => {
              const active = selectedDirection === dir.id;
              const swatches = [
                dir.colours.bg,
                dir.colours.surface,
                dir.colours.ink,
                dir.colours.primary,
              ].filter(Boolean);
              return (
                <button
                  key={dir.id}
                  type="button"
                  aria-pressed={active}
                  className={`direction-pick-tile${active ? ' direction-pick-tile-active' : ''}`}
                  onClick={() => {
                    setSelectedDirection(dir.id);
                    setDirectionManuallyChosen(true);
                  }}
                  disabled={!canFormEdit}
                >
                  <span className="direction-pick-swatches" aria-hidden="true">
                    {swatches.map((hex, idx) => (
                      <span
                        key={idx}
                        className="starter-card-swatch"
                        style={{ background: hex }}
                      />
                    ))}
                  </span>
                  <span className="direction-pick-name">{dir.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      <p className="hint" style={{ margin: 0 }}>
        The folder is created fresh at the chosen location — an existing folder
        or file there is never overwritten. “Create and prepare” downloads
        packages into the project (reusing Cauldron's shared store when pnpm is
        installed, or falling back to npm automatically; nothing is installed
        globally).
      </p>
      <div className="home-dialog-actions">
        <Button disabled={!canCreate} onClick={() => void create()}>
          {creating ? 'Creating…' : 'Create and prepare'}
        </Button>
        {hasRecents ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setNewDialogOpen(false)}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </>
  );

  const openByPathCard = (
    <section
      className="home-card"
      style={{
        border: '1px solid var(--hairline)',
        borderRadius: 6,
        padding: 16,
        marginBottom: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <h2 style={{ fontSize: 14, margin: 0 }}>Open existing project</h2>
      <p className="hint" style={{ margin: 0 }}>
        Choose a folder with the picker, or paste its path here. If the
        project's dependencies are not installed yet, you are asked before
        anything is downloaded.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="flex-1 min-w-[280px] max-w-[480px]"
          placeholder="Path to the project folder, e.g. /Users/you/Documents/my-site"
          value={existingPath}
          disabled={!canFormEdit}
          aria-label="Path of the existing project folder"
          onChange={(event) => setExistingPath(event.target.value)}
        />
        <Button
          variant="outline"
          disabled={!canFormEdit || existingPath.trim() === ''}
          onClick={() => void open(existingPath.trim())}
        >
          Open by path
        </Button>
      </div>
    </section>
  );

  const recentsSection = (
    <section style={{ marginBottom: hasRecents ? 20 : 0 }}>
      <h2 style={{ fontSize: 14, margin: '0 0 10px' }}>
        Your projects
        {!hasRecents ? (
          <Button
            variant="outline"
            className="ml-3"
            onClick={onOpenExisting}
            disabled={busy}
          >
            Open existing project…
          </Button>
        ) : null}
      </h2>
      {recents.length === 0 ? (
        <p className="hint">
          Nothing here yet. Projects you create or open are kept in this list,
          and it survives restarting Cauldron.
        </p>
      ) : (
        <ul className="recent-list project-card-grid">
          {recents.map((recent) => (
            <li key={recent.path} className="recent-row project-card">
              <ProjectCardThumbnail
                recent={recent}
                disabled={busy || busyRoot === recent.path}
                onOpen={() => void open(recent.path)}
              />
              <div className="project-card-body">
                <div className="project-card-title-row">
                  <strong className="project-card-name">{recent.name}</strong>
                  {recent.missing ? (
                    <span className="badge-missing">
                      Folder moved or missing
                    </span>
                  ) : null}
                </div>
                <div className="hint project-card-path" title={recent.path}>
                  {recent.path}
                </div>
                <div className="hint project-card-time">
                  {recent.lastOpenedAt
                    ? `Last opened ${new Date(recent.lastOpenedAt).toLocaleString()}`
                    : 'Never opened'}
                </div>
                {recent.missing ? (
                  <span className="hint project-card-missing-note">
                    Nothing can be opened from here until the folder is back.
                    Removing the entry leaves the project on disk untouched.
                  </span>
                ) : null}
                <div className="project-card-actions">
                  {!recent.missing ? (
                    <>
                      <Button
                        disabled={busy || busyRoot === recent.path}
                        onClick={() => void open(recent.path)}
                      >
                        {busyRoot === recent.path ? 'Opening…' : 'Open'}
                      </Button>
                      {!recent.prepared ? (
                        <Button
                          variant="outline"
                          disabled={
                            busy || busyRoot === recent.path || !!prepare
                          }
                          onClick={() => void installFor(recent.path, true)}
                        >
                          Install dependencies
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void remove(recent.path)}
                  >
                    Remove from list
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="pane-body home" style={{ padding: 24, overflowY: 'auto' }}>
      <div className="home-header">
        <div>
          <h1
            className="font-display tracking-tight"
            style={{ fontSize: 18, margin: '0 0 4px' }}
          >
            Projects
          </h1>
          <p className="hint" style={{ margin: 0 }}>
            Start a new Astro project, open one you already have, or return to
            something from your library.
          </p>
        </div>
        {hasRecents ? (
          <div className="home-header-actions">
            <Button
              variant="outline"
              type="button"
              onClick={onOpenExisting}
              disabled={busy}
            >
              Open existing project…
            </Button>
            <Button
              disabled={!canFormEdit}
              onClick={() => {
                setFormProblem(null);
                setNewDialogOpen(true);
              }}
            >
              <Plus size={14} />
              <span>New project</span>
            </Button>
          </div>
        ) : null}
      </div>

      {loadFailed || libraryProblem ? (
        <div className="notice" role="alert" style={{ marginBottom: 12 }}>
          {loadFailed ?? libraryProblem}
        </div>
      ) : null}
      {!newDialogOpen && formProblem ? (
        <div className="notice" role="alert" style={{ marginBottom: 12 }}>
          {formProblem}
        </div>
      ) : null}

      {pendingExisting ? (
        <section
          className="home-card"
          role="alertdialog"
          aria-label="Install dependencies before opening"
          style={{
            border: '1px solid var(--hairline)',
            borderRadius: 6,
            padding: 16,
            marginBottom: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <h2 style={{ fontSize: 14, margin: 0 }}>
            “{pendingExisting.root.split('/').pop()}” needs its dependencies
            installed
          </h2>
          <p className="hint" style={{ margin: 0 }}>
            {pendingExisting.problem}
          </p>
          <p className="hint" style={{ margin: 0 }}>
            Detected setup: package manager{' '}
            <strong>{pendingExisting.setup.manager}</strong>
            {pendingExisting.setup.lockfile
              ? `, lockfile ${pendingExisting.setup.lockfile}`
              : ', no lockfile yet'}
            . The install uses this project's own manager (falling back to npm
            if pnpm is not installed) — nothing is converted or changed
            globally.
          </p>
          {pendingExisting.setup.conflict ? (
            <div className="notice" role="alert" style={{ margin: 0 }}>
              <strong>Lockfile mismatch.</strong>{' '}
              {pendingExisting.setup.conflict}
            </div>
          ) : null}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              disabled={busy || busyRoot === pendingExisting.root || !!prepare}
              onClick={() => {
                const root = pendingExisting.root;
                onDismissExisting();
                void installFor(root, true);
              }}
            >
              {busyRoot === pendingExisting.root
                ? 'Starting…'
                : 'Install dependencies and open'}
            </Button>
            <Button variant="outline" onClick={onDismissExisting}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}

      {prepare ? (
        <section
          className="home-card"
          style={{
            border: '1px solid var(--hairline)',
            borderRadius: 6,
            padding: 16,
            marginBottom: 16,
          }}
        >
          <h2 style={{ fontSize: 14, margin: '0 0 6px' }}>
            {prepare.done
              ? prepare.ok
                ? 'Dependencies ready.'
                : 'The install failed.'
              : 'Installing dependencies…'}
          </h2>
          <pre
            className="prep-log"
            style={{
              maxHeight: 140,
              overflowY: 'auto',
              fontSize: 11,
              margin: '0 0 10px',
              whiteSpace: 'pre-wrap',
            }}
          >
            {prepare.lines.slice(-12).join('\n') || 'Starting…'}
          </pre>
          {!prepare.done ? (
            <Button variant="outline" onClick={() => void cancelPrepare()}>
              Cancel install
            </Button>
          ) : prepare.ok ? (
            <Button
              onClick={() => {
                const root = prepare.root;
                setPrepare(null);
                void open(root);
              }}
            >
              Open project
            </Button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                variant="outline"
                onClick={() => {
                  const problem = prepare.problem;
                  setPrepare(null);
                  if (problem) setFormProblem(problem);
                  // The library entry is still there and still unprepared:
                  // refresh so its "Install dependencies" offer is visible.
                  refresh();
                }}
              >
                Dismiss
              </Button>
              <Button
                onClick={() => {
                  const root = prepare.root;
                  const thenOpen = prepare.thenOpen;
                  setPrepare(null);
                  void installFor(root, thenOpen);
                }}
              >
                Try again
              </Button>
            </div>
          )}
        </section>
      ) : null}

      {hasRecents ? (
        <>
          {recentsSection}
          {openByPathCard}
          <Dialog open={newDialogOpen} onOpenChange={setNewDialogOpen}>
            <DialogContent
              className="max-w-[min(980px,calc(100vw-48px))] max-h-[calc(100vh-48px)] overflow-y-auto"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                nameInput.current?.focus();
              }}
            >
              <DialogHeader className="border-b border-border pb-3">
                <DialogTitle>New Astro project</DialogTitle>
              </DialogHeader>
              {newProjectFormBody}
            </DialogContent>
          </Dialog>
        </>
      ) : (
        <>
          <section
            className="home-card"
            style={{
              border: '1px solid var(--hairline)',
              borderRadius: 6,
              padding: 16,
              marginBottom: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <h2
              className="font-display tracking-tight"
              style={{ fontSize: 14, margin: 0 }}
            >
              New Astro project
            </h2>
            {newProjectFormBody}
          </section>
          {openByPathCard}
          {recentsSection}
        </>
      )}
    </div>
  );
}
