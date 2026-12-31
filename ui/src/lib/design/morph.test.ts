import { describe, expect, it } from 'vitest';
import { clearOf, type Place } from './morph';

const box = (l: number, b: number, w = 10, h = 10): Place => ({ l, b, w, h });

describe('clearOf', () => {
  it('waits until a travelling element has passed', () => {
    // Moves 100 px to the right across a box at 40 to 50: free once its left edge is beyond 50.
    const clear = clearOf(box(40, 0), [{ a: box(0, 0), b: box(100, 0) }]);
    expect(clear).toBeGreaterThanOrEqual(0.45);
    expect(clear).toBeLessThanOrEqual(0.5);
  });

  it('does not wait for elements that never cross it', () => {
    expect(clearOf(box(40, 50), [{ a: box(0, 0), b: box(100, 0) }])).toBe(0);
  });

  it('does not wait for elements that come to rest on top of it', () => {
    expect(clearOf(box(95, -5, 30, 30), [{ a: box(0, 0), b: box(100, 0) }])).toBe(0);
  });

  it('waits for the last of several', () => {
    const slow = { a: box(0, 0), b: box(55, 0) };
    const quick = { a: box(0, 0), b: box(200, 0) };
    expect(clearOf(box(40, 0), [quick, slow])).toBeGreaterThan(clearOf(box(40, 0), [quick]));
  });
});
