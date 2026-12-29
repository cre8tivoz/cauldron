import { useEffect, useState } from 'react';
import {
  LIBRARY_CATEGORIES,
  filterLibraryPieces,
  libraryCardDimensions,
} from '../library-filter';
import { normalizeSiteRoute } from '../status-bar';
import { LayoutGrid, List, RotateCcw } from 'lucide-react';
import { cn } from '../lib/utils';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input } from './ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { LibrarySpecimen } from './LibrarySpecimen';

type LibraryView = 'grid' | 'list';

type Props = {
  site: CauldronSite | null;
  targetPage?: string;
  onBack: (pageRoute?: string) => void;
};

/**
 * Visual Component Library matching Cauldron’s Sunday Table components mockup:
 * 3-column visual cards, live preview stage on top, dark footer bar with MIT Plain Astro,
 * right-aligned page dropdown, replace component picker, and horizontal links shelf.
 */
export function LibraryPanel({ site, targetPage, onBack }: Props) {
  const [pieces, setPieces] = useState<CauldronPiece[]>([]);
  const [palettes, setPalettes] = useState<CauldronShowcasePalette[]>([]);
  const [links, setLinks] = useState<
    Array<{ name: string; url: string; why: string }>
  >([]);
  const [pages, setPages] = useState<Array<{ page: string; file: string }>>([]);
  const [page, setPage] = useState('/');
  // A failure must never look like a success.
  const [message, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const setMessage = (text: string | null, ok = false) => {
    if (text === null) return setNotice(null);
    if (!ok) console.error(text);
    setNotice({ ok, text });
  };
  const [busy, setBusy] = useState<string | null>(null);
  const [catalogueRevision, refreshCatalogue] = useState(0);
  const [catalogue, setCatalogue] = useState<{
    root: string;
    page: string;
    revision: number;
    hash?: string;
    sections: CauldronPageSection[];
    error?: string;
  } | null>(null);
  const root = site?.root;
  const activeCatalogue =
    catalogue &&
    catalogue.root === root &&
    catalogue.page === page &&
    catalogue.revision === catalogueRevision
      ? catalogue
      : null;
  const sections = activeCatalogue?.sections ?? [];
  const sectionsError = activeCatalogue?.error ?? null;
  const catalogueHash = activeCatalogue?.hash;
  const NO_REPLACE_TARGET = '__none__';
  const [replaceTarget, setReplaceTarget] = useState<{
    root: string;
    page: string;
    index: string;
    tag: string;
    baseHash: string;
  } | null>(null);
  const activeReplaceTarget =
    replaceTarget && replaceTarget.root === root && replaceTarget.page === page
      ? replaceTarget
      : null;
  const selectedReplaceSection = activeReplaceTarget
    ? (sections.find(
        (section) =>
          String(section.index) === activeReplaceTarget.index &&
          section.tag === activeReplaceTarget.tag,
      ) ?? null)
    : null;
  const replaceSelector = selectedReplaceSection?.tag ?? '';
  const replaceSelectValue = selectedReplaceSection
    ? String(selectedReplaceSection.index)
    : '';
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [lastAddedPage, setLastAddedPage] = useState<string | null>(null);
  const [category, setCategory] = useState('Featured');
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [paletteId, setPaletteId] = useState('showcase');
  const [customPreview, setCustomPreview] = useState<{
    pieceId: string;
    paletteId: string;
    siteRoot: string;
    directionName: string;
  } | null>(null);
  const [mobile, setMobile] = useState(false);
  const [replay, setReplay] = useState(0);
  // Grid is the default; the list is the dense mode and the choice sticks.
  const [view, setView] = useState<LibraryView>(() => {
    try {
      if (window.localStorage.getItem('cauldron:library-view') === 'list')
        return 'list';
    } catch {
      // The preference is optional when storage is unavailable.
    }
    return 'grid';
  });
  const changeView = (next: LibraryView) => {
    setView(next);
    try {
      window.localStorage.setItem('cauldron:library-view', next);
    } catch {
      // The view still changes for this session.
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLastAddedPage(null);
    window.cauldron
      .library()
      .then((result) => {
        if (cancelled) return;
        setPieces(result?.pieces ?? []);
        setPalettes(result?.palettes ?? []);
        setLinks(result?.links ?? []);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          `The component library could not be read: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });

    if (!site?.root) {
      setPages([]);
      setPage('');
      return () => {
        cancelled = true;
      };
    }

    window.cauldron
      .runAction({ action: 'listPages' })
      .then((result) => {
        if (cancelled) return;
        const listed = result as {
          pages?: Array<{ page: string; file: string }>;
        };
        const nextPages = listed.pages ?? [];
        setPages(nextPages);
        if (nextPages.length > 0) {
          const wanted = targetPage ? normalizeSiteRoute(targetPage) : null;
          const match = wanted
            ? nextPages.find((item) => normalizeSiteRoute(item.page) === wanted)
            : undefined;
          setPage((match ?? nextPages[0]).page);
        } else {
          setPage('');
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          `The site's pages could not be listed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [site?.root]);

  useEffect(() => {
    if (!targetPage || pages.length === 0) return;
    const wanted = normalizeSiteRoute(targetPage);
    const match = pages.find(
      (item) => normalizeSiteRoute(item.page) === wanted,
    );
    if (match) setPage(match.page);
  }, [targetPage, pages]);

  // The replace target comes from the page itself, so a person picks the
  // section they can see rather than typing an internal component tag.
  useEffect(() => {
    if (!root || !page) return;
    let cancelled = false;
    const update = (
      sections: CauldronPageSection[],
      hash?: string,
      error?: string,
    ) => {
      if (cancelled) return;
      const targets = sections.filter((section) => section.libraryReplaceable);
      setCatalogue({
        root,
        page,
        revision: catalogueRevision,
        hash,
        sections: targets,
        error,
      });
      setReplaceTarget((target) =>
        target &&
        target.root === root &&
        target.page === page &&
        hash &&
        hash === target.baseHash &&
        targets.some(
          (section) =>
            String(section.index) === target.index &&
            section.tag === target.tag,
        )
          ? target
          : null,
      );
    };
    window.cauldron
      .pageSections(page)
      .then((result) => {
        if (!result.ok) {
          const errMsg =
            result.problem ?? 'Could not load sections for this page.';
          console.error('[LibraryPanel] Could not load page sections:', errMsg);
          update([], undefined, errMsg);
          return;
        }
        update(result.sections ?? [], result.hash);
      })
      .catch((error: unknown) => {
        const errMsg =
          error instanceof Error
            ? error.message
            : 'Could not load sections for this page.';
        console.error('[LibraryPanel] Could not load page sections:', error);
        update([], undefined, errMsg);
      });
    return () => {
      cancelled = true;
    };
  }, [root, page, catalogueRevision]);

  const add = async (
    pieceId: string,
    pieceName: string,
    mode: 'add' | 'replace' = 'add',
  ) => {
    // Only a piece the catalogue really has can be added. Anything else is
    // refused out loud; it is never swapped for a different piece.
    if (!pieces.some((p) => p.id === pieceId)) {
      setMessage(`${pieceName} is not in the component library.`);
      return;
    }
    setBusy(pieceId);
    setMessage(null);
    try {
      const result = await window.cauldron.addPiece({
        pieceId,
        page,
        mode,
        replaceSelector: mode === 'replace' ? replaceSelector : undefined,
        baseHash:
          mode === 'replace'
            ? (activeReplaceTarget?.baseHash ?? '')
            : undefined,
      });
      if (!result.ok) {
        if (mode === 'replace') {
          setReplaceTarget(null);
          refreshCatalogue((revision) => revision + 1);
        }
        setMessage(result.problem ?? 'That piece could not be added.');
        return;
      }
      setReplaceTarget(null);
      refreshCatalogue((revision) => revision + 1);
      setLastRun(result.runId ?? null);
      const addedRoute =
        pages.find((item) => item.file === result.page)?.page ?? page;
      setLastAddedPage(addedRoute);
      const fileNote = result.componentFile ? ` (${result.componentFile})` : '';
      setMessage(
        result.reusedExisting
          ? `${pieceName} already existed in the site${fileNote}, so the existing file was kept and placed on ${result.page}.`
          : `${pieceName} was copied into the site${fileNote} and placed on ${result.page}.`,
        true,
      );
    } catch (error) {
      setMessage(`The component could not be placed: ${error}`);
    } finally {
      setBusy(null);
    }
  };

  const pieceList = pieces ?? [];
  const displayPieces = filterLibraryPieces(pieceList, category, searchQuery);
  const piece =
    displayPieces.find((item) => item.id === selected) ?? displayPieces[0];
  const selectedPieceId = piece?.id ?? '';

  useEffect(() => {
    if (!site?.root && paletteId === 'site') {
      setPaletteId('showcase');
    }
  }, [site?.root, paletteId]);

  const siteRoot = site?.root ?? '';

  useEffect(() => {
    if (!selectedPieceId) {
      setCustomPreview(null);
      return;
    }
    let cancelled = false;
    window.cauldron
      .libraryPreview({ pieceId: selectedPieceId, paletteId })
      .then((result) => {
        if (cancelled) return;
        if (result.ok && result.directionName) {
          setCustomPreview({
            pieceId: selectedPieceId,
            paletteId,
            siteRoot,
            directionName: result.directionName,
          });
        } else {
          setMessage(
            result.problem ?? 'Could not render component in that palette.',
          );
          setCustomPreview(null);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          `Could not switch component palette: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        setCustomPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPieceId, paletteId, siteRoot]);

  const activePreview =
    piece &&
    customPreview &&
    customPreview.pieceId === piece.id &&
    customPreview.paletteId === paletteId &&
    customPreview.siteRoot === siteRoot
      ? customPreview
      : null;
  const activeDirectionName =
    activePreview?.directionName ?? piece?.directionName ?? '';
  const siteParam =
    paletteId === 'site' && siteRoot
      ? `&site=${encodeURIComponent(siteRoot)}`
      : '';

  return (
    <div
      className="pane-body library-panel-container"
      style={{ overflowY: 'auto', padding: 24 }}
    >
      {/* Header bar matching mockup */}
      <div className="library-header-bar">
        <div className="library-title-group">
          <h2 className="library-heading">Components</h2>
          <span className="library-subtitle">
            {pieceList.length} editable Astro components. Inspect the actual
            section before adding it.
          </span>
        </div>

        <div className="library-header-right">
          <div className="library-page-picker">
            <label htmlFor="library-page" className="library-page-label">
              Page:
            </label>
            <Select
              value={page}
              onValueChange={setPage}
              disabled={!pages.length}
            >
              <SelectTrigger id="library-page" size="sm" className="w-auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pages.map((item) => (
                  <SelectItem key={item.file} value={item.page}>
                    {item.page}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => onBack()}
          >
            ← Back to Editor
          </Button>
        </div>
      </div>

      {!site ? <p className="hint">Open a site first.</p> : null}

      {/* Category Pills Bar */}
      <div className="library-category-bar">
        {LIBRARY_CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <Button
              key={cat}
              type="button"
              variant={active ? 'default' : 'outline'}
              size="sm"
              aria-pressed={active}
              className={cn(
                'category-pill rounded-full px-3.5 text-xs',
                active ? 'active-pill font-semibold' : 'text-muted-foreground',
              )}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </Button>
          );
        })}
      </div>

      {/* Search, Component Replacement, and Undo Bar */}
      <div className="library-controls-bar">
        <Input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search sections..."
          aria-label="Search sections"
          className="h-[30px] max-w-[280px] min-w-[160px] flex-[1_1_200px] bg-background text-[13px]"
        />
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(next) => {
            if (next) changeView(next as LibraryView);
          }}
          aria-label="Library view"
        >
          <ToggleGroupItem value="grid" aria-label="Grid view">
            <LayoutGrid size={13} />
          </ToggleGroupItem>
          <ToggleGroupItem value="list" aria-label="List view">
            <List size={13} />
          </ToggleGroupItem>
        </ToggleGroup>
        <label className="replace-tag-label">
          <span>Section to replace:</span>
          <Select
            value={replaceSelectValue}
            onValueChange={(value) => {
              if (!root || value === NO_REPLACE_TARGET) {
                setReplaceTarget(null);
                return;
              }
              const picked = sections.find(
                (section) => String(section.index) === value,
              );
              setReplaceTarget(
                picked && catalogueHash
                  ? {
                      root,
                      page,
                      index: value,
                      tag: picked.tag,
                      baseHash: catalogueHash,
                    }
                  : null,
              );
            }}
            disabled={!sections.length}
          >
            <SelectTrigger
              size="sm"
              className="w-auto bg-panel-sunken text-xs"
              aria-label="Section to replace"
            >
              <SelectValue
                placeholder={
                  sectionsError
                    ? 'Could not load sections'
                    : sections.length
                      ? 'Choose a section…'
                      : 'No replaceable sections'
                }
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_REPLACE_TARGET}>
                None (add as new)
              </SelectItem>
              {sections.map((section) => (
                <SelectItem key={section.index} value={String(section.index)}>
                  {section.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        {lastRun ? (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              const result = await window.cauldron.undoRun(lastRun);
              setMessage(
                result.ok
                  ? 'Library change undone.'
                  : (result.problem ?? 'Undo refused.'),
                result.ok,
              );
              if (result.ok) {
                setReplaceTarget(null);
                refreshCatalogue((revision) => revision + 1);
                setLastRun(null);
                setLastAddedPage(null);
              }
            }}
          >
            Undo library change
          </Button>
        ) : null}
      </div>

      {sectionsError ? (
        <div className="notice bad" role="alert" style={{ margin: '12px 0' }}>
          Could not load replaceable sections: {sectionsError}
        </div>
      ) : null}

      {message ? (
        <div
          className={`notice ${message.ok ? 'good' : 'bad'}`}
          role={message.ok ? 'status' : 'alert'}
          style={{ margin: '12px 0' }}
        >
          {message.text}
          {message.ok && lastRun ? (
            <div className="notice-actions">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={() => onBack(lastAddedPage ?? page)}
              >
                View in Editor →
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="library-browser" data-view={view}>
        <nav className="library-index" aria-label="Components">
          <p className="library-count" role="status">
            {displayPieces.length} of {pieceList.length}{' '}
            {pieceList.length === 1 ? 'component' : 'components'}
          </p>
          {view === 'grid' ? (
            <ul className="library-card-grid">
              {displayPieces.map((item) => {
                const frame = libraryCardDimensions(item.category);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="library-card"
                      data-selected={item.id === piece?.id}
                      aria-pressed={item.id === piece?.id}
                      onClick={() => setSelected(item.id)}
                    >
                      <span
                        className="library-card-frame"
                        style={{ aspectRatio: frame.aspect }}
                      >
                        <LibrarySpecimen
                          html={item.previewHtml}
                          title={`${item.name} preview`}
                          width={frame.width}
                          height={frame.height}
                          passive
                          fitHeight
                        />
                      </span>
                      <span className="library-card-meta">
                        <span className="library-card-name">{item.name}</span>
                        <span className="library-card-submeta">
                          <span className="library-card-cat">
                            {item.category}
                          </span>
                          {item.needsScript ? (
                            <Badge variant="accent">Interactive</Badge>
                          ) : null}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="library-row-list">
              {displayPieces.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`library-row${
                      item.id === piece?.id ? ' selected' : ''
                    }`}
                    aria-pressed={item.id === piece?.id}
                    onClick={() => setSelected(item.id)}
                  >
                    <span className="library-row-name">{item.name}</span>
                    <span className="library-row-cat">{item.category}</span>
                    <span className="library-row-desc">{item.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {piece ? (
          <section className="library-detail" aria-label={piece.name}>
            <header className="library-detail-head">
              <div>
                <div className="flex items-center gap-2">
                  <h3>{piece.name}</h3>
                  {piece.needsScript ? (
                    <Badge variant="accent">Interactive</Badge>
                  ) : null}
                </div>
                <p>{piece.description}</p>
              </div>
              <div className="component-btn-group">
                {replaceSelector && (
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => void add(piece.id, piece.name, 'replace')}
                    disabled={!site || !pages.length || busy !== null}
                  >
                    Replace on page
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => void add(piece.id, piece.name)}
                  disabled={!site || !pages.length || busy !== null}
                >
                  {busy === piece.id ? 'Adding…' : 'Add to page'}
                </Button>
              </div>
            </header>
            <div className="library-specimen-toolbar">
              <span>Shown in {activeDirectionName}</span>
              <ToggleGroup
                type="single"
                value={paletteId}
                onValueChange={(next) => {
                  if (next) setPaletteId(next);
                }}
                aria-label="Preview palette"
                className="library-palette-strip flex-wrap"
              >
                <ToggleGroupItem
                  value="showcase"
                  variant="outline"
                  size="sm"
                  className="h-6 rounded-full px-2 text-xs data-[state=on]:border-violet data-[state=on]:bg-accent data-[state=on]:text-foreground"
                >
                  Auto
                </ToggleGroupItem>
                {site ? (
                  <ToggleGroupItem
                    value="site"
                    variant="outline"
                    size="sm"
                    className="h-6 rounded-full px-2 text-xs data-[state=on]:border-violet data-[state=on]:bg-accent data-[state=on]:text-foreground"
                  >
                    My site
                  </ToggleGroupItem>
                ) : null}
                {palettes.map((palette) => (
                  <Tooltip key={palette.id} hidePreview={false}>
                    <TooltipTrigger asChild>
                      <span className="inline-flex">
                        <ToggleGroupItem
                          value={palette.id}
                          variant="outline"
                          size="sm"
                          aria-label={`Palette: ${palette.label}`}
                          className="h-6 min-w-0 rounded-full px-1.5 data-[state=on]:border-violet data-[state=on]:bg-accent data-[state=on]:text-foreground"
                        >
                          <span
                            className="library-palette-swatch"
                            aria-hidden="true"
                          >
                            <span
                              className="library-palette-dot"
                              style={{ backgroundColor: palette.bg }}
                            />
                            <span
                              className="library-palette-dot"
                              style={{ backgroundColor: palette.primary }}
                            />
                          </span>
                        </ToggleGroupItem>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{palette.label}</TooltipContent>
                  </Tooltip>
                ))}
              </ToggleGroup>
              <div className="flex items-center gap-2">
                <ToggleGroup
                  type="single"
                  value={mobile ? 'phone' : 'desktop'}
                  onValueChange={(next) => {
                    if (next) setMobile(next === 'phone');
                  }}
                  aria-label="Preview width"
                >
                  <ToggleGroupItem value="desktop">Desktop</ToggleGroupItem>
                  <ToggleGroupItem value="phone">Phone</ToggleGroupItem>
                </ToggleGroup>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setReplay((value) => value + 1)}
                >
                  <RotateCcw className="size-3.5" />
                  <span>Replay</span>
                </Button>
              </div>
            </div>
            <div
              className={`library-canvas${mobile ? ' library-canvas-phone' : ''}`}
            >
              <LibrarySpecimen
                key={`${piece.id}-${paletteId}-${replay}${siteParam}`}
                src={`cauldron-preview://piece/${encodeURIComponent(piece.id)}?palette=${encodeURIComponent(paletteId)}&r=${replay}${siteParam}`}
                title={`${piece.name} preview`}
                width={mobile ? 375 : 960}
                height={mobile ? 570 : 520}
                interactive
              />
            </div>
            <details className="library-source">
              <summary>Source and licence</summary>
              <p>
                {piece.source}. {piece.licence}
              </p>
            </details>
          </section>
        ) : (
          <p className="library-empty">
            {!pieces.length && !message
              ? 'Loading the library…'
              : 'No components match this search.'}
          </p>
        )}
      </div>

      <details className="links-shelf-section">
        <summary>Design references · {links.length} sources</summary>
        <p>
          Browse the originals. These are reference links and aren’t copied into
          your site.
        </p>
        <ul className="library-reference-list">
          {links.map((link) => (
            <li key={link.url}>
              <a href={link.url} target="_blank" rel="noreferrer">
                {link.name} <span aria-hidden="true">↗</span>
              </a>
              <span>{link.why}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
