import { Play, Square } from 'lucide-react';
import { formatPreviewHost, formatStatusMessage } from '../status-bar';
import { Button } from './ui/button';
import { StatusPill } from './ui/primitives';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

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
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="ml-1 h-[22px] gap-1 px-2 text-[11px] bg-panel-sunken hover:bg-panel-raised"
                    onClick={onTogglePreview}
                    disabled={busy}
                  >
                    {running ? (
                      <>
                        <Square className="size-2.5 fill-current" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Play className="size-2.5" />
                        <span>Start preview</span>
                      </>
                    )}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>
                {running ? 'Stop preview server' : 'Start preview server'}
              </TooltipContent>
            </Tooltip>
          </StatusPill>
        ) : null}
      </span>
    </footer>
  );
}
