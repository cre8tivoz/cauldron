import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { normalizeSiteRoute } from '../status-bar';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const TITLE_RECOMMENDED_MAX = 60;
const DESCRIPTION_RECOMMENDED_MAX = 160;

type Props = {
  site: CauldronSite | null;
  currentPage?: string;
  onUnsavedChange?: (dirty: boolean) => void;
  onBack: () => void;
};

type FormValues = CauldronSeoValues;

const EMPTY_VALUES: FormValues = {
  title: '',
  description: '',
  image: '',
  imageAlt: '',
  noindex: false,
};

function valuesFromDetail(detail: CauldronSeoEntryDetail): FormValues {
  return {
    title: detail.fields.title.value,
    description: detail.fields.description.value,
    image: detail.fields.image.value,
    imageAlt: detail.fields.imageAlt.value,
    noindex: detail.fields.noindex.value,
  };
}

function storageLabel(detail: CauldronSeoEntryDetail): string {
  if (detail.storage === 'layout-props') {
    return detail.layoutFile
      ? `Layout props in ${detail.file} (rendered by ${detail.layoutFile})`
      : `Layout props in ${detail.file}`;
  }
  if (detail.storage === 'frontmatter') {
    return `Frontmatter in ${detail.file}`;
  }
  return `Literal <head> tags in ${detail.file}`;
}

export function SeoPanel({
  site,
  currentPage = '/',
  onUnsavedChange,
  onBack,
}: Props) {
  const [entries, setEntries] = useState<CauldronSeoEntrySummary[]>([]);
  const [publicImages, setPublicImages] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [detail, setDetail] = useState<CauldronSeoEntryDetail | null>(null);
  const [values, setValues] = useState<FormValues>(EMPTY_VALUES);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [pendingSwitchFile, setPendingSwitchFile] = useState<string | null>(
    null,
  );

  const formHeadingId = useId();
  const titleId = useId();
  const titleHelpId = useId();
  const descId = useId();
  const descHelpId = useId();
  const imageId = useId();
  const imageHelpId = useId();
  const imageListId = useId();
  const imageAltId = useId();
  const imageAltHelpId = useId();
  const noindexId = useId();
  const noindexHelpId = useId();

  const selectedFileRef = useRef<string | null>(null);
  selectedFileRef.current = selectedFile;
  const dirtyRef = useRef(false);
  const editGenRef = useRef(0);
  const valuesRef = useRef<FormValues>(values);
  valuesRef.current = values;
  const listRequestIdRef = useRef(0);
  const readRequestIdRef = useRef(0);
  const saveRequestIdRef = useRef(0);

  const editValues = useCallback(
    (updater: (prev: FormValues) => FormValues) => {
      editGenRef.current += 1;
      setValues(updater);
    },
    [],
  );

  const openEntry = useCallback(
    async (file: string, preserveNotice = false, guardEditGen?: number) => {
      const reqId = ++readRequestIdRef.current;
      setProblem(null);
      setConflict(false);
      setPendingSwitchFile(null);
      if (!preserveNotice) setSavedNotice(null);
      const res = await window.cauldron.seoRead(file);
      if (readRequestIdRef.current !== reqId) return;
      if (
        guardEditGen !== undefined &&
        (dirtyRef.current || editGenRef.current !== guardEditGen)
      ) {
        return;
      }
      if ('problem' in res) {
        setProblem(res.problem);
        return;
      }
      setSelectedFile(file);
      setDetail(res);
      setValues(valuesFromDetail(res));
    },
    [],
  );

  const selectEntry = useCallback(
    (file: string) => {
      if (file === selectedFileRef.current) return;
      if (dirtyRef.current) {
        setPendingSwitchFile(file);
        return;
      }
      void openEntry(file);
    },
    [openEntry],
  );

  const refreshList = useCallback(
    async (preferFile?: string | null, autoRefresh = false) => {
      const reqId = ++listRequestIdRef.current;
      const startEditGen = editGenRef.current;
      const res = await window.cauldron.seoList();
      if (listRequestIdRef.current !== reqId) return;
      setEntries(res.entries);
      setPublicImages(res.images);
      if (
        autoRefresh &&
        (dirtyRef.current || editGenRef.current !== startEditGen)
      ) {
        return;
      }
      if (res.entries.length === 0) {
        readRequestIdRef.current += 1;
        setSelectedFile(null);
        setDetail(null);
        setValues(EMPTY_VALUES);
        return;
      }
      const normalizedRoute = normalizeSiteRoute(currentPage);
      const target =
        (preferFile && res.entries.find((e) => e.file === preferFile)?.file) ||
        res.entries.find((e) => e.route === normalizedRoute)?.file ||
        res.entries[0].file;
      await openEntry(
        target,
        Boolean(preferFile),
        autoRefresh ? startEditGen : undefined,
      );
    },
    [currentPage, openEntry],
  );

  useEffect(() => {
    if (!site?.root) return;
    void refreshList();
  }, [refreshList, site?.root]);

  const dirty = useMemo(() => {
    if (!detail) return false;
    const base = valuesFromDetail(detail);
    return (
      values.title !== base.title ||
      values.description !== base.description ||
      values.image !== base.image ||
      values.imageAlt !== base.imageAlt ||
      values.noindex !== base.noindex
    );
  }, [detail, values]);
  dirtyRef.current = dirty;

  useEffect(() => {
    onUnsavedChange?.(dirty);
  }, [dirty, onUnsavedChange]);

  useEffect(() => {
    return () => {
      onUnsavedChange?.(false);
    };
  }, [onUnsavedChange]);

  // Re-read from disk on window focus when no unsaved edits are in progress,
  // so edits made in an external editor show up immediately.
  useEffect(() => {
    const onFocus = () => {
      if (!site?.root || dirtyRef.current) return;
      void refreshList(selectedFileRef.current, true);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshList, site?.root]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail || saving) return;

    const base = valuesFromDetail(detail);
    const changes: Partial<FormValues> = {};
    if (!detail.fields.title.locked && values.title !== base.title) {
      changes.title = values.title;
    }
    if (
      !detail.fields.description.locked &&
      values.description !== base.description
    ) {
      changes.description = values.description;
    }
    if (!detail.fields.image.locked && values.image !== base.image) {
      changes.image = values.image;
    }
    if (!detail.fields.imageAlt.locked && values.imageAlt !== base.imageAlt) {
      changes.imageAlt = values.imageAlt;
    }
    if (!detail.fields.noindex.locked && values.noindex !== base.noindex) {
      changes.noindex = values.noindex;
    }

    if (Object.keys(changes).length === 0) {
      setSavedNotice('No changes to save.');
      return;
    }

    const targetFile = detail.file;
    const saveReqId = ++saveRequestIdRef.current;
    const submittedValues: FormValues = { ...values };

    setSaving(true);
    setProblem(null);
    setConflict(false);
    setSavedNotice(null);
    try {
      const res = await window.cauldron.seoSave({
        file: targetFile,
        baseHash: detail.hash,
        changes,
      });
      if (
        selectedFileRef.current !== targetFile ||
        saveRequestIdRef.current !== saveReqId
      ) {
        if (res.ok) {
          const listed = await window.cauldron.seoList();
          setEntries(listed.entries);
          setPublicImages(listed.images);
        }
        return;
      }
      if (!res.ok) {
        if (res.conflict) {
          setConflict(true);
        }
        setProblem(res.problem ?? 'Could not save SEO changes.');
        return;
      }
      if (res.entry) {
        const nextBase = valuesFromDetail(res.entry);
        const latest = valuesRef.current;
        const merged: FormValues = {
          title:
            latest.title !== submittedValues.title
              ? latest.title
              : nextBase.title,
          description:
            latest.description !== submittedValues.description
              ? latest.description
              : nextBase.description,
          image:
            latest.image !== submittedValues.image
              ? latest.image
              : nextBase.image,
          imageAlt:
            latest.imageAlt !== submittedValues.imageAlt
              ? latest.imageAlt
              : nextBase.imageAlt,
          noindex:
            latest.noindex !== submittedValues.noindex
              ? latest.noindex
              : nextBase.noindex,
        };
        setDetail(res.entry);
        setValues(merged);
      }
      const listed = await window.cauldron.seoList();
      if (
        selectedFileRef.current === targetFile &&
        saveRequestIdRef.current === saveReqId
      ) {
        setEntries(listed.entries);
        setPublicImages(listed.images);
        setSavedNotice(`Saved SEO changes to ${targetFile}.`);
      }
    } catch (error) {
      if (
        selectedFileRef.current === targetFile &&
        saveRequestIdRef.current === saveReqId
      ) {
        setProblem(
          error instanceof Error
            ? error.message
            : 'Could not save SEO changes.',
        );
      }
    } finally {
      if (saveRequestIdRef.current === saveReqId) {
        setSaving(false);
      }
    }
  };

  const pageEntries = entries.filter((e) => e.kind === 'page');
  const contentEntries = entries.filter((e) => e.kind === 'content');
  const totalIssues = entries.reduce(
    (sum, item) => sum + item.issues.length,
    0,
  );

  const previewTitle =
    values.title.trim() ||
    detail?.fields.title.inherited ||
    site?.name ||
    'Untitled page';
  const previewDescription =
    values.description.trim() ||
    detail?.fields.description.inherited ||
    'Add a concise 1–160 character description to control how this page appears in search results.';
  const previewPath = detail?.route ?? `/${detail?.file ?? ''}`;
  const previewImage =
    values.image.trim() || detail?.fields.image.inherited || '';
  const titleLength = values.title.trim().length;
  const descLength = values.description.trim().length;

  return (
    <div className="pane-body seo-panel-container overflow-y-auto p-6">
      <div className="content-header-bar">
        <div className="content-title-group">
          <h2 className="content-heading">SEO</h2>
          <span className="content-subtitle">
            Search and social metadata written straight into this site&apos;s
            own files — never a hidden store.
          </span>
        </div>
        <Button variant="ghost" size="sm" type="button" onClick={onBack}>
          ← Back to Editor
        </Button>
      </div>

      {problem ? (
        <div className="notice bad" role="alert">
          <strong>{conflict ? 'Changed on disk.' : 'Could not save.'}</strong>{' '}
          {problem}
          {conflict && detail ? (
            <div className="notice-actions">
              <Button type="button" onClick={() => void openEntry(detail.file)}>
                Reload from disk
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {pendingSwitchFile ? (
        <div className="notice" role="alert">
          <strong>Unsaved SEO changes.</strong> Discard your changes before
          opening <code>{pendingSwitchFile}</code>?
          <div className="notice-actions">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPendingSwitchFile(null)}
            >
              Keep editing
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void openEntry(pendingSwitchFile)}
            >
              Discard changes
            </Button>
          </div>
        </div>
      ) : null}

      <div className="seo-status-region" role="status" aria-live="polite">
        {savedNotice ? <div className="notice good">{savedNotice}</div> : null}
      </div>

      <div className="seo-split-workspace">
        {/* Left Route Audit Sidebar */}
        <aside className="seo-audit-sidebar" aria-label="Pages and SEO audit">
          <div className="seo-audit-header">
            <span className="collections-sidebar-header">PAGES AUDIT</span>
            <span className="seo-audit-pill">
              {totalIssues === 0
                ? 'All clear'
                : `${totalIssues} issue${totalIssues === 1 ? '' : 's'}`}
            </span>
          </div>

          {pageEntries.length === 0 && contentEntries.length === 0 ? (
            <p className="hint">No pages found in this site yet.</p>
          ) : null}

          {pageEntries.length > 0 ? (
            <div className="seo-audit-group">
              <div className="seo-audit-group-label">Pages</div>
              <ul className="seo-audit-list">
                {pageEntries.map((item) => {
                  const active = item.file === selectedFile;
                  return (
                    <li key={item.file}>
                      <Button
                        type="button"
                        variant="outline"
                        aria-current={active ? 'true' : undefined}
                        className={`h-auto w-full flex-col items-stretch gap-1 whitespace-normal px-2 py-2 text-left ${
                          active
                            ? 'border-violet bg-violet-soft hover:bg-violet-soft'
                            : ''
                        }`}
                        onClick={() => selectEntry(item.file)}
                      >
                        <div className="seo-audit-item-top">
                          <span className="seo-audit-route mono">
                            {item.label}
                          </span>
                          {item.noindex ? (
                            <span className="seo-tag seo-tag-muted">
                              noindex
                            </span>
                          ) : item.issues.length === 0 ? (
                            <span className="seo-tag seo-tag-ok">Ready</span>
                          ) : (
                            <span className="seo-tag seo-tag-warn">
                              {item.issues.length}{' '}
                              {item.issues.length === 1 ? 'gap' : 'gaps'}
                            </span>
                          )}
                        </div>
                        <span className="seo-audit-sub">
                          {item.title || 'Untitled page'}
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {contentEntries.length > 0 ? (
            <div className="seo-audit-group">
              <div className="seo-audit-group-label">Content entries</div>
              <ul className="seo-audit-list">
                {contentEntries.map((item) => {
                  const active = item.file === selectedFile;
                  return (
                    <li key={item.file}>
                      <Button
                        type="button"
                        variant="outline"
                        aria-current={active ? 'true' : undefined}
                        className={`h-auto w-full flex-col items-stretch gap-1 whitespace-normal px-2 py-2 text-left ${
                          active
                            ? 'border-violet bg-violet-soft hover:bg-violet-soft'
                            : ''
                        }`}
                        onClick={() => selectEntry(item.file)}
                      >
                        <div className="seo-audit-item-top">
                          <span className="seo-audit-route mono">
                            {item.label}
                          </span>
                          {item.issues.length === 0 ? (
                            <span className="seo-tag seo-tag-ok">Ready</span>
                          ) : (
                            <span className="seo-tag seo-tag-warn">
                              {item.issues.length}{' '}
                              {item.issues.length === 1 ? 'gap' : 'gaps'}
                            </span>
                          )}
                        </div>
                        <span className="seo-audit-sub">
                          {item.title || item.file}
                        </span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </aside>

        {/* Main SEO Form + Live Search & Social Previews */}
        <section className="seo-editor-column">
          {!detail ? (
            <p className="hint">Select a page on the left to edit its SEO.</p>
          ) : (
            <div className="seo-editor-grid">
              <form
                className="seo-form"
                aria-labelledby={formHeadingId}
                onSubmit={(e) => void handleSubmit(e)}
              >
                <div className="seo-form-head">
                  <div>
                    <h3 id={formHeadingId} className="seo-entry-heading">
                      {detail.label}
                    </h3>
                    <p className="seo-storage-caption mono">
                      {storageLabel(detail)}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => void openEntry(detail.file)}
                  >
                    Reload
                  </Button>
                </div>

                <fieldset className="seo-fieldset">
                  <legend className="seo-legend">Search snippet</legend>

                  <div className="seo-field">
                    <div className="seo-label-row">
                      <label htmlFor={titleId} className="seo-label">
                        Page title
                      </label>
                      <span
                        className={`seo-counter mono${
                          titleLength > TITLE_RECOMMENDED_MAX ? ' over' : ''
                        }`}
                      >
                        {titleLength} / {TITLE_RECOMMENDED_MAX}
                        {titleLength > TITLE_RECOMMENDED_MAX ? ' · Long' : ''}
                      </span>
                    </div>
                    <Input
                      id={titleId}
                      name="title"
                      type="text"
                      value={values.title}
                      disabled={Boolean(detail.fields.title.locked)}
                      placeholder={
                        detail.fields.title.inherited
                          ? `Inherited: ${detail.fields.title.inherited}`
                          : 'Short, specific page title (up to 60 characters)'
                      }
                      aria-describedby={titleHelpId}
                      onChange={(e) =>
                        editValues((prev) => ({
                          ...prev,
                          title: e.target.value,
                        }))
                      }
                    />
                    <span id={titleHelpId} className="seo-help">
                      {detail.fields.title.locked
                        ? `Locked: ${detail.fields.title.locked}.`
                        : 'Shown in browser tabs and Google search results. Aim for 1–60 characters.'}
                    </span>
                  </div>

                  <div className="seo-field">
                    <div className="seo-label-row">
                      <label htmlFor={descId} className="seo-label">
                        Meta description
                      </label>
                      <span
                        className={`seo-counter mono${
                          descLength > DESCRIPTION_RECOMMENDED_MAX
                            ? ' over'
                            : ''
                        }`}
                      >
                        {descLength} / {DESCRIPTION_RECOMMENDED_MAX}
                        {descLength > DESCRIPTION_RECOMMENDED_MAX
                          ? ' · Long'
                          : ''}
                      </span>
                    </div>
                    <Textarea
                      id={descId}
                      name="description"
                      rows={3}
                      className="min-h-[76px] leading-[1.45] resize-y"
                      value={values.description}
                      disabled={Boolean(detail.fields.description.locked)}
                      placeholder={
                        detail.fields.description.inherited
                          ? `Inherited: ${detail.fields.description.inherited}`
                          : 'One or two sentences summarising this page (1–160 characters)'
                      }
                      aria-describedby={descHelpId}
                      onChange={(e) =>
                        editValues((prev) => ({
                          ...prev,
                          description: e.target.value,
                        }))
                      }
                    />
                    <span id={descHelpId} className="seo-help">
                      {detail.fields.description.locked
                        ? `Locked: ${detail.fields.description.locked}.`
                        : 'Summary shown under the title in search and social cards. Recommended 1–160 characters.'}
                    </span>
                  </div>
                </fieldset>

                <fieldset className="seo-fieldset">
                  <legend className="seo-legend">Social sharing</legend>

                  <div className="seo-field">
                    <label htmlFor={imageId} className="seo-label">
                      Share image path or URL
                    </label>
                    <Input
                      id={imageId}
                      name="image"
                      type="text"
                      list={publicImages.length > 0 ? imageListId : undefined}
                      className="mono"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={values.image}
                      disabled={Boolean(detail.fields.image.locked)}
                      placeholder={
                        detail.fields.image.inherited
                          ? `Inherited: ${detail.fields.image.inherited}`
                          : '/images/share-card.jpg or https://example.com/share.jpg'
                      }
                      aria-describedby={imageHelpId}
                      onChange={(e) =>
                        editValues((prev) => ({
                          ...prev,
                          image: e.target.value,
                        }))
                      }
                    />
                    {publicImages.length > 0 ? (
                      <datalist id={imageListId}>
                        {publicImages.map((imgPath) => (
                          <option key={imgPath} value={imgPath} />
                        ))}
                      </datalist>
                    ) : null}
                    <span id={imageHelpId} className="seo-help">
                      {detail.fields.image.locked
                        ? `Locked: ${detail.fields.image.locked}.`
                        : 'Written as og:image. Use a site path starting with / or a full https:// URL.'}
                    </span>
                  </div>

                  <div className="seo-field">
                    <label htmlFor={imageAltId} className="seo-label">
                      Share image alt text
                    </label>
                    <Input
                      id={imageAltId}
                      name="imageAlt"
                      type="text"
                      value={values.imageAlt}
                      disabled={Boolean(detail.fields.imageAlt.locked)}
                      placeholder={
                        detail.fields.imageAlt.inherited
                          ? `Inherited: ${detail.fields.imageAlt.inherited}`
                          : 'Describe what is shown in the share image'
                      }
                      aria-describedby={imageAltHelpId}
                      onChange={(e) =>
                        editValues((prev) => ({
                          ...prev,
                          imageAlt: e.target.value,
                        }))
                      }
                    />
                    <span id={imageAltHelpId} className="seo-help">
                      {detail.fields.imageAlt.locked
                        ? `Locked: ${detail.fields.imageAlt.locked}.`
                        : 'Written as og:image:alt. Required by Quality checks whenever a share image is set.'}
                    </span>
                  </div>
                </fieldset>

                <fieldset className="seo-fieldset">
                  <legend className="seo-legend">Search indexing</legend>

                  <div className="seo-checkbox-row">
                    <input
                      id={noindexId}
                      name="noindex"
                      type="checkbox"
                      className="seo-checkbox"
                      checked={values.noindex}
                      disabled={Boolean(detail.fields.noindex.locked)}
                      aria-describedby={noindexHelpId}
                      onChange={(e) =>
                        editValues((prev) => ({
                          ...prev,
                          noindex: e.target.checked,
                        }))
                      }
                    />
                    <label htmlFor={noindexId} className="seo-checkbox-label">
                      Hide this page from search engines (noindex, nofollow)
                    </label>
                  </div>
                  <span id={noindexHelpId} className="seo-help">
                    {detail.fields.noindex.locked
                      ? `Locked: ${detail.fields.noindex.locked}.`
                      : 'Adds <meta name="robots" content="noindex, nofollow" /> when enabled.'}
                  </span>
                </fieldset>

                <div className="seo-form-actions">
                  <Button type="submit" disabled={saving}>
                    {saving ? 'Saving…' : 'Save SEO changes'}
                  </Button>
                  {dirty ? <span className="hint">Unsaved changes</span> : null}
                </div>
              </form>

              {/* Live Previews */}
              <div className="seo-preview-column">
                <div className="seo-preview-card">
                  <div className="seo-preview-eyebrow">
                    GOOGLE SEARCH PREVIEW
                  </div>
                  <div className="seo-serp-url">
                    {(site?.name ?? 'yoursite.example')
                      .toLowerCase()
                      .replace(/\s+/g, '')}
                    .com{previewPath}
                  </div>
                  <div className="seo-serp-title">
                    {previewTitle.slice(0, 68)}
                    {previewTitle.length > 68 ? '…' : ''}
                  </div>
                  <div className="seo-serp-desc">
                    {previewDescription.slice(0, 165)}
                    {previewDescription.length > 165 ? '…' : ''}
                  </div>
                  {values.noindex ? (
                    <div className="seo-serp-noindex">
                      Hidden from search results (noindex)
                    </div>
                  ) : null}
                </div>

                <div className="seo-preview-card">
                  <div className="seo-preview-eyebrow">SOCIAL SHARE CARD</div>
                  <div className="seo-social-card">
                    <div className="seo-social-media">
                      {previewImage ? (
                        <span className="seo-social-media-path mono">
                          {previewImage}
                        </span>
                      ) : (
                        <span className="hint">No share image set</span>
                      )}
                    </div>
                    <div className="seo-social-body">
                      <div className="seo-social-domain">
                        {site?.name ?? 'Your site'}
                      </div>
                      <div className="seo-social-title">{previewTitle}</div>
                      <div className="seo-social-desc">
                        {previewDescription.slice(0, 120)}
                        {previewDescription.length > 120 ? '…' : ''}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
