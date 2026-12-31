import { describe, expect, it } from 'vitest';
import { layoutIslands } from '$design/layout';
import { dragged, mergeOrder, placesOf, type Arrangement } from './order';

const widths: Record<string, number> = { apps: 500, music: 240, battery: 170, system: 260 };
const arrange = (arrangement: Arrangement) => (ids: readonly string[]) =>
  layoutIslands({
    viewport: 1920,
    gap: 14,
    margin: 16,
    islands: placesOf(ids, arrangement).map(({ id, zone }) => ({ id, zone, w: widths[id]!, h: 56 })),
  });
const ids = ['apps', 'music', 'battery', 'system'];

describe('dragging an island', () => {
  it.each(['centre', 'spread'] as const)('changes nothing while it stays in its place (%s)', (kind) => {
    const { rects } = arrange(kind)(ids);
    for (const id of ids) expect(dragged(ids, id, rects.get(id)!.x, arrange(kind))).toEqual(ids);
  });

  it('trades places once it covers the middle of its neighbour', () => {
    const { rects } = arrange('centre')(ids);
    const middle = rects.get('battery')!.x + 85;
    expect(dragged(ids, 'music', middle - 240 - 2, arrange('centre'))).toEqual(ids);
    expect(dragged(ids, 'music', middle - 240 + 2, arrange('centre'))).toEqual(['apps', 'battery', 'music', 'system']);
  });

  it('goes all the way in one move of a fast hand', () => {
    expect(dragged(ids, 'system', 0, arrange('centre'))[0]).toBe('system');
    expect(dragged(ids, 'apps', 1600, arrange('spread')).at(-1)).toBe('apps');
  });

  it('is stable: the result, dragged to the same place again, stays the same', () => {
    for (const kind of ['centre', 'spread'] as const)
      for (const id of ids)
        for (let x = 0; x < 1900; x += 37) {
          const once = dragged(ids, id, x, arrange(kind));
          expect(dragged(once, id, x, arrange(kind)), `${kind} ${id} at ${x}`).toEqual(once);
        }
  });
});

describe('order in the settings', () => {
  it('keeps islands that are not visible where they were', () => {
    expect(mergeOrder(['apps', 'music', 'battery', 'system'], ['system', 'apps', 'battery'])).toEqual([
      'system', 'music', 'apps', 'battery',
    ]);
  });

  it('ignores islands the settings do not know', () => {
    expect(mergeOrder(['apps', 'system'], ['update', 'system', 'apps'])).toEqual(['system', 'apps']);
  });

  it('puts apps and what is before them on the left when spread out', () => {
    expect(placesOf(['music', 'apps', 'system'], 'spread').map((p) => p.zone)).toEqual(['left', 'left', 'right']);
  });
});
