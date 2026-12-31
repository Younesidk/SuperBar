import type { Dock } from '$design/dock.svelte';
import type { Perch } from '../contract';
import { BOTTOM, DECK, LINES, STOREY, type Beside, type Span } from './stone';

const zoneOf = (dock: Dock, id: string) => dock.order.find((place) => place.id === id)?.zone ?? 'center';
/** The islands on the same side of the screen: they share one deck. */
const row = (dock: Dock, id: string) => {
  const zone = zoneOf(dock, id);
  return [...dock.layout.rects.values()].filter((rect) => zoneOf(dock, rect.id) === zone);
};

/** How far away the neighbours of an island are. */
export function besidesOf(dock: Dock, id: string): { readonly left: Beside; readonly right: Beside } {
  const all = row(dock, id);
  const at = all.findIndex((rect) => rect.id === id);
  const between = (i: number): Beside => {
    const [a, b] = [all[i], all[i + 1]];
    return a && b ? b.x - a.x - a.w : null;
  };
  return at < 0 ? { left: null, right: null } : { left: between(at - 1), right: between(at) };
}

/** The whole deck the apps belong to, from their left edge. */
function deckOf(dock: Dock): Span {
  const all = row(dock, 'apps');
  const at = dock.x('apps') ?? 0;
  return { from: Math.min(0, ...all.map((rect) => rect.x - at)), to: Math.max(0, ...all.map((rect) => rect.x + rect.w - at)) };
}

/** Every deck there is. Usually it is one, and three when the islands are spread over the screen. */
export function decksOf(dock: Dock): Span[] {
  const at = dock.x('apps') ?? 0;
  const zones = new Map<string, Span>();
  for (const { id, x, w } of dock.layout.rects.values()) {
    const known = zones.get(zoneOf(dock, id));
    const [from, to] = [x - at, x - at + w];
    zones.set(zoneOf(dock, id), { from: Math.min(from, known?.from ?? from), to: Math.max(to, known?.to ?? to) });
  }
  return [...zones.values()];
}

/** The most that may hang out beyond the last pier of a card. */
const OUT = 26;

/**
 * Where the card of an app stands: over the deck if it fits, on whole bays, and hanging out as far on the left as on the
 * right. The dock only knows the middle of the app and the edges of the screen.
 */
export function placed(dock: Dock, perch: Perch): Perch {
  const { w, anchor } = perch;
  const deck = deckOf(dock);
  const at = dock.x('apps') ?? 0;
  const [first, last] = [dock.side - at, dock.viewport - dock.side - at];
  const { from, to } = w <= deck.to - deck.from ? { from: Math.max(first, deck.from - OUT), to: Math.min(last, deck.to + OUT) } : { from: first, to: last };
  const wish = Math.max(from, Math.min(to - w, anchor.x + (anchor.w - w) / 2));
  let best = { x: Math.round(wish), cost: Infinity };
  for (const l of LINES) {
    if (l > anchor.x || l < anchor.x - w) continue;
    const r = LINES.findLast((line) => line <= l + w)!;
    if (r < anchor.x + anchor.w) continue;
    const rest = w - (r - l);
    const [least, most] = [Math.max(0, l + w - to), Math.min(rest, l - from)];
    if (least > most) continue;
    const x = Math.round(l - Math.max(least, Math.min(most, rest / 2)));
    const [left, right] = [l - x, rest - (l - x)];
    const cost = Math.abs(x - wish) + 2 * Math.max(0, left - OUT, right - OUT) + Math.abs(left - right);
    if (cost < best.cost) best = { x, cost };
  }
  return { ...perch, x: best.x, y: DECK + STOREY - BOTTOM };
}
