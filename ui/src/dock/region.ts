import type { Reach } from '$design/dock.svelte';
import { acrossOf, Spring, upOf } from '$design/spring';
import type { Rect } from '$lib/contract/Rect';
import type { DockView, Geometry, Motion, Piece, Point, Theme } from '../themes/contract';

/** One thing the window has to have room for. x runs from the left, h up from the lower edge of the islands. */
export interface Part {
  readonly key: string;
  readonly x: number;
  readonly w: number;
  readonly h: number;
  /** Its shape, up from the edge of the screen. Without it the part is a rectangle. */
  readonly points?: readonly Point[];
}

export interface Stage {
  readonly width: number;
  readonly height: number;
  readonly geometry: Pick<Geometry, 'bottom' | 'shade'>;
}

const partOf = ({ key, points }: Piece, bottom: number): Part => {
  const xs = points.map((p) => p.x);
  const x = Math.min(...xs);
  return { key, x, w: Math.max(...xs) - x, h: Math.max(...points.map((p) => p.y)) - bottom, points };
};

/** Everything on this dock that needs window, in the shape the theme gives it. */
export function partsOf(theme: Pick<Theme, 'geometry' | 'outline'>, view: DockView, reach: Reach | null): readonly Part[] {
  const { hit, above, bottom, row } = theme.geometry;
  const over = reach ? view.islands.find((island) => island.id === reach.id) : undefined;
  if (hit === 'outline') {
    const parts = theme.outline(view).map((piece) => partOf(piece, bottom));
    if (!over || !reach) return parts;
    const base = bottom + over.y;
    const box = (key: string, { x, w }: { x: number; w: number }, b: number, t: number) => {
      const [l, r] = [over.x + x, over.x + x + w];
      return partOf({ key: `${reach.id} ${key}`, points: [{ x: l, y: b }, { x: l, y: t }, { x: r, y: t }, { x: r, y: b }] }, bottom);
    };
    const [foot, top] = [base + row + above + reach.from, base + row + above + reach.h];
    return [...parts, box('stem', reach.on, base + row / 2, foot), box('reach', reach, foot - SUNK, top)];
  }
  return view.islands.flatMap(({ id, x, y, w, h }): Part[] => {
    const own = { key: id, x, w, h: h + above + y };
    return reach && over?.id === id ? [own, { key: `${id} reach`, x: x + reach.x, w: reach.w, h: own.h + reach.h }] : [own];
  });
}

/** How far a name or a picture may still be behind the app it comes up from. */
const SUNK = 6;
/** The spring goes a little past its goal. */
const OVERSHOOT = 8;

/** The parts of the window that exist while everything stands still. */
export const atRest = (parts: readonly Part[], stage: Stage): Rect[] =>
  rectsOf(
    parts.filter((part) => !part.points),
    parts.flatMap((part) => (part.points ? [part.points] : [])),
    stage,
    0,
  );

/** A line at the edge of the screen, as long as the dock: it waits for the mouse while the dock is hidden. */
export function edgeOf(parts: readonly Part[], { height }: Stage): Rect {
  const left = Math.min(...parts.map((part) => part.x));
  const right = Math.max(...parts.map((part) => part.x + part.w));
  return { x: left, y: height - 2, width: right - left, height: 2 };
}

/**
 * The parts that have to exist while everything is on its way. `steps` are all the shapes it may still be coming from,
 * the oldest first, and at the end the one it is going to: one movement often begins before the last one is over.
 */
export function sweep(steps: readonly (readonly Part[])[], stage: Stage): Rect[] {
  const boxes = new Map<string, Part>();
  const shapes: (readonly Point[])[] = [];
  const last = new Map<string, Part>();
  for (const parts of steps)
    for (const part of parts) {
      const before = last.get(part.key);
      last.set(part.key, part);
      if (part.points || before?.points) {
        if (part !== before) shapes.push(...between(before ?? part, part));
        continue;
      }
      const known = boxes.get(part.key) ?? part;
      const x = Math.min(known.x, part.x);
      boxes.set(part.key, { key: part.key, x, w: Math.max(known.x + known.w, part.x + part.w) - x, h: Math.max(known.h, part.h) });
    }
  return rectsOf([...boxes.values()], shapes, stage, OVERSHOOT);
}

/** Everything below an island down to the edge of the screen belongs to it: a mouse thrown at the edge must hit. */
function rectsOf(boxes: readonly Part[], shapes: readonly (readonly Point[])[], stage: Stage, more: number): Rect[] {
  const { shade, bottom } = stage.geometry;
  const [side, top] = [shade.side + more, shade.top + more];
  return [
    ...boxes.map(({ x, w, h }) => rect(x - side, x + w + side, bottom + h + top, 0, stage)),
    ...(more > 0 ? trace(shapes, stage, GLANCE, WIDE) : trace(shapes, stage)).map(([x0, x1, lo, hi]) => rect(x0 - side, x1 + side, hi + top, lo <= bottom + 1 ? 0 : lo - side, stage)),
  ]
    .filter((r) => r.width > 0 && r.height > 0)
    .sort((a, b) => a.x - b.x || a.y - b.y);
}

function rect(l: number, r: number, top: number, foot: number, { width, height }: Stage): Rect {
  const x = Math.max(0, Math.floor(l));
  const y = Math.max(0, Math.floor(height - top));
  return { x, y, width: Math.min(width, Math.ceil(r)) - x, height: Math.ceil(height - foot) - y };
}

/** Both shapes and the ones in between: every step is at most this far from the one before. */
const STEP = 14;
function between(a: Part, b: Part): (readonly Point[])[] {
  const [p, q] = [corners(a), corners(b)];
  const far = Math.max(Math.abs(a.x - b.x), Math.abs(a.x + a.w - b.x - b.w), Math.abs(a.h - b.h));
  if (far < 0.5) return a === b || same(p, q) ? [q] : [p, q];
  const steps = Math.min(24, Math.ceil(far / STEP));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const mix = (u: number, v: number) => u + (v - u) * t;
    const [shape, from] = t < 0.5 ? [p, a] : [q, b];
    const foot = Math.min(...shape.map((point) => point.y));
    const tall = Math.max(...shape.map((point) => point.y)) - foot;
    const [x, w, h] = [mix(a.x, b.x), mix(a.w, b.w), mix(a.h, b.h) - from.h + tall];
    return shape.map((point) => ({ x: x + ((point.x - from.x) / (from.w || 1)) * w, y: foot + ((point.y - foot) / (tall || 1)) * h }));
  });
}

const corners = ({ x, w, h, points }: Part): readonly Point[] =>
  points ?? [{ x, y: 0 }, { x, y: h }, { x: x + w, y: h }, { x: x + w, y: 0 }];
const same = (a: readonly Point[], b: readonly Point[]) => a.length === b.length && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y);

type Span = [lo: number, hi: number];
/** Width of the columns a shape is cut into, and how far a rectangle may stand out from the shape inside of it. */
const COLUMN = 2;
const TOLERANCE = 4;
/** Where in a column the shape is looked at: at both edges and in the middle. */
const LOOKS: readonly number[] = [0.02, 0.5, 0.98];
/** Enough where there is `OVERSHOOT` all around anyway. */
const GLANCE: readonly number[] = [0.5];
const WIDE = 4;
/** Up and down again, twice: nearly no shape crosses a line more often. */
const KEPT = 4;

/** Cuts shapes into rectangles that cover them, `[left, right, lower, upper]`. */
export function trace(shapes: readonly (readonly Point[])[], { width }: Pick<Stage, 'width'>, looks = LOOKS, column = COLUMN): [number, number, number, number][] {
  if (shapes.length === 0) return [];
  const count = Math.ceil(width / column);
  const columns: Span[][] = Array.from({ length: count }, () => []);
  // Where the shape at hand crosses each look: how often, and the first `KEPT` heights. The rest is rare.
  const often = new Uint8Array(count * looks.length);
  const heights = new Float64Array(often.length * KEPT);
  const rest = new Map<number, number[]>();
  for (const points of shapes) {
    let [first, last] = [often.length, -1];
    // Every line of the shape says where it crosses the columns it passes, instead of every column asking every line.
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[i + 1 === points.length ? 0 : i + 1]!;
      if (a.x === b.x) continue;
      const slope = (b.y - a.y) / (b.x - a.x);
      const from = Math.max(0, Math.floor(Math.min(a.x, b.x) / column));
      const to = Math.min(count - 1, Math.floor(Math.max(a.x, b.x) / column));
      for (let c = from; c <= to; c++)
        for (let k = 0; k < looks.length; k++) {
          const x = (c + looks[k]!) * column;
          if (a.x > x === b.x > x) continue;
          const key = c * looks.length + k;
          const y = a.y + (x - a.x) * slope;
          const n = often[key]!++;
          if (n < KEPT) heights[key * KEPT + n] = y;
          else if (n === KEPT) rest.set(key, [y]);
          else rest.get(key)!.push(y);
          if (key < first) first = key;
          if (key > last) last = key;
        }
    }
    for (let key = first; key <= last; key++) {
      const n = often[key]!;
      if (n === 0) continue;
      often[key] = 0;
      const spans = columns[Math.floor(key / looks.length)]!;
      const y = heights[key * KEPT]!;
      const z = heights[key * KEPT + 1]!;
      if (n === 2) add(spans, Math.min(y, z), Math.max(y, z));
      else {
        const kept = heights.subarray(key * KEPT, key * KEPT + Math.min(n, KEPT));
        for (const [lo, hi] of paired([...kept, ...(rest.get(key) ?? [])])) add(spans, lo, hi);
      }
    }
    rest.clear();
  }
  const found: [number, number, number, number][] = [];
  let run: { from: number; spans: { lo: Span; hi: Span }[] } | null = null;
  const end = (i: number) => {
    if (run) for (const { lo, hi } of run.spans) found.push([run.from * column, i * column, lo[0], hi[1]]);
    run = null;
  };
  for (const [i, all] of columns.entries()) {
    const spans = joined(all);
    const fits: boolean =
      run !== null &&
      run.spans.length === spans.length &&
      spans.every(([lo, hi], k) => {
        const known = run!.spans[k]!;
        return Math.max(known.lo[1], lo) - Math.min(known.lo[0], lo) <= TOLERANCE && Math.max(known.hi[1], hi) - Math.min(known.hi[0], hi) <= TOLERANCE;
      });
    if (!fits) end(i);
    if (spans.length === 0) continue;
    if (!run) run = { from: i, spans: spans.map(([lo, hi]) => ({ lo: [lo, lo], hi: [hi, hi] })) };
    else
      for (const [k, [lo, hi]] of spans.entries()) {
        const known = run.spans[k]!;
        known.lo = [Math.min(known.lo[0], lo), Math.max(known.lo[1], lo)];
        known.hi = [Math.min(known.hi[0], hi), Math.max(known.hi[1], hi)];
      }
  }
  end(columns.length);
  return found;
}

/** What a closed shape covers on the vertical line at `x`. */
export function spansAt(points: readonly Point[], x: number): Span[] {
  const ys: number[] = [];
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length]!;
    if (a.x > x !== b.x > x) ys.push(a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y));
  }
  return paired(ys);
}

/** The next position of a moving shape nearly always overlaps the one before: then that span grows instead. */
function add(spans: Span[], lo: number, hi: number): void {
  for (const span of spans)
    if (lo <= span[1] + TOLERANCE && hi >= span[0] - TOLERANCE) {
      if (lo < span[0]) span[0] = lo;
      if (hi > span[1]) span[1] = hi;
      return;
    }
  spans.push([lo, hi]);
}

/** In at one crossing, out at the next. */
function paired(ys: number[]): Span[] {
  ys.sort((a, b) => a - b);
  return Array.from({ length: ys.length >> 1 }, (_, i): Span => [ys[2 * i]!, ys[2 * i + 1]!]);
}

/** Spans that touch, or nearly do, become one. */
function joined(spans: Span[]): Span[] {
  if (spans.length < 2) return spans;
  const sorted = spans.toSorted((a, b) => a[0] - b[0]);
  const found: Span[] = [];
  for (const [lo, hi] of sorted) {
    const last = found.at(-1);
    if (last && lo <= last[1] + TOLERANCE) last[1] = Math.max(last[1], hi);
    else found.push([lo, hi]);
  }
  return found;
}

/** The longest any movement of a theme takes until nothing is visibly out of place, plus a frame or two, in ms. */
export function settleTime({ open, close, slide }: Motion): number {
  const specs = [acrossOf(open), upOf(open), acrossOf(close), upOf(close), slide];
  return Math.round(Math.max(...specs.map((spec) => new Spring(spec, 0, 900).settle(0.3))) + 40);
}

export const sameParts = (a: readonly Part[], b: readonly Part[]): boolean =>
  a.length === b.length &&
  a.every((p, i) => {
    const o = b[i]!;
    return p.key === o.key && p.x === o.x && p.w === o.w && p.h === o.h && !p.points === !o.points && (!p.points || same(p.points, o.points!));
  });

export const sameRegion = (a: readonly Rect[], b: readonly Rect[]): boolean =>
  a.length === b.length &&
  a.every((r, i) => {
    const o = b[i]!;
    return r.x === o.x && r.y === o.y && r.width === o.width && r.height === o.height;
  });
