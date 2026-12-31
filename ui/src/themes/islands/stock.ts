import { corners, cut, sheetParts, type Corners, type SlabPart } from '$design/slab';

/**
 * Card stock: every island is a sheet of card with a coloured sheet behind it. What shows of that sheet above the
 * top is the island's edge, and the edge tells one thing.
 */

/** How far the sheet behind shows, in px. */
export const EDGE = 5;
/** What the coloured sheet loses at its corner. */
export const CUT = 18;

export interface Stock {
  readonly corners: Corners;
  readonly behind: readonly SlabPart[];
}

const stock = (front: Corners, back: Corners, edgeEnd: number): Stock => ({
  corners: front,
  behind: [
    ...sheetParts(back, 0, EDGE),
    // The lit part of the edge. It reaches a little behind the front sheet, so no gap can open between them.
    { name: 'lit', box: ({ w, h }) => ({ l: 0, b: h - 8, w: w - edgeEnd, h: EDGE + 8 }) },
  ],
});

/**
 * Every island is cut from the same stock: one corner off. The front sheet loses 2 px more than the one behind it, so
 * that the edge is as wide along the cut as along the top.
 */
export const cardStock = stock(corners(4, cut(CUT + 2), 4, 4), corners(4, cut(CUT), 4, 4), CUT);
