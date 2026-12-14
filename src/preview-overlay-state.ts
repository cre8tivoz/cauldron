/**
 * Pure state helpers for tracking open Radix overlay portals above Electron's
 * native WebContentsView previews. Kept framework-free so unit tests can verify
 * open/close/nested/unmount lifecycles directly.
 */

export function acquireOverlayToken(
  active: ReadonlySet<symbol>,
  id: symbol,
): Set<symbol> {
  if (active.has(id)) return active as Set<symbol>;
  const next = new Set(active);
  next.add(id);
  return next;
}

export function releaseOverlayToken(
  active: ReadonlySet<symbol>,
  id: symbol,
): Set<symbol> {
  if (!active.has(id)) return active as Set<symbol>;
  const next = new Set(active);
  next.delete(id);
  return next;
}

export function resolveOverlayOpen(
  controlledOpen: boolean | undefined,
  uncontrolledOpen: boolean,
  enabled = true,
): boolean {
  if (!enabled) return false;
  return controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
}
