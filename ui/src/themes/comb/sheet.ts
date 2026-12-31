import type { Box } from '$design/slab';
import type { Size } from '$design/layout';
import type { Point } from '../contract';
import { GAP, LEAN, RADIUS, RIM, RISE, ROW, STEP, TIP, TOOTH } from './cells';

/**
 * A tile of any size: a sheet whose four corners are cut at 60 degrees. In the row the cuts meet in a point. On a card
 * they are this wide, and between them is a straight side.
 */
const CUT = 23;

/** x from the left edge of the island's box, y up from its lower edge. */
export interface Sheet {
  readonly l: number;
  readonly r: number;
  readonly b: number;
  readonly t: number;
  /** Width of the cut at the two upper corners, and at the lower ones. */
  readonly top: number;
  readonly left: number;
  readonly right: number;
}

export interface Named {
  readonly name: string;
  readonly box: Box;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Where a card stands in the box of its island. Neighbours reach 12 px into that box. In the lower row their points have
 * to stay clear of the side; from the upper row the card stands out over them, along the slant they lie against.
 */
const INSET = Math.round(STEP * LEAN);
const OUTSET = CUT - Math.round(TIP);
/** So its contents are cut off this far outside of that box. */
export const BEYOND = OUTSET;

/**
 * A widget on its way from the row to a card of the height `card`. The slanted edge a neighbour lies against stays on
 * its line all the way, so that the gap to it never changes.
 */
export function tileOf({ w, h }: Size, card: number, up: boolean): Sheet {
  const free = up ? ROW : ROW + STEP;
  const cut = Math.min((h / 2) * LEAN, mix(TIP, CUT, card > free ? clamp((h - free) / (card - free), 0, 1.1) : 0));
  const exact = (v: number, to: number) => (Math.abs(v - to) < 0.02 ? to : v);
  const edge = up ? exact(TIP - cut, -OUTSET) : exact(clamp((h - ROW) * LEAN, 0, INSET), INSET);
  return { l: edge, r: w - edge, b: 0, t: h, top: cut, left: cut, right: cut };
}

/** The same sheet without its slanted sides, which are lit instead. A card gets them back while it opens. */
export function trimmed(sheet: Sheet): Sheet {
  const { l, r, b, t, top } = sheet;
  const by = (RIM / Math.cos(Math.PI / 6)) * clamp(1 - (t - b - ROW) / 60, 0, 1);
  const cut = Math.min(((t - b) / 2) * LEAN, top + by);
  const point = top + by - cut;
  return { ...sheet, l: l + point, r: r - point, top: cut, left: cut, right: cut };
}

/** How wide the cover of a song is on the card. In the row it is a cell. */
const COVER = 248;

/** The upper side of a tile, for what is told by its length. A cover takes the beginning of it. */
export function stripOf({ l, r, t, top }: Sheet, cover: boolean, card: number): Box {
  const after = GAP / Math.cos(Math.PI / 6);
  const way = card > ROW ? (t - ROW) / (card - ROW) : 0;
  const from = cover ? mix(2 * RADIUS - TIP, l + COVER - CUT, way) + after : l + top;
  return { l: from, b: t - RIM, w: r - top + RIM * LEAN - from, h: RIM };
}

/**
 * Pieces of one colour overlap, so that no line shows between them: a corner by a share of its size, and a rectangle by
 * this much. Both only towards the inside, or there would be a step where a slanted edge begins.
 */
const LAP = 2;
/** The outlines of the corners are in Surface.svelte. Beside a notch they are small, and need a larger share. */
const WIDER = 1.12;
const HIGHER = 1.06;
const FOOT = 1.3;
const HIGH = 1 / LEAN;
/** A corner whose slanted side covers `c` px, at x, y. It lies over what is beside and behind it. */
function corner(name: string, c: number, x: number, y: number, higher = HIGHER): Named {
  const [w, h] = [c * WIDER, c * HIGH * higher];
  return { name, box: { l: name[1] === 'r' ? x - (w - c) : x, b: name[0] === 't' ? y - (h - c * HIGH) : y, w, h } };
}

/** The slanted sides, a little wider than they show. */
export function rimsOf({ l, r, b, t, top }: Sheet): Named[] {
  const [w, h] = [top * 1.4, top * HIGH];
  return [
    { name: 'rim tl', box: { l, b: t - h, w, h } },
    { name: 'rim tr', box: { l: r - w, b: t - h, w, h } },
    { name: 'rim bl', box: { l, b, w, h } },
    { name: 'rim br', box: { l: r - w, b, w, h } },
  ];
}

/** The rectangles and corners a sheet is made of. Their transforms never bend an angle. */
export function piecesOf({ l, r, b, t, top, left, right }: Sheet): Named[] {
  const [over, under] = [top * HIGH, Math.max(left, right) * HIGH];
  const lap = Math.min(LAP, (t - b) / 4);
  return [
    { name: 'middle', box: { l, b: b + under, w: r - l, h: Math.max(0, t - over - b - under) } },
    { name: 'upper', box: { l: l + top, b: t - over - lap, w: Math.max(0, r - l - 2 * top), h: over + lap } },
    { name: 'lower', box: { l: l + left, b, w: Math.max(0, r - l - left - right), h: under + lap } },
    corner('tl', top, l, t - over),
    corner('tr', top, r - top, t - over),
    corner('bl', left, l, b),
    corner('br', right, r - right, b),
  ];
}

export const pointsOf = ({ l, r, b, t, top, left, right }: Sheet): Point[] => [
  { x: l + left, y: b }, { x: l, y: b + left * HIGH }, { x: l, y: t - top * HIGH }, { x: l + top, y: t },
  { x: r - top, y: t }, { x: r, y: t - top * HIGH }, { x: r, y: b + right * HIGH }, { x: r - right, y: b },
];

// ---- the card that stands on one app ----

/** It is broad before it is high, so that there is room for what is on it. */
export const ahead = (p: number) => p * (2 - p);

/** The middle of the app is `at` px from the left edge of the card. */
export interface Stand extends Size {
  readonly at: number;
  /** The app is in the lower row. */
  readonly low: boolean;
  /** How far the two are joined, 0 to 1: the app has come up into the card, or the card reaches down to the app. */
  readonly joined: number;
}

const riseOf = ({ low, joined }: Stand) => (low ? 0 : RISE * joined);
/** How far the tooth is out. It comes out of the card, is gone before the card is, and never hangs beside it. */
const toothOf = ({ low, joined, at, w, h }: Stand) => (low ? joined * clamp(h / 44, 0, 1) * clamp((Math.min(at, w - at) - 15) / 15, 0, 1) : 0);

/** Half the width of the notch around an app that has come up into the card: the shape of the app and the gap. */
const NOTCH = RADIUS / 2 + GAP * LEAN;

function standOf({ w, h, at, low, joined }: Stand): Sheet {
  const cut = Math.min(CUT, (h / 2) * LEAN);
  // At the end of a full dock the app stands under the corner itself, which then has to be there.
  const free = (space: number) => (low ? mix(cut, clamp(space, 0, cut), joined) : cut);
  return { l: 0, r: w, b: 0, t: h, top: cut, left: free(at - TOOTH.top), right: free(w - at - TOOTH.top) };
}

/** What is left of the card beside the notch: from the slanted edge of the card to the one of the app. */
function feetOf(stand: Stand, { l, r, left, right }: Sheet) {
  const { at } = stand;
  const rise = riseOf(stand);
  const lean = rise * LEAN;
  const foot = (width: number) => {
    const e = clamp(width / 2 / LEAN, 0, rise);
    return { e, flat: Math.max(0, width - 2 * e * LEAN) };
  };
  const [from, to] = [l + left - lean, r - right + lean];
  return { rise, from, to, a: foot(Math.min(at - NOTCH, to) - from), z: foot(to - Math.max(at + NOTCH, from)) };
}

/** The card with its notch, or with the tooth that reaches down to an app in the lower row. */
export function standPieces(stand: Stand): Named[] {
  const sheet = standOf(stand);
  const { at } = stand;
  const tooth = toothOf(stand);
  const { rise, from, to, a, z } = feetOf(stand, sheet);
  const lean = rise * LEAN;
  const upper = { ...sheet, b: rise, left: Math.max(0, sheet.left - lean), right: Math.max(0, sheet.right - lean) };
  const slant = (name: string, x: number, e: number) => corner(`${name} foot`, e * LEAN, x, rise - e, FOOT);
  const flat = (name: string, x: number, { e, flat }: { e: number; flat: number }): Named => ({
    name,
    box: { l: x, b: rise - e, w: e > 0 ? flat : 0, h: e > 0 ? e + LAP : 0 },
  });
  const under = Math.max(sheet.left, sheet.right) * HIGH;
  return [
    ...piecesOf(upper),
    // Where only one of the lower corners is cut as far as usual.
    { name: 'fill-l', box: { l: sheet.l, b: rise + upper.left * HIGH, w: CUT, h: Math.max(0, under - sheet.left * HIGH) } },
    { name: 'fill-r', box: { l: sheet.r - CUT, b: rise + upper.right * HIGH, w: CUT, h: Math.max(0, under - sheet.right * HIGH) } },
    slant('bl a', from, a.e),
    flat('flat a', from + a.e * LEAN, a),
    slant('br a', from + a.e * LEAN + a.flat, a.e),
    slant('bl z', to - 2 * z.e * LEAN - z.flat, z.e),
    flat('flat z', to - z.e * LEAN - z.flat, z),
    slant('br z', to - z.e * LEAN, z.e),
    { name: 'tooth', box: { l: at - TOOTH.top * tooth, b: -TOOTH.h * tooth, w: 2 * TOOTH.top * tooth, h: tooth > 0 ? TOOTH.h * tooth + LAP : 0 } },
  ];
}

export function standPoints(stand: Stand): Point[] {
  const { at, low } = stand;
  const sheet = standOf(stand);
  const { l, r, t, top, left, right } = sheet;
  const around = [{ x: r, y: right * HIGH }, { x: r, y: t - top * HIGH }, { x: r - top, y: t }, { x: l + top, y: t }, { x: l, y: t - top * HIGH }, { x: l, y: left * HIGH }];
  if (low) {
    const [foot, wide] = [TOOTH.foot, TOOTH.top];
    return [
      ...around,
      { x: Math.min(l + left, at - wide), y: 0 }, { x: at - wide, y: 0 }, { x: at - foot, y: -TOOTH.h },
      { x: at + foot, y: -TOOTH.h }, { x: at + wide, y: 0 }, { x: Math.max(r - right, at + wide), y: 0 },
    ];
  }
  const { rise, from, to, a, z } = feetOf(stand, sheet);
  const foot = (x: number, { e, flat }: { e: number; flat: number }): Point[] => [
    { x, y: rise }, { x: x + e * LEAN, y: rise - e }, { x: x + e * LEAN + flat, y: rise - e }, { x: x + 2 * e * LEAN + flat, y: rise },
  ];
  return [...around, ...foot(from, a), ...foot(to - 2 * z.e * LEAN - z.flat, z)];
}
