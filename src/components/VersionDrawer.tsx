import { useEffect, useState } from 'react';
import { History, Undo2 } from 'lucide-react';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

type Props = {
  runs: CauldronRun[];
  onUndo: (id: string) => void;
  onRefresh: () => void;
};

function formatAt(epochMs: number | undefined): string {
  if (!epochMs) return '';
  return new Date(epochMs).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Version history: every run that changed files is a version of the site,
 * newest first. Maps Framer's Version History drawer onto Cauldron's runs.
 * A failed run is never listed as a version; it reads as a run, not a state.
 */
export function VersionDrawer({ runs, onUndo, onRefresh }: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) onRefresh();
  }, [open, onRefresh]);

  const versions = runs.filter(
    (run) => run.status !== 'running' && (run.files?.length ?? 0) > 0,
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Version history"
          title="Version history"
        >
          <History size={15} />
        </Button>
      </DialogTrigger>
      <DialogContent className="version-drawer" side="right">
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>
            Every change the agent made to this site, newest first. Undo
            restores the files a version changed.
          </DialogDescription>
        </DialogHeader>
        {versions.length === 0 ? (
          <p className="version-empty">
            No versions yet. Changes the agent saves will appear here.
          </p>
        ) : (
          <ol className="version-list" reversed>
            {versions.map((run) => (
              <li key={run.id} className="version-item">
                <div className="version-item-head">
                  <span className="version-at">{formatAt(run.startedAt)}</span>
                  <span
                    className={
                      'version-status ' +
                      (run.status === 'finished'
                        ? 'version-status-ok'
                        : 'version-status-failed')
                    }
                  >
                    {run.status === 'finished' ? 'Saved' : 'Failed'}
                  </span>
                </div>
                <p className="version-prompt">{run.prompt}</p>
                <p className="version-files">
                  {(run.files?.length ?? 0) === 1
                    ? '1 file'
                    : `${run.files?.length ?? 0} files`}
                  {' · '}
                  {run.tool}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onUndo(run.id)}
                >
                  <Undo2 size={13} /> Undo this change
                </Button>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
