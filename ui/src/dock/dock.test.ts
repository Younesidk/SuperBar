import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoHide } from './autohide.svelte';
import { atRest, sameRegion, settleTime, spansAt, sweep, trace, type Part } from './region';
import { springs } from '$design/spring';

const stage = { width: 1920, height: 680, geometry: { bottom: 12, shade: { side: 20, top: 12 } } };
const region = (parts: readonly Part[]) => atRest(parts, stage);

describe('region of boxes', () => {
  it('reaches from the shadow above an island down to the screen edge', () => {
    expect(region([{ key: 'a', x: 100, w: 200, h: 56 }])).toEqual([{ x: 80, y: 600, width: 240, height: 80 }]);
  });
  it('stays inside the window and skips what is not there', () => {
    expect(region([{ key: 'a', x: 0, w: 50, h: 900 }, { key: 'b', x: 2000, w: 80, h: 56 }])).toEqual([{ x: 0, y: 0, width: 70, height: 680 }]);
  });
  it('covers every step of a movement', () => {
    const before = [{ key: 'music', x: 800, w: 220, h: 56 }, { key: 'old', x: 100, w: 60, h: 56 }];
    const after = [{ key: 'music', x: 730, w: 360, h: 420 }, { key: 'new', x: 1200, w: 90, h: 56 }];
    const [old, music, fresh] = sweep([before, after], stage);
    expect(music).toEqual({ x: 702, y: 680 - 12 - 428 - 12, width: 416, height: 452 });
    expect(old!.x).toBeLessThanOrEqual(80);
    expect(fresh!.x + fresh!.width).toBeGreaterThanOrEqual(1310);
  });
  it('remembers where a card came from when its row changes on the way', () => {
    const card = [{ key: 'music', x: 480, w: 600, h: 240 }];
    const [music] = sweep([card, [{ key: 'music', x: 670, w: 270, h: 61 }], [{ key: 'music', x: 692, w: 246, h: 61 }]], stage);
    expect(music!.height).toBeGreaterThanOrEqual(252);
    expect(music!.x).toBeLessThanOrEqual(460);
  });
  it('knows when nothing changed', () => {
    const one = region([{ key: 'a', x: 100, w: 200, h: 56 }]);
    expect(sameRegion(one, structuredClone(one))).toBe(true);
    expect(sameRegion(one, [])).toBe(false);
  });
});

describe('region of outlines', () => {
  const thin = { width: 1920, height: 680, geometry: { bottom: 10, shade: { side: 0, top: 0 } } };
  const stone = (x: number, r: number): Part => {
    const points = Array.from({ length: 48 }, (_, i) => ({ x: x + r + r * Math.cos((i * Math.PI) / 24), y: 10 + r + r * Math.sin((i * Math.PI) / 24) }));
    return { key: `stone ${x}`, x, w: 2 * r, h: 2 * r, points };
  };
  const covers = (rects: ReturnType<typeof sweep>, x: number, y: number) =>
    rects.some((r) => x >= r.x && x < r.x + r.width && 680 - y > r.y && 680 - y <= r.y + r.height);

  it('finds what a shape covers', () => {
    expect(spansAt([{ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 }], 5)).toEqual([[0, 5]]);
    expect(trace([[{ x: 10, y: 0 }, { x: 10, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 0 }]], thin)).toEqual([[10, 60, 0, 40]]);
  });
  it('follows a round stone closely and leaves the gap to the next one to the desktop', () => {
    const rects = atRest([stone(100, 28), stone(170, 28)], thin);
    expect(covers(rects, 128, 60)).toBe(true);
    expect(covers(rects, 102, 64)).toBe(false);
    expect(covers(rects, 163, 40)).toBe(false);
    expect(covers(rects, 128, 1)).toBe(true);
  });
  it('covers a stone on its way and nothing far from it', () => {
    const [a, b] = [stone(100, 28), { ...stone(300, 28), key: 'stone 100' }];
    const rects = sweep([[a], [b]], thin);
    for (let x = 110; x < 340; x += 10) expect(covers(rects, x, 38)).toBe(true);
    expect(covers(rects, 60, 38)).toBe(false);
    expect(covers(rects, 400, 38)).toBe(false);
  });
  it('gives every movement the time it needs', () => {
    expect(settleTime(springs)).toBeGreaterThan(400);
    expect(settleTime(springs)).toBeLessThan(560);
  });
});

describe('auto-hide', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never hides while it is off', () => {
    const dock = new AutoHide();
    dock.pointer(true);
    dock.pointer(false);
    vi.advanceTimersByTime(10_000);
    expect(dock.shown).toBe(true);
  });
  it('hides after the mouse left and comes back at the edge', () => {
    const dock = new AutoHide();
    dock.enable(true);
    vi.advanceTimersByTime(1000);
    expect(dock.shown).toBe(false);
    dock.pointer(true);
    vi.advanceTimersByTime(80);
    expect(dock.shown).toBe(true);
    dock.pointer(false);
    vi.advanceTimersByTime(499);
    expect(dock.shown).toBe(true);
    vi.advanceTimersByTime(1);
    expect(dock.shown).toBe(false);
  });
  it('ignores a mouse that only passes the edge', () => {
    const dock = new AutoHide();
    dock.enable(true);
    vi.advanceTimersByTime(1000);
    dock.pointer(true);
    vi.advanceTimersByTime(40);
    dock.pointer(false);
    vi.advanceTimersByTime(1000);
    expect(dock.shown).toBe(false);
  });
  it('stays while an island is open, and appears at once for the keyboard', () => {
    const dock = new AutoHide();
    dock.enable(true);
    vi.advanceTimersByTime(1000);
    dock.hold('keyboard', true);
    expect(dock.shown).toBe(true);
    dock.hold('open', true);
    dock.hold('keyboard', false);
    vi.advanceTimersByTime(5000);
    expect(dock.shown).toBe(true);
    dock.hold('open', false);
    vi.advanceTimersByTime(500);
    expect(dock.shown).toBe(false);
  });
  it('comes back when it is switched off', () => {
    const dock = new AutoHide();
    dock.enable(true);
    vi.advanceTimersByTime(1000);
    dock.enable(false);
    expect(dock.shown).toBe(true);
  });
});
