/*
 * Tide.
 * Silhouette: one line of water from end to end. It runs out flat along the edge of the screen on both sides.
 * Structure: everything is the same water. Widgets are broad swells, the apps lie on calm water between them.
 * Opening: a swell rises into its card, past its height and back. The card of an app is a wave behind the row: it comes
 *          up out of the app, and the water in front opens around it.
 * App state: closed is calm water. Running is a wave of its own, with one line of foam for every window. In front is the
 *            large wave. Asking is a wave that breaks.
 * Motion: elastic. The large wave runs from app to app and leans into its way, and the water rises under the pointer.
 */
import type { MakeTheme, Piece } from '../contract';
import AppMark from './AppMark.svelte';
import Backdrop from './Backdrop.svelte';
import { APPS_END, appsOutline, CELL, LINE, REACH, ROW, START, swellOutline, swimmerOutline, topOf, TROUGH, type Moment } from './sea';
import { ends, shapeOf, swimmerOf } from './shape';
import { passage } from './passage';
import Surface from './Surface.svelte';
import './tide.css';

/** From the top of an app's wave down to where the wave with its card begins. */
const PERCH = -42;

const make: MakeTheme = () => ({
  id: 'tide',
  geometry: {
    bottom: 0, row: ROW, above: 0, gap: REACH * 2, leastGap: 8, side: 8, grow: 'both', reserve: 96, away: 116,
    hit: 'outline', shade: { side: 6, top: 8 },
    apps: { cell: CELL, start: START, end: APPS_END, icon: 30, top: (seat) => topOf(seat) - ROW, corner: 0, card: { perch: PERCH } },
  },
  motion: {
    open: { up: { period: 330, ratio: 0.76 }, across: { period: 300, ratio: 0.9 } },
    close: { up: { period: 250, ratio: 1 }, across: { period: 260, ratio: 1 } },
    slide: { period: 320, ratio: 0.74 },
    nudge: { period: 240, ratio: 0.62 },
  },
  Surface,
  Backdrop,
  AppMark,
  passage,
  outline: ({ islands, apps }) => [
    // The calm water between two neighbours, which is more than usual while one of them is open.
    ...islands.slice(1).flatMap((right, i): Piece[] => {
      const left = islands[i]!;
      const [from, to] = [left.x + left.w, right.x];
      if (to <= from || ends(left.place).last || ends(right.place).first) return [];
      return [{ key: `before ${right.id}`, points: [{ x: from, y: 0 }, { x: from, y: TROUGH + LINE }, { x: to, y: TROUGH + LINE }, { x: to, y: 0 }] }];
    }),
    ...islands.flatMap(({ id, x, w, h, place, message, perch, open }): Piece[] => {
      const shape = shapeOf(id, place);
      const still = (w: number, h: number): Moment => ({ w, h, at: 0, lift: 0, sailed: message.value });
      if (id !== 'apps' || !apps) {
        const swimmer = swimmerOf(message);
        const now = still(w, h);
        return [swellOutline(id, x, now, shape), ...(swimmer ? [swimmerOutline(id, x, now, shape, swimmer)] : [])];
      }
      const chosen = open ? apps.chosen : null;
      return [
        ...appsOutline(x, apps, shape, chosen),
        ...(perch ? [swellOutline('perch', perch.x, still(perch.w, perch.h), { ...shape, behind: { ...perch, x: 0, anchor: { ...perch.anchor, x: perch.anchor.x - perch.x } } }, perch.y)] : []),
      ];
    }),
  ],
});

export default make;
