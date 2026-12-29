/**
 * Side-by-side preview geometry.
 *
 * The preview itself is a native Tauri child webview laid over the stage, so a
 * "compare" layout is not CSS: each column is a real child webview
 * (`compare-phone`, `compare-tablet`, `compare-desktop`), positioned in window
 * coordinates and scaled with the webview zoom factor. Keeping the page's CSS
 * width at the breakpoint is the whole point — media queries have to fire at
 * their real width — so the webview is scaled *down* to fit the column rather
 * than being squeezed.
 *
 * Pure so the arithmetic can be tested without the desktop shell.
 */

/**
 * Compare zoom stops at a quarter of full size (enforced in
 * `src-tauri/src/preview.rs`), so a column narrower than this fraction of its
 * breakpoint cannot show the true width. The columns are sized in proportion to
 * their breakpoints (see `.stage-compare` in the stylesheet), which keeps every
 * frame at the same zoom.
 */
export const MIN_ZOOM = 0.25;

/** The three widths worth seeing together. */
export const COMPARE_WIDTHS = [
  { id: 'phone', label: 'Phone', width: 375 },
  { id: 'tablet', label: 'Tablet', width: 768 },
  { id: 'desktop', label: 'Desktop', width: 1280 },
] as const;

/** Gap between columns; matches `.stage-compare` in the stylesheet. */
export const COMPARE_GAP = 10;

/** Outer padding around the grid; matches `.stage-compare` in the stylesheet. */
export const COMPARE_PADDING = 10;

/** Per-side border width; matches `.stage-compare-col` in the stylesheet. */
export const COMPARE_COL_BORDER = 1;

/**
 * The narrowest stage that can show all three widths truthfully.
 *
 * Because compare zoom will not go below `MIN_ZOOM`, this is a hard floor, not
 * a target: below it the native child webviews would be wider than their
 * columns and would spill over the editor panels, because CSS cannot clip a
 * native child webview. The stage says there is not enough room instead of
 * drawing a comparison that isn't one.
 */
export function minimumStageWidth(): number {
  const totalCss = COMPARE_WIDTHS.reduce((sum, item) => sum + item.width, 0);
  const minTracks = Math.max(
    ...COMPARE_WIDTHS.map(
      (item) =>
        ((Math.ceil(item.width * MIN_ZOOM) + COMPARE_COL_BORDER * 2) *
          totalCss) /
        item.width,
    ),
  );
  return Math.ceil(
    minTracks + COMPARE_GAP * (COMPARE_WIDTHS.length - 1) + COMPARE_PADDING * 2,
  );
}

/** True when every measured slot can hold its breakpoint at or above `MIN_ZOOM`. */
export function slotsFitCompare(slots: readonly (SlotRect | null)[]): boolean {
  if (slots.length !== COMPARE_WIDTHS.length) return false;
  return COMPARE_WIDTHS.every((preset, index) => {
    const slot = slots[index];
    return (
      slot !== null &&
      Math.floor(slot.width) >= Math.ceil(preset.width * MIN_ZOOM)
    );
  });
}

export type CompareWidth = (typeof COMPARE_WIDTHS)[number];
export type CompareFrameId = CompareWidth['id'];

export type SlotRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type CompareFrame = {
  id: CompareFrameId;
  /** Page CSS width, i.e. what media queries see. Never scaled. */
  cssWidth: number;
  x: number;
  y: number;
  /** Window-space width of the view: cssWidth × zoom. */
  width: number;
  height: number;
  zoom: number;
  /**
   * Keep the view (and its page state) but don't paint it, e.g. while a menu
   * drops over it. Different from leaving the frame out, which destroys it.
   */
  hidden?: boolean;
};

/**
 * One column's frame. A column wider than the breakpoint shows the page at 1:1
 * (no upscaling — a 375px phone blown up to 900px would lie about type size),
 * a narrower column scales the whole page down by the same factor the media
 * queries were designed for.
 */
export function frameForSlot(
  slot: SlotRect,
  id: CompareFrameId,
  cssWidth: number,
): CompareFrame {
  const columnWidth = Math.max(0, Math.floor(slot.width));
  const height = Math.max(0, Math.floor(slot.height));
  const minWidth = Math.ceil(cssWidth * MIN_ZOOM);
  const width =
    columnWidth > 0 ? Math.min(cssWidth, Math.max(minWidth, columnWidth)) : 0;
  // Use the exact ratio from the final integer width so `width / zoom` stays
  // at `cssWidth` and never slips under a breakpoint due to rounding.
  const zoom = width > 0 ? width / cssWidth : 0;
  // Centre the scaled page in its column; the remainder is the gutter.
  const x = Math.round(slot.left + (columnWidth - width) / 2);
  return {
    id,
    cssWidth,
    x,
    y: Math.round(slot.top),
    width,
    height,
    zoom,
  };
}

/** All three frames, in the order they appear on screen. */
export function computeCompareFrames(
  slots: readonly (SlotRect | null)[],
): CompareFrame[] {
  return COMPARE_WIDTHS.map((preset, index) =>
    frameForSlot(
      slots[index] ?? { left: 0, top: 0, width: 0, height: 0 },
      preset.id,
      preset.width,
    ),
  ).filter((frame) => frame.width > 0 && frame.height > 0);
}
