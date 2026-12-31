/** Things in a row, in order, each with its width. */
export interface Slot {
  readonly id: string;
  readonly w: number;
}

/** Left edges of a row that starts at 0. */
export function edges(slots: readonly Slot[], gap: number): Map<string, number> {
  const at = new Map<string, number>();
  let x = 0;
  for (const { id, w } of slots) {
    at.set(id, x);
    x += w + gap;
  }
  return at;
}

/**
 * The order while `id` is dragged and its left edge is at `x`, in the same coordinates as `edges`.
 *
 * A neighbour gives way when the dragged one covers its middle, seen from the side it comes from. Wide and narrow
 * things can then trade places without flickering back and forth under a hand that stands still.
 */
export function reorder<T extends Slot>(slots: readonly T[], id: string, x: number, gap: number): T[] {
  const order = [...slots];
  let index = order.findIndex((slot) => slot.id === id);
  if (index < 0) return order;
  const dragged = order[index]!;
  for (;;) {
    const at = edges(order, gap);
    const next = order[index + 1];
    const before = order[index - 1];
    if (next && x + dragged.w > at.get(next.id)! + next.w / 2 && x > at.get(id)!) {
      order.splice(index, 2, next, dragged);
      index += 1;
    } else if (before && x < at.get(before.id)! + before.w / 2 && x < at.get(id)!) {
      order.splice(index - 1, 2, dragged, before);
      index -= 1;
    } else return order;
  }
}

/** One step with the keyboard. Stays put at the ends. */
export function step<T extends { readonly id: string }>(slots: readonly T[], id: string, by: -1 | 1): T[] {
  const order = [...slots];
  const from = order.findIndex((slot) => slot.id === id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= order.length) return order;
  [order[from], order[to]] = [order[to]!, order[from]!];
  return order;
}
