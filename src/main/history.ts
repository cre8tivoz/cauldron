import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createFileAtomic, hashOf, isInside, writeFileAtomic } from './files';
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
  byteHash: string;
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

function hashBytes(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function matchesDiskState(
  file: string,
  expected: { exists: boolean; byteHash: string },
): boolean {
  const exists = fs.existsSync(file);
  if (exists !== expected.exists) return false;
  if (!exists) return true;
  try {
    return hashBytes(fs.readFileSync(file)) === expected.byteHash;
  } catch {
    return false;
  }
}

/**
 * Rebases a 1-indexed opening-tag line across one or more replayed file changes
 * using each change's actual diff span. Edits strictly below the line leave it
 * untouched; edits strictly above shift it; deleting or ambiguously reshaping
 * the span containing the line returns `null` so the caller clears selection.
 */
export function rebaseLineForReplay(
  selectionLine: number,
  replayedChanges: Change[],
  file: string,
  direction: 'undo' | 'redo',
): number | null {
  let currentLine = selectionLine;
  for (const change of replayedChanges) {
    if (change.file !== file) continue;
    if (change.created && direction === 'undo') return null;
    const fromText = direction === 'undo' ? change.after : change.before;
    const toText = direction === 'undo' ? change.before : change.after;
    if (fromText === toText) continue;

    const fromLines = fromText.split('\n');
    const toLines = toText.split('\n');

    let prefix = 0;
    const minLen = Math.min(fromLines.length, toLines.length);
    while (prefix < minLen && fromLines[prefix] === toLines[prefix]) {
      prefix += 1;
    }

    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      fromLines[fromLines.length - 1 - suffix] ===
        toLines[toLines.length - 1 - suffix]
    ) {
      suffix += 1;
    }

    const spanStart = prefix + 1;
    const spanEnd = fromLines.length - suffix;
    const toSpanLen = toLines.length - prefix - suffix;
    const delta = toLines.length - fromLines.length;

    if (currentLine < spanStart) {
      // Edit is strictly below the selected opening tag.
      continue;
    }
    if (currentLine > spanEnd) {
      // Edit is strictly above the selected opening tag (including prepended imports).
      currentLine += delta;
      if (currentLine < 1) return null;
      continue;
    }
    // The changed span overlaps the selected opening tag's line.
    if (toSpanLen === 0) {
      // Pure deletion of the lines containing the selected tag.
      return null;
    }
    if (currentLine > spanStart && delta !== 0) {
      // Multi-line replacement shifted/reshaped lines inside the span containing the tag.
      return null;
    }
  }
  return currentLine;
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
          let raw: Buffer;
          try {
            raw = fs.readFileSync(change.file);
          } catch {
            return { problem: 'The file being undone no longer exists.' };
          }
          const text = raw.toString('utf8');
          const textHash = hashOf(text);
          const byteHash = hashBytes(raw);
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
        byteHash: hashBytes(Buffer.from(restored, 'utf8')),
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
          let raw: Buffer;
          try {
            raw = fs.readFileSync(change.file);
          } catch {
            return { problem: 'The file being redone no longer exists.' };
          }
          const text = raw.toString('utf8');
          const textHash = hashOf(text);
          const byteHash = hashBytes(raw);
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
          byteHash: hashBytes(Buffer.from(change.after, 'utf8')),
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
        byteHash: hashBytes(Buffer.from(restored, 'utf8')),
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
