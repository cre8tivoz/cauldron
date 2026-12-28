import { useCallback, useEffect, useRef, useState } from 'react';
import type { CauldronHermesStatus } from '../cauldron-types';
import { Button } from './ui/button';

/**
 * Opt-in first-run setup prompt for the Hermes `cauldron` profile.
 * Never runs `hermes profile create cauldron` until the person explicitly confirms.
 */
export function HermesSetupNotice({ disabled }: { disabled: boolean }) {
  const [status, setStatus] = useState<CauldronHermesStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; good: boolean } | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const checkStatus = useCallback(async () => {
    setBusy(true);
    setLoadError(null);
    try {
      const next = await window.cauldron.hermesStatus();
      if (!mountedRef.current) return;
      setStatus(next);
    } catch (error: unknown) {
      const msg = `Could not check Hermes setup: ${
        error instanceof Error ? error.message : String(error)
      }`;
      console.error(msg, error);
      if (mountedRef.current) setLoadError(msg);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void checkStatus();
    return () => {
      mountedRef.current = false;
    };
  }, [checkStatus]);

  if (loadError) {
    return (
      <div className="ai-key-settings">
        <p className="notice bad" role="alert">
          {loadError}
        </p>
        <div className="ai-key-actions">
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={disabled || busy}
            onClick={() => void checkStatus()}
          >
            Check again
          </Button>
        </div>
      </div>
    );
  }

  if (!status) return null;
  if (status.profileExists && !note) return null;

  const createProfile = async () => {
    setBusy(true);
    setNote(null);
    try {
      const result = await window.cauldron.hermesCreateProfile();
      if (!mountedRef.current) return;
      if (result.ok) {
        setStatus(result.status);
        setConfirming(false);
        setNote({
          text: "Hermes profile 'cauldron' is ready.",
          good: true,
        });
      } else {
        console.error('Could not create Hermes profile:', result.problem);
        setNote({ text: result.problem, good: false });
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('Could not create Hermes profile:', error);
      if (mountedRef.current) {
        setNote({ text: msg, good: false });
      }
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <div className="ai-key-settings">
      {status.profileExists ? null : !status.installed ? (
        <>
          <p className="hint">
            Hermes was not found on this Mac. Install Hermes first, then check
            again.
          </p>
          <div className="ai-key-actions">
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={disabled || busy}
              onClick={() => void checkStatus()}
            >
              {busy ? 'Checking…' : 'Check again'}
            </Button>
          </div>
        </>
      ) : confirming ? (
        <>
          <p className="hint">
            This will run <code>hermes profile create cauldron</code> on your
            Mac to create <code>{status.profileDir}</code>.
          </p>
          <div className="ai-key-actions">
            <Button
              type="button"
              disabled={disabled || busy}
              onClick={() => void createProfile()}
            >
              {busy ? 'Creating profile…' : 'Confirm & create profile'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={disabled || busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="hint">
            Hermes needs a <code>cauldron</code> profile before running. Nothing
            has been created yet.
          </p>
          <div className="ai-key-actions">
            <Button
              type="button"
              disabled={disabled || busy}
              onClick={() => setConfirming(true)}
            >
              Set up Hermes profile…
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={disabled || busy}
              onClick={() => void checkStatus()}
            >
              Check again
            </Button>
          </div>
        </>
      )}
      {note ? (
        <p className={`notice ${note.good ? 'good' : 'bad'}`} role="status">
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
