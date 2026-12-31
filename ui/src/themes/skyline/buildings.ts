import type { Box, SlabMotion } from '$design/slab';
import type { Size } from '$design/layout';
import type { Message, Point } from '../contract';
import { arc, CARRY, mastAt, ROW, STREET, type Paint } from './city';
import { measured } from './measured.svelte';

/**
 * The large buildings. Each has a roof that is drawn for its row and stretched sideways for its card, which the shapes
 * here can take: tiles have the same height all along. What must not be stretched is a part of its own.
 */

/** A building on its way from the row to the card. */
export interface Growth {
  readonly id: string;
  readonly face: 'card' | 'menu';
  /** Its size at rest, and with the card on it. */
  readonly rest: Size;
  readonly card: Size;
}

/** A card has its new contents at once. Walls that have to grow for them are there at once too; only shrinking takes time. */
export function makeRoom(motion: SlabMotion | undefined, to: Size) {
  const { w, h } = motion?.size() ?? to;
  if (to.w > w || to.h > h) motion?.set({ w: Math.max(w, to.w), h: Math.max(h, to.h) });
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface WideRoof {
  readonly high: number;
  readonly edge: readonly Point[];
  readonly paint: readonly Paint[];
}

const band = (edge: readonly Point[], thick = 4): Paint => ({ tone: 'cap', points: [...edge, ...edge.toReversed().map(({ x, y }) => ({ x, y: y - thick }))] });
const fill = (edge: readonly Point[]): Paint => ({ tone: 'wall', points: [{ x: edge[0]!.x, y: -1 }, ...edge, { x: edge.at(-1)!.x, y: -1 }] });
const rect = (tone: Paint['tone'], l: number, b: number, w: number, h: number): Paint => ({
  tone,
  points: [{ x: l, y: b }, { x: l, y: b + h }, { x: l + w, y: b + h }, { x: l + w, y: b }],
});
const flat = (w: number): WideRoof => ({ high: 3, edge: [{ x: 0, y: 3 }, { x: w, y: 3 }], paint: [rect('cap', 0, 0, w, 3)] });

/** A part that stands on the walls goes this far down behind them: its lower edge must not be seen while it moves. */
const SUNK = 6;
/** The floor the song is on. It gets longer with the building and is always as far from its ends. */
const SIGN = { side: 8, high: 17 };
export const sign = ({ w, h }: Size): Box => ({ l: SIGN.side, b: h - SUNK, w: w - 2 * SIGN.side, h: SIGN.high + SUNK });
/** From one silo to the next, as the island lays out its devices, and how far its dome gets over the row. */
const SILO = 48;
const DOME = 15;

const wide: Record<string, (w: number) => WideRoof> = {
  /** A cinema: the sign, and the steps of its front over it. */
  music(w) {
    const [s, m] = [SIGN.side, w / 2];
    const [a, b] = [w * 0.24, w * 0.12];
    const y = SIGN.high;
    const edge = [[0, 0], [s, 0], [s, y], [m - a, y], [m - a, y + 6], [m - b, y + 6], [m - b, y + 12], [m + b, y + 12], [m + b, y + 6], [m + a, y + 6], [m + a, y], [w - s, y], [w - s, 0], [w, 0]].map(([x, y]) => ({ x: x!, y: y! }));
    return { high: y + 12, edge, paint: [rect('wall', m - a, y, 2 * a, 6), rect('wall', m - b, y + 6, 2 * b, 6), rect('cap', m - a, y + 3, 2 * a, 3), rect('cap', m - b, y + 9, 2 * b, 3)] };
  },
  /** One silo for every device. */
  battery(w) {
    const count = Math.max(1, measured.silos);
    const side = 4;
    const domes = Array.from({ length: count }, (_, i) => arc(side + i * SILO, SILO, DOME));
    const end = side + count * SILO;
    const edge = [{ x: 0, y: 0 }, ...domes.flat(), ...(w - end > side + 1 ? [{ x: end, y: 3 }, { x: w, y: 3 }] : [{ x: w, y: 0 }])];
    return { high: DOME, edge, paint: [fill(edge), ...domes.map((dome) => band(dome)), ...(w - end > side + 1 ? [rect('cap', end, 0, w - end, 3)] : [])] };
  },
  /** A factory. */
  load(w) {
    const teeth = 4;
    const t = w / teeth;
    const each = Array.from({ length: teeth }, (_, i) => [{ x: i * t, y: 13 }, { x: (i + 1) * t, y: 1 }]);
    return {
      high: 13,
      edge: [{ x: 0, y: 0 }, ...each.flat()],
      paint: [fill([{ x: 0, y: 0 }, ...each.flat()]), ...each.map((tooth) => band(tooth)), ...each.map((_, i) => rect('glass', i * t + 3, 0, 3, 6))],
    };
  },
  /** The town hall: a terrace in two steps over the long wall, up to its clock tower. */
  system(w) {
    const end = w - measured.row - 8;
    if (end < 60) return flat(w);
    const [a, b] = [16, 30];
    const edge = [[0, 3], [a, 3], [a, 5.5], [b, 5.5], [b, 8], [end - 14, 8], [end - 14, 5.5], [end, 5.5], [end, 3], [w, 3]].map(([x, y]) => ({ x: x!, y: y! }));
    return { high: 8, edge, paint: [rect('cap', 0, 0, w, 3), rect('wall', a, 3, end - a, 2.5), rect('cap', a, 3.5, end - a, 2), rect('wall', b, 5, end - 14 - b, 2), rect('cap', b, 6, end - 14 - b, 2)] };
  },
};
export const wideRoof = (id: string, w: number): WideRoof => (wide[id] ?? flat)(w);

// ---- the clock tower ----
/** How far it stands over the rest, in the row and on the card, and its roof. */
const TOWER = { row: 25, card: 75, roof: 16 };
/** How much higher it gets for a card, and how far it is on its way there: it goes ahead of the walls it stands on. */
export const RISE = TOWER.card - TOWER.row;
export const risen = (up: number): number => 1 - (1 - Math.min(1, Math.max(0, up))) ** 3;
interface Tower {
  readonly l: number;
  readonly w: number;
  readonly h: number;
}
export function towerOf(growth: Growth, { w, h }: Size): Tower {
  const [from, to] = [growth.rest.w, growth.card.w];
  const grows = growth.card.h > ROW;
  const across = grows && to !== from ? Math.min(1, Math.max(0, (w - from) / (to - from))) : 0;
  const up = grows ? risen((h - ROW) / (growth.card.h - ROW)) : 0;
  // A menu has no use for the time: the tower goes back into the house and leaves its roof.
  const menu = growth.face === 'menu';
  const wide = mix(measured.row, menu ? measured.row : measured.card, across);
  return { l: w - wide, w: wide, h: mix(TOWER.row, menu ? 0 : TOWER.card, up) };
}
export const towerRoof = (w: number): WideRoof => {
  const m = w / 2;
  const edge = [{ x: 0, y: 1 }, { x: 16, y: 11 }, { x: m - 9, y: 11 }, { x: m - 9, y: 16 }, { x: m + 9, y: 16 }, { x: m + 9, y: 11 }, { x: w - 16, y: 11 }, { x: w, y: 1 }];
  return { high: TOWER.roof, edge, paint: [rect('wall', m - 7, 9, 14, 5), rect('cap', m - 9, 13, 18, 3), { tone: 'cap', points: [{ x: 0, y: -2 }, { x: 0, y: 1 }, { x: 16, y: 11 }, { x: w - 16, y: 11 }, { x: w, y: 1 }, { x: w, y: -2 }] }] };
};

// ---- the building site ----
/** The floor they are working on. Its windows go in one after the other. */
export const site = ({ w, h }: Size): Box => ({ l: 32, b: h - SUNK, w: w - 38, h: 16 + SUNK });
/** Where the crane stands, how far it reaches, and what hangs on it. */
export const CRANE = { x: 15, w: 100, high: 41, jib: 31, load: { x: 82, w: 13, h: 10 } };
/** How far the load hangs below the arm: all the way up when everything is here. */
export const hang = ({ tone, value }: Message): number => (tone === 'part' ? 3 + Math.round((1 - value) * 5) : 3);
const crane = (y: number, message: Message): Point[][] => {
  const { x, w, high, jib, load } = CRANE;
  const top = y + jib - hang(message);
  return [
    rectangle({ l: x - 3, b: y - 1, w: 6, h: high }),
    [{ x: 0, y: y + jib - 6 }, { x: 0, y: y + jib + 4 }, { x: x, y: y + high }, { x: x + 4, y: y + high }, { x: w, y: y + jib + 4 }, { x: w, y: y + jib }, { x: 11, y: y + jib }, { x: 11, y: y + jib - 6 }],
    rectangle({ l: load.x, b: top - load.h, w: load.w, h: load.h + 6 }),
  ];
};

// ---- lit windows in a row ----
/** The floor whose windows say how far something is: the song, a download. Where it is on a building this wide. */
const floorOf = (id: string, w: number) => (id === 'music' ? { l: SIGN.side + 6, w: w - 2 * SIGN.side - 14 } : { l: 38, w: w - 50 });
/** A window is as wide as those of the houses, and from one to the next it is this far. */
export const PANE = 7;
export const PITCH = 11;
const glassOf = (floor: number): number => Math.max(1, Math.floor((floor + PITCH - PANE) / PITCH)) * PITCH - (PITCH - PANE);
/**
 * The windows never change. A longer building has more of them, so each of the two rows here, the dark one and the lit
 * one, is laid out for the longest and cut off where it has to end: `clip` moves its right end there, and `panes` moves
 * the windows back to where they were.
 */
export function strips({ id, rest, card }: Growth, { w, h }: Size, value: number): Record<'dark' | 'lit', { clip: Box; panes: Box }> {
  const wide = card.w > rest.w ? card.w : rest.w;
  const t = wide > rest.w ? Math.min(1, Math.max(0, (w - rest.w) / (wide - rest.w))) : 0;
  const [a, b] = [floorOf(id, rest.w), floorOf(id, wide)];
  const [short, long] = [glassOf(a.w), glassOf(b.w)];
  const l = mix(a.l + (a.w - short) / 2, b.l + (b.w - long) / 2, t);
  const row = (end: number) => ({ clip: { l: l + end - long, b: h + 4, w: long, h: 8 }, panes: { l: long - end, b: 0, w: long, h: 8 } });
  // On the card there is a handle on the song: the light ends exactly there.
  const lit = mix(value * short, Math.min(long, Math.max(0, value * b.w - (b.w - long) / 2)), t);
  return { dark: row(mix(short, long, t)), lit: row(lit) };
}

// ---- a warning ----
/** Over the device that runs out, which is always the first. Everywhere else at the left end of the roof. */
export const warnAt = (id: string, { rest }: Growth, { w, h }: Size): Point =>
  id === 'battery' ? { x: ((4 + SILO / 2) * w) / (rest.w || w), y: h + DOME - 3 } : { x: 16, y: h + 2 };

// ---- the whole building, for the mouse ----
const rectangle = ({ l, b, w, h }: Box): Point[] => [{ x: l, y: b }, { x: l, y: b + h }, { x: l + w, y: b + h }, { x: l + w, y: b }];
/** From its lower left corner. The first shape is the building itself. */
export function shapesOf(growth: Growth, size: Size, message: Message): Point[][] {
  const { w, h } = size;
  const drawn = growth.id === 'music' ? w : growth.rest.w || w;
  const { edge } = wideRoof(growth.id, drawn);
  const stretch = w / drawn;
  const shapes = [[{ x: 0, y: 0 }, ...edge.map(({ x, y }) => ({ x: x * stretch, y: h + y })), { x: w, y: 0 }]];
  if (growth.id === 'system') {
    const tower = towerOf(growth, size);
    const top = h + tower.h;
    shapes.push([{ x: tower.l, y: h - 4 }, ...towerRoof(tower.w).edge.map(({ x, y }) => ({ x: tower.l + x, y: top + y })), { x: w, y: h - 4 }]);
  }
  if (growth.id === 'update') shapes.push(rectangle(site(size)), ...crane(h, message));
  if (message.tone === 'warn') {
    const { x, y } = warnAt(growth.id, growth, size);
    shapes.push(mastAt(x, y));
  }
  return shapes;
}

// ---- a card on a house ----
/** Everything about a card that is built in between a house and its roof. x from the left end of the card. */
export interface Built {
  /** The card, and the cell of the house under it. */
  readonly w: number;
  readonly h: number;
  readonly anchor: { readonly x: number; readonly w: number };
  /** How high the floor is that rides up on it. */
  readonly top: number;
  /** On its way out of the house or back, or a card that only changes its size. */
  readonly moving: boolean;
}
/** The engine starts a card on an app at this height. For us that is nothing at all. */
const NUB = 24;
export const half = STREET / 2;
/**
 * The top of the house goes up, and from the place of the card on floors come out to both sides of it. Never below that:
 * there are the others. b runs from where the top floor begins at first, and all of it rides up from there.
 */
export function built({ w: large, h: H, anchor, top, moving }: Built, { w, h }: Size) {
  const W = moving ? large : w;
  const up = moving && H !== NUB ? (h - NUB) / (H - NUB) : 1;
  const across = !moving || W === anchor.w ? 1 : (w - anchor.w) / (W - anchor.w);
  const high = moving ? H * up : h;
  const place = (CARRY + top) * (1 - up);
  const foot = Math.min(place, high);
  const open = across * Math.min(1, Math.max(0, (high - place) / 24));
  // Never quite nothing, or there would be nothing to stretch. Until it opens it is behind the top floor.
  const body: Box = { l: anchor.x * (across - open) + half * (1 - open), b: foot, w: anchor.w - STREET + (W - anchor.w + STREET) * open, h: Math.max(2, high - place) };
  const head: Box = { l: anchor.x * across + half, b: high, w: anchor.w - STREET, h: top };
  return { body, head, foot };
}
/** On its way up the engine counts a card this much lower than it stands here. */
export const sunk = ({ h: H }: Built, h: number): number => NUB * (1 - Math.min(1, Math.max(0, (h - NUB) / (H - NUB || 1))));
