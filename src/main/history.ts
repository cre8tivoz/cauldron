import fs from 'node:fs';
import path from 'node:path';
import { createFileAtomic, hashOf, isInside, writeFileAtomic } from './files';
import { findTag, type EditOperation, type Location } from './edit';

export type Change = {
  id: number;
  file: string;
  location: Location;
  operation: EditOperation;
  before: string;
  after: string;
  beforeHash: string;
  afterHash: string;
  label: string;
  at: number;
  runId?: string;
  /**
   * Shared transaction identifier for multi-file edits recorded together via
   * `recordGroup()`. Undo and redo apply every entry in the group atomically.
   */
  groupId?: number;
  /**
   * A file this history created. Undo deletes it rather than writing an empty
   * file; redo recreates it only when the path is still absent.
   */
  created?: boolean;
  /**
   * The site root a created file belongs to. New records always set it; undo
   * and redo re-check containment so a swapped ancestor cannot move work
   * outside the site. Older records without it keep their previous behaviour.
   */
  root?: string;
  /** Failed compensation can only be undone against the exact written bytes. */
  rollback?: { beforeBytes: Buffer | null };
};

export type HistoryState = { canUndo: boolean; canRedo: boolean };

/**
 * One history for everything that writes a file, so Undo means the same thing
 * whether the change came from the inspector, a page action or (later) an agent run.
 */
/** Reapply a single surgical change only when its original context is unambiguous. */
function mergeRegion(
  base: string,
  wanted: string,
  disk: string,
): string | null {
  if (disk === base) return wanted;
  let start = 0;
  while (
    start < base.length &&
    start < wanted.length &&
    base[start] === wanted[start]
  )
    start++;
  let end = base.length;
  let wantedEnd = wanted.length;
  while (
    end > start &&
    wantedEnd > start &&
    base[end - 1] === wanted[wantedEnd - 1]
  ) {
    end--;
    wantedEnd--;
  }
  const left = base.slice(Math.max(0, start - 80), start);
  const right = base.slice(end, end + 80);
  const region = left + base.slice(start, end) + right;
  if (!region) return null;
  const at = disk.indexOf(region);
  if (at < 0 || disk.indexOf(region, at + 1) >= 0) return null;
  return (
    disk.slice(0, at + left.length) +
    wanted.slice(start, wantedEnd) +
    disk.slice(at + left.length + end - start)
  );
}

/** Created files may only be deleted or recreated inside the site that made them. */
function outOfScope(change: Change): string | null {
  if (!change.root || isInside(change.root, change.file)) return null;
  return 'That file is no longer inside the site it was created in. Nothing was changed.';
}

type ReplayWrite = {
  file: string;
  beforeHash: string;
  afterHash: string;
  at: number;
  changeId: number;
  changeAt: number;
  kind: 'undo' | 'redo';
};

type VirtualFileState = {
  exists: boolean;
  text: string;
  hash: string;
  byteHash: string;
  bytes?: Buffer;
};

type PlannedReplayStep = {
  change: Change;
  beforeHash: string;
  afterHash: string;
  nextState: VirtualFileState;
};

type OriginalDiskSnapshot = {
  file: string;
  root?: string;
  exists: boolean;
  byteHash: string;
  bytes: Buffer | null;
};

function matchesDiskState(
  file: string,
  expected: { exists: boolean; byteHash: string },
): boolean {
  const exists = fs.existsSync(file);
  if (exists !== expected.exists) return false;
  if (!exists) return true;
  try {
    return hashOf(fs.readFileSync(file)) === expected.byteHash;
  } catch {
    return false;
  }
}

export type ReplayedFile = {
  file: string;
  before: string | null;
  after: string | null;
};

type ReplayResult = {
  change: Change;
  changes?: Change[];
  files: ReplayedFile[];
};

/** Keep the opening tag only if its anchor survived the actual replay. */
export function rebaseLocationForReplay(
  location: Location,
  selectionSource: string,
  replay: ReplayedFile,
): Location | null {
  const { before, after } = replay;
  if (before === null || after === null || selectionSource !== before)
    return null;
  if (before === after) return location;
  const tag = findTag(before, location);
  if (!tag) return null;

  const commonLength = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < commonLength && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < commonLength &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }

  // Independent prefix and suffix matches can overlap for repeated text.
  // Only use anchors that survive every placement of the changed span.
  const anchorEnd = tag.start + tag.name.length + 2;
  const delta = after.length - before.length;
  let offset: number;
  if (anchorEnd <= Math.min(prefix, commonLength - suffix)) {
    offset = tag.start;
  } else if (
    tag.start >=
    before.length - Math.min(suffix, commonLength - prefix)
  ) {
    offset = tag.start + delta;
  } else {
    return null;
  }
  const head = after.slice(0, offset);
  const next = {
    ...location,
    line: head.split('\n').length,
    column: offset - head.lastIndexOf('\n'),
  };
  return findTag(after, next)?.start === offset ? next : null;
}

function replayedFiles(
  originals: Map<string, OriginalDiskSnapshot>,
  final: Map<string, VirtualFileState>,
): ReplayedFile[] {
  return Array.from(final, ([file, state]) => ({
    file,
    before: originals.get(file)?.bytes?.toString('utf8') ?? null,
    after: state.exists ? state.text : null,
  }));
}

function rollbackSnapshots(
  appliedFiles: string[],
  snapshots: Map<string, OriginalDiskSnapshot>,
  writtenStates: Map<string, VirtualFileState>,
): string[] {
  const failedFiles: string[] = [];
  for (let i = appliedFiles.length - 1; i >= 0; i -= 1) {
    const file = appliedFiles[i];
    const snapshot = snapshots.get(file);
    const written = writtenStates.get(file);
    if (!snapshot || !written) {
      failedFiles.push(file);
      continue;
    }
    if (snapshot.root && !isInside(snapshot.root, snapshot.file)) {
      console.error(
        `History rollback refused outside site root for ${snapshot.file}`,
      );
      failedFiles.push(snapshot.file);
      continue;
    }
    // Preserve newer external saves rather than overwriting them on rollback.
    if (!matchesDiskState(snapshot.file, written)) {
      console.error(
        `History rollback skipped ${snapshot.file} because it changed on disk after replay`,
      );
      failedFiles.push(snapshot.file);
      continue;
    }
    try {
      if (!snapshot.exists) {
        fs.rmSync(snapshot.file, { force: true });
      } else if (snapshot.bytes !== null) {
        fs.mkdirSync(path.dirname(snapshot.file), { recursive: true });
        if (snapshot.root && !isInside(snapshot.root, snapshot.file)) {
          console.error(
            `History rollback refused outside site root after mkdir for ${snapshot.file}`,
          );
          failedFiles.push(snapshot.file);
          continue;
        }
        writeFileAtomic(snapshot.file, snapshot.bytes);
      }
    } catch (error) {
      console.error(`History rollback failed for ${snapshot.file}:`, error);
      failedFiles.push(snapshot.file);
    }
  }
  return failedFiles;
}

function formatReplayFailure(
  baseProblem: string,
  appliedCount: number,
  failedRollback: string[],
): string {
  if (appliedCount === 0) return baseProblem;
  if (failedRollback.length === 0) {
    return `${baseProblem} Earlier files in the group were rolled back.`;
  }
  return `${baseProblem} Incomplete rollback: could not restore ${failedRollback.join(', ')}.`;
}

export class History {
  private changes: Change[] = [];
  private replayWrites: ReplayWrite[] = [];
  private cursor = 0;
  private nextId = 1;
  private nextGroupId = 1;

  record(change: Omit<Change, 'id' | 'at'>): Change {
    const entry: Change = { ...change, id: this.nextId, at: Date.now() };
    this.nextId += 1;
    this.changes = this.changes.slice(0, this.cursor);
    this.changes.push(entry);
    this.cursor = this.changes.length;
    return entry;
  }

  /**
   * Records a multi-file operation as one atomic Undo/Redo transaction.
   * Single-entry calls behave identically to `record()`.
   */
  recordGroup(changes: Array<Omit<Change, 'id' | 'at' | 'groupId'>>): Change[] {
    if (changes.length === 0) return [];
    if (changes.length === 1) return [this.record(changes[0])];
    const groupId = this.nextGroupId;
    this.nextGroupId += 1;
    const at = Date.now();
    this.changes = this.changes.slice(0, this.cursor);
    const recorded: Change[] = [];
    for (const change of changes) {
      const entry: Change = {
        ...change,
        id: this.nextId,
        at,
        groupId,
      };
      this.nextId += 1;
      this.changes.push(entry);
      recorded.push(entry);
    }
    this.cursor = this.changes.length;
    return recorded;
  }

  state(): HistoryState {
    return {
      canUndo: this.cursor > 0,
      canRedo: this.cursor < this.changes.length,
    };
  }

  /** Returns the change(s) to invert, or a conflict when any file moved on since. */
  undo(): (ReplayResult & { diskText: string }) | { problem: string } {
    const top = this.changes[this.cursor - 1];
    if (!top) return { problem: 'There is nothing to undo.' };

    // Collect the entire transaction group (in reverse execution order).
    const group: Change[] = [top];
    if (top.groupId !== undefined) {
      for (let i = this.cursor - 2; i >= 0; i -= 1) {
        if (this.changes[i].groupId !== top.groupId) break;
        group.push(this.changes[i]);
      }
    }

    const virtualDisk = new Map<string, VirtualFileState>();
    const originalSnapshots = new Map<string, OriginalDiskSnapshot>();
    const steps: PlannedReplayStep[] = [];

    for (const change of group) {
      const scope = outOfScope(change);
      if (scope) return { problem: scope };

      let current = virtualDisk.get(change.file);
      if (!current) {
        if (fs.existsSync(change.file)) {
          let raw: Buffer;
          try {
            raw = fs.readFileSync(change.file);
          } catch {
            return { problem: 'The file being undone no longer exists.' };
          }
          const text = raw.toString('utf8');
          const textHash = hashOf(text);
          const byteHash = hashOf(raw);
          current = { exists: true, text, hash: textHash, byteHash };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: true,
            byteHash,
            bytes: raw,
          });
        } else {
          current = { exists: false, text: '', hash: '', byteHash: '' };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: false,
            byteHash: '',
            bytes: null,
          });
        }
      }

      if (change.rollback) {
        const alreadyRestored =
          change.rollback.beforeBytes === null
            ? !current.exists
            : current.exists &&
              current.byteHash === hashOf(change.rollback.beforeBytes);
        if (alreadyRestored) {
          steps.push({
            change,
            beforeHash: current.hash,
            afterHash: current.hash,
            nextState: current,
          });
          continue;
        }
        if (!current.exists || current.byteHash !== change.afterHash) {
          return {
            problem:
              'Responsive rollback cannot be retried because the file no longer matches what Cauldron wrote. Nothing was overwritten.',
          };
        }
      }

      if (change.created) {
        if (!current.exists) {
          return { problem: 'The file being undone no longer exists.' };
        }
        if (current.hash !== change.afterHash) {
          return {
            problem:
              'That new file has been changed since. Nothing was deleted.',
          };
        }
        const nextState: VirtualFileState = {
          exists: false,
          text: '',
          hash: '',
          byteHash: '',
        };
        virtualDisk.set(change.file, nextState);
        steps.push({
          change,
          beforeHash: current.hash,
          afterHash: '',
          nextState,
        });
        continue;
      }

      if (!current.exists) {
        return { problem: 'The file being undone no longer exists.' };
      }
      const recoveryBytes = change.rollback?.beforeBytes;
      const restored = recoveryBytes
        ? recoveryBytes.toString('utf8')
        : mergeRegion(change.after, change.before, current.text);
      if (restored === null) {
        return {
          problem:
            'That change cannot be undone because the file has changed since. Nothing was overwritten.',
        };
      }
      const afterHash = hashOf(restored);
      const nextState: VirtualFileState = {
        exists: true,
        text: restored,
        hash: afterHash,
        byteHash: hashOf(recoveryBytes ?? restored),
        ...(recoveryBytes ? { bytes: recoveryBytes } : {}),
      };
      virtualDisk.set(change.file, nextState);
      steps.push({
        change,
        beforeHash: current.hash,
        afterHash,
        nextState,
      });
    }

    // Apply the final net state of each unique file with pre-publish revalidation
    // and version-checked compensating rollback.
    const appliedFiles: string[] = [];
    const writtenStates = new Map<string, VirtualFileState>();
    try {
      for (const [file, finalState] of virtualDisk.entries()) {
        const snapshot = originalSnapshots.get(file);
        if (!snapshot) continue;
        if (
          finalState.exists === snapshot.exists &&
          finalState.byteHash === snapshot.byteHash
        ) {
          continue;
        }
        if (snapshot.root && !isInside(snapshot.root, file)) {
          const failed = rollbackSnapshots(
            appliedFiles,
            originalSnapshots,
            writtenStates,
          );
          return {
            problem: formatReplayFailure(
              'That file is no longer inside the site it was created in.',
              appliedFiles.length,
              failed,
            ),
          };
        }
        if (!matchesDiskState(file, snapshot)) {
          const failed = rollbackSnapshots(
            appliedFiles,
            originalSnapshots,
            writtenStates,
          );
          return {
            problem: formatReplayFailure(
              'A file changed on disk while undoing.',
              appliedFiles.length,
              failed,
            ),
          };
        }
        if (!finalState.exists) {
          fs.rmSync(file);
        } else {
          writeFileAtomic(file, finalState.bytes ?? finalState.text);
        }
        appliedFiles.push(file);
        writtenStates.set(file, finalState);
      }
    } catch (error) {
      const failed = rollbackSnapshots(
        appliedFiles,
        originalSnapshots,
        writtenStates,
      );
      const detail = error instanceof Error ? error.message : String(error);
      console.error('History undo failed:', error);
      return {
        problem: formatReplayFailure(
          `Undo failed (${detail}).`,
          appliedFiles.length,
          failed,
        ),
      };
    }

    this.cursor -= group.length;
    // Retrying compensation must not make the failed transaction redoable.
    if (top.rollback) this.changes.splice(this.cursor, group.length);
    const now = Date.now();
    for (const step of steps) {
      this.replayWrites.push({
        file: step.change.file,
        beforeHash: step.beforeHash,
        afterHash: step.afterHash,
        at: now,
        changeId: step.change.id,
        changeAt: step.change.at,
        kind: 'undo',
      });
    }
    const files = replayedFiles(originalSnapshots, virtualDisk);
    const primaryDiskText = virtualDisk.get(top.file)?.text ?? '';
    return group.length > 1
      ? { change: top, changes: group, files, diskText: primaryDiskText }
      : { change: top, files, diskText: primaryDiskText };
  }

  redo(): ReplayResult | { problem: string } {
    const first = this.changes[this.cursor];
    if (!first) return { problem: 'There is nothing to redo.' };

    // Collect the entire transaction group (in forward execution order).
    const group: Change[] = [first];
    if (first.groupId !== undefined) {
      for (let i = this.cursor + 1; i < this.changes.length; i += 1) {
        if (this.changes[i].groupId !== first.groupId) break;
        group.push(this.changes[i]);
      }
    }

    const virtualDisk = new Map<string, VirtualFileState>();
    const originalSnapshots = new Map<string, OriginalDiskSnapshot>();
    const steps: PlannedReplayStep[] = [];

    for (const change of group) {
      const scope = outOfScope(change);
      if (scope) return { problem: scope };

      let current = virtualDisk.get(change.file);
      if (!current) {
        if (fs.existsSync(change.file)) {
          let raw: Buffer;
          try {
            raw = fs.readFileSync(change.file);
          } catch {
            return { problem: 'The file being redone no longer exists.' };
          }
          const text = raw.toString('utf8');
          const textHash = hashOf(text);
          const byteHash = hashOf(raw);
          current = { exists: true, text, hash: textHash, byteHash };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: true,
            byteHash,
            bytes: raw,
          });
        } else {
          current = { exists: false, text: '', hash: '', byteHash: '' };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: false,
            byteHash: '',
            bytes: null,
          });
        }
      }

      if (change.created) {
        if (current.exists) {
          return {
            problem:
              'That file exists again, so redoing the creation would overwrite it. Nothing was overwritten.',
          };
        }
        const nextState: VirtualFileState = {
          exists: true,
          text: change.after,
          hash: change.afterHash,
          byteHash: hashOf(change.after),
        };
        virtualDisk.set(change.file, nextState);
        steps.push({
          change,
          beforeHash: '',
          afterHash: change.afterHash,
          nextState,
        });
        continue;
      }

      if (!current.exists) {
        return { problem: 'The file being redone no longer exists.' };
      }
      const restored = mergeRegion(change.before, change.after, current.text);
      if (restored === null) {
        return {
          problem:
            'That change cannot be redone because the file has changed since. Nothing was overwritten.',
        };
      }
      const afterHash = hashOf(restored);
      const nextState: VirtualFileState = {
        exists: true,
        text: restored,
        hash: afterHash,
        byteHash: hashOf(restored),
      };
      virtualDisk.set(change.file, nextState);
      steps.push({
        change,
        beforeHash: current.hash,
        afterHash,
        nextState,
      });
    }

    const appliedFiles: string[] = [];
    const writtenStates = new Map<string, VirtualFileState>();
    try {
      for (const [file, finalState] of virtualDisk.entries()) {
        const snapshot = originalSnapshots.get(file);
        if (!snapshot) continue;
        if (
          finalState.exists === snapshot.exists &&
          finalState.byteHash === snapshot.byteHash
        ) {
          continue;
        }
        if (!snapshot.exists && finalState.exists) {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          // Creating parents may resolve a swapped ancestor; check again before publishing.
          if (snapshot.root && !isInside(snapshot.root, file)) {
            const failed = rollbackSnapshots(
              appliedFiles,
              originalSnapshots,
              writtenStates,
            );
            return {
              problem: formatReplayFailure(
                'That file is no longer inside the site it was created in.',
                appliedFiles.length,
                failed,
              ),
            };
          }
          try {
            createFileAtomic(file, finalState.text);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
              const failed = rollbackSnapshots(
                appliedFiles,
                originalSnapshots,
                writtenStates,
              );
              return {
                problem: formatReplayFailure(
                  'That file appeared again, so redoing the creation would overwrite it.',
                  appliedFiles.length,
                  failed,
                ),
              };
            }
            throw error;
          }
        } else if (finalState.exists) {
          if (snapshot.root && !isInside(snapshot.root, file)) {
            const failed = rollbackSnapshots(
              appliedFiles,
              originalSnapshots,
              writtenStates,
            );
            return {
              problem: formatReplayFailure(
                'That file is no longer inside the site it was created in.',
                appliedFiles.length,
                failed,
              ),
            };
          }
          if (!matchesDiskState(file, snapshot)) {
            const failed = rollbackSnapshots(
              appliedFiles,
              originalSnapshots,
              writtenStates,
            );
            return {
              problem: formatReplayFailure(
                'A file changed on disk while redoing.',
                appliedFiles.length,
                failed,
              ),
            };
          }
          writeFileAtomic(file, finalState.text);
        }
        appliedFiles.push(file);
        writtenStates.set(file, finalState);
      }
    } catch (error) {
      const failed = rollbackSnapshots(
        appliedFiles,
        originalSnapshots,
        writtenStates,
      );
      const detail = error instanceof Error ? error.message : String(error);
      console.error('History redo failed:', error);
      return {
        problem: formatReplayFailure(
          `Redo failed (${detail}).`,
          appliedFiles.length,
          failed,
        ),
      };
    }

    this.cursor += group.length;
    const now = Date.now();
    for (const step of steps) {
      this.replayWrites.push({
        file: step.change.file,
        beforeHash: step.beforeHash,
        afterHash: step.afterHash,
        at: now,
        changeId: step.change.id,
        changeAt: step.change.at,
        kind: 'redo',
      });
    }
    const last = group[group.length - 1];
    const files = replayedFiles(originalSnapshots, virtualDisk);
    return group.length > 1
      ? { change: last, changes: group, files }
      : { change: last, files };
  }

  list(): Change[] {
    return this.changes.slice(0, this.cursor);
  }

  /** Writes this history made since a moment, excluding work a run did itself. */
  writtenSince(
    at: number,
  ): Array<{ file: string; beforeHash: string; afterHash: string }> {
    const active = this.changes.slice(0, this.cursor);
    const activeIds = new Set(active.map((change) => change.id));

    const results: Array<{
      file: string;
      beforeHash: string;
      afterHash: string;
      at: number;
    }> = active
      .filter((change) => change.at >= at && !change.runId)
      .map((change) => ({
        file: change.file,
        beforeHash: change.beforeHash,
        afterHash: change.afterHash,
        at: change.at,
      }));

    // Include manual Undo/Redo writes performed at >= `at` on pre-`at` changes
    // whose net state differs from the state at `at` (and ignore undone/redone
    // pairs that returned to their `at` state).
    const preRunReplays = new Map<
      number,
      { first: ReplayWrite; last: ReplayWrite }
    >();
    for (const replay of this.replayWrites) {
      if (replay.at < at || replay.changeAt >= at) continue;
      const existing = preRunReplays.get(replay.changeId);
      if (!existing) {
        preRunReplays.set(replay.changeId, { first: replay, last: replay });
      } else {
        existing.last = replay;
      }
    }
    for (const [changeId, pair] of preRunReplays.entries()) {
      const isActive = activeIds.has(changeId);
      if (
        (pair.first.kind === 'undo' && !isActive) ||
        (pair.first.kind === 'redo' && isActive)
      ) {
        results.push({
          file: pair.last.file,
          beforeHash: pair.first.beforeHash,
          afterHash: pair.last.afterHash,
          at: pair.last.at,
        });
      }
    }

    results.sort((a, b) => a.at - b.at);
    return results.map(({ file, beforeHash, afterHash }) => ({
      file,
      beforeHash,
      afterHash,
    }));
  }
}
