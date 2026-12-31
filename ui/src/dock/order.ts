import type { Place } from '$design/dock.svelte';
import type { Layout } from '$design/layout';

export type Arrangement = 'centre' | 'spread';

/** Everything in the middle, or apps and what stands before them on the left and the rest on the right. */
export function placesOf(ids: readonly string[], arrangement: Arrangement): Place[] {
  if (arrangement === 'centre') return ids.map((id) => ({ id, zone: 'center' }));
  const apps = ids.indexOf('apps');
  return ids.map((id, i) => ({ id, zone: i <= Math.max(0, apps) ? 'left' : 'right' }));
}

/**
 * The order while `id` is dragged with its left edge at `x`. A neighbour gives way once the dragged island covers its
 * middle. `arrange` says where the islands would stand, so this works for every arrangement.
 */
export function dragged(
  ids: readonly string[],
  id: string,
  x: number,
  arrange: (ids: readonly string[]) => Layout,
): string[] {
  const order = [...ids];
  for (let turns = 0; turns < ids.length; turns++) {
    const { rects } = arrange(order);
    const at = order.indexOf(id);
    const me = rects.get(id);
    if (at < 0 || !me) return order;
    const next = rects.get(order[at + 1] ?? '');
    const before = rects.get(order[at - 1] ?? '');
    let to = at;
    if (next && x > me.x && x + me.w > next.x + next.w / 2) to = at + 1;
    else if (before && x < me.x && x < before.x + before.w / 2) to = at - 1;
    if (to === at) return order;
    [order[at], order[to]] = [order[to]!, order[at]!];
  }
  return order;
}

/** The visible islands in their new order, put back among the ones that are not on the dock right now. */
export function mergeOrder(all: readonly string[], visible: readonly string[]): string[] {
  const moved = visible.filter((id) => all.includes(id));
  const set = new Set(moved);
  let next = 0;
  return all.map((id) => (set.has(id) ? moved[next++]! : id));
}
