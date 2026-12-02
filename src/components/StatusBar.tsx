import { StopIcon } from './Icons';
import { Play } from 'lucide-react';
import { formatPreviewHost, formatStatusMessage } from '../status-bar';
import { StatusPill } from './ui/primitives';

type Props = {
  message: string;
  url: string | null;
  running: boolean;
  site: CauldronSite | null;
  busy: boolean;
  onTogglePreview: () => void;
};

export function StatusBar({
  message,
  url,
  running,
  site,
  busy,
  onTogglePreview,
}: Props) {
  const host = formatPreviewHost(url);
  const displayMessage = formatStatusMessage(message, running, url);

  return (
    <footer className="statusbar" role="status" aria-label="Status bar">
      <span className="status-message">{displayMessage}</span>
      <span className="spacer" />
      <span className="status-right">
        {site ? (
          <StatusPill running={running}>
            {running ? (
              <span>Preview · {host}</span>
            ) : (
              <span>Preview stopped</span>
            )}
            <button
              type="button"
              className="status-action-btn"
              onClick={onTogglePreview}
              disabled={busy}
              title={running ? 'Stop preview server' : 'Start preview server'}
            >
              {running ? (
                <>
                  <StopIcon size={10} />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play size={10} />
                  <span>Start preview</span>
                </>
              )}
            </button>
          </StatusPill>
        ) : null}
      </span>
    </footer>
  );
}
