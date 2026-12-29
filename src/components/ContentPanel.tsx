import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Toggle } from './ui/toggle';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { CONTENT_RAW_TEXT_FIELD, contentDraftValue } from '../draft-restore';

/**
 * Radix items can't use '' as a value. The blank choice gets its own token and
 * every real option is prefixed, so no schema value can collide with it.
 */
const NO_OPTION = 'none';
const toItem = (value: string) => (value ? `option:${value}` : NO_OPTION);
const fromItem = (item: string) =>
  item.startsWith('option:') ? item.slice('option:'.length) : '';

export type ContentDiscardResult = {
  ok: boolean;
  keys: string[];
  problem?: string;
};

type Props = {
  site: CauldronSite | null;
  /** Reports whether the open entry has typed changes that are not saved yet. */
  onUnsavedChange: (dirty: boolean) => void;
  onBack: () => void;
  /** Incremented when drafts are restored or discarded externally so the form reloads from disk. */
  draftResetVersion?: number;
  /** Ref populated with an action that awaits pending writes and removes drafts for the open entry. */
  discardDraftsRef?: RefObject<
    ((root: string) => Promise<ContentDiscardResult>) | null
  >;
};

/**
 * Content Editor matching Cauldron content editor for Sunday Table mockup:
 * Left COLLECTIONS pill sidebar, large entry title, and 3-column horizontal
 * `Label | Input | Save` field rows.
 */
export function ContentPanel({
  site,
  onUnsavedChange,
  onBack,
  draftResetVersion = 0,
  discardDraftsRef,
}: Props) {
  const [collections, setCollections] = useState<CauldronCollection[]>([]);
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [entry, setEntry] = useState<CauldronEntry | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [editorMode, setEditorMode] = useState<'form' | 'text'>('form');
  const [asText, setAsText] = useState<string>('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Record<string, string> | null>(null);
  const [pendingSwitchFile, setPendingSwitchFile] = useState<string | null>(
    null,
  );

  const loadRequestIdRef = useRef(0);
  const openRequestIdRef = useRef(0);
  const pendingDraftWritesRef = useRef<Set<Promise<unknown>>>(new Set());
  const touchedDraftKeysRef = useRef<Set<string>>(new Set());
  const draftWriteGenRef = useRef<Map<string, number>>(new Map());
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const asTextRef = useRef(asText);
  asTextRef.current = asText;
  const entryRef = useRef(entry);
  entryRef.current = entry;

  /** `carry` and `carryRawText` hold unsaved buffers that must survive a reload. */
  const open = useCallback(
    async (
      file: string,
      carry: Record<string, string> = {},
      carryRawText?: string,
      resetMode = false,
    ): Promise<CauldronEntry | null> => {
      const reqId = ++openRequestIdRef.current;
      setProblem(null);
      setSaved(null);
      setConflict(null);
      setPendingSwitchFile(null);
      const result = await window.cauldron.entry(file);
      if (openRequestIdRef.current !== reqId) return null;
      if ('problem' in result) {
        setProblem(result.problem);
        return null;
      }
      setOpenFile(file);
      setEntry(result);
      setValues({ ...result.values, ...carry });
      setAsText(carryRawText ?? result.text);
      if (resetMode) setEditorMode('form');
      return result;
    },
    [],
  );

  const load = useCallback(async () => {
    const reqId = ++loadRequestIdRef.current;
    const result = await window.cauldron.collections();
    if (loadRequestIdRef.current !== reqId) return;
    setCollections(result.collections);
    if (
      result.collections.length > 0 &&
      result.collections[0].entries.length > 0
    ) {
      await open(result.collections[0].entries[0].file);
    } else {
      openRequestIdRef.current += 1;
      setOpenFile(null);
      setEntry(null);
      setValues({});
      setAsText('');
      setEditorMode('form');
      setProblem(null);
      setSaved(null);
      setConflict(null);
    }
  }, [open]);

  useEffect(() => {
    void load();
  }, [load, site?.root]);

  const currentCollection = collections.find((collection) =>
    collection.entries.some((item) => item.file === openFile),
  );

  // Typed form values and typed plain text both count as unsaved regardless of active mode.
  const dirty =
    entry !== null &&
    (asText !== entry.text ||
      Object.keys({ ...entry.values, ...values }).some(
        (field) => (values[field] ?? '') !== (entry.values[field] ?? ''),
      ));

  useEffect(() => {
    onUnsavedChange(dirty);
  }, [dirty, onUnsavedChange]);

  useEffect(() => {
    return () => onUnsavedChange(false);
  }, [onUnsavedChange]);

  const openFileRef = useRef<string | null>(null);
  openFileRef.current = openFile;

  useEffect(() => {
    if (draftResetVersion > 0 && openFileRef.current) {
      void open(openFileRef.current);
    }
  }, [draftResetVersion]);

  const keepDraft = (
    field: string,
    value: string | null,
    targetEntry: CauldronEntry | null = entryRef.current,
    targetFile: string | null = openFileRef.current,
  ) => {
    if (targetEntry && targetFile) {
      const nextValue = contentDraftValue(targetEntry, field, value);
      const key = `content:${targetFile}:${field}`;
      const gen = (draftWriteGenRef.current.get(key) ?? 0) + 1;
      draftWriteGenRef.current.set(key, gen);
      touchedDraftKeysRef.current.add(key);
      const write = window.cauldron
        .contentDraft({
          file: targetFile,
          field,
          value: nextValue,
          baseHash: targetEntry.hash,
          schemaHash: targetEntry.schemaHash,
        })
        .then((saved) => {
          if (!saved) {
            const msg = 'That change could not be kept as a draft.';
            console.error('[ContentPanel] contentDraft returned false:', key);
            setProblem(msg);
            return;
          }
          if (nextValue === null && draftWriteGenRef.current.get(key) === gen) {
            touchedDraftKeysRef.current.delete(key);
          }
        })
        .catch((error: unknown) => {
          const message = `That change could not be kept as a draft: ${
            error instanceof Error ? error.message : String(error)
          }`;
          console.error(message);
          setProblem(message);
        })
        .finally(() => {
          pendingDraftWritesRef.current.delete(write);
        });
      pendingDraftWritesRef.current.add(write);
    }
  };

  useEffect(() => {
    if (!discardDraftsRef) return;
    discardDraftsRef.current = async (root: string) => {
      await Promise.allSettled(pendingDraftWritesRef.current);
      if (!openFile || !entry) return { ok: true, keys: [] };
      const prefix = `content:${openFile}:`;
      const keys = new Set<string>();
      for (const key of touchedDraftKeysRef.current) {
        if (key.startsWith(prefix)) keys.add(key);
      }
      if (asText !== entry.text) {
        keys.add(`${prefix}${CONTENT_RAW_TEXT_FIELD}`);
      }
      for (const field of Object.keys({ ...entry.values, ...values })) {
        if ((values[field] ?? '') !== (entry.values[field] ?? '')) {
          keys.add(`${prefix}${field}`);
        }
      }
      const targetKeys = [...keys];
      if (targetKeys.length === 0) return { ok: true, keys: [] };
      try {
        const removed = await window.cauldron.removeDrafts(targetKeys, root);
        if (!removed) {
          return {
            ok: false,
            keys: [],
            problem: 'Unsaved content drafts could not be discarded.',
          };
        }
        for (const key of targetKeys) {
          touchedDraftKeysRef.current.delete(key);
        }
        return { ok: true, keys: targetKeys };
      } catch (error) {
        return {
          ok: false,
          keys: [],
          problem: `Unsaved content drafts could not be discarded: ${
            error instanceof Error ? error.message : String(error)
          }`,
        };
      }
    };
  }, [asText, discardDraftsRef, entry, openFile, values]);

  useEffect(() => {
    return () => {
      if (discardDraftsRef) discardDraftsRef.current = null;
    };
  }, [discardDraftsRef]);

  const save = async (change: Record<string, string>, keepMine = false) => {
    if (!openFile || !entry) return;
    const targetFile = openFile;
    const startEntry = entry;
    const draftField = change.field ?? CONTENT_RAW_TEXT_FIELD;
    const draftKey = `content:${targetFile}:${draftField}`;
    const submittedGen = draftWriteGenRef.current.get(draftKey) ?? 0;
    const submittedValue =
      change.field !== undefined ? (change.value ?? '') : (change.text ?? '');

    setProblem(null);
    setSaved(null);
    const result = await window.cauldron.saveEntry({
      file: targetFile,
      baseHash: startEntry.hash,
      change: { ...change, schemaHash: startEntry.schemaHash },
      keepMine,
    });
    if (openFileRef.current !== targetFile) return;
    if (!result.ok) {
      if (result.conflict) {
        setConflict(change);
        return;
      }
      setProblem(
        `${result.problem ?? 'That could not be saved.'} Reload the entry to see the current file.`,
      );
      return;
    }
    setConflict(null);
    const savedFieldChangedAgain =
      (draftWriteGenRef.current.get(draftKey) ?? 0) !== submittedGen;
    if (!savedFieldChangedAgain) {
      keepDraft(draftField, null, startEntry, targetFile);
    }

    // Preserve any other modified form fields AND newer edits to the saved field itself.
    const latestValues = valuesRef.current;
    const latestText = asTextRef.current;
    const carry: Record<string, string> = {};
    for (const [name, value] of Object.entries(latestValues)) {
      if (change.field !== undefined && name === change.field) {
        if (value !== submittedValue) carry[name] = value;
      } else if (value !== (startEntry.values[name] ?? '')) {
        carry[name] = value;
      }
    }
    const carryRawText =
      change.field === undefined
        ? latestText !== submittedValue
          ? latestText
          : undefined
        : latestText !== startEntry.text
          ? latestText
          : undefined;

    // Reload first so confirmation survives, then re-persist carried drafts against the fresh hash.
    const reloaded = await open(targetFile, carry, carryRawText);
    if (reloaded) {
      for (const [name, value] of Object.entries(carry)) {
        keepDraft(name, value, reloaded, targetFile);
      }
      if (carryRawText !== undefined) {
        keepDraft(CONTENT_RAW_TEXT_FIELD, carryRawText, reloaded, targetFile);
      }
    }
    setSaved(
      result.conflictCopy
        ? `Saved. The disk version was kept as a copy: ${result.conflictCopy}`
        : "Saved to the site's content file.",
    );
  };

  const selectEntry = useCallback(
    (file: string) => {
      if (file === openFileRef.current) return;
      if (dirty) {
        setPendingSwitchFile(file);
        return;
      }
      void open(file, {}, undefined, true);
    },
    [dirty, open],
  );

  const confirmSwitchEntry = useCallback(async () => {
    const nextFile = pendingSwitchFile;
    if (!nextFile) return;
    if (site?.root && discardDraftsRef?.current) {
      const res = await discardDraftsRef.current(site.root);
      if (!res.ok) {
        const msg =
          res.problem ?? 'Unsaved content drafts could not be discarded.';
        console.error('[ContentPanel]', msg);
        setProblem(msg);
        setPendingSwitchFile(null);
        return;
      }
    }
    setPendingSwitchFile(null);
    await open(nextFile, {}, undefined, true);
  }, [discardDraftsRef, open, pendingSwitchFile, site?.root]);

  const useDisk = async () => {
    if (!openFile || !conflict) return;
    keepDraft(conflict.field ?? CONTENT_RAW_TEXT_FIELD, null);
    setConflict(null);
    await open(openFile);
  };

  const displayTitle =
    values.title ||
    entry?.values.title ||
    (openFile
      ? openFile
          .split('/')
          .pop()
          ?.replace(/\.[^.]+$/, '')
      : '') ||
    'Content Entry';

  return (
    <div className="pane-body content-panel-container overflow-y-auto p-6">
      {/* Header bar */}
      <div className="content-header-bar">
        <div className="content-title-group">
          <h2 className="content-heading">Content</h2>
          <span className="content-subtitle">
            Forms built from this site's own content definitions.
          </span>
        </div>
        <Button variant="ghost" size="sm" type="button" onClick={onBack}>
          ← Back to Editor
        </Button>
      </div>

      {!site ? <p className="hint">Open a site first.</p> : null}

      {problem ? (
        <div className="notice bad mt-3" role="alert">
          {problem}
        </div>
      ) : null}

      {saved ? <div className="notice good mt-3">{saved}</div> : null}

      {pendingSwitchFile ? (
        <div className="notice mt-3" role="alert">
          <strong>Unsaved content changes.</strong> Discard your changes before
          opening <code className="mono">{pendingSwitchFile}</code>?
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
              onClick={() => void confirmSwitchEntry()}
            >
              Discard changes
            </Button>
          </div>
        </div>
      ) : null}

      {conflict ? (
        <div className="notice bad mt-3" role="alert">
          <strong>Changed on disk.</strong> This entry changed since the form
          was opened. Nothing was overwritten.
          <div className="notice-actions">
            <Button onClick={() => void save(conflict, true)}>Keep mine</Button>
            <Button variant="outline" onClick={() => void useDisk()}>
              Use the disk version
            </Button>
          </div>
        </div>
      ) : null}

      <div className="content-split-workspace">
        {/* Left COLLECTIONS Sidebar */}
        <aside
          className="collections-sidebar"
          aria-label="Collections and entries"
        >
          <div className="collections-sidebar-header">COLLECTIONS</div>

          {collections.length === 0 ? (
            <p className="hint">This site has no content collections.</p>
          ) : null}

          {collections.map((collection) => (
            <div key={collection.name} className="collection-group">
              <div className="collection-group-title">
                <ChevronDown size={12} />
                <span>
                  {collection.name.charAt(0).toUpperCase() +
                    collection.name.slice(1)}
                </span>
              </div>

              {collection.entries.length === 0 ? (
                <p className="hint pl-4">No entries.</p>
              ) : null}

              <ul className="collection-entries-list">
                {collection.entries.map((item) => {
                  const isSelected = openFile === item.file;
                  return (
                    <li key={item.file} className="collection-entry-item">
                      <Button
                        variant="outline"
                        type="button"
                        aria-current={isSelected ? 'true' : undefined}
                        className={`h-9 w-full justify-start px-3 text-left ${
                          isSelected
                            ? 'border-violet bg-violet-soft font-semibold text-violet hover:bg-violet-soft'
                            : ''
                        }`}
                        onClick={() => selectEntry(item.file)}
                        title={item.id}
                      >
                        {/* The sidebar is a fixed width: a long id truncates,
                            and the full id stays in the title. */}
                        <span className="min-w-0 truncate">{item.id}</span>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </aside>

        {/* Right Entry Editor Pane */}
        <main className="entry-editor-pane">
          {!entry ? (
            <div className="entry-empty-state">
              <p className="hint">Choose an entry from the sidebar to edit.</p>
            </div>
          ) : (
            <>
              {/* File Path Bar */}
              <div className="entry-file-path-bar">
                <span className="mono">{entry.file}</span>
              </div>

              {/* Form / Plain text Toggle */}
              <div className="entry-view-toggle-bar">
                <Toggle
                  type="button"
                  variant="outline"
                  className="h-8 px-3.5"
                  pressed={editorMode === 'form'}
                  onPressedChange={() => setEditorMode('form')}
                >
                  Form
                </Toggle>
                <Toggle
                  type="button"
                  variant="outline"
                  className="h-8 px-3.5"
                  pressed={editorMode === 'text'}
                  onPressedChange={() => setEditorMode('text')}
                >
                  Edit as plain text
                </Toggle>
              </div>

              <div className="entry-content-divider" />

              {/* Dynamic Entry Heading */}
              <h2 className="entry-large-heading">{displayTitle}</h2>

              {editorMode === 'text' ? (
                <div className="plain-text-editor-wrap">
                  <Textarea
                    rows={18}
                    value={asText}
                    onChange={(event) => {
                      setAsText(event.target.value);
                      keepDraft(CONTENT_RAW_TEXT_FIELD, event.target.value);
                    }}
                    className="font-mono text-[13px] leading-relaxed"
                    aria-label="Entry text"
                  />
                  <div className="notice-actions mt-3">
                    <Button onClick={() => void save({ text: asText })}>
                      Save the text
                    </Button>
                  </div>
                </div>
              ) : (
                /* 3-Column Horizontal Field Rows: Label | Input | Save Button */
                <div className="entry-fields-grid">
                  {(currentCollection?.fields ?? []).map((field) => {
                    const plainTextOnly =
                      field.type === 'unknown' ||
                      (field.type === 'list' && !field.options);
                    const labelText = `${field.name.toUpperCase()}${field.optional ? ' (OPTIONAL)' : ''}`;

                    return (
                      <div className="horizontal-field-row" key={field.name}>
                        {/* Column 1: Uppercase Label */}
                        <label
                          htmlFor={`content-${field.name}`}
                          className="field-row-label"
                        >
                          {labelText}
                        </label>

                        {/* Column 2: Full-Width Input */}
                        <div className="field-row-input-wrap">
                          {field.options ? (
                            <Select
                              value={toItem(values[field.name] ?? '')}
                              onValueChange={(picked) => {
                                const value = fromItem(picked);
                                setValues((current) => ({
                                  ...current,
                                  [field.name]: value,
                                }));
                                keepDraft(field.name, value);
                              }}
                            >
                              <SelectTrigger id={`content-${field.name}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NO_OPTION}>—</SelectItem>
                                {field.options.filter(Boolean).map((option) => (
                                  <SelectItem
                                    key={option}
                                    value={toItem(option)}
                                  >
                                    {option}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : plainTextOnly ? (
                            <span className="hint">
                              This field needs plain-text editing to keep its
                              structure.
                            </span>
                          ) : (
                            <Input
                              id={`content-${field.name}`}
                              type={
                                field.type === 'number'
                                  ? 'number'
                                  : field.type === 'date'
                                    ? 'date'
                                    : 'text'
                              }
                              value={values[field.name] ?? ''}
                              className="h-9 rounded-lg bg-panel px-3 text-[13px]"
                              onChange={(event) => {
                                setValues((current) => ({
                                  ...current,
                                  [field.name]: event.target.value,
                                }));
                                keepDraft(field.name, event.target.value);
                              }}
                            />
                          )}
                        </div>

                        {/* Column 3: Save Button */}
                        <div className="field-row-action">
                          {plainTextOnly ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditorMode('text')}
                            >
                              Edit as plain text
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() =>
                                void save({
                                  field: field.name,
                                  value: values[field.name] ?? '',
                                })
                              }
                            >
                              Save {field.name}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="hint">
                Each field is saved to the site's content file when you press
                its Save button. Use plain-text editing for the entry's full
                Markdown.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
