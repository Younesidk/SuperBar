import type { Seat } from '../../islands/apps/seat';
import type { Point } from '../contract';
import { chance } from '../shapes';

/** The measures of the city, in px. What is drawn and what the mouse knows both come from here. y runs up. */

export const ROW = 56;
/** From one house to the next, and what of it is street. */
export const CELL = 54;
export const START = 62;
export const STREET = 6;
/** The highest a roof gets over its walls. */
export const ROOF = 13;
/** A house that carries a card is this much higher. The card starts where its walls end. */
export const CARRY = 54;
/** The side of a wall that is away from the light. */
export const SHADE = 4;
/** How far the walls go down below the edge of the screen: more than a house ever rises. */
export const DEEP = 150;

export type Kind = 'start' | 'app' | 'more';
export const widthOf = (kind: Kind): number => (kind === 'start' ? START : CELL) - STREET;

/** How high the walls of a house are. */
export const wallsOf = (kind: Kind, seat: Seat): number =>
  kind === 'start' ? 48 : { closed: 44, running: 60, attention: 60, focused: 82 }[seat.pose];
/**
 * How far below its place in the row an icon lives, in a house whose walls are this high: always as far under the top of
 * its own house. Over it are the lit windows, and in a house that carries a card its lower edge.
 */
export const liftOf = (kind: Kind, seat: Seat, walls: number, carries: boolean): number =>
  43 - walls + (carries ? 9 : kind === 'start' ? 8 : seat.pose === 'closed' ? 6 : 20);
/** What leaves with the roof when a card is built in under it: the top floor with its lit windows. */
export const topFloor = (seat: Seat): number => (seat.pose === 'closed' ? 5 : 17);

// ---- roofs ----
/** `cap`: the roof itself. `wall`: what it stands on. `glass`: a skylight. */
export interface Paint {
  readonly tone: 'cap' | 'wall' | 'glass';
  readonly points: readonly Point[];
}

/** Up from the walls. */
export interface Roof {
  /** Seen from far away: the upper edge from left to right. */
  readonly edge: readonly Point[];
  readonly paint: readonly Paint[];
}

const line = (...values: number[]): Point[] => Array.from({ length: values.length / 2 }, (_, i) => ({ x: values[2 * i]!, y: values[2 * i + 1]! }));
/** From the left wall to the right one, down to just below the top of the walls. */
const wall = (edge: readonly Point[]): Paint => ({ tone: 'wall', points: [{ x: edge[0]!.x, y: -1 }, ...edge, { x: edge.at(-1)!.x, y: -1 }] });
/** Tiles along an edge, the same height everywhere: that stays true when a roof is stretched. */
const cap = (edge: readonly Point[], thick = 4): Paint => ({ tone: 'cap', points: [...edge, ...edge.toReversed().map(({ x, y }) => ({ x, y: y - thick }))] });
const box = (tone: Paint['tone'], l: number, b: number, w: number, h: number): Paint => ({ tone, points: line(l, b, l, b + h, l + w, b + h, l + w, b) });

export const arc = (l: number, w: number, h: number, steps = 14): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI;
    return { x: l + (w / 2) * (1 - Math.cos(a)), y: h * Math.sin(a) };
  });

const roofs = {
  gable: (w: number): Roof => {
    const edge = line(0, 1, w / 2, 13, w, 1);
    const at = w * 0.7;
    return {
      edge: [...line(0, 1, w / 2, 13, at, 13 - 24 * 0.2, at, 13, at + 6, 13, at + 6, 13 - 24 * (0.2 + 6 / w)), { x: w, y: 1 }],
      paint: [box('wall', at, 2, 6, 10), box('cap', at, 11, 6, 2), wall(edge), cap(edge)],
    };
  },
  /** The upright side of every tooth is glass. */
  saw: (w: number): Roof => {
    const h = w / 2;
    const edge = line(0, 0, 0, 12, h, 1, h, 12, w, 1);
    const tooth = (x: number) => [cap(line(x, 12, x + h, 1)), box('glass', x + 3, 0, 3, 5)];
    return { edge, paint: [wall(edge), ...tooth(0), ...tooth(h)] };
  },
  barrel: (w: number): Roof => {
    const edge = arc(0, w, 13);
    return { edge, paint: [wall(edge), cap(edge)] };
  },
  steps: (w: number): Roof => {
    const edge = line(0, 1, 9, 1, 9, 7, 17, 7, 17, 13, w - 17, 13, w - 17, 7, w - 9, 7, w - 9, 1, w, 1);
    return { edge, paint: [wall(edge), box('cap', 0, -2, w, 3), box('cap', 9, 4, w - 18, 3), box('cap', 17, 10, w - 34, 3)] };
  },
  slope: (w: number): Roof => {
    const edge = line(0, 13, w, 1);
    return { edge, paint: [wall(edge), cap(edge)] };
  },
  /** A water tank on legs. */
  tank: (w: number): Roof => {
    const [l, r] = [w - 27, w - 9];
    return {
      edge: line(0, 1, l, 1, l, 9, (l + r) / 2, 13, r, 9, r, 1, w, 1),
      paint: [
        box('wall', l + 2, 0, 2, 5), box('wall', r - 4, 0, 2, 5), box('wall', l + 1, 4, 16, 5),
        { tone: 'cap', points: line(l, 8.5, (l + r) / 2, 13, r, 8.5) },
        box('wall', 0, -1, w, 1), box('cap', 0, -2, w, 3),
      ],
    };
  },
  /** A garden with a tree, and the little house of the stairs. */
  terrace: (w: number): Roof => {
    const crown = Array.from({ length: 12 }, (_, i) => ({ x: w - 14 + 6 * Math.cos((i / 6) * Math.PI), y: 7.5 + 5.5 * Math.sin((i / 6) * Math.PI) }));
    return {
      edge: [...line(0, 1, 7, 1, 7, 8, 20, 8, 20, 1, w - 20, 1), ...arc(w - 20, 12, 13, 8).slice(1, -1), ...line(w - 8, 1, w, 1)],
      paint: [box('wall', 8, 0, 11, 6), box('cap', 7, 5.5, 13, 2.5), box('wall', w - 15, 0, 2, 5), { tone: 'cap', points: crown }, box('wall', 0, -1, w, 1), box('cap', 0, -2, w, 3)],
    };
  },
  /** The rest of the town, further away: a row of small houses. */
  row: (w: number): Roof => {
    const third = w / 3;
    const edge = line(0, 2, third / 2, 9, third, 2, third * 1.5, 13, third * 2, 2, third * 2.5, 8, w, 2);
    return { edge, paint: [wall(edge), cap(edge, 3.5)] };
  },
};

const HOMES = ['gable', 'saw', 'barrel', 'steps', 'slope', 'tank', 'terrace'] as const;
/** Every app keeps the roof its name gives it. */
export const roofOf = (kind: Kind, name: string): Roof => {
  const shape = kind === 'start' ? 'slope' : kind === 'more' ? 'row' : HOMES[Math.floor(chance(name, 7) * HOMES.length)]!;
  return roofs[shape](widthOf(kind));
};

/** For an SVG in which `high` is up from the lower edge. */
export const pathOf = (points: readonly Point[], high: number): string => `M${points.map(({ x, y }) => `${+x.toFixed(2)} ${+(high - y).toFixed(2)}`).join('L')}Z`;

// ---- masts ----
/** A mast with a lamp says: come and look. On a house, and on any other building. */
export const MAST = { w: 4, lamp: 15, high: 26 };
export const mastAt = (x: number, y: number): Point[] => {
  const [m, l] = [MAST.w / 2, MAST.lamp / 2];
  const neck = y + MAST.high - 12;
  return line(x - m, y - 1, x - m, neck, x - l, neck, x - l, y + MAST.high, x + l, y + MAST.high, x + l, neck, x + m, neck, x + m, y - 1);
};
