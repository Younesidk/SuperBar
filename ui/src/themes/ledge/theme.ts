/**
 * Ledge.
 * Silhouette: low flat-bottomed plinths with rounded top shoulders anchored flush to the screen edge,
 *             and raised keycaps that step up to the exact native Windows taskbar ceiling.
 * Structure:  separate matte plinths at y = 0, so every click target reaches the screen edge.
 *             Widgets sit in a compact one-line form and expand upward on click.
 * Opening:    a plinth rises straight up from the screen edge like a desk tray; neighbours slide aside cleanly.
 * App state:  closed sits bare on the plinth; running sits in a recessed well with a segmented top rail;
 *             in front lifts a raised keycap with an accent crown; attention lifts a warm keycap.
 * Motion:     crisp keycap snap with a quick vertical lift and clean settle.
 */
import type { MakeTheme, Piece, Point } from '../contract';
import AppMark from './AppMark.svelte';
import './ledge.css';
import { CAP, CELL, CREST, END, ICON, R, ROW, START } from './metrics';
import Surface from './Surface.svelte';

/** Traces a quarter-circle arc of radius `r` around `(cx, cy)` from angle `a0` to `a1` (radians). */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, steps = 4): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / steps;
    return { x: Number((cx + Math.cos(a) * r).toFixed(2)), y: Number((cy + Math.sin(a) * r).toFixed(2)) };
  });
}

function plinth(x: number, w: number, h: number): Point[] {
  const r = Math.min(R, w / 2, h);
  return [
    { x, y: 0 },
    ...arc(x + r, h - r, r, Math.PI, Math.PI / 2),
    ...arc(x + w - r, h - r, r, Math.PI / 2, 0),
    { x: x + w, y: 0 },
  ];
}

function keycap(x: number, rowH: number): Point[] {
  const l = x + 2;
  const r = x + CELL - 2;
  const top = rowH + CAP;
  const cr = 5;
  return [
    { x: l, y: rowH - 1 },
    ...arc(l + cr, top - cr, cr, Math.PI, Math.PI / 2, 2),
    ...arc(r - cr, top - cr, cr, Math.PI / 2, 0, 2),
    { x: r, y: rowH - 1 },
  ];
}

const make: MakeTheme = () => ({
  id: 'ledge',
  geometry: {
    bottom: 0,
    row: ROW,
    above: 0,
    gap: 8,
    leastGap: 4,
    side: 8,
    grow: 'right',
    reserve: ROW + CAP,
    matchTaskbar: true,
    away: 60,
    hit: 'outline',
    shade: { side: 4, top: 6 },
    apps: {
      cell: CELL,
      start: START,
      end: END,
      icon: ICON,
      top: (seat) => (seat.pose === 'focused' || seat.pose === 'attention' ? CAP : 0),
      corner: R,
      card: 'row',
    },
  },
  motion: {
    open: { up: { period: 260, ratio: 0.86 }, across: { period: 270, ratio: 0.9 } },
    close: { up: { period: 200, ratio: 1 }, across: { period: 210, ratio: 1 } },
    slide: { period: 230, ratio: 0.9 },
    nudge: { period: 165, ratio: 0.82 },
  },
  Surface,
  AppMark,
  outline: ({ islands, apps, geometry }) => {
    const rowH = geometry.row;
    return islands.flatMap(({ id, x, w, h, message, open }): Piece[] => {
      const base: Piece = { key: id, points: plinth(x, w, h) };
      if (id !== 'apps' || !apps) {
        if (message.tone === 'plain') return [base];
        const l = x + R + 2;
        const r = x + w - R - 2;
        if (r <= l) return [base];
        return [
          base,
          {
            key: `${id} crest`,
            points: [
              { x: l, y: h - 1 },
              { x: l, y: h + CREST },
              { x: r, y: h + CREST },
              { x: r, y: h - 1 },
            ],
          },
        ];
      }
      if (open) return [base];
      const caps: Piece[] = apps.apps.flatMap(({ name, seat }, i): Piece[] => {
        if (apps.drag?.index === i) return [];
        if (seat.pose !== 'focused' && seat.pose !== 'attention') return [];
        return [{ key: `cap ${name}`, points: keycap(x + START + i * CELL, rowH) }];
      });
      if (apps.more?.pose === 'attention') {
        caps.push({ key: 'cap more', points: keycap(x + START + apps.apps.length * CELL, rowH) });
      }
      return [base, ...caps];
    });
  },
});

export default make;
