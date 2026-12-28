import { useEffect } from 'react';
import { History, Undo2 } from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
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
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
 * Version history: every finished run that changed files is a version of the site,
 * newest first. Maps Framer's Version History drawer onto Cauldron's runs.
 * A failed run is never listed as a version; it reads as a run, not a state.
 */
export function VersionDrawer({
  runs,
  onUndo,
  onRefresh,
  open,
  onOpenChange,
}: Props) {
  useEffect(() => {
    if (open) onRefresh();
  }, [open, onRefresh]);

  const combinedFilesFor = (run: CauldronRun) => {
    const present = run.files ?? [];
    const seen = new Set(present);
    const removed = (run.deletedFiles ?? []).filter((f) => !seen.has(f));
    return [...present, ...removed];
  };

  const versions = runs.filter(
    (run) => run.status === 'finished' && combinedFilesFor(run).length > 0,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Version history">
                <History size={15} />
              </Button>
            </DialogTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent>Version history</TooltipContent>
      </Tooltip>
      <DialogContent className="gap-3" side="right">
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
            {versions.map((run) => {
              const allFiles = combinedFilesFor(run);
              const undone =
                run.note === 'Undone.' || run.note.endsWith(' Undone.');
              return (
                <li key={run.id} className="version-item">
                  <div className="version-item-head">
                    <span className="version-at">
                      {formatAt(run.startedAt)}
                    </span>
                    <span
                      className={
                        undone
                          ? 'version-status'
                          : 'version-status version-status-ok'
                      }
                    >
                      {undone ? 'Undone' : 'Saved'}
                    </span>
                  </div>
                  <p className="version-prompt">{run.prompt}</p>
                  <p className="version-files">
                    {allFiles.length === 1
                      ? '1 file'
                      : `${allFiles.length} files`}
                    {' · '}
                    {run.tool}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={undone || run.undoAvailable === false}
                    onClick={() => onUndo(run.id)}
                  >
                    <Undo2 size={13} /> Undo this change
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
