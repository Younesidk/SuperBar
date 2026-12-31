/*
 * Arches.
 * Silhouette: an aqueduct. One level deck from end to end, on round arches that the desktop shows through.
 * Structure: one building. An app is a bay with an arch, a widget a wall on a long low arch, and between two islands
 *            stands one more narrow arch.
 * Opening: a second storey. The deck of a widget is lifted on its piers, and high arches open on both sides of the card.
 *          For an app a row of smaller arches comes up out of the deck, as wide as its card, and out of them the card
 *          with everything on it. The arch of that app goes up into it.
 * App state: what the arch is filled with. Closed: a low wall. Running: walled up. In front: a taller arch. Several
 *            windows: a row of small arches on top, one for each. Asking: a keystone.
 * Motion: heavy. Up first, then to the sides, and nothing ever swings past its place.
 */
import type { DockView, MakeTheme, Piece } from '../contract';
import { above } from './above.svelte';
import AppMark from './AppMark.svelte';
import './arches.css';
import { perched, raise } from './passage';
import { appsOutline, BOTTOM, CELL, DECK, EDGE, END, GAP, LEAST_GAP, picturesOutline, ROW, START, STOREY, storeyOutline, topOf, UPPER_CROWN, widgetOutline, type Beside, type Span } from './stone';
import Surface from './Surface.svelte';

/** Everything that goes sideways goes at the same pace, or the deck between two islands would break. */
const ASIDE = { period: 245, ratio: 1 } as const;

/** From where to where the deck goes that this island is a part of. */
function deckAround(islands: DockView['islands'], i: number): Span {
  let [first, last] = [i, i];
  while (first > 0 && !/first|only/.test(islands[first]!.place)) first--;
  while (last < islands.length - 1 && !/last|only/.test(islands[last]!.place)) last++;
  return { from: islands[first]!.x, to: islands[last]!.x + islands[last]!.w };
}

const make: MakeTheme = () => ({
  id: 'arches',
  geometry: {
    bottom: BOTTOM, row: ROW, above: EDGE, gap: GAP, leastGap: LEAST_GAP, side: END.w + 2, grow: 'both', reserve: DECK + 28, away: 120,
    hit: 'outline', shade: { side: 2, top: 2 },
    apps: { cell: CELL, start: START, end: 0, icon: 30, top: topOf, corner: 0, card: { perch: STOREY } },
  },
  motion: {
    open: { up: { period: 225, ratio: 1 }, across: ASIDE },
    close: { up: { period: 285, ratio: 1 }, across: ASIDE },
    slide: ASIDE,
    nudge: { period: 220, ratio: 1 },
  },
  Surface,
  AppMark,
  passage: { play: raise, perched },
  // While a card comes and goes, its piers walk past its arches. So that there is window for them, a line inside of the
  // stone goes from the deck to the crowns of those arches, and what it sweeps over belongs to the dock until all is at rest.
  outline: ({ islands, apps }) =>
    islands.flatMap((island, i): Piece[] => {
      const { id, x, place, perch, open } = island;
      const between = (a: typeof island | undefined, b: typeof island | undefined): Beside => (a && b ? b.x - a.x - a.w : null);
      const left = place === 'first' || place === 'only' ? null : between(islands[i - 1], island);
      const right = place === 'last' || place === 'only' ? null : between(island, islands[i + 1]);
      if (id !== 'apps' || !apps) return [{ key: id, points: widgetOutline(island, left, right) }];
      const pieces = appsOutline(x, apps, open, left, right);
      const deck = deckAround(islands, i);
      const line = (from: number, to: number, y: number): Piece => ({ key: 'lift', points: [{ x: from, y }, { x: from, y: y + 1 }, { x: to, y: y + 1 }, { x: to, y }] });
      const { pictures } = above;
      if (!perch) return [...pieces, line(deck.from, deck.to, DECK - 2), ...(pictures ? picturesOutline(x + pictures.x, pictures.w, x, pictures.from - EDGE, DECK + pictures.h) : [])];
      const decks = islands.flatMap((other, k) => (other.place === 'first' || other.place === 'only' ? [deckAround(islands, k)] : []));
      const points = storeyOutline(perch.x - x, perch.w, perch.h, { x: perch.anchor.x - x }, decks.map(({ from, to }) => ({ from: from - x, to: to - x })));
      return [...pieces, { key: 'storey', points: points.map((p) => ({ x: p.x + x, y: p.y })) }, line(perch.x, perch.x + perch.w, UPPER_CROWN + 2)];
    }),
});

export default make;
