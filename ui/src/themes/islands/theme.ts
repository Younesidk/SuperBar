import { springs } from '$design/spring';
import type { MakeTheme, Piece } from '../contract';
import AppMark from './AppMark.svelte';
import './islands.css';
import { CUT, EDGE } from './stock';
import Surface from './Surface.svelte';

const BOTTOM = 10;
const ROW = 56;

/** Card stock: every island is a sheet of card with a coloured sheet behind it. */
const make: MakeTheme = () => ({
  id: 'islands',
  geometry: {
    bottom: BOTTOM,
    row: ROW,
    above: EDGE,
    gap: 14,
    leastGap: 4,
    side: 16,
    grow: 'right',
    reserve: BOTTOM + ROW + EDGE + 6,
    away: 100,
    hit: 'box',
    shade: { side: 20, top: 12 },
    apps: { cell: 50, start: 60, end: 14, icon: 30, top: () => 0, corner: CUT + 2, card: 'row' },
  },
  motion: springs,
  Surface,
  AppMark,
  outline: ({ islands }) =>
    islands.map(({ id, x, w, h }): Piece => {
      const top = BOTTOM + h + EDGE;
      return {
        key: id,
        points: [
          { x, y: BOTTOM },
          { x, y: top },
          { x: x + w - CUT, y: top },
          { x: x + w, y: top - CUT },
          { x: x + w, y: BOTTOM },
        ],
      };
    }),
});

export default make;
