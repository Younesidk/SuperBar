import type { AppsView, Point } from '../contract';

/**
 * One cell is a hexagon with a flat top and a point on either side. Everything else on this dock follows from it: the
 * next cell stands half a cell higher or lower, every edge is level or runs at 60 degrees, and between two edges there
 * is the same gap everywhere.
 */
export const ROW = 52;
/** What a slanted edge covers sideways, for every px it rises. */
export const LEAN = 1 / Math.sqrt(3);
/** The point of a cell. */
export const TIP = (ROW / 2) * LEAN;
export const GAP = 4;
/** From one cell to the next: across, and up or down. */
export const CELL = 48;
export const STEP = 28;
/** Under the comb. */
export const BOTTOM = 6;
/** The start button is the first cell. Its middle, and where the first app begins. */
export const HOME = 30;
export const START = HOME + CELL / 2;
/** Behind the last app, so that its point and the one of the next tile keep the gap, whichever rows they are in. */
export const END = 22;
/** Tiles reach under the points of their neighbours. */
export const NEXT = -12;
/** A lit side. */
export const RIM = 4;
/** What stands on the comb begins here, above the row. */
export const OVER = STEP + GAP;
/** How far the app comes up into its card, and into the pictures of its windows. */
export const RISE = 14;
export const PEEP = 8;
/** The lower edge of the pictures is this much broader than the others, so that the app has something to come up into. */
export const LIP = 8;
/** How high the app under the hand is carried. */
export const CARRY = STEP + 12;

/** Its corners are this far from the middle of a cell, and its sides this far. */
export const RADIUS = ROW / Math.sqrt(3);
const SIDE = ROW / 2;

/** Every second tile stands in the upper row. The first one does not: it may be the only one. */
export const isUp = (place: number) => place % 2 === 1;

/**
 * The start button stands in the lower row, and the apps go up and down from there. Only when the tile before it is in
 * the lower row as well, they all change sides, or the two would stand point to point.
 */
export const rowOf = (index: number, apps: number) => (index % 2 === 0) !== (apps > 0 && isUp(apps));

export const liftOf = (up: boolean) => (up ? STEP : 0);

/** The app whose card is open, and which row it is in. */
export const chosenOf = (apps: AppsView | null, place: number) => {
  const index = apps?.chosen ?? -1;
  return { index, up: rowOf(index, place) };
};

const round = (v: number) => Number(v.toFixed(3));
const at = (r: number, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return { x: round(r * Math.cos(a)), y: round(r * Math.sin(a)) };
};

/** The corners of a cell around 0, y up, counted from the right point upwards. */
export const hexagon = (r = RADIUS, turn = 0): Point[] => Array.from({ length: 6 }, (_, i) => at(r, i * 60 + turn));

/** An app that asks has turned in its place. It is as large as it can be there: its corners touch the sides of the cell. */
export const TURNED = SIDE / RADIUS;
/** The same inside of the lit sides. */
export const BETWEEN = (SIDE - RIM) / RADIUS;

/**
 * Which sides are lit for two, three and four windows in the lower row, counted from the upper right one: first the ones
 * no neighbour lies against, or a lit side and the rim of the app beside it would look like one thing.
 */
const LIT: Readonly<Record<number, readonly number[]>> = { 2: [3, 5], 3: [3, 4, 5], 4: [3, 4, 5, 1] };
/** The same side in the upper row, where everything is upside down. */
const mirrored = (side: number) => 5 - side;

/** One lit side for every window. They keep apart at the corners, so that they can be counted. */
export function sidesOf(windows: number, up: boolean): readonly (readonly Point[])[] {
  const [outer, inner] = [hexagon(), hexagon((SIDE - RIM) / Math.cos(Math.PI / 6))];
  const apart = GAP / 2;
  return (LIT[windows] ?? []).map((it) => {
    const side = up ? mirrored(it) : it;
    const [a, b, c, d] = [outer[side]!, outer[(side + 1) % 6]!, inner[(side + 1) % 6]!, inner[side]!];
    const along = { x: (b.x - a.x) / RADIUS, y: (b.y - a.y) / RADIUS };
    const move = (p: Point, by: number): Point => ({ x: round(p.x + along.x * by), y: round(p.y + along.y * by) });
    return [move(a, apart), move(b, -apart), move(c, -apart), move(d, apart)];
  });
}

/** For an svg whose middle is 0. */
export const drawn = (points: readonly Point[]) => points.map((p) => `${p.x},${round(-p.y)}`).join(' ');
/** The whole rim of a cell, as a path for `fill-rule: evenodd`. */
export const ringOf = (width: number) =>
  [hexagon(), hexagon((SIDE - width) / Math.cos(Math.PI / 6))].map((points) => `M${drawn(points)}Z`).join('');

/** What reaches down to an app in the lower row, between its neighbours: the lower half of the cell that would stand on it. */
export const TOOTH = { foot: RADIUS / 2, top: RADIUS / 2 + STEP * LEAN, h: STEP } as const;
