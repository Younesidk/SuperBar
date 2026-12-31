import type { DockView, Piece, Point } from '../themes/contract';
import { spansAt } from './region';

/** What a dock looks like at one moment: its shape, and where its islands stand in it. */
export interface Form {
  readonly pieces: readonly Piece[];
  readonly stops: readonly Stop[];
}

export interface Stop {
  readonly id: string;
  readonly x: number;
  readonly w: number;
}

export function formOf(pieces: readonly Piece[], { islands, apps, geometry }: DockView): Form {
  const { cell, start, end } = geometry.apps;
  const stops = islands.flatMap(({ id, x, rest }): Stop[] => {
    if (id !== 'apps' || !apps) return [{ id, x, w: rest.w }];
    // Every app takes its piece of the dock along.
    const names = ['start', ...apps.apps.map((app) => `app ${app.name}`), ...(apps.more ? ['more'] : []), 'end'];
    return names.map((name, i) => ({
      id: name,
      x: i === 0 ? x : x + start + (i - 1) * cell,
      w: i === 0 ? start : i === names.length - 1 ? end : cell,
    }));
  });
  return { pieces: pieces.filter((piece) => !piece.apart), stops: stops.sort((a, b) => a.x - b.x) };
}

/** Lower and upper end of the shape in one column, then and now. */
type Pair = readonly [lo0: number, hi0: number, lo1: number, hi1: number];
interface Column {
  readonly x0: number;
  readonly x1: number;
  readonly pairs: readonly Pair[];
}

/** Between two columns, in px. */
const STEP = 2.5;
/** Just inside of an edge, so that it is clear on which side of it a column is. */
const INSIDE = 0.02;
/** How well the place is known where something begins or ends. */
const EXACT = 0.08;
const THIN = 0.3;
const FLAT: readonly Point[] = [];

/**
 * One dock turning into another, whatever the two are made of.
 *
 * Both are cut into upright columns. The islands say which column belongs to which: the third pixel of the music on the
 * one dock is the third pixel of the music on the other. Every column then moves sideways with its island, while its
 * ends move up and down. So nothing has to be said about how the pieces of one theme become the pieces of another.
 */
export class Melt {
  readonly #from: Form;
  readonly #to: Form;
  readonly #columns: readonly Column[];

  constructor(from: Form, to: Form) {
    this.#from = from;
    this.#to = to;
    this.#columns = columnsOf(from, to);
  }

  /** The highest point of either, up from the edge of the screen. */
  get top(): number {
    return Math.max(0, ...this.#columns.flatMap((c) => c.pairs.map((p) => Math.max(p[1], p[3]))));
  }

  /**
   * The shape on the way: 0 is the old one, 1 the new one, and a spring may go past either. `every` leaves columns out,
   * for whoever does not need them all.
   */
  at(t: number, every = 1): readonly (readonly Point[])[] {
    const mix = (a: number, b: number) => a + (b - a) * t;
    const found: Point[][] = [];
    let run: Column[] = [];
    const end = () => {
      const count = run[0]?.pairs.length ?? 0;
      for (let k = 0; k < count && run.length > 1; k++) {
        const upper: Point[] = [];
        const lower: Point[] = [];
        for (const [i, column] of run.entries()) {
          if (i % every !== 0 && i !== run.length - 1 && !beside(run[i - 1]!, column) && !beside(column, run[i + 1]!)) continue;
          const x = mix(column.x0, column.x1);
          const [lo0, hi0, lo1, hi1] = column.pairs[k]!;
          const lo = Math.max(0, mix(lo0, lo1));
          upper.push({ x, y: Math.max(lo, mix(hi0, hi1)) });
          lower.push({ x, y: lo });
        }
        if (upper.some((p, i) => p.y - lower[i]!.y > THIN)) found.push([...upper, ...lower.reverse()]);
      }
      run = [];
    };
    for (const column of this.#columns) {
      if (run.length > 0 && run[0]!.pairs.length !== column.pairs.length) end();
      run.push(column);
    }
    end();
    return found;
  }

  /** The same as a form, for the next change when it comes before this one is over. */
  form(t: number): Form {
    const was = new Map(this.#from.stops.map((stop) => [stop.id, stop]));
    return {
      pieces: this.at(t).map((points, i) => ({ key: `melt ${i}`, points })),
      stops: this.#to.stops.map((stop) => {
        const a = was.get(stop.id) ?? stop;
        return { id: stop.id, x: a.x + (stop.x - a.x) * t, w: a.w + (stop.w - a.w) * t };
      }),
    };
  }
}

/** Two columns on either side of an edge. */
const beside = (a: Column, b: Column) => Math.max(b.x0 - a.x0, b.x1 - a.x1) < 1;

function columnsOf(from: Form, to: Form): Column[] {
  const [old, next] = [boxed(from), boxed(to)];
  const was = new Map(from.stops.map((stop) => [stop.id, stop]));
  /** The same places on both docks, from left to right. */
  const marks: [number, number][] = [];
  for (const stop of to.stops) {
    const a = was.get(stop.id);
    const last = marks.at(-1);
    if (!a) continue;
    // Neighbours may reach into each other a little. More than that, and the island stood elsewhere in the order: then
    // it has nothing to say, like one that was not there.
    const over = last ? Math.max(0, last[0] - a.x, last[1] - stop.x) : 0;
    if (over > Math.min(a.w, stop.w) / 3) continue;
    marks.push([a.x + over, stop.x + over], [a.x + a.w, stop.x + stop.w]);
  }
  if (marks.length === 0) marks.push([0, 0]);
  const [first, last] = [marks[0]!, marks.at(-1)!];
  /** How far either dock reaches out over its first and last island. */
  const left = Math.max(0, ...old.map((p) => first[0] - p.l), ...next.map((p) => first[1] - p.l)) + 1;
  const right = Math.max(0, ...old.map((p) => p.r - last[0]), ...next.map((p) => p.r - last[1])) + 1;
  marks.unshift([first[0] - left, first[1] - left]);
  marks.push([last[0] + right, last[1] + right]);

  const columns: Column[] = [];
  for (let i = 1; i < marks.length; i++) {
    const [[a0, b0], [a1, b1]] = [marks[i - 1]!, marks[i]!];
    const size = Math.max(a1 - a0, b1 - b0);
    if (size <= 0) continue;
    const inside = INSIDE / size;
    /** The column at a share of the way through this stretch, and how many things stand in it on either dock. */
    const look = (s: number) => {
      const [x0, x1] = [a0 + (a1 - a0) * s, b0 + (b1 - b0) * s];
      const [was, is] = [covered(old, x0), covered(next, x1)];
      return { s, kind: `${was.length} ${is.length}`, column: { x0, x1, pairs: pairsOf(was, is) } };
    };
    const count = Math.max(1, Math.ceil(size / STEP));
    let last = look(inside);
    columns.push(last.column);
    for (let j = 1; j <= count; j++) {
      const here = look(j === count ? 1 - inside : j / count);
      if (here.kind !== last.kind) {
        // Something begins or ends between these two. Find the place, or its edge would come out slanted.
        let [lo, hi] = [last, here];
        while ((hi.s - lo.s) * size > EXACT) {
          const mid = look((lo.s + hi.s) / 2);
          if (mid.kind === last.kind) lo = mid;
          else hi = mid;
        }
        columns.push(lo.column, hi.column);
      }
      columns.push(here.column);
      last = here;
    }
  }
  return columns;
}

interface Boxed {
  readonly l: number;
  readonly r: number;
  readonly points: readonly Point[];
}

const boxed = (form: Form): Boxed[] =>
  form.pieces.map(({ points }) => {
    let [l, r] = [Infinity, -Infinity];
    for (const { x } of points) [l, r] = [Math.min(l, x), Math.max(r, x)];
    return { l, r, points };
  });

type Span = readonly [lo: number, hi: number];

/** What all pieces together cover at `x`, from below. */
function covered(pieces: readonly Boxed[], x: number): Span[] {
  const spans = pieces
    .flatMap(({ l, r, points }) => spansAt(x < l || x > r ? FLAT : points, x))
    .filter(([lo, hi]) => hi - lo > THIN)
    .sort((a, b) => a[0] - b[0]);
  const found: [number, number][] = [];
  for (const [lo, hi] of spans) {
    const last = found.at(-1);
    if (last && lo <= last[1] + THIN) last[1] = Math.max(last[1], hi);
    else found.push([lo, hi]);
  }
  return found;
}

/** Which part of the old column becomes which part of the new one. */
function pairsOf(old: readonly Span[], next: readonly Span[]): Pair[] {
  const [a, b] = old.length < next.length ? [divided(old, next), next] : [old, divided(next, old)];
  return a.map(([lo, hi], i) => [lo, hi, b[i]![0], b[i]![1]]);
}

/** `few` in as many parts as `many` has, each where its counterpart is. */
function divided(few: readonly Span[], many: readonly Span[]): readonly Span[] {
  if (few.length === many.length) return few;
  // From nothing: what stands on the edge of the screen grows out of it, what floats opens from its middle.
  if (few.length === 0) return many.map(([lo, hi]) => (lo < 3 ? [lo, lo] : [(lo + hi) / 2, (lo + hi) / 2]));
  const middle = ([lo, hi]: Span) => (lo + hi) / 2;
  // Every one of the few gets a stretch of the many, in order, cut where the next one is nearer.
  const owner: number[] = [];
  for (const [i, span] of many.entries()) {
    const atLeast = Math.max(owner.at(-1) ?? 0, few.length - (many.length - i));
    let best = atLeast;
    for (let k = atLeast + 1; k < few.length && k <= (owner.at(-1) ?? -1) + 1; k++)
      if (Math.abs(middle(few[k]!) - middle(span)) < Math.abs(middle(few[best]!) - middle(span))) best = k;
    owner.push(Math.min(best, i));
  }
  return many.map((_, i): Span => {
    const [lo, hi] = few[owner[i]!]!;
    const cut = (upper: number) => Math.min(hi, Math.max(lo, (many[upper - 1]![1] + many[upper]![0]) / 2));
    return [owner[i - 1] === owner[i] ? cut(i) : lo, owner[i + 1] === owner[i] ? cut(i + 1) : hi];
  });
}
