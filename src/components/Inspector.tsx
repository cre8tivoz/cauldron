import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { PageOutline } from './PageOutline';
import { AssetTray } from './AssetTray';
import { MousePointer2 } from 'lucide-react';
import { EmptyState, PanelSection } from './ui/primitives';
import {
  STYLE_TOKEN_GROUPS,
  describeTokenValue,
  isTokenSelected,
  tokenChoicesFor,
} from '../inspector-tokens';
import {
  EDITING_LAYERS,
  layerStylesFor,
  type EditingLayer,
} from '../responsive-layer';
import { Button } from './ui/button';
import { Toggle } from './ui/toggle';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group';

type Props = {
  site?: CauldronSite | null;
  currentPage?: string;
  direction: CauldronDirectionSummary | null;
  selection: CauldronSelection | null;
  editingLayer: EditingLayer;
  onEditingLayerChange: (layer: EditingLayer) => void;
  conflict: { file: string; reason: string; operation: unknown } | null;
  onApplyText: (value: string) => void;
  onApplyAttribute: (name: string, value: string | null) => void;
  onApplyStyle: (
    properties: Record<string, string>,
    layer?: EditingLayer,
  ) => void;
  onKeepMine: () => void;
  onUseDisk: () => void;
  onDraft: (field: string, value: string) => void;
  onNavigateToLibrary?: (targetPage: string) => void;
};

type InspectorTab = 'element' | 'outline' | 'assets';

const INSPECTOR_TABS: ReadonlyArray<{ id: InspectorTab; label: string }> = [
  { id: 'element', label: 'Element' },
  { id: 'outline', label: 'Outline' },
  { id: 'assets', label: 'Photos' },
];

export function Inspector({
  site,
  currentPage = '/',
  direction,
  selection,
  editingLayer,
  onEditingLayerChange,
  conflict,
  onApplyText,
  onApplyAttribute,
  onApplyStyle,
  onKeepMine,
  onUseDisk,
  onDraft,
  onNavigateToLibrary,
}: Props) {
  const [tab, setTab] = useState<InspectorTab>('element');
  const tabsId = useId();
  const tabRefs = useRef<
    Partial<Record<InspectorTab, HTMLButtonElement | null>>
  >({});
  const [text, setText] = useState('');
  const [newAttribute, setNewAttribute] = useState('');
  const [newValue, setNewValue] = useState('');

  const handleTabKeyDown = (
    index: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % INSPECTOR_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + INSPECTOR_TABS.length) % INSPECTOR_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = INSPECTOR_TABS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = INSPECTOR_TABS[nextIndex].id;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  useEffect(() => {
    setText(selection?.text ?? '');
  }, [selection?.id, selection?.text]);

  useEffect(() => {
    if (selection?.id) {
      setTab('element');
    }
  }, [selection?.id]);

  const commitText = () => {
    if (selection && text !== selection.text) onApplyText(text);
  };

  const activeLayerStyles = selection
    ? layerStylesFor(selection, editingLayer)
    : {};
  const styleEntries: Array<[string, string]> =
    Object.entries(activeLayerStyles);
  const activeLayerSpec =
    EDITING_LAYERS.find((layer) => layer.id === editingLayer) ??
    EDITING_LAYERS[0];
  const visibleAttributes = selection
    ? selection.attributes.filter((attr) => attr.name !== 'data-cauldron-r')
    : [];

  return (
    <div className="inspector-container">
      {/* 3-Way Inspector Tabs */}
      <div className="inspector-nav-tabs" role="tablist" aria-label="Inspector">
        {INSPECTOR_TABS.map((item, idx) => {
          const selected = tab === item.id;
          return (
            <Button
              key={item.id}
              ref={(node) => {
                tabRefs.current[item.id] = node;
              }}
              id={`${tabsId}-tab-${item.id}`}
              type="button"
              variant="ghost"
              size="sm"
              role="tab"
              aria-selected={selected}
              aria-controls={`${tabsId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              className="inspector-nav-tab relative h-8 flex-1 rounded-none px-2 text-xs font-semibold text-muted-foreground hover:text-foreground aria-selected:text-foreground focus-visible:ring-inset"
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => handleTabKeyDown(idx, event)}
            >
              {item.label}
            </Button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${tabsId}-panel-element`}
        aria-labelledby={`${tabsId}-tab-element`}
        hidden={tab !== 'element'}
        className="inspector-tab-panel"
        tabIndex={tab === 'element' && !selection ? 0 : undefined}
      >
        {tab === 'element' ? (
          !selection ? (
            <>
              <div className="pane-header">
                <span className="inspector-eyebrow">ELEMENT</span>
              </div>
              <div className="pane-body">
                <EmptyState
                  icon={<MousePointer2 size={20} />}
                  hint="Click any element in the live preview to inspect and edit its typography, spacing, tokens, and content."
                />
              </div>
            </>
          ) : (
            <>
              {/* Element Header */}
              <div className="inspector-header-block">
                <div className="inspector-eyebrow-row">
                  <span className="inspector-eyebrow">ELEMENT</span>
                </div>
                <div className="inspector-title-row">
                  <h2 className="inspector-element-tag">
                    &lt;{selection.name}&gt;
                  </h2>
                </div>
                <div className="file-line inspector-file-bar">
                  <span
                    className="mono inspector-file-name"
                    title={selection.file}
                  >
                    {selection.file}
                  </span>
                  <span className="inspector-line-no">
                    line {selection.line}:{selection.column}
                  </span>
                </div>
              </div>

              <div className="pane-body inspector-scroll-body">
                {conflict ? (
                  <div className="notice bad" role="alert">
                    <strong>Changed on disk.</strong> {conflict.reason}
                    <div className="notice-actions">
                      <Button type="button" onClick={onKeepMine}>
                        Keep mine
                      </Button>
                      <Button
                        variant="outline"
                        type="button"
                        onClick={onUseDisk}
                      >
                        Use the disk version
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Text Section */}
                <PanelSection title="Text">
                  <div className="inspector-section-content">
                    {selection.textEditable ? (
                      <div className="field inspector-text-field">
                        <textarea
                          rows={4}
                          value={text}
                          onChange={(event) => {
                            setText(event.target.value);
                            onDraft('text', event.target.value);
                          }}
                          onBlur={commitText}
                          onKeyDown={(event) => {
                            if (
                              event.key === 'Enter' &&
                              (event.metaKey || event.ctrlKey)
                            ) {
                              event.preventDefault();
                              commitText();
                            }
                          }}
                          aria-label="Element text"
                          className="inspector-textarea"
                        />
                        <div className="field-caption">
                          <span className="hint">
                            ⌘Enter to save · or double-click on the canvas
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="hint">
                        {selection.textEditReason ??
                          'This element holds other child elements. Select the text inside it directly to edit.'}
                      </p>
                    )}
                  </div>
                </PanelSection>

                {/* Styles Section */}
                <section className="inspector-accordion-section">
                  <h3 className="inspector-section-heading">Styles</h3>
                  <div className="inspector-section-content">
                    <ToggleGroup
                      type="single"
                      value={editingLayer}
                      onValueChange={(next) => {
                        if (next) onEditingLayerChange(next as EditingLayer);
                      }}
                      aria-label="Editing layer"
                      className="inspector-layer-bar grid w-full gap-1"
                    >
                      {EDITING_LAYERS.map((layer) => {
                        const count =
                          layer.id === 'base'
                            ? 0
                            : Object.keys(
                                selection.responsiveStyles?.[layer.id] ?? {},
                              ).length;
                        return (
                          <ToggleGroupItem
                            key={layer.id}
                            value={layer.id}
                            className="h-[26px] text-[11px] font-semibold"
                            title={
                              layer.mediaQuery
                                ? `Edit styles inside @media ${layer.mediaQuery}`
                                : 'Edit base styles for all widths'
                            }
                          >
                            <span>{layer.shortLabel}</span>
                            {count > 0 ? (
                              <span className="inspector-layer-count">
                                {count}
                              </span>
                            ) : null}
                          </ToggleGroupItem>
                        );
                      })}
                    </ToggleGroup>
                    {activeLayerSpec.mediaQuery ? (
                      <div className="inspector-layer-note">
                        <span>
                          Writes to{' '}
                          <code className="mono">
                            @media {activeLayerSpec.mediaQuery}
                          </code>{' '}
                          in{' '}
                          <code className="mono">cauldron/responsive.css</code>{' '}
                          — independent of preview width.
                        </span>
                        {styleEntries.length > 0 ? (
                          <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            className="self-start"
                            onClick={() => {
                              const cleared: Record<string, string> = {};
                              for (const [prop] of styleEntries)
                                cleared[prop] = '';
                              onApplyStyle(cleared, editingLayer);
                            }}
                          >
                            Clear overrides
                          </Button>
                        ) : null}
                      </div>
                    ) : null}

                    {direction ? (
                      <div className="inspector-token-groups">
                        {STYLE_TOKEN_GROUPS.map((group) => (
                          <div
                            className="inspector-token-group"
                            key={group.heading}
                          >
                            <div className="inspector-token-group-title">
                              {group.heading}
                            </div>
                            {group.rows.map((row) => {
                              const choices = tokenChoicesFor(
                                row.property,
                                direction,
                              );
                              const currentVal =
                                activeLayerStyles[row.property];
                              const badge = describeTokenValue(
                                row.property,
                                currentVal,
                                direction,
                              );

                              return (
                                <div
                                  className="inspector-token-row"
                                  key={row.property}
                                >
                                  <div className="inspector-token-row-head">
                                    <span className="inspector-row-label">
                                      {row.label}
                                    </span>
                                    {badge ? (
                                      <span
                                        className="inspector-token-badge mono"
                                        title={currentVal}
                                      >
                                        {badge}
                                      </span>
                                    ) : null}
                                  </div>

                                  {row.kind === 'swatch' ? (
                                    <div
                                      className="inspector-swatch-grid"
                                      role="group"
                                      aria-label={`${row.label} colour tokens`}
                                    >
                                      {choices.map((choice) => {
                                        const active = isTokenSelected(
                                          currentVal,
                                          choice.value,
                                        );
                                        return (
                                          <Toggle
                                            key={choice.value}
                                            type="button"
                                            variant="outline"
                                            aria-label={`${row.label} colour: ${choice.title}`}
                                            pressed={active}
                                            title={choice.title}
                                            className="size-7 rounded-md data-[state=on]:outline data-[state=on]:outline-2 data-[state=on]:outline-offset-2 data-[state=on]:outline-violet"
                                            style={{
                                              backgroundColor: choice.swatch,
                                            }}
                                            onPressedChange={(pressed) =>
                                              onApplyStyle(
                                                {
                                                  [row.property]: pressed
                                                    ? choice.value
                                                    : '',
                                                },
                                                editingLayer,
                                              )
                                            }
                                          />
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div
                                      className="inspector-pill-strip"
                                      role="group"
                                      aria-label={`${row.label} tokens`}
                                    >
                                      {choices.map((choice) => {
                                        const active = isTokenSelected(
                                          currentVal,
                                          choice.value,
                                        );
                                        return (
                                          <Toggle
                                            key={choice.value}
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="px-2 font-normal"
                                            pressed={active}
                                            title={choice.title}
                                            onPressedChange={(pressed) =>
                                              onApplyStyle(
                                                {
                                                  [row.property]: pressed
                                                    ? choice.value
                                                    : '',
                                                },
                                                editingLayer,
                                              )
                                            }
                                          >
                                            {choice.shortLabel}
                                          </Toggle>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {/* Explicit style overrides for the active layer */}
                    {styleEntries.length > 0 ? (
                      <div className="inspector-inline-overrides">
                        <div className="inspector-token-group-title">
                          {editingLayer === 'base'
                            ? 'Inline overrides'
                            : `${activeLayerSpec.label} overrides`}
                        </div>
                        <div className="inspector-styles-grid">
                          {styleEntries.map(([name, value]) => (
                            <div
                              className="inspector-grid-row"
                              key={`${selection.id}:${editingLayer}:${name}:${value}`}
                            >
                              <label
                                htmlFor={`style-${editingLayer}-${name}`}
                                className="inspector-row-label"
                              >
                                {name}
                              </label>
                              <div className="inspector-row-control">
                                <input
                                  id={`style-${editingLayer}-${name}`}
                                  defaultValue={value}
                                  className="inspector-row-input"
                                  onChange={(event) => {
                                    if (editingLayer === 'base') {
                                      onDraft(
                                        `style:${name}`,
                                        event.target.value,
                                      );
                                    }
                                  }}
                                  onBlur={(event) => {
                                    if (event.target.value !== value) {
                                      onApplyStyle(
                                        { [name]: event.target.value },
                                        editingLayer,
                                      );
                                    }
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter')
                                      event.currentTarget.blur();
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </section>

                {/* Settings (Attributes) Section */}
                <section className="inspector-accordion-section">
                  <h3 className="inspector-section-heading">Settings</h3>
                  <div className="inspector-section-content">
                    {visibleAttributes.length === 0 ? (
                      <p className="hint">No attributes on this element.</p>
                    ) : null}

                    <div className="inspector-styles-grid">
                      {visibleAttributes.map((attribute) => (
                        <div
                          className="inspector-grid-row"
                          key={`${selection.id}:attr:${attribute.name}:${attribute.value}`}
                        >
                          <label
                            htmlFor={`attr-${attribute.name}`}
                            className="inspector-row-label"
                          >
                            {attribute.name}
                          </label>
                          <div className="inspector-row-control">
                            <input
                              id={`attr-${attribute.name}`}
                              defaultValue={attribute.value}
                              className="inspector-row-input"
                              onChange={(event) =>
                                onDraft(
                                  `attribute:${attribute.name}`,
                                  event.target.value,
                                )
                              }
                              onBlur={(event) => {
                                if (event.target.value !== attribute.value) {
                                  onApplyAttribute(
                                    attribute.name,
                                    event.target.value,
                                  );
                                }
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter')
                                  event.currentTarget.blur();
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Add setting row */}
                    <div className="inspector-add-setting-box">
                      <label
                        htmlFor="new-attribute"
                        className="inspector-row-label mb-1 block"
                      >
                        Add a setting
                      </label>
                      <form
                        className="flex gap-1.5"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const trimmed = newAttribute.trim();
                          if (trimmed === '') return;
                          onApplyAttribute(trimmed, newValue);
                          setNewAttribute('');
                          setNewValue('');
                        }}
                      >
                        <input
                          id="new-attribute"
                          placeholder="name"
                          value={newAttribute}
                          className="inspector-row-input flex-1"
                          onChange={(event) =>
                            setNewAttribute(event.target.value)
                          }
                        />
                        <input
                          placeholder="value"
                          value={newValue}
                          className="inspector-row-input flex-[1.4]"
                          onChange={(event) => setNewValue(event.target.value)}
                          aria-label="Setting value"
                        />
                        <Button
                          variant="outline"
                          type="submit"
                          disabled={newAttribute.trim() === ''}
                        >
                          Add
                        </Button>
                      </form>
                    </div>
                  </div>
                </section>
              </div>
            </>
          )
        ) : null}
      </div>

      <div
        role="tabpanel"
        id={`${tabsId}-panel-outline`}
        aria-labelledby={`${tabsId}-tab-outline`}
        hidden={tab !== 'outline'}
        className="inspector-tab-panel"
      >
        {tab === 'outline' ? (
          <PageOutline
            site={site ?? null}
            currentPage={currentPage}
            onNavigateToLibrary={onNavigateToLibrary}
          />
        ) : null}
      </div>

      <div
        role="tabpanel"
        id={`${tabsId}-panel-assets`}
        aria-labelledby={`${tabsId}-tab-assets`}
        hidden={tab !== 'assets'}
        className="inspector-tab-panel"
      >
        {tab === 'assets' ? (
          <AssetTray
            site={site ?? null}
            direction={direction}
            selection={selection}
            onApplyAttribute={onApplyAttribute}
          />
        ) : null}
      </div>
    </div>
  );
}
