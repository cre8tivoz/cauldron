import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import {
  ensureSpecimenFontsLoaded,
  SPECIMEN_GOOGLE_FONTS_URL,
} from '../lib/specimen-fonts';
import { DirectionMiniSite } from './DirectionMiniSite';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

export { SPECIMEN_GOOGLE_FONTS_URL };

type Props = {
  site: CauldronSite | null;
  current: CauldronDirectionSummary | null;
  returnLabel?: string;
  onChosen: (direction: CauldronDirectionSummary) => void;
  onBack: () => void;
};

export function DesignPanel({
  site,
  current,
  returnLabel = 'Editor',
  onChosen,
  onBack,
}: Props) {
  const [directions, setDirections] = useState<CauldronDirectionSummary[]>([]);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const mountedRef = useRef(true);
  const siteRootRef = useRef<string | null>(site?.root ?? null);
  siteRootRef.current = site?.root ?? null;
  const chooseReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void window.cauldron.directions().then(setDirections);
  }, []);

  useEffect(() => {
    ensureSpecimenFontsLoaded();
  }, []);

  const choose = async (direction: CauldronDirectionSummary) => {
    const originRoot = site?.root ?? null;
    const reqId = ++chooseReqIdRef.current;
    setNotice(null);
    try {
      const result = await window.cauldron.setDirection(direction.id);
      if (
        !mountedRef.current ||
        siteRootRef.current !== originRoot ||
        chooseReqIdRef.current !== reqId
      ) {
        return;
      }
      if (!result.ok) {
        setNotice({
          ok: false,
          text: result.problem ?? 'That direction could not be saved.',
        });
        return;
      }
      setNotice({
        ok: true,
        text: `${direction.name} is now this site's design direction.`,
      });
      onChosen(direction);
    } catch (error) {
      if (
        !mountedRef.current ||
        siteRootRef.current !== originRoot ||
        chooseReqIdRef.current !== reqId
      ) {
        return;
      }
      console.error('Could not save design direction:', error);
      setNotice({
        ok: false,
        text:
          error instanceof Error
            ? error.message
            : 'That direction could not be saved.',
      });
    }
  };

  return (
    <div
      className="pane-body design-panel-container"
      style={{ overflowY: 'auto', padding: 24 }}
    >
      {/* Header bar */}
      <div className="design-header-bar">
        <div className="design-title-group">
          <h2 className="design-heading">Design directions</h2>
          <span className="design-subtitle">
            Ten looks, learned from real sites. Pick one for this site.
          </span>
        </div>
        <Button variant="ghost" size="sm" type="button" onClick={onBack}>
          ← Back to {returnLabel}
        </Button>
      </div>

      {!site ? <p className="hint">Open a site first.</p> : null}

      <div
        className={notice?.ok ? 'notice good' : undefined}
        role="status"
        aria-live="polite"
        style={
          notice?.ok
            ? { marginTop: 12 }
            : {
                position: 'absolute',
                width: 1,
                height: 1,
                overflow: 'hidden',
                clipPath: 'inset(50%)',
                whiteSpace: 'nowrap',
              }
        }
      >
        {notice?.ok ? (
          <>
            {notice.text}
            <div className="notice-actions">
              <Button
                variant="outline"
                size="sm"
                type="button"
                onClick={onBack}
              >
                {returnLabel === 'Quality'
                  ? 'Back to Quality →'
                  : 'View in Editor →'}
              </Button>
            </div>
          </>
        ) : (
          ''
        )}
      </div>
      <div
        className={notice && !notice.ok ? 'notice bad' : undefined}
        role="alert"
        style={
          notice && !notice.ok
            ? { marginTop: 12 }
            : {
                position: 'absolute',
                width: 1,
                height: 1,
                overflow: 'hidden',
                clipPath: 'inset(50%)',
                whiteSpace: 'nowrap',
              }
        }
      >
        {notice && !notice.ok ? notice.text : ''}
      </div>

      {/* 3-Column Visual Hero Specimen Cards Grid */}
      <div className="directions-hero-grid">
        {directions.map((direction) => {
          const active = current?.id === direction.id;
          return (
            <div
              key={direction.id}
              className={`direction-hero-card ${active ? 'active-direction-card' : ''}`}
            >
              <DirectionMiniSite direction={direction} />

              {/* Card Body */}
              <div className="direction-card-body">
                <div className="direction-card-head">
                  <div className="direction-title-row">
                    <strong className="direction-name">{direction.name}</strong>
                    {active ? <Badge variant="accent">Current</Badge> : null}
                  </div>
                  <div className="direction-audience">{direction.forWhom}</div>
                </div>

                <p className="direction-character-note">
                  {direction.character}
                </p>

                <div
                  className="direction-token-strip"
                  aria-label="Direction palette"
                >
                  {['bg', 'surface', 'ink', 'primary', 'accent'].map(
                    (role) =>
                      direction.colours[role] && (
                        <span
                          key={role}
                          className="direction-token-dot"
                          title={`${role}: ${direction.colours[role]}`}
                          style={{ background: direction.colours[role] }}
                        />
                      ),
                  )}
                  <span className="direction-token-strip-fonts">
                    {direction.fonts.display} / {direction.fonts.body}
                  </span>
                </div>

                {/* Collapsible specs & attribution keep the resting card scannable */}
                <details className="direction-structure-details">
                  <summary className="hint">Layout, states and mobile</summary>
                  <div className="structure-guidance-content">
                    {direction.structure ? (
                      <>
                        <p className="hint">
                          <strong>Density:</strong>{' '}
                          {direction.structure.density}
                        </p>
                        <p className="hint">
                          <strong>Display:</strong>{' '}
                          {direction.structure.displayType}
                        </p>
                        <p className="hint">
                          <strong>Surfaces:</strong>{' '}
                          {direction.structure.surfaces}
                        </p>
                        <p className="hint">
                          <strong>States:</strong> {direction.structure.states}
                        </p>
                        <p className="hint">
                          <strong>Mobile:</strong> {direction.structure.mobile}
                        </p>
                      </>
                    ) : null}
                    <p className="hint">
                      <strong>Reference:</strong> Learned from{' '}
                      {direction.learnedFrom}
                    </p>
                  </div>
                </details>

                <div className="direction-card-footer">
                  <Button
                    variant={active ? 'default' : 'outline'}
                    size="sm"
                    className={
                      active
                        ? 'w-full justify-center gap-1.5 font-semibold'
                        : 'w-full justify-center font-semibold'
                    }
                    type="button"
                    onClick={() => void choose(direction)}
                    disabled={!site || active}
                  >
                    {active ? (
                      <>
                        <Check size={13} strokeWidth={2.5} />
                        In use
                      </>
                    ) : (
                      'Use this direction'
                    )}
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
