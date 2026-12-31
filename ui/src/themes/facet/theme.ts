/**
 * Silhouette  A broken ridge: leaning stones side by side, each with its own peaks, and a point at both ends.
 * Structure   One long stone, cut into pieces: every seam is 4 px wide and leans by the same angle. Every app, every device,
 *             every gauge and the time have a stone of their own, and every peak counts something.
 * Opening     The stones of a widget lock together, come up between their seams and open like one cut gem. The card of an app
 *             takes the app's ridge along.
 * App state   Cut off flat; one low peak per window; a high one for the window in front; a blade when somebody asks.
 * Motion      Quick and straight along the slant, and a clean stop.
 */
import type { MakeTheme, Piece } from '../contract';
import AppMark from './AppMark.svelte';
import './facet.css';
import { passage } from './passage';
import { crestsOf, NOTHING, rows } from './rows.svelte';
import {
  CELL, crestPoints, DUCKED, END, HUSH, islandOutline, lean, PEAK, PERCH, perchedOutline, placed, RIDGE, ridgePoints, ROW, SEAM, sides, SLOPE,
  START, SUNK, TIP, topOf, type Pt, type Tips,
} from './stone';
import Surface from './Surface.svelte';

const BOTTOM = 8;

const make: MakeTheme = () => ({
  id: 'facet',
  geometry: {
    bottom: BOTTOM,
    row: ROW,
    // The outline says itself how high the ridges are.
    above: 0,
    gap: SEAM,
    leastGap: SEAM,
    side: 40,
    grow: 'both',
    reserve: BOTTOM + ROW + PEAK + 5,
    away: 100,
    hit: 'outline',
    shade: { side: 2, top: 4 },
    apps: { cell: CELL, start: START, end: END, icon: 30, top: topOf, corner: 0, card: { perch: PERCH } },
  },
  motion: {
    open: { across: { period: 250, ratio: 0.95 }, up: { period: 205, ratio: 0.95 } },
    close: { across: { period: 150, ratio: 1 }, up: { period: 190, ratio: 1 } },
    slide: { period: 170, ratio: 1 },
    nudge: { period: 140, ratio: 1 },
  },
  Surface,
  AppMark,
  passage,
  outline: ({ islands, apps }) => {
    const carded = islands.some(({ id, open }) => id === 'apps' && open);
    return islands.flatMap(({ id, x, y, w, h, place, message, perch }): Piece[] => {
      const base = BOTTOM + y;
      const tips: Tips = [place === 'first' || place === 'only' ? 1 : 0, place === 'last' || place === 'only' ? 1 : 0];
      if (id !== 'apps' || !apps) {
        const reading = rows.get(id) ?? NOTHING;
        const { cuts } = reading;
        const peaks = crestsOf(id, message, reading).map((crest, k) => crestPoints(crest, ((cuts[k] ?? 1) - (cuts[k - 1] ?? 0)) * w, carded ? 0.5 : 1));
        return [{ key: id, points: placed(islandOutline(w, h, tips, peaks, cuts), x, base) }];
      }

      const seats = [...apps.apps.map(({ name, seat }) => ({ key: name, seat })), ...(apps.more ? [{ key: 'more', seat: apps.more }] : [])];
      const stones = seats.map(({ key, seat }, i): Piece => {
        const held = apps.drag?.index === i;
        const chosen = apps.chosen === i;
        const tall = chosen || held || seat.pose !== 'closed' ? ROW : ROW - SUNK;
        const [foot, top] = [sides(CELL, 0), sides(CELL, tall)];
        const ridge = chosen ? [] : ridgePoints(seat, carded ? DUCKED : 1).map(([u, v]): Pt => [top.l + u * (top.r - top.l) + v * SLOPE * (seat.pose === 'attention' ? 1 : 0), tall + v]);
        const end: Pt[] = tips[1] && i === seats.length - 1 ? [[CELL - SEAM / 2 + lean(30) + TIP, 30]] : [];
        return {
          key,
          points: placed([[foot.l, 0], [top.l, tall], ...ridge, [top.r, tall], ...end, [foot.r, 0]], x + START + (held ? apps.drag!.x : i * CELL), base + (held ? 6 : 0)),
        };
      });
      const [foot, top] = [sides(START, 0), sides(START, ROW)];
      const start: Pt[] = [[foot.l, 0], ...(tips[0] ? [[lean(26) - TIP, 26] as const] : []), [top.l, ROW], [top.r, ROW], [foot.r, 0]];
      const pieces = [{ key: 'start', points: placed(start, x, base) }, ...stones];
      if (!perch) return pieces;
      const seat = seats[apps.chosen]?.seat;
      const crest = (perch.anchor.x - perch.x + perch.anchor.w / 2) / perch.w;
      const ridge: Pt[] = seat && seat.pose !== 'closed' ? ridgePoints(seat, RIDGE / PEAK) : [[Math.min(0.85, Math.max(0.15, crest)), RIDGE * HUSH]];
      return [...pieces, { key: 'perch', points: placed(perchedOutline(perch, perch.y - y - ROW, ridge), perch.x, BOTTOM + perch.y) }];
    });
  },
});

export default make;
