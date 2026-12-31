import { NUB } from '$design/morph';
import type { Seat } from '../../islands/apps/seat';
import type { Message, Perch, Point } from '../contract';

/** Everything here is measured from the lower left corner of an island or a card, y up. */
export type Pt = readonly [x: number, y: number];

/** A plane of cut stone: a triangle, or a parallelogram when `four` is set, with `b` between `a` and `c`. */
export interface Plane {
  readonly name: string;
  readonly a: Pt;
  readonly b: Pt;
  readonly c: Pt;
  readonly four?: boolean;
}

export const ROW = 56;
/** Every cut leans by one angle: 12 px over the height of the row. */
export const SLOPE = 12 / ROW;
/** Where a seam stands at this height. Half way up the row it is where the layout thinks it is. */
export const lean = (y: number) => SLOPE * (y - ROW / 2);
/** Between any two stones. */
export const SEAM = 4;

export const CELL = 52;
export const START = 62;
/** The last stone ends half a seam before its cell does. */
export const END = -SEAM / 2;

/** What a closed app loses of its height. */
export const SUNK = 6;
/** The ridge of an app with one peak for every window. */
export const PEAK = 21;
export const LOW = 10;
/** What is left of it under the card of another app. */
export const DUCKED = 0.4;
/** How far from left to right the peak stands. The longer side looks to the light. */
export const CREST = 0.62;
/** The ridge of an island. */
export const RIDGE = 14;
/** With nothing to say. */
export const HUSH = 0.45;

/** The points at both ends of the dock, and how high they are. */
export const TIP = 14;
const TIP_AT = 26;

/** Names and window pictures begin here, above the row, and cards so much higher. */
export const topOf = (seat: Seat) => (seat.pose === 'closed' ? 0 : 6);
export const PERCH = 12;
/** Under its card a stone goes on upwards, and is this much wider on both sides where it carries the card. */
const FLARE = 12;

const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Up to here an open stone follows its seams. Above that nothing of its neighbours is in the way, and it opens. */
const FREE = ROW + PEAK;
const CROWN = 38;
const DEEPEST = 28;
/** The stones of a row have locked together into one when their island is so much higher than a row. */
const LOCK = 26;

interface Gem {
  /** The left side: foot, where it opens, where it is widest, upper corner. Then the same on the right. */
  readonly left: readonly [Pt, Pt, Pt, Pt];
  readonly right: readonly [Pt, Pt, Pt, Pt];
}

/** An island of this size. At the height of a row it is a plain leaning block, above that a cut gem. */
export function gem(w: number, h: number): Gem {
  const k = Math.min(h, FREE);
  return opened([lean(0), 0], [w + lean(0), 0], [lean(k), k], [w + lean(k), k], w + 2, h);
}

/** From where it opens on both sides (`p`, `q`) it leans out, and is cut back again above. */
function opened(foot: Pt, heel: Pt, p: Pt, q: Pt, end: number, h: number): Gem {
  const rise = Math.max(0, h - p[1]);
  const wide = Math.min(p[1] + rise - Math.min(CROWN, rise * 0.4), p[1] + DEEPEST / SLOPE);
  // Not at the same height on both sides: nobody would cut a stone like that.
  const low = p[1] + (wide - p[1]) * 0.55;
  const out: Pt = [q[0] + (low - p[1]) * SLOPE, low];
  return {
    left: [foot, p, [p[0] - (wide - p[1]) * SLOPE, wide], [p[0], h]],
    right: [heel, q, out, [Math.max(Math.min(end, q[0]), out[0] - (h - low) * SLOPE), h]],
  };
}

const shifted = ([x, y]: Pt, dx: number, dy: number): Pt => [x + dx, y + dy];

/**
 * The planes of a gem, from back to front. Where two of them meet, the one behind reaches a little under the other:
 * two edges in exactly the same place would let the desktop shine through.
 */
function planesOf({ left, right }: Gem, w: number, h: number, open: number, [l, r]: Tips = [0, 0], from = 0, locked = 1): Plane[] {
  const [p0, p1, p2, p3] = left;
  const [q0, q1, q2, q3] = right;
  const rise = h - p1[1];
  const lap = Math.min(1, rise);
  /** The table begins behind the base, so that it is there before it is needed. In a cut row it would close the seams. */
  const under = Math.min(12, p1[1]) * locked;
  /** The dark plane at the foot comes and goes with the stone. */
  const thick = clamp(h / ROW, 0, 1);
  const i: Pt = [p1[0] + 7 * open, mix(p2[1], h, 0.3)];
  const j: Pt = [mix(q0[0] - 9 * thick * (1 - r), Math.min(q3[0], w) - 7, open), mix(7 * thick * (1 - r), mix(q2[1], h, 0.42), open)];
  /** The plane at the upper right grows out of its corner in all directions at once. As a sliver it could not be moved. */
  const grown = clamp(rise / CROWN, 0, 1);
  const k: Pt = [mix(q2[0], j[0], grown), mix(q2[1], j[1], grown)];
  return [
    // One piece of each side lies under both of its planes: a seam that steep would let the desktop shine through as well.
    { name: 'back-left', a: shifted(p1, 2, 0), b: p2, c: shifted(p3, 2, 0) },
    { name: 'back-right', a: [Math.min(q1[0], q3[0]) - 4, q1[1]], b: q2, c: shifted(q3, -2, 0) },
    { name: 'base', a: shifted(p0, from, 0), b: shifted(p1, from, 0), c: q1, four: true },
    { name: 'table', a: [p3[0] - under * SLOPE, p1[1] - under], b: p3, c: q3, four: true },
    { name: 'crown-left', a: shifted(p2, 0, -lap), b: p3, c: shifted(i, 0, -lap) },
    { name: 'wing-left', a: p1, b: p2, c: i },
    { name: 'edge', a: p0, b: p1, c: [p1[0] + 7 * (1 - open) * (1 - l), p1[1]] },
    { name: 'crown-right', a: shifted(q2, 0, -lap), b: q3, c: shifted(k, 0, -lap) },
    { name: 'wing-right', a: q0, b: q2, c: j },
    { name: 'foot', a: shifted(p0, from * (1 - locked), 0), b: q0, c: [q0[0] - 9 * thick, 7 * thick] },
  ];
}

const ridgeOn = (from: Pt, to: Pt, tall: number, name = 'ridge'): Plane => ({
  name,
  a: [from[0], from[1] - 1],
  b: [from[0], from[1] + tall],
  c: [to[0], to[1] + tall],
  four: true,
});

/** How much of a tip there is on the left and on the right: 0 or 1, and in between while the order changes. */
export type Tips = readonly [left: number, right: number];

const tipLeft = (l: number): Pt => [lean(TIP_AT) - TIP * l, TIP_AT];
const tipRight = (w: number, r: number): Pt => [w + lean(TIP_AT + 4) + TIP * r, TIP_AT + 4];

/**
 * A row of one stone, or of several with a seam between them: one for every device, and one for the time. `cuts` are the
 * seams, as parts of the width. When the island opens they close, and what comes up is one stone.
 */
export function island(w: number, h: number, [l, r]: Tips, cuts: readonly number[] = []): Plane[] {
  const shape = gem(w, h);
  const [[p0, p1, , p3], [, , , q3]] = [shape.left, shape.right];
  const locked = cuts.length > 0 ? clamp((h - ROW) / LOCK, 0, 1) : 1;
  const loose = 1 - locked;
  /** Closed, two stones overlap a little. */
  const half = mix(SEAM / 2, -1, locked);
  const [t, u] = [tipLeft(l), tipRight(w, r)];
  const ti: Pt = [t[0] + (TIP + 9) * l, TIP_AT];
  const ui: Pt = [u[0] - (TIP + 9) * r, TIP_AT + 4];
  const from = (k: number) => (k === 0 ? 0 : cuts[k - 1]! * w + half);
  const crest = (at: number, dx: number): Pt => [mix(p3[0], q3[0], at) + dx, h];
  return [
    ...[...cuts, 1].map((to, k) => ridgeOn(k === 0 ? p3 : crest(cuts[k - 1]!, half), k === cuts.length ? q3 : crest(to, -half), RIDGE, `ridge ${k}`)),
    ...planesOf(shape, w, h, clamp((h - ROW) / 120, 0, 1), [l, r], from(cuts.length), locked),
    ...cuts.flatMap((at, k): Plane[] => {
      const [x0, x1, next] = [from(k), at * w - half, from(k + 1)];
      const heel = shifted(p0, x1, 0);
      const low: Pt = [heel[0] - 9 * loose, 7 * loose];
      return [
        { name: `base ${k}`, a: shifted(p0, x0, 0), b: shifted(p1, x0, 0), c: shifted(p1, x1, 0), four: true },
        { name: `side ${k}`, a: heel, b: shifted(p1, x1, 0), c: low },
        { name: `foot ${k}`, a: shifted(p0, x0, 0), b: heel, c: low },
        { name: `edge ${k}`, a: shifted(p0, next, 0), b: shifted(p1, next, 0), c: shifted(p1, next + 7 * loose, 0) },
      ];
    }),
    { name: 'tip-left-low', a: t, b: shifted(ti, 0, l), c: [lean(0), 0] },
    { name: 'tip-left', a: t, b: [lean(ROW), ROW], c: ti },
    { name: 'tip-right', a: shifted(u, 0, -r), b: [w + lean(ROW), ROW], c: shifted(ui, 0, -r) },
    { name: 'tip-right-low', a: u, b: ui, c: [w + lean(0), 0] },
  ];
}

/** The card of an app, `up` and `across` on its way out of the stone (0) to its full size (1). */
interface Rising {
  readonly w: number;
  readonly h: number;
  /** The left edge of its app, from the left edge of the card. */
  readonly at: number;
  /** The width of the app's cell. */
  readonly cell: number;
  /** From the stone up to the card. */
  readonly neck: number;
  /** How high the ridge is that it takes along. */
  readonly peak: number;
  readonly up: number;
  readonly across: number;
}

/** The slanted sides of a stone in its cell. The start button has a wider cell, and no seam on its left. */
export const sides = (w: number, y: number) => ({ l: ((SEAM / 2) * (START - w)) / (START - CELL) + lean(y), r: w - SEAM / 2 + lean(y) });

function risen({ w, h, at, cell, neck, up, across }: Rising) {
  const top = mix(-neck, h, up);
  const below = Math.min(top, 0);
  const stone = (y: number) => {
    const { l, r } = sides(cell, ROW + neck + y);
    return { l: at + l, r: at + r };
  };
  const [from, to] = [stone(Math.min(0, below)), Math.max(0, top)];
  const p: Pt = [mix(from.l, 0, across), 0];
  const q: Pt = [mix(from.r, w, across), 0];
  /** The stone under the card, as high as the card has come: its sides open like a bracket, but never past the card. */
  const grown = neck > 0 ? (below + neck) / neck : 0;
  const [foot, head] = [stone(-neck), stone(below)];
  const bracket = { l: head.l - clamp(head.l - p[0], 0, FLARE * grown), r: head.r + clamp(q[0] - head.r, 0, FLARE * grown) };
  return { top, below, stone, foot, head, bracket, grown, shape: opened(p, q, p, q, q[0], to), q };
}

export function perched(rising: Rising): Plane[] {
  const { at, neck, up, across } = rising;
  const { top, below, stone, foot, head, bracket, grown, shape, q } = risen(rising);
  const ridge: readonly [Pt, Pt] = top > 0 ? [shape.left[3], shape.right[3]] : [[head.l, top], [head.r, top]];
  // It begins behind the stone and ends behind the card, so there is no joint.
  const [low, high] = [-neck - 2, below + 2 * grown];
  const [from, to] = [stone(low).l, stone(high)];
  const planes: Plane[] = [
    ridgeOn(...ridge, mix(rising.peak, RIDGE, up)),
    { name: 'neck', a: [from, low], b: [to.l, high], c: [to.r, high], four: true },
    { name: 'neck-left', a: [foot.l, -neck], b: [bracket.l, high], c: [to.l + 7 * grown, high] },
    { name: 'neck-right', a: [foot.r, -neck], b: [bracket.r, high], c: [to.r - 9 * grown, high] },
    ...planesOf(shape, q[0], Math.max(0, top), clamp(top / 60, 0, 1)),
  ];
  // The ground it is drawn on comes from the app as well. Taken off here, so that a card can go to another app at any moment.
  const [dx, dy] = [-at * (1 - across), NUB * (1 - up)];
  return planes.map(({ a, b, c, ...plane }) => ({ ...plane, a: shifted(a, dx, dy), b: shifted(b, dx, dy), c: shifted(c, dx, dy) }));
}

// ---- outlines ----

export const placed = (points: readonly Pt[], x: number, y: number): Point[] => points.map(([px, py]) => ({ x: x + px, y: y + py }));

const around = ({ left, right }: Gem, over: readonly Pt[], tips: Tips = [0, 0], w = 0): Pt[] => [
  left[0],
  ...(tips[0] ? [tipLeft(1), [lean(ROW), ROW] as const] : []),
  ...left.slice(1),
  ...over,
  ...right.toReversed().slice(0, 3),
  ...(tips[1] ? [[w + lean(ROW), ROW] as const, tipRight(w, 1)] : []),
  right[0],
];

/** The ridge from its left to its right end, for a row of peaks with their place and height. */
const ridgeline = ({ left, right }: Gem, peaks: readonly Pt[]): Pt[] => {
  const [from, to] = [left[3], right[3]];
  return peaks.map(([u, tall]) => [mix(from[0], to[0], u), from[1] + tall]);
};

/** `peaks` has the ridge of every stone. A row with seams is one shape all the same: under a seam it has no height. */
export function islandOutline(w: number, h: number, tips: Tips, peaks: readonly (readonly Pt[])[], cuts: readonly number[]): Pt[] {
  const ends = [0, ...cuts, 1];
  if (h > ROW || cuts.length === 0) {
    const shape = gem(w, h);
    const all = peaks.flatMap((own, k): Pt[] => [...(k > 0 ? [[ends[k]!, 0] as const] : []), ...own.map(([u, tall]): Pt => [mix(ends[k]!, ends[k + 1]!, u), tall])]);
    return around(shape, ridgeline(shape, all), tips, w);
  }
  const last = peaks.length - 1;
  return peaks.flatMap((own, k): Pt[] => {
    const [l, r] = [ends[k]! * w + (k > 0 ? SEAM / 2 : 0), ends[k + 1]! * w - (k < last ? SEAM / 2 : 0)];
    return [
      [l + lean(0), 0],
      ...(k === 0 && tips[0] ? [tipLeft(1)] : []),
      [l + lean(ROW), ROW],
      ...own.map(([u, tall]): Pt => [mix(l, r, u) + lean(ROW), ROW + tall]),
      [r + lean(ROW), ROW],
      ...(k === last && tips[1] ? [tipRight(w, 1)] : []),
      [r + lean(0), 0],
    ];
  });
}

export function perchedOutline(perch: Perch, neck: number, peaks: readonly Pt[]): Pt[] {
  const { foot, bracket, shape } = risen({ w: perch.w, h: perch.h, at: perch.anchor.x - perch.x, cell: perch.anchor.w, neck, peak: 0, up: 1, across: 1 });
  return [[foot.l, -neck], [bracket.l, 0], ...around(shape, ridgeline(shape, peaks)), [bracket.r, 0], [foot.r, -neck]];
}

/** The peaks on an app: where they stand, 0 to 1, and how high they are. */
export function peaksOf(seat: Seat): { readonly from: number; readonly to: number; readonly at: number; readonly tall: number; readonly active: boolean }[] {
  if (seat.pose === 'closed') return [];
  if (seat.pose === 'attention') return [{ from: 0, to: 1, at: 1, tall: PEAK, active: false }];
  const all = seat.segments.length > 0 ? seat.segments : [{ active: seat.pose === 'focused' }];
  return all.map(({ active }, i) => ({ from: i / all.length, to: (i + 1) / all.length, at: (i + CREST) / all.length, tall: active ? PEAK : LOW, active }));
}

/** The same as points, `scale` of their height: valley, peak, valley. */
export const ridgePoints = (seat: Seat, scale = 1): Pt[] => {
  const peaks = peaksOf(seat);
  return peaks.flatMap(({ from, at, tall }, i): Pt[] => [...(i > 0 ? [[from, 0] as const] : []), [at, tall * scale]]);
};

// ---- what an island says ----

/** The peak on one stone of an island. */
export interface Crest {
  /** What the island says, or `set`: a number that is always there, such as a charge. */
  readonly tone: Message['tone'] | 'set';
  /** Where it stands on its stone, 0 to 1. */
  readonly at: number;
  /** In px. */
  readonly tall: number;
}

/** Where the ridge of an island is highest when it has nothing to say: not in the same place for all of them. */
export const crestOf: Readonly<Record<string, number>> = { music: 0.5, battery: 0.5, load: 0.44, system: 0.72, update: 0.5 };
/** The crack in the ridge when something is wrong, in px, and how high the stone is behind it. */
export const CRACK = 5;
const BROKEN = 0.6;
/** The window follows a song in few steps: with each of them it is larger than the dock for almost half a second. */
const STEPS = 8;

/** A crest for an outline: places, 0 to 1, and heights. `w` is how long the ridge is. */
export function crestPoints({ tone, at, tall: full }: Crest, w: number, scale: number): Pt[] {
  const tall = full * scale;
  if (tall === 0) return [];
  if (tone === 'full') return [[(SLOPE * tall) / w, tall], [1, tall]];
  if (tone === 'warn') return [[at, tall], [at, 0], [at + CRACK / w, 0], [at + (CRACK + 2) / w, tall * BROKEN]];
  if (tone !== 'part') return [[at, tall]];
  const step = Math.min(STEPS - 1, Math.floor(at * STEPS));
  return [[step / STEPS, tall], [(step + 1) / STEPS, tall]];
}

export const CLOSED: Seat = { pose: 'closed', segments: [] };
