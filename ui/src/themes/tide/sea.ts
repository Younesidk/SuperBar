import type { Box } from '$design/slab';
import type { Seat } from '../../islands/apps/seat';
import type { AppsView, Perch, Piece, Point } from '../contract';

/**
 * How high the water stands, everywhere. What is drawn and what the mouse knows both come from here.
 *
 * There is one line in this theme, half a wave of a cosine: from low to high it is the foot, the slope and the shoulder
 * of a wave. A crest is two of them back to back, a swell is two of them with a long arch in between.
 */

export const ROW = 56;
/** The lighter line along the surface. */
export const LINE = 3;
/** Between two islands. */
export const TROUGH = 30;
/** The calm water under the apps. */
export const CALM = 42;
/** How far an island reaches out into the water beside it: half of the gap. */
export const REACH = 7;
/** How far the water runs out where nobody stands beside it. */
export const TAIL = 56;
/** As narrow as in Islands: whatever a wave is wider than that, an app less fits. */
export const CELL = 50;
export const START = 60;
/** How far the water rises under the pointer. */
export const SWELL = 7;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ess = (t: number): number => (1 - Math.cos(Math.PI * clamp(t))) / 2;

/** The long top of a swell. It leaves the shoulder already rising, so there is no step between the two. */
const arch = (t: number): number => Math.sin((Math.PI / 2) * clamp(t));

// ---- the shapes, as clips for a plain box ----
const STEPS = Array.from({ length: 33 }, (_, i) => i / 32);
const polygon = (points: readonly (readonly [x: number, y: number])[]) =>
  `polygon(${points.map(([x, y]) => `${(x * 100).toFixed(2)}% ${((1 - y) * 100).toFixed(2)}%`).join(',')})`;
/**
 * The side of a swell: a short round foot, a steep flank and a long round shoulder. Drawn out to the height of a card the
 * shoulder turns in about 16 px, and at its end it still rises as much as the long top that takes over from it.
 */
const TURN = 0.35;
const [FOOT, SHOULDER] = [2.2, 3];
const RISEN = (SHOULDER * TURN) / (SHOULDER * TURN + FOOT * (1 - TURN));
const ONWARD = 0.02;
const side = (at: number): number => {
  const t = clamp(at);
  const curve = t < TURN ? RISEN * (t / TURN) ** FOOT : 1 - (1 - RISEN) * ((1 - t) / (1 - TURN)) ** SHOULDER;
  return mix(curve, t * t, ONWARD);
};
export const RISING = polygon([...STEPS.map((t) => [t, ess(t)] as const), [1, 0], [0, 0]]);
export const FALLING = polygon([...STEPS.map((t) => [t, ess(1 - t)] as const), [1, 0], [0, 0]]);
const SIDE_UP = polygon([...STEPS.map((t) => [t, side(t)] as const), [1, 0], [0, 0]]);
const SIDE_DOWN = polygon([...STEPS.map((t) => [t, side(1 - t)] as const), [1, 0], [0, 0]]);
/** The same for a brighter line that lies on the other one: from nothing at the foot to all of it on the flank. */
const TAPER = 0.42;
const bright = (way: (t: number) => number) =>
  `polygon(${STEPS.map((t) => {
    const at = way(t);
    const down = 1 - side(at);
    return `${(t * 100).toFixed(2)}% calc(${(down * 100).toFixed(2)}% + ${(LINE * (1 - ess(at / TAPER) - down)).toFixed(2)}px)`;
  }).join(',')},100% 100%,0 100%)`;
const LIT_UP = bright((t) => t);
const LIT_DOWN = bright((t) => 1 - t);
/** The long top has this much below it that lies on the piece underneath, so no seam shows. */
const SKIRT = 1.5;
const long = (way: (t: number) => number) =>
  `polygon(${STEPS.map((t) => {
    const down = 1 - arch(way(t));
    return `${(t * 100).toFixed(2)}% calc(${(down * 100).toFixed(2)}% - ${(SKIRT * down).toFixed(2)}px)`;
  }).join(',')},100% 100%,0 100%)`;
const ARCH_UP = long((t) => t);
const ARCH_DOWN = long((t) => 1 - t);

/** The box of a crest: this high, this far to both sides, and into the water, so no seam shows at its foot when it floats up. */
export const BELL = { rise: 40, deep: 10, half: 40 } as const;
const bell = (...under: (readonly [x: number, y: number])[]) => {
  const up = (y: number) => (BELL.deep + y) / (BELL.rise + BELL.deep);
  return polygon([...STEPS.map((t) => [t, up(BELL.rise * ess(1 - Math.abs(2 * t - 1)))] as const), ...under.map(([x, y]) => [x, up(y)] as const)]);
};
export const CREST = bell([1, -BELL.deep], [0, -BELL.deep]);
/** For the waves behind it, which are wider and would look out below. */
export const BEHIND = bell();
/** Foam lies on the line of the calm water and runs out to nothing on it. A hair lower in between, so no seam shows. */
export const FOAM = bell([0.9, -1], [0.1, -1]);

// ---- a swell: one island, or a card on an app ----
export interface Shape {
  readonly first: boolean;
  readonly last: boolean;
  /** Where the top is, as a share of the width. */
  readonly summit: number;
  /** The card on an app: a wave behind the others. It comes up from the edge of the screen. */
  readonly behind?: Perch | null;
}

/** A swell at one moment. */
export interface Moment {
  readonly w: number;
  readonly h: number;
  /** Where the pointer is, and how much the water has risen there. */
  readonly at: number;
  readonly lift: number;
  /** How far the boat has sailed. */
  readonly sailed: number;
}

export function measure({ w, h, at, lift }: Moment, shape: Shape) {
  const p = clamp((h - ROW) / 130);
  const { behind } = shape;
  const top = h + 2;
  /** The shoulder of the wave reaches this far in. */
  const inner = Math.min(w / 2 - 1, 18 + 20 * p);
  const near = lift * clamp((Math.min(at, w - at) + REACH) / 40);
  const anchor = behind ? behind.anchor.x - behind.x : 0;
  const rest = behind
    ? anchor * clamp((w - behind.anchor.w) / Math.max(1, behind.w - behind.anchor.w)) + behind.anchor.w / 2
    : mix(inner, w - inner, shape.summit);
  const least = Math.min(44, (w - 2 * inner) / 3);
  const within = (x: number) => clamp(x, inner + least, w - inner - least);
  const shore = (end: boolean) =>
    behind ? { reach: 20, foot: -behind.y } : end ? { reach: mix(TAIL, 44, p), foot: 0 } : { reach: REACH, foot: TROUGH };
  return {
    top, inner,
    /** How far the line looks out to the side. On a steep slope it would be thin without it. */
    aside: 2.5 * p,
    dome: mix(5, 13, p) + SWELL * near,
    summit: mix(within(rest), within(at), Math.min(1, near * 1.4)),
    left: shore(shape.first),
    right: shore(shape.last),
  };
}
export type Measures = ReturnType<typeof measure>;

/** What the water adds to its shoulders at `x`. */
const domeAt = ({ inner, dome, summit }: Measures, w: number, x: number) =>
  dome * arch(x < summit ? (x - inner) / (summit - inner) : (w - inner - x) / (w - inner - summit));

/** What swims on a swell: the boat from one end to the other, a buoy where it lies. Never on the shoulder of a wave. */
export type Swimmer = 'boat' | 'buoy' | 'flag';
/** In from the edge, on a row and on a card. The stylesheet puts the slider of the song over the boat's way. */
const SAILS = [26, 58] as const;
const MOORED = [40, 72] as const;
export function swim(moment: Moment, shape: Shape, swimmer: Swimmer): { x: number; y: number; tilt: number } {
  const m = measure(moment, shape);
  const { w, h, sailed } = moment;
  const p = clamp((h - ROW) / 130);
  const edge = mix(...SAILS, p);
  const x = swimmer === 'boat' ? mix(edge, w - edge, clamp(sailed)) : Math.min(w / 2, mix(...MOORED, p));
  const y = (at: number) => m.top + domeAt(m, w, at);
  return { x, y: y(x), tilt: (-Math.atan((y(x + 6) - y(x - 6)) / 12) * 180) / Math.PI + (swimmer === 'buoy' ? 7 : 0) };
}

export interface Part {
  readonly name: string;
  /** `line` lies behind everything, `lit` is what a message lights up of it, and `water` covers both. */
  readonly look: 'line' | 'lit' | 'water';
  readonly clip?: string;
  readonly box: (moment: Moment) => Box;
}

/** The two halves of a long top reach over each other, or a gap would show between them while they move. It is flat there. */
const LAP = 2.5;
/** The long top begins a little lower and further out than the shoulder ends, for the same reason. The two cross there. */
const [SUNK, EARLY] = [0.5, 2];

export function partsOf(shape: Shape): Part[] {
  const m = (moment: Moment) => measure(moment, shape);
  const from = (l: number, b: number, r: number, t: number): Box => ({ l, b, w: Math.max(0, r - l), h: Math.max(0, t - b) });
  /** The brighter line runs out on the other one, so its box goes down to the water. */
  const line = (look: 'line' | 'lit', low = look === 'lit' ? LINE : 0): Part[] => [
    {
      name: `${look} left`, look, clip: low > 0 ? LIT_UP : SIDE_UP,
      box: (now) => { const { left, inner, top, aside } = m(now); return from(-left.reach - (left.foot > 0 ? aside : 6), left.foot + (left.foot > 0 ? LINE : 0) - low, inner - aside, top + LINE); },
    },
    {
      name: `${look} right`, look, clip: low > 0 ? LIT_DOWN : SIDE_DOWN,
      box: (now) => { const { right, inner, top, aside } = m(now); return from(now.w - inner + aside, right.foot + (right.foot > 0 ? LINE : 0) - low, now.w + right.reach + (right.foot > 0 ? aside : 6), top + LINE); },
    },
    { name: `${look} top`, look, box: (now) => { const { inner, top, aside } = m(now); return from(inner - EARLY - aside, top - 8, now.w - inner + EARLY + aside, top + LINE - SUNK); } },
    { name: `${look} rise`, look, clip: ARCH_UP, box: (now) => { const { inner, top, dome, summit, aside } = m(now); return from(inner - EARLY - aside, top + LINE - SUNK - SKIRT, summit + LAP, top + LINE + dome); } },
    { name: `${look} fall`, look, clip: ARCH_DOWN, box: (now) => { const { inner, top, dome, summit, aside } = m(now); return from(summit - LAP, top + LINE - SUNK - SKIRT, now.w - inner + EARLY + aside, top + LINE + dome); } },
  ];
  /** Between the feet of an island that has a neighbour. */
  const floor = (look: 'line' | 'water', b: number, t: number): Part => ({
    name: `${look} floor`, look,
    box: (now) => {
      const { left, right, inner } = m(now);
      if (shape.behind || (shape.first && shape.last)) return from(inner, 0, inner, 0);
      return from(left.foot > 0 ? -left.reach : inner - 1, b, right.foot > 0 ? now.w + right.reach : now.w - inner + 1, t);
    },
  });
  return [
    floor('line', TROUGH - 1, TROUGH + LINE),
    ...line('line'),
    ...line('lit'),
    floor('water', 0, TROUGH),
    { name: 'left', look: 'water', clip: SIDE_UP, box: (now) => { const { left, inner, top } = m(now); return from(-left.reach, left.foot - 0.5, inner, top); } },
    { name: 'right', look: 'water', clip: SIDE_DOWN, box: (now) => { const { right, inner, top } = m(now); return from(now.w - inner, right.foot - 0.5, now.w + right.reach, top); } },
    { name: 'middle', look: 'water', box: (now) => { const { inner, top, left } = m(now); return from(inner - EARLY, Math.min(0, left.foot), now.w - inner + EARLY, top - SUNK); } },
    // Two pieces that only touch show a seam while they move. This one lies under all the others.
    { name: 'deep', look: 'water', box: (now) => { const { inner, top, left } = m(now); return from(inner - 5, Math.min(0, left.foot), now.w - inner + 5, top - 3 - 0.07 * Math.max(0, now.h - ROW)); } },
    { name: 'rise', look: 'water', clip: ARCH_UP, box: (now) => { const { inner, top, dome, summit } = m(now); return from(inner - EARLY, top - SUNK - SKIRT, summit + LAP, top + dome); } },
    { name: 'fall', look: 'water', clip: ARCH_DOWN, box: (now) => { const { inner, top, dome, summit } = m(now); return from(summit - LAP, top - SUNK - SKIRT, now.w - inner + EARLY, top + dome); } },
  ];
}

// ---- the apps ----
/** The app in front rides one large wave. */
export const FRONT = { rise: 36, half: 38, foam: 5 } as const;
/** Every other app has a small one of its own, and one foam line for every window. */
export const OWN = { closed: 0, running: 20, focused: 20, attention: 13 } as const;
export const STARTING = 9;
export const FOAM_LINE = 3;
/** The start button lies on a low one without foam. The water comes up to it from the shore. */
export const START_WAVE = { at: START / 2, rise: 7, half: 30 } as const;

export interface Crest {
  readonly rise: number;
  readonly half: number;
}
/** The bay under an app reaches this far over to its neighbours, where the water turns down into it. */
export const LIP = 4;
/** After the last app, and how much of that the water needs to go down to the valley beside it. */
export const APPS_END = 10;
export const FALL = 6;
/**
 * The most a wave may reach to the side: beside the app that has a card open there is less room, and so there is where the
 * calm water ends. `count` is how many there are, with the cell for the rest.
 */
export const roomOf = (index: number, count: number, chosen: number | null): number | undefined =>
  chosen !== null && Math.abs(index - chosen) === 1 ? CELL / 2 - LIP : index === count - 1 ? CELL / 2 + APPS_END - FALL : undefined;
/** The wave in front of an app, or one of those behind it. */
export const crestOf = (seat: Seat, layer = 0, most: number = BELL.half * 2): Crest => {
  const front = seat.pose === 'focused' && layer > 0;
  return { rise: (front ? FRONT.rise : OWN[seat.pose]) + layer * 6, half: Math.min(most, (front ? FRONT.half : 26) + layer * 3) };
};
export const layersOf = (seat: Seat): number => Math.max(0, seat.segments.length - 1);

/** The breaker over an app that asks, up from the calm water and to both sides of the middle of the app. */
export const BREAKER = { left: 34, up: 47, w: 68, h: 51, path: 'M0 48C12 46 18 39 22 28C26 15 34 5 45 3.500C55 2.500 62 9.500 60.500 19C60 23.500 57.500 27 54 28.500C55 23 52.500 18.500 47.500 18C41.500 17.500 38.500 23 40.500 29.500C43 38 51 46 62 48Z' } as const;
const BREAKER_POINTS: readonly (readonly [number, number])[] = [
  [0, 48], [10, 45], [18, 38], [22, 28], [26, 17], [34, 7], [45, 3.5], [54, 4], [60, 10], [60.5, 19], [58, 25], [54, 28.5], [48, 30], [41, 30], [46, 40], [53, 46], [62, 48], [62, 51], [0, 51],
];

/** Water between a wave and what rides on it: it hangs from an edge as wide as an app and is narrow below. `inside` leaves room for the line. */
export const neck = (inside = 0): string => {
  const [wide, thin, deep] = [CELL / 2, 12 - inside, 15 + inside];
  const bend = Array.from({ length: 9 }, (_, i) => (i / 8) * (Math.PI / 2)).map((a) => [wide - (wide - thin) * Math.sin(a), deep * (1 - Math.cos(a))] as const);
  const at = (way: 1 | -1) => bend.map(([x, y]) => `calc(50% + ${(way * x).toFixed(1)}px) ${y.toFixed(1)}px`);
  return `polygon(${[...at(1), `calc(50% + ${thin}px) 100%`, `calc(50% - ${thin}px) 100%`, ...at(-1).reverse()].join(', ')})`;
};

export const centreOf = (index: number): number => START + CELL * (index + 0.5);
/** The app under the hand is where the hand is. */
export const placeOf = ({ drag }: AppsView, index: number): number => (drag?.index === index ? START + CELL / 2 + drag.x : centreOf(index));

/** The highest point of an app's wave, up from the edge of the screen. */
export function topOf(seat: Seat): number {
  const layers = layersOf(seat);
  if (seat.pose === 'attention') return CALM + Math.max(BREAKER.up, crestOf(seat, layers).rise + FOAM_LINE);
  if (seat.pose === 'closed') return CALM + LINE;
  if (seat.pose === 'focused' && layers === 0) return CALM + FRONT.rise + FRONT.foam;
  return CALM + crestOf(seat, layers).rise + FOAM_LINE;
}

// ---- the outline ----
const line = (from: number, to: number, y: (x: number) => number): Point[] => {
  const n = Math.max(2, Math.ceil((to - from) / 4));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: from + ((to - from) * i) / n, y: y(from + ((to - from) * i) / n) }));
};
const closed = (points: Point[], floor = 0): Point[] => [{ x: points[0]!.x, y: floor }, ...points, { x: points.at(-1)!.x, y: floor }];

export function swellOutline(key: string, x: number, moment: Moment, shape: Shape, y = 0): Piece {
  const m = measure(moment, shape);
  const { left, right, inner, top, aside } = m;
  const { w } = moment;
  const height = (at: number) => {
    if (at < inner - aside) return left.foot + LINE + (top - left.foot) * side((at + aside + left.reach) / (left.reach + inner));
    if (at > w - inner + aside) return right.foot + LINE + (top - right.foot) * side((w + right.reach + aside - at) / (right.reach + inner));
    return top + LINE + domeAt(m, w, Math.min(w - inner, Math.max(inner, at)));
  };
  return { key, points: closed(line(-left.reach - aside, w + right.reach + aside, height), -y).map((p) => ({ x: p.x + x, y: Math.max(0, p.y + y) })) };
}

const HULLS: Record<Swimmer, readonly (readonly [number, number])[]> = {
  boat: [[-13, 6], [-10, 9], [-1, 23], [2, 23], [8, 9], [12, 6], [8, -2], [-8, -2]],
  buoy: [[-10, 8], [-4.5, 13], [-2, 25], [2, 25], [4.5, 13], [10, 8], [6, -1], [-6, -1]],
  flag: [[-9.5, 8], [-1.5, 8], [-1.5, 25], [12, 19.5], [1.5, 13], [1.5, 8], [9.5, 8], [6, -1], [-6, -1]],
};
/**
 * The boat sails on with every second. Its outline follows in steps, so the window is not cut anew each time. It is never
 * further off than half of one, and that much room there is around every outline.
 */
const STEP = 12;
export function swimmerOutline(key: string, x: number, moment: Moment, shape: Shape, swimmer: Swimmer): Piece {
  const at = swim(moment, shape, swimmer);
  const near = Math.round(at.x / STEP) * STEP;
  return { key: `${key} swims`, apart: true, points: HULLS[swimmer].map(([dx, dy]) => ({ x: x + near + dx, y: Math.round(at.y) + dy })) };
}

export function appsOutline(x: number, apps: AppsView, { first, last }: Pick<Shape, 'first' | 'last'>, chosen: number | null): Piece[] {
  const shore = (end: boolean) => (end ? { reach: TAIL, foot: 0 } : { reach: REACH, foot: TROUGH });
  const all = [...apps.apps, ...(apps.more ? [{ name: 'more', seat: apps.more }] : [])];
  const crests = all.flatMap(({ seat }, i) => {
    if (i === chosen || seat.pose === 'closed') return [];
    const at = placeOf(apps, i);
    const most = roomOf(i, all.length, chosen);
    const own = crestOf(seat, layersOf(seat), most);
    return [
      { at, rise: own.rise + FOAM_LINE, half: own.half },
      ...(seat.pose === 'focused' ? [{ at, rise: FRONT.rise + FRONT.foam, half: most ?? FRONT.half }] : []),
    ];
  });
  const [left, right] = [shore(first), shore(last)];
  const { width } = apps;
  /** Up from the shore to the start button, down to the calm water, and out again at the other end. */
  const calm = (at: number) => {
    if (at < START_WAVE.at) return left.foot + (CALM + START_WAVE.rise - left.foot) * ess((at + left.reach) / (left.reach + START_WAVE.at));
    if (at > width - FALL) return right.foot + (CALM - right.foot) * ess((width + right.reach - at) / (right.reach + FALL));
    return CALM + START_WAVE.rise * ess(1 - (at - START_WAVE.at) / START_WAVE.half);
  };
  const water = (at: number) => Math.max(calm(at) + LINE, ...crests.map((c) => (Math.abs(at - c.at) < c.half ? CALM + c.rise * ess(1 - Math.abs(at - c.at) / c.half) : 0)));
  return [
    { key: 'apps', points: closed(line(-left.reach, width + right.reach, water)).map((p) => ({ x: p.x + x, y: p.y })) },
    ...all.flatMap(({ name, seat }, i): Piece[] =>
      seat.pose !== 'attention' || i === chosen
        ? []
        : [{ key: `${name} asks`, apart: true, points: BREAKER_POINTS.map(([px, py]) => ({ x: x + placeOf(apps, i) - BREAKER.left + px, y: CALM + BREAKER.h - py })) }],
    ),
  ];
}
