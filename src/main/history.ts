import fs from 'node:fs';
import path from 'node:path';
import {
  createFileAtomic,
  hashOf,
  isInside,
  readFile,
  writeFileAtomic,
} from './files';
import type { EditOperation, Location } from './edit';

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
  bytes: Buffer | null;
};

function rollbackSnapshots(
  appliedFiles: string[],
  snapshots: Map<string, OriginalDiskSnapshot>,
): void {
  for (let i = appliedFiles.length - 1; i >= 0; i -= 1) {
    const snapshot = snapshots.get(appliedFiles[i]);
    if (!snapshot) continue;
    if (snapshot.root && !isInside(snapshot.root, snapshot.file)) continue;
    try {
      if (!snapshot.exists) {
        fs.rmSync(snapshot.file, { force: true });
      } else if (snapshot.bytes !== null) {
        fs.mkdirSync(path.dirname(snapshot.file), { recursive: true });
        if (snapshot.root && !isInside(snapshot.root, snapshot.file)) continue;
        writeFileAtomic(snapshot.file, snapshot.bytes);
      }
    } catch {
      // Best-effort rollback; original failure will still propagate.
    }
  }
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
  undo():
    | { change: Change; changes?: Change[]; diskText: string }
    | { problem: string } {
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
          let disk;
          try {
            disk = readFile(change.file);
          } catch {
            return { problem: 'The file being undone no longer exists.' };
          }
          current = { exists: true, text: disk.text, hash: disk.hash };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: true,
            bytes: Buffer.from(disk.text, 'utf8'),
          });
        } else {
          current = { exists: false, text: '', hash: '' };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: false,
            bytes: null,
          });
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
      const restored = mergeRegion(change.after, change.before, current.text);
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
      };
      virtualDisk.set(change.file, nextState);
      steps.push({
        change,
        beforeHash: current.hash,
        afterHash,
        nextState,
      });
    }

    // Apply the final net state of each unique file with compensating rollback.
    const appliedFiles: string[] = [];
    try {
      for (const [file, finalState] of virtualDisk.entries()) {
        const snapshot = originalSnapshots.get(file);
        if (snapshot?.root && !isInside(snapshot.root, file)) {
          rollbackSnapshots(appliedFiles, originalSnapshots);
          return {
            problem:
              'That file is no longer inside the site it was created in. Nothing was changed.',
          };
        }
        if (!finalState.exists) {
          fs.rmSync(file);
        } else {
          writeFileAtomic(file, finalState.text);
        }
        appliedFiles.push(file);
      }
    } catch (error) {
      rollbackSnapshots(appliedFiles, originalSnapshots);
      throw error;
    }

    this.cursor -= group.length;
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
    const primaryDiskText = virtualDisk.get(top.file)?.text ?? '';
    return group.length > 1
      ? { change: top, changes: group, diskText: primaryDiskText }
      : { change: top, diskText: primaryDiskText };
  }

  redo(): { change: Change; changes?: Change[] } | { problem: string } {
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
          let disk;
          try {
            disk = readFile(change.file);
          } catch {
            return { problem: 'The file being redone no longer exists.' };
          }
          current = { exists: true, text: disk.text, hash: disk.hash };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: true,
            bytes: Buffer.from(disk.text, 'utf8'),
          });
        } else {
          current = { exists: false, text: '', hash: '' };
          originalSnapshots.set(change.file, {
            file: change.file,
            root: change.root,
            exists: false,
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
    try {
      for (const [file, finalState] of virtualDisk.entries()) {
        const snapshot = originalSnapshots.get(file);
        if (!snapshot) continue;
        if (!snapshot.exists && finalState.exists) {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          // Creating parents may resolve a swapped ancestor; check again before publishing.
          if (snapshot.root && !isInside(snapshot.root, file)) {
            rollbackSnapshots(appliedFiles, originalSnapshots);
            return {
              problem:
                'That file is no longer inside the site it was created in. Nothing was changed.',
            };
          }
          try {
            createFileAtomic(file, finalState.text);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
              rollbackSnapshots(appliedFiles, originalSnapshots);
              return {
                problem:
                  'That file appeared again, so redoing the creation would overwrite it. Nothing was overwritten.',
              };
            }
            throw error;
          }
        } else if (finalState.exists) {
          if (snapshot.root && !isInside(snapshot.root, file)) {
            rollbackSnapshots(appliedFiles, originalSnapshots);
            return {
              problem:
                'That file is no longer inside the site it was created in. Nothing was changed.',
            };
          }
          writeFileAtomic(file, finalState.text);
        }
        appliedFiles.push(file);
      }
    } catch (error) {
      rollbackSnapshots(appliedFiles, originalSnapshots);
      throw error;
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
    return group.length > 1
      ? { change: last, changes: group }
      : { change: last };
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
