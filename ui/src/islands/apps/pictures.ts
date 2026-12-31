import type { AppWindow } from '$lib/contract/AppWindow';
import type { Preview } from '$lib/contract/Preview';

/** Space around the tiles, between them, and around the picture inside one. */
export const PAD = 4;
export const GAP = 4;
export const INSET = 4;
/** The line with the title. */
export const TITLE = 28;
const LARGE = 208;
const SMALL = 156;
/** They shrink to this before one of them has to go to the next row. */
const LEAST = 132;
const ROWS = 3;

export interface Arrangement {
  readonly columns: number;
  /** One picture. */
  readonly width: number;
  readonly height: number;
  /** How many windows get a tile. The rest is in the app's card. */
  readonly count: number;
  /** The whole block, padding included. */
  readonly w: number;
  readonly h: number;
}

/** One row while the pictures fit in `room`, large ones if possible. Else rows of smaller ones. */
export function arrange(windows: number, room: number): Arrangement {
  const tile = (width: number) => width + 2 * INSET + GAP;
  const inside = room - 2 * PAD + GAP;
  const most = Math.min(windows, Math.max(1, Math.floor(inside / tile(LEAST))));
  // Four in three columns would leave a hole.
  const columns = windows === 4 && most === 3 ? 2 : most;
  const share = Math.floor(inside / columns) - tile(0);
  const width = Math.max(LEAST, Math.min(share, columns < windows ? SMALL : LARGE));
  const count = Math.min(windows, columns * ROWS);
  const height = Math.round((width * 9) / 16);
  const rows = Math.ceil(count / columns);
  return {
    columns,
    width,
    height,
    count,
    w: columns * tile(width) - GAP + 2 * PAD,
    h: rows * (height + INSET + TITLE + GAP) - GAP + 2 * PAD,
  };
}

/** Left edge of a block of width `w` over `middle`, kept between `from` and `to`. */
export const over = (middle: number, w: number, from: number, to: number): number =>
  Math.round(Math.max(from, Math.min(middle - w / 2, to - w)));

/** What Windows should draw: device pixels, from the corner of the page. A minimised window has no picture. */
export function previewsOf(
  windows: readonly AppWindow[],
  frame: (id: number) => { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | undefined,
  scale: number,
): Preview[] {
  return windows.flatMap((window) => {
    const at = window.minimised ? undefined : frame(window.id);
    if (!at || at.width === 0) return [];
    const [x, y] = [Math.round(at.left * scale), Math.round(at.top * scale)];
    return [{ window: window.id, x, y, width: Math.round((at.left + at.width) * scale) - x, height: Math.round((at.top + at.height) * scale) - y }];
  });
}
