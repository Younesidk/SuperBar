import type { Seat } from '../../islands/apps/seat';
import type { AppsView, IslandView, Piece, Point } from '../contract';

/**
 * The measures of the aqueduct. What is drawn and what the mouse knows both come from here. Everything is counted from
 * the ground, which is the edge of the screen, y up.
 */

/** Under the rows run the long low arches of the widgets. */
export const BOTTOM = 20;
export const ROW = 52;
/**
 * The bright edge on top of every deck. Stones overlap by half a pixel at the sides, but not up here: there the next one
 * would paint over the edge of the one before.
 */
export const EDGE = 3;
export const DECK = BOTTOM + ROW + EDGE;

/** An app's bay, its arch and the crown of it. The start button has a wider one. */
export const CELL = 52;
export const START = 60;
export const ARCH = 40;
export const GATE = 44;
export const CROWN = 62;
/** The coloured stones around an arch. */
export const RING = 3;
/** A closed app stands in front of a wall that ends here. Above it the arch is open. */
const WALL = 47;
/** The app in front has a taller arch, and every window a small one in a row on top. */
const RAISE = 11;
export const ATTIC = 13;
/** The keystone of an app that asks stands out this far, and is this wide there. */
export const KEY = 9;
const KEY_WIDTH = 22;

/** So far a deck goes on behind the island next to it, so that there is stone between the two however far apart they are. */
export const FAR = 40;
/** Between two islands is one more arch. Each of them brings half of it. */
export const GAP = 20;
export const LEAST_GAP = 14;
/**
 * So far every stone reaches behind the one next to it. While stones are stretched their edges get soft, and with less
 * the desktop would show between them for a moment.
 */
export const LAP = 3;
/** The cornice at an end of a deck: how far it stands out, and how deep it is. */
export const END = { w: 10, h: 16 } as const;
/** Its right half, from the corner where it meets the wall. */
export const CORNICE = `M${-LAP} 0H0A${END.w} ${END.w} 0 0 1 ${END.w} -10V${-END.h}H0V${EDGE - END.h}H${-LAP}Z`;

/** The low arch of a widget: its foot, its crown, and the coloured stones that carry what the widget has to say. */
export const FOOT = 8;
export const SPAN = 15;
export const BAND = BOTTOM - SPAN;
/** From the foot to where the arch is level. */
const REACH = 54;
export const reachOf = (width: number) => Math.max(14, Math.min(REACH, Math.floor(width / 2) - FOOT));

/** On either side of a card stands an arch as high as the card: the pier outside of it, and its opening. */
export const PIER = 9;
export const BAY = GAP;
export const SIDE = PIER + BAY;
/** Stone above the crown of every arch, with the edge. */
export const OVER = DECK - CROWN;

/** What stands on the deck about one app is carried by a second row of arches, this high. */
export const STOREY = 34;
export const UPPER_CROWN = DECK + STOREY - 6;
/** The arch of that app goes all the way up. */
export const PORTAL = UPPER_CROWN - CROWN;
/** Half of a pier between two of the upper arches. */
export const LEG = 5;

export const raiseOf = (seat: Seat) => (seat.pose === 'focused' ? RAISE : 0);
export const atticOf = (seat: Seat) => (seat.segments.length > 0 ? ATTIC : 0);
/** How far an app stands above its row. */
export const topOf = (seat: Seat) => EDGE + raiseOf(seat) + atticOf(seat);

/** The small arches on top: how wide each is, what is between them, and where the first begins. */
export function windowsOf(count: number) {
  const [w, gap] = count > 3 ? [7, 2.5] : [8, 3];
  const all = count * w + (count - 1) * gap;
  return { w, gap, all, x: (CELL - all) / 2, box: all + 10 };
}

// ---- as SVG paths, where y runs down and the ground is 0 ----

const n = (v: number) => Number(v.toFixed(3));
/** An arch, open at the bottom: `x` to `x + w`, its crown at `crown` and its feet at `foot`. */
export const archPath = (x: number, w: number, crown: number, foot: number) => {
  const r = w / 2;
  return `M${n(x)} ${n(-foot)}V${n(r - crown)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(r - crown)}V${n(-foot)}`;
};

/** The stones around the head of an arch, and the one that closes it, which goes up to `top`. */
export function ringPaths(middle: number, top: number): { readonly stones: string; readonly key: string } {
  const centre = CROWN - ARCH / 2;
  const [from, to] = [ARCH / 2 + 1.5, CELL / 2 + 0.5];
  const at = (radius: number, degrees: number) => {
    const a = (degrees * Math.PI) / 180;
    return `${n(middle + radius * Math.sin(a))} ${n(-centre - radius * Math.cos(a))}`;
  };
  const stone = (a: number, b: number) => `M${at(from, a)}L${at(to, a)}A${to} ${to} 0 0 1 ${at(to, b)}L${at(from, b)}A${from} ${from} 0 0 0 ${at(from, a)}Z`;
  const half = (y: number) => (KEY_WIDTH / 2) * ((y - centre) / (DECK + KEY - centre));
  const low = centre + from;
  return {
    stones: [21, 45, 69].flatMap((a) => [stone(a, a + 21), stone(-a - 21, -a)]).join(''),
    key: `M${n(middle - half(low))} ${n(-low)}L${n(middle - half(top))} ${-top}H${n(middle + half(top))}L${n(middle + half(low))} ${n(-low)}Z`,
  };
}

/** The left end of a low arch, from its foot to where it is level, `out` px further out than its opening. */
export function springPath(reach: number, out = 0): string {
  const [p, q, r, s] = springOf(reach, out).map((point) => `${n(point.x)} ${n(-point.y)}`);
  return `M${p}C${q} ${r} ${s}`;
}
const springOf = (reach: number, out: number): readonly [Point, Point, Point, Point] => [
  { x: FOOT - out, y: 0 },
  { x: FOOT - out, y: SPAN * 0.62 + out * 0.8 },
  { x: FOOT + reach * 0.28 - out * 0.3, y: SPAN + out },
  { x: FOOT + reach, y: SPAN + out },
];

// ---- as outlines ----

const arc = (cx: number, cy: number, r: number, from: number, to: number, steps = 10): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (from + ((to - from) * i) / steps) * Math.PI;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
/** The opening of an arch, from its right foot to its left one. */
const opening = (x: number, w: number, crown: number, foot: number): Point[] => [
  { x: x + w, y: foot },
  ...arc(x + w / 2, crown - w / 2, w / 2, 0, 1),
  { x, y: foot },
];
/** An opening with no way to the ground, reached through a slit without any width. */
const window = (x: number, w: number, crown: number, foot: number, from: number): Point[] => {
  const middle = x + w / 2;
  const [centre, r] = [crown - w / 2, w / 2];
  // A wall that is higher than where the head begins cuts off a part of it.
  const low = Math.asin(Math.max(0, foot - centre) / r) / Math.PI;
  const head = low > 0 ? arc(middle, centre, r, low, 1 - low) : opening(x, w, crown, foot);
  return [{ x: middle, y: from }, { x: middle, y: foot }, ...head, { x: middle, y: foot }, { x: middle, y: from }];
};
const mirrored = (points: readonly Point[], around: number): Point[] => points.map((p) => ({ x: 2 * around - p.x, y: p.y })).reverse();

function spring(reach: number): Point[] {
  const [a, b, c, d] = springOf(reach, 0);
  return Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const mix = (key: keyof Point) => (1 - t) ** 3 * a[key] + 3 * (1 - t) ** 2 * t * b[key] + 3 * (1 - t) * t * t * c[key] + t ** 3 * d[key];
    return { x: mix('x'), y: mix('y') };
  });
}

/** What is beside an island: another one this far away, or nothing. */
export type Beside = number | null;
/** How round the half of an arch is that an island brings along. */
export const halfOf = (distance: number) => Math.max(LEAST_GAP / 2, Math.min(GAP / 2, distance / 2));

const cornice = (top: number): Point[] => [...arc(-END.w, top - 6 - END.w, END.w, 0, 0.5, 4), { x: -END.w, y: top }];
/** The left side of an island at 0, from the ground to its top. */
function flank(top: number, beside: Beside): Point[] {
  if (beside === null) return [{ x: 0, y: 0 }, ...cornice(top)];
  const r = halfOf(beside);
  const half = [...arc(-r, CROWN - r, r, 0, 0.5, 6), { x: -GAP / 2, y: CROWN }, { x: -GAP / 2, y: DECK }];
  return [{ x: 0, y: 0 }, ...half, ...(top > DECK ? [{ x: 0, y: DECK }, ...cornice(top)] : [])];
}

/** One widget, in its row or on its card. */
export function widgetOutline({ x, w, h, rest, open }: IslandView, left: Beside, right: Beside): Point[] {
  const top = BOTTOM + h + EDGE;
  const aside = open ? SIDE : 0;
  const reach = reachOf(rest.w);
  const low = spring(reach).map((p) => ({ x: p.x + aside, y: p.y }));
  const bays = (from: number) => (open ? [...opening(from, BAY, CROWN, 0).slice(0, 7), ...window(from, BAY, top - OVER, DECK, CROWN), ...opening(from, BAY, CROWN, 0).slice(6)] : []);
  const points = [
    ...flank(top, left),
    ...mirrored(flank(top, right), w / 2),
    ...bays(w - SIDE),
    ...low.map((p) => ({ x: w - p.x, y: p.y })),
    ...low.toReversed(),
    ...bays(PIER),
  ];
  return points.map((p) => ({ x: p.x + x, y: p.y }));
}

/** Every line between two bays, from the left edge of the apps and on in the same step on both sides. */
export const LINES: readonly number[] = Array.from({ length: 100 }, (_, i) => (i <= 40 ? (i - 40) * CELL : START + (i - 41) * CELL));

/**
 * The upper row of arches under something that is as wide as its contents: whole bays, on the lines of the ones below,
 * so that every pier stands on another one. What is left over hangs out at both ends, on half an arch.
 */
export function arcadeOf(x: number, w: number): { readonly from: number; readonly to: number } {
  const lines = LINES.filter((line) => line >= x && line <= x + w);
  return { from: lines[0] ?? x, to: lines.at(-1) ?? x + w };
}

/** Where a deck is, from the left edge of the apps. */
export interface Span {
  readonly from: number;
  readonly to: number;
}
/** What a pier at `x` stands on: a deck, or the ground where there is none. */
export const footAt = (x: number, decks: readonly Span[]) => (decks.some(({ from, to }) => x >= from - 0.5 && x <= to + 0.5) ? DECK - 1 : 0);

/** The arch in a bay of the upper row. The bay of the start button is wider than the others, its arch hardly. */
const upperArch = (w: number) => Math.min(w - 2 * LEG, 46);
/** Where the round of an upper arch begins. */
const SPRING = UPPER_CROWN - (CELL - 2 * LEG) / 2;

/** The upper row of arches from line to line, down to the deck. The app the card is about goes through a full bay. */
export function upperPath({ from, to }: Span, portal: number | null): string {
  const lines = LINES.filter((line) => line >= from && line <= to);
  const [foot, top] = [n(1 - DECK), -DECK - STOREY - 1];
  return lines.slice(0, -1).map((x, i) => {
    const w = lines[i + 1]! - x;
    if (x === portal) return `M${x} ${foot}V${top}H${x + w}V${foot}Z`;
    const arch = upperArch(w);
    const [l, r] = [(w - arch) / 2, arch / 2];
    return `M${x} ${foot}V${top}H${x + w}V${foot}H${x + w - l}V${r - UPPER_CROWN}A${r} ${r} 0 0 0 ${x + l} ${r - UPPER_CROWN}V${foot}Z`;
  }).join('');
}

/** It begins where the arches begin, unless it is short. */
const corbelHigh = (wide: number) => n(Math.min(UPPER_CROWN - SPRING, wide * 1.6));
/** What hangs out to the right of the last pier: the other half of that pier, and half an arch. 0 is the line. */
export const CORBEL = { h: UPPER_CROWN + 7 - DECK } as const;
export const corbelPath = (out: number): string => {
  const [leg, foot, top] = [Math.min(LEG, out), 1 - DECK, -DECK - STOREY - 1];
  const high = corbelHigh(out - leg);
  return `M-0.5 ${foot}V${top}H${n(out)}V${-UPPER_CROWN}A${n(out - leg)} ${high} 0 0 0 ${n(leg)} ${n(high - UPPER_CROWN)}V${foot}Z`;
};

/** The low arches under the pictures of windows, from the deck up to them: `room` px high, and as wide as they are. */
export function lowPath(x: number, w: number, room: number): string {
  const { from, to } = arcadeOf(x, w);
  const lines = LINES.filter((line) => line >= from && line <= to);
  const [foot, top, crown] = [1 - DECK, -DECK - room - 1, 3 - DECK - room];
  const high = Math.max(1, room - 4);
  const bays = lines.slice(0, -1).map((at, i) => {
    const end = lines[i + 1]!;
    const r = Math.min((end - at) / 2 - LEG, high * 1.6);
    return `M${at} ${foot}V${top}H${end}V${foot}H${end - LEG}V${n(crown + high)}A${n(r)} ${high} 0 0 0 ${n(end - LEG - r)} ${crown}H${n(at + LEG + r)}A${n(r)} ${high} 0 0 0 ${at + LEG} ${n(crown + high)}V${foot}Z`;
  });
  const side = (line: number, edge: number) => {
    const way = Math.sign(edge - line);
    const leg = line + way * Math.min(LEG, Math.abs(edge - line));
    const r = Math.min(Math.abs(edge - leg), high * 1.6);
    return `M${line} ${foot}V${top}H${n(edge)}V${crown}H${n(leg + way * r)}A${n(r)} ${high} 0 0 ${way > 0 ? 0 : 1} ${n(leg)} ${n(crown + high)}V${foot}Z`;
  };
  return [...bays, ...(x < from ? [side(from, x)] : []), ...(x + w > to ? [side(to, x + w)] : [])].join('');
}

/** A card about the app at `anchor` stands on its arches. All x from the left edge of the apps. */
export function storeyOutline(x: number, w: number, h: number, anchor: { readonly x: number }, decks: readonly Span[]): Point[] {
  const top = DECK + STOREY + h + EDGE;
  const { from, to } = arcadeOf(x, w);
  const lines = LINES.filter((line) => line >= from && line <= to);
  const under = lines.slice(0, -1).flatMap((at, i): Point[][] => {
    const wide = lines[i + 1]! - at;
    if (at === anchor.x) return [];
    const arch = upperArch(wide);
    const [l, r] = [at + (wide - arch) / 2, arch / 2];
    return [[{ x: l + arch, y: footAt(at + wide, decks) }, ...arc(l + r, UPPER_CROWN - r, r, 0, 1), { x: l, y: footAt(at, decks) }]];
  }).toReversed().flat();
  /** The pier at an end and what hangs out beyond it, from the foot upwards. */
  const side = (line: number, edge: number): Point[] => {
    const way = Math.sign(edge - line);
    const leg = line + way * Math.min(LEG, Math.abs(edge - line));
    const round = Array.from({ length: 7 }, (_, i) => (i / 12) * Math.PI);
    return [{ x: leg, y: footAt(line, decks) }, ...round.map((a) => ({ x: edge + (leg - edge) * Math.cos(a), y: UPPER_CROWN - corbelHigh(Math.abs(edge - leg)) * (1 - Math.sin(a)) }))];
  };
  return [
    ...side(from, x), ...cornice(top).map((p) => ({ x: p.x + x, y: p.y })),
    ...cornice(top).toReversed().map((p) => ({ x: x + w - p.x, y: p.y })), ...side(to, x + w).toReversed(), ...under,
  ];
}

/**
 * The pictures of an app's windows, whose lower edge is `foot` above the deck: the arches below them, and their cornice.
 * `apps` is the left edge of the apps.
 */
export function picturesOutline(x: number, w: number, apps: number, foot: number, top: number): Piece[] {
  const { from, to } = arcadeOf(x - apps, w);
  const box = (key: string, l: number, r: number, b: number, t: number): Piece => ({ key, points: [{ x: l, y: b }, { x: l, y: t }, { x: r, y: t }, { x: r, y: b }] });
  return [
    ...LINES.filter((line) => line >= from && line <= to).map((line, i) => box(`pier ${i}`, Math.max(x, apps + line - LEG), Math.min(x + w, apps + line + LEG), DECK - 1, DECK + foot)),
    box('pictures', x, x + w, DECK + foot - 6, top),
    { key: 'pictures l', points: [{ x, y: top }, { x, y: top - END.h }, ...cornice(top)].map((p, i) => (i < 2 ? p : { x: p.x + x, y: p.y })) },
    { key: 'pictures r', points: [{ x: x + w, y: top }, { x: x + w, y: top - END.h }, ...cornice(top)].map((p, i) => (i < 2 ? p : { x: x + w - p.x, y: p.y })) },
  ];
}

/** Everything of the apps, with their left edge at `x`. */
export function appsOutline(x: number, apps: AppsView, carded: boolean, left: Beside, right: Beside): Piece[] {
  const move = (points: readonly Point[], dx: number) => points.map((p) => ({ x: p.x + dx, y: p.y }));
  const bay = (key: string, at: number, w: number, up: number, open: boolean): Piece => {
    const [top, crown] = [DECK + up, CROWN + up];
    const box = [{ x: 0, y: 0 }, { x: 0, y: top }, { x: w, y: top }, { x: w, y: 0 }];
    const arch = w === START ? GATE : ARCH;
    const crownOf = open ? window((w - arch) / 2, arch, crown, WALL + up, 0) : [];
    return { key, points: move([...box, ...crownOf], x + at) };
  };
  const cells = [...apps.apps, ...(apps.more ? [{ name: 'more', seat: apps.more }] : [])];
  return [
    { key: 'left end', points: move([...flank(DECK, left), { x: 0, y: DECK }], x) },
    { key: 'right end', points: move([{ x: 0, y: DECK }, ...mirrored(flank(DECK, right), 0)], x + apps.width) },
    bay('start', 0, START, carded && apps.chosen < 0 ? PORTAL : 0, !carded || apps.chosen >= 0),
    ...cells.flatMap(({ name, seat }, i): Piece[] => {
      const at = START + i * CELL;
      const chosen = carded && apps.chosen === i;
      const up = chosen ? PORTAL : raiseOf(seat);
      const pieces = [bay(name, at, CELL, up, seat.pose === 'closed' && !chosen)];
      if (chosen) return pieces;
      const stands = (key: string, w: number, from: number, to: number) =>
        pieces.push({ key: `${name} ${key}`, points: move([{ x: 0, y: from }, { x: 0, y: to }, { x: w, y: to }, { x: w, y: from }], x + at + (CELL - w) / 2) });
      const roof = DECK + up + atticOf(seat);
      if (atticOf(seat) > 0) stands('windows', windowsOf(seat.segments.length).box + 4, DECK, roof);
      if (seat.pose === 'attention') stands('key', KEY_WIDTH - 1, roof, roof + KEY);
      return pieces;
    }),
    ...(apps.drag ? [{ key: 'hand', points: move(handPoints(), x + START + apps.drag.x) }] : []),
  ];
}

/** An app under the hand rides along on the deck, on a stone of its own. */
const HAND = { w: 44, h: 46 } as const;
const handPoints = () => {
  const at = (CELL - HAND.w) / 2;
  return [{ x: at, y: DECK - 1 }, ...arc(at + HAND.w / 2, DECK + HAND.h - HAND.w / 2, HAND.w / 2, 1, 0), { x: at + HAND.w, y: DECK - 1 }];
};
