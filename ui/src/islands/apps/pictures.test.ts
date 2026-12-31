import { describe, expect, it } from 'vitest';
import type { AppWindow } from '$lib/contract/AppWindow';
import { arrange, over, previewsOf } from './pictures';

const window = (id: number, minimised = false): AppWindow => ({ id, title: '', active: false, minimised, attention: false });

describe('pictures of windows', () => {
  it('stay large while they fit in one row', () => {
    expect(arrange(1, 700)).toMatchObject({ columns: 1, width: 208, height: 117, count: 1, w: 224 });
    expect(arrange(3, 700)).toMatchObject({ columns: 3, width: 208 });
  });

  it('three get a little smaller before they leave a hole', () => {
    const at = arrange(3, 500);
    expect(at).toMatchObject({ columns: 3, width: 153 });
    expect(at.w).toBeLessThanOrEqual(500);
    expect(arrange(3, 400)).toMatchObject({ columns: 2, width: 156 });
  });

  it('get smaller and wrap when they do not', () => {
    expect(arrange(4, 700)).toMatchObject({ columns: 4, width: 162 });
    expect(arrange(2, 314)).toMatchObject({ columns: 2, width: 143 });
    expect(arrange(4, 540)).toMatchObject({ columns: 2, width: 156, count: 4 });
    expect(arrange(5, 700)).toMatchObject({ columns: 4, width: 156, count: 5 });
    expect(arrange(40, 700)).toMatchObject({ columns: 4, count: 12 });
    expect(arrange(2, 100)).toMatchObject({ columns: 1, count: 2 });
  });

  it('never get wider than their room, once one fits', () => {
    for (let room = 152; room < 1200; room += 7) {
      for (let n = 1; n < 20; n++) expect(arrange(n, room).w).toBeLessThanOrEqual(room);
    }
  });

  it('stand over their app, but stay on the island', () => {
    expect(over(300, 200, 0, 700)).toBe(200);
    expect(over(50, 200, 0, 700)).toBe(0);
    expect(over(680, 200, 0, 700)).toBe(500);
    expect(over(80, 200, 0, 150)).toBe(0);
  });

  it('are asked for in device pixels, without the minimised ones', () => {
    const at = { left: 10.4, top: 20, width: 100, height: 50 };
    expect(previewsOf([window(1), window(2, true), window(3)], (id) => (id === 3 ? undefined : at), 1.25)).toEqual([
      { window: 1, x: 13, y: 25, width: 125, height: 63 },
    ]);
  });
});
