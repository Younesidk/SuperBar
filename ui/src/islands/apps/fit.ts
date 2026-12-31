import type { AppItem } from '$lib/contract/AppItem';

/**
 * Which apps stand in the row when there is only room for `cells` of them, one of which then shows the rest.
 * Closed pins step aside first, from the end; what is running stays in sight as long as it can.
 */
export function fit(items: readonly AppItem[], cells: number): { shown: readonly AppItem[]; rest: readonly AppItem[] } {
  if (items.length <= cells) return { shown: items, rest: [] };
  let surplus = items.length - Math.max(1, cells - 1);
  const away = new Set<string>();
  for (const running of [false, true])
    for (let i = items.length - 1; i >= 0 && surplus > 0; i--) {
      const item = items[i]!;
      if (item.windows.length > 0 !== running) continue;
      away.add(item.key);
      surplus -= 1;
    }
  return { shown: items.filter((i) => !away.has(i.key)), rest: items.filter((i) => away.has(i.key)) };
}

/** `keys` first, in that order; anything new since then keeps its place at the end. */
export function sorted(items: readonly AppItem[], keys: readonly string[] | null): readonly AppItem[] {
  if (!keys) return items;
  const at = (item: AppItem) => {
    const index = keys.indexOf(item.key);
    return index < 0 ? keys.length : index;
  };
  return [...items].sort((a, b) => at(a) - at(b));
}

/** The order of all apps after the ones in sight were rearranged. Hidden ones keep their places. */
export function merged(all: readonly string[], shown: readonly string[]): string[] {
  const visible = new Set(shown);
  let next = 0;
  return all.map((key) => (visible.has(key) ? shown[next++]! : key));
}
