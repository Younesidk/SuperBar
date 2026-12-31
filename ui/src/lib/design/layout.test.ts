import { describe, expect, it } from 'vitest';
import { MIN_GAP, layoutIslands, type IslandBox, type LayoutInput } from './layout';

const box = (id: string, w: number, zone?: IslandBox['zone']): IslandBox => ({ id, w, h: 56, zone });
const base: LayoutInput = {
  islands: [box('apps', 520), box('music', 280), box('battery', 180), box('system', 240)],
  viewport: 1920,
  gap: 12,
  margin: 16,
};

function check(input: LayoutInput) {
  const layout = layoutIslands(input);
  const rects = [...layout.rects.values()];
  for (const [i, rect] of rects.entries()) {
    expect(Number.isInteger(rect.x * (input.dpr ?? 1))).toBe(true);
    if (layout.overflow > 0) continue;
    expect(rect.x).toBeGreaterThanOrEqual(input.margin - 1);
    expect(rect.x + rect.w).toBeLessThanOrEqual(input.viewport - input.margin + 1);
    const next = rects[i + 1];
    if (next) expect(next.x - rect.x - rect.w).toBeGreaterThanOrEqual(MIN_GAP - 1);
  }
  return layout;
}

describe('at rest', () => {
  it('centres the row on the screen with equal gaps', () => {
    const rects = [...check(base).rects.values()];
    const first = rects[0]!;
    const last = rects.at(-1)!;
    expect(first.x + (last.x + last.w)).toBe(1920);
    for (let i = 1; i < rects.length; i++) expect(rects[i]!.x - rects[i - 1]!.x - rects[i - 1]!.w).toBe(12);
  });

  it('keeps left and right zones on their edges and the centre in the centre', () => {
    const { rects } = check({ ...base, islands: [box('music', 280, 'left'), box('apps', 520), box('system', 240, 'right')] });
    expect(rects.get('music')!.x).toBe(16);
    expect(rects.get('apps')!.x).toBe(700);
    expect(rects.get('system')!.x + 240).toBe(1904);
  });

  it('moves the centre zone aside rather than overlapping a wide side zone', () => {
    const { rects } = check({ ...base, islands: [box('apps', 1100, 'left'), box('music', 280), box('system', 240, 'right')] });
    expect(rects.get('music')!.x).toBe(16 + 1100 + 12);
  });
});

describe('with an open island', () => {
  it('grows an island to the right, so that what was clicked stays where it was', () => {
    const rest = check(base).rects;
    const open = check({ ...base, expanded: { id: 'music', w: 400, h: 420 } }).rects;
    expect(open.get('music')!.x).toBe(rest.get('music')!.x);
    expect(open.get('apps')).toEqual(rest.get('apps'));
    expect(open.get('battery')!.x).toBe(rest.get('battery')!.x + 120);
    expect(open.get('music')!.h).toBe(420);
  });

  it('grows edge islands inwards and leaves the rest alone when there is room', () => {
    const islands = [box('apps', 520, 'left'), box('music', 280), box('system', 240, 'right')];
    const rest = check({ ...base, islands }).rects;
    const open = check({ ...base, islands, expanded: { id: 'system', w: 440, h: 400 } }).rects;
    expect(open.get('system')!.x + 440).toBe(1904);
    expect(open.get('apps')).toEqual(rest.get('apps'));
    expect(open.get('music')).toEqual(rest.get('music'));
  });

  it('keeps everything on screen for every island at every width from full to narrow', () => {
    for (let viewport = 2560; viewport >= 1100; viewport -= 60)
      for (const { id } of base.islands)
        check({ ...base, viewport, expanded: { id, w: 460, h: 400 } });
  });
});

describe('when space runs out', () => {
  it('closes the gaps first', () => {
    const { rects, overflow } = check({ ...base, viewport: 1220 + 32 + 21 });
    const [a, b] = [...rects.values()];
    expect(b!.x - a!.x - a!.w).toBe(7);
    expect(overflow).toBe(0);
  });

  it('then reports what does not fit', () => {
    expect(check({ ...base, viewport: 1200 }).overflow).toBe(1220 + 3 * MIN_GAP - (1200 - 32));
  });

  it('keeps the opened island whole', () => {
    for (const { id } of base.islands) {
      const at = layoutIslands({ ...base, viewport: 1200, expanded: { id, w: 460, h: 400 } }).rects.get(id)!;
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x + at.w).toBeLessThanOrEqual(1200);
    }
  });

  it('accepts an empty dock', () => {
    expect(layoutIslands({ ...base, islands: [] })).toEqual({ rects: new Map(), overflow: 0 });
  });
});

it('lands on device pixels when scaled', () => {
  const { rects } = layoutIslands({ ...base, viewport: 1535, dpr: 1.25 });
  for (const rect of rects.values()) expect(rect.x * 1.25).toBeCloseTo(Math.round(rect.x * 1.25), 8);
});
