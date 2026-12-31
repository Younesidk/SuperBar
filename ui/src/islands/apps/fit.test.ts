import { describe, expect, it } from 'vitest';
import type { AppItem } from '$lib/contract/AppItem';
import { fit, merged, sorted } from './fit';

const app = (key: string, windows = 0): AppItem => ({
  key,
  name: key,
  icon: null,
  pinned: true,
  windows: Array.from({ length: windows }, (_, id) => ({ id, title: '', active: false, minimised: false, attention: false })),
  badge: null,
  missing: false,
  hasFile: true,
});
const keys = (items: readonly AppItem[]) => items.map((i) => i.key).join('');

describe('fit', () => {
  const items = [app('a', 1), app('b'), app('c', 2), app('d'), app('e', 1)];

  it('shows everything when there is room', () => {
    expect(fit(items, 5)).toEqual({ shown: items, rest: [] });
  });

  it('keeps one cell for the rest, and puts closed apps there first', () => {
    const { shown, rest } = fit(items, 4);
    expect(keys(shown)).toBe('ace');
    expect(keys(rest)).toBe('bd');
  });

  it('gives up running apps from the end when it has to', () => {
    const { shown, rest } = fit(items, 3);
    expect(keys(shown)).toBe('ac');
    expect(keys(rest)).toBe('bde');
  });

  it('never leaves the row empty', () => {
    expect(fit(items, 0).shown).toHaveLength(1);
  });
});

describe('order', () => {
  it('sorts by the given keys and leaves newcomers at the end', () => {
    expect(keys(sorted([app('n'), app('a'), app('b')], ['b', 'a']))).toBe('ban');
  });

  it('puts the visible ones into their own places among the hidden', () => {
    expect(merged(['a', 'x', 'b', 'c', 'y'], ['c', 'a', 'b'])).toEqual(['c', 'x', 'a', 'b', 'y']);
  });
});
