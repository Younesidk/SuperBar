/*
 * Skyline.
 * Silhouette: a city. Every app a narrow house with a roof of its own, every widget a building with a purpose.
 * Structure: houses side by side with streets between them, then a cinema, silos, a factory, a town hall with its clock
 *            tower. All of them stand on the edge of the screen.
 * Opening: construction. The building goes up and then grows wide, and what is on the card comes up with it. The card
 *          of an app is built in under the roof of its house, which rides up on it.
 * App state: height and light. Closed is low and dark, running a floor higher with a lit window for every open one,
 *            in front a tower with its door open, asking a house in another colour with a mast and a lamp.
 * Motion: heavy and exact, like a lift. No bounce.
 */
import type { MakeTheme, Piece, Point } from '../contract';
import AppMark from './AppMark.svelte';
import { built, shapesOf, type Growth } from './buildings';
import { CARRY, CELL, mastAt, ROOF, roofOf, ROW, START, STREET, topFloor, wallsOf, widthOf, type Kind } from './city';
import { perched, widget } from './passage';
import './skyline.css';
import type { Seat } from '../../islands/apps/seat';
import Surface from './Surface.svelte';

const NOBODY: Seat = { pose: 'closed', segments: [] };
const at = (points: readonly Point[], x: number, y: number): Point[] => points.map((p) => ({ x: p.x + x, y: Math.max(0, p.y + y) }));

/** One house, and its mast when somebody asks. `foot` is where its walls begin, for the top floor that rides on a card. */
function house(name: string, kind: Kind, seat: Seat, x: number, walls: number, foot = 0, key = name): Piece[] {
  const w = widthOf(kind);
  const pieces: Piece[] = [{ key, points: at([{ x: 0, y: foot - walls }, ...roofOf(kind, name).edge, { x: w, y: foot - walls }], x, walls) }];
  if (seat.pose === 'attention') pieces.push({ key: `${key} mast`, apart: true, points: mastAt(x + w / 2, walls + 8) });
  return pieces;
}

const make: MakeTheme = () => ({
  id: 'skyline',
  geometry: {
    bottom: 0,
    row: ROW,
    above: 0,
    gap: 12,
    leastGap: 5,
    side: 14,
    grow: 'right',
    reserve: 102,
    away: 112,
    hit: 'outline',
    shade: { side: 1, top: 4 },
    apps: {
      cell: CELL,
      start: START,
      end: 0,
      icon: 30,
      top: (seat, index) => wallsOf(index < 0 ? 'start' : 'app', seat) + ROOF - ROW,
      corner: 0,
      card: { perch: CARRY - ROOF },
    },
  },
  motion: {
    open: { up: { period: 240, ratio: 1 }, across: { period: 320, ratio: 1 } },
    close: { across: { period: 180, ratio: 1 }, up: { period: 290, ratio: 1 } },
    slide: { period: 260, ratio: 1 },
    nudge: { period: 180, ratio: 1 },
  },
  Surface,
  AppMark,
  passage: { play: widget, perched },
  outline: ({ islands, apps }) =>
    islands.flatMap(({ id, x, w, h, rest, perch, open, face, message }): Piece[] => {
      if (id !== 'apps') {
        const growth: Growth = { id, face, rest, card: open ? { w, h } : { w: 0, h: 0 } };
        return shapesOf(growth, { w, h }, message).map((points, i) => ({ key: i === 0 ? id : `${id} ${i}`, points: at(points, x, 0) }));
      }
      if (!apps) return [];
      const all = [
        { name: 'start', kind: 'start' as Kind, seat: NOBODY, l: x },
        ...apps.apps.map(({ name, seat }, i) => ({ name, kind: 'app' as Kind, seat, l: x + START + i * CELL })),
        ...(apps.more ? [{ name: 'more', kind: 'more' as Kind, seat: apps.more, l: x + START + apps.apps.length * CELL }] : []),
      ];
      return all.flatMap(({ name, kind, seat, l }, i): Piece[] => {
        const held = apps.drag !== null && i - 1 === apps.drag.index;
        const left = (held ? x + START + apps.drag!.x : l) + STREET / 2;
        const walls = wallsOf(kind, seat) + (held ? 6 : 0);
        if (!perch || Math.abs(perch.anchor.x - l) > 1) return house(name, kind, seat, left, walls);
        // The card stands on this one, and the roof on the card.
        const top = topFloor(seat);
        const { head } = built({ w: perch.w, h: perch.h, anchor: { x: perch.anchor.x - perch.x, w: perch.anchor.w }, top, moving: false }, perch);
        const roof = perch.y + head.b + head.h;
        return [
          { key: name, points: at([{ x: 0, y: 0 }, { x: 0, y: walls + CARRY - 8 }, { x: -10, y: walls + CARRY }, { x: widthOf(kind) + 10, y: walls + CARRY }, { x: widthOf(kind), y: walls + CARRY - 8 }, { x: widthOf(kind), y: 0 }], left, 0) },
          { key: 'card', points: at([{ x: 0, y: 0 }, { x: 0, y: perch.h }, { x: perch.w, y: perch.h }, { x: perch.w, y: 0 }], perch.x, perch.y) },
          ...house(name, kind, seat, perch.x + head.l, roof, perch.y + perch.h - 2, `${name} roof`),
        ];
      });
    }),
});

export default make;
