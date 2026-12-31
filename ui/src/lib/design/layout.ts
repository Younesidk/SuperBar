/**
 * Where every island sits. A pure function: sizes in, positions out. The dock animates from one
 * answer to the next, so nothing here knows about time.
 *
 * x runs from the left edge of the screen. Islands stand on a common baseline, so there is no y.
 */

export type Zone = 'left' | 'center' | 'right';

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface IslandBox extends Size {
  readonly id: string;
  /** Which part of the screen the island belongs to. Defaults to the layout's `anchor`. */
  readonly zone?: Zone;
}

export interface LayoutInput {
  /** In order, left to right within each zone. */
  readonly islands: readonly IslandBox[];
  /** Width of the screen. */
  readonly viewport: number;
  /** Space between neighbours. Negative: they overlap. */
  readonly gap: number;
  /** Neighbours come this close on a full dock, and never closer. */
  readonly leastGap?: number;
  /** Where the open island grows to. */
  readonly grow?: 'right' | 'both';
  /** Space kept free at both screen edges. */
  readonly margin: number;
  readonly anchor?: Zone;
  /** The open island and the size of its card. */
  readonly expanded?: (Size & { readonly id: string }) | null;
  /** Positions land on whole device pixels at this ratio. */
  readonly dpr?: number;
}

export interface IslandRect extends Size {
  readonly id: string;
  readonly x: number;
}

export interface Layout {
  readonly rects: ReadonlyMap<string, IslandRect>;
  /** Pixels that do not fit even with the smallest gaps. The apps island gives them up. */
  readonly overflow: number;
}

/** The smallest gap, unless a theme has its own. */
export const MIN_GAP = 4;

interface Slot {
  id: string;
  zone: Zone;
  x: number;
  w: number;
  h: number;
}

const ZONES: readonly Zone[] = ['left', 'center', 'right'];

/** Moves slots apart, starting from `pivot`, only as far as needed. */
function pushFrom(slots: Slot[], pivot: number, gap: number): void {
  for (let i = pivot + 1; i < slots.length; i++) {
    const before = slots[i - 1]!;
    slots[i]!.x = Math.max(slots[i]!.x, before.x + before.w + gap);
  }
  for (let i = pivot - 1; i >= 0; i--) {
    const after = slots[i + 1]!;
    slots[i]!.x = Math.min(slots[i]!.x, after.x - gap - slots[i]!.w);
  }
}

/** Brings everything back between the screen edges, keeping the gaps. */
function contain(slots: Slot[], lo: number, hi: number, gap: number): void {
  let edge = hi;
  for (let i = slots.length - 1; i >= 0; i--) {
    const slot = slots[i]!;
    slot.x = Math.min(slot.x, edge - slot.w);
    edge = slot.x - gap;
  }
  edge = lo;
  for (const slot of slots) {
    slot.x = Math.max(slot.x, edge);
    edge = slot.x + slot.w + gap;
  }
}

export function layoutIslands(input: LayoutInput): Layout {
  const { islands, viewport, margin, anchor = 'center', expanded, leastGap = MIN_GAP, grow = 'right', dpr = 1 } = input;
  const lo = margin;
  const hi = viewport - margin;

  const slots: Slot[] = ZONES.flatMap((zone) =>
    islands
      .filter((island) => (island.zone ?? anchor) === zone)
      .map((island) => ({ id: island.id, zone, x: 0, w: island.w, h: island.h })),
  );
  if (slots.length === 0) return { rects: new Map(), overflow: 0 };

  const widthOf = (slot: Slot) => (slot.id === expanded?.id ? expanded.w : slot.w);
  const needed = slots.reduce((sum, slot) => sum + widthOf(slot), 0);
  const free = hi - lo - needed;
  const joints = Math.max(1, slots.length - 1);
  const gap = Math.max(leastGap, Math.min(input.gap, free / joints));
  const overflow = Math.max(0, Math.ceil(needed + leastGap * (slots.length - 1) - (hi - lo)));

  // 1. The dock at rest: each zone packed against its own side.
  for (const zone of ZONES) {
    const group = slots.filter((slot) => slot.zone === zone);
    const width = group.reduce((sum, slot) => sum + slot.w, 0) + gap * Math.max(0, group.length - 1);
    let x = zone === 'left' ? lo : zone === 'right' ? hi - width : (viewport - width) / 2;
    for (const slot of group) {
      slot.x = x;
      x += slot.w + gap;
    }
  }
  contain(slots, lo, hi, gap);

  // 2. The open island grows from its own place; the others give way, no further than they must.
  const pivot = expanded ? slots.findIndex((slot) => slot.id === expanded.id) : -1;
  if (expanded && pivot >= 0) {
    const slot = slots[pivot]!;
    const grown = expanded.w - slot.w;
    // To the right, so that everything left of it stays under the hand; `contain` moves it back where there is no room.
    const share = grow === 'both' ? 0.5 : slot.zone === 'right' ? 1 : 0;
    slot.x = Math.max(lo, Math.min(hi - expanded.w, slot.x - grown * share));
    slot.w = expanded.w;
    slot.h = expanded.h;
    pushFrom(slots, pivot, gap);
    contain(slots, lo, hi, gap);
    // Too much for this screen: whatever has to give way, it is not what was just opened.
    const hidden = Math.max(0, slot.x + slot.w - hi);
    for (const other of slots) other.x -= hidden;
  }

  const snap = (v: number) => Math.round(v * dpr) / dpr;
  return {
    rects: new Map(slots.map(({ id, x, w, h }) => [id, { id, x: snap(x), w, h }])),
    overflow,
  };
}
