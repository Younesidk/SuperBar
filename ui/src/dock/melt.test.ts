import { describe, expect, it } from 'vitest';
import type { Piece } from '../themes/contract';
import { Melt, type Form } from './melt';
import { spansAt } from './region';

const box = (key: string, x: number, w: number, lo: number, hi: number): Piece => ({
  key,
  points: [{ x, y: lo }, { x, y: hi }, { x: x + w, y: hi }, { x: x + w, y: lo }],
});
const at = (melt: Melt, t: number, x: number) =>
  melt.at(t).flatMap((points) => spansAt(points, x)).filter(([lo, hi]) => hi - lo > 0.3).sort((a, b) => a[0] - b[0]);

/** Two islands with a gap. */
const islands: Form = {
  pieces: [box('a', 100, 200, 10, 70), box('b', 320, 80, 10, 70)],
  stops: [{ id: 'a', x: 100, w: 200 }, { id: 'b', x: 320, w: 80 }],
};
/** One surface on the edge of the screen, wider than its islands. */
const tide: Form = {
  pieces: [box('tide', 60, 380, 0, 50)],
  stops: [{ id: 'a', x: 90, w: 220 }, { id: 'b', x: 310, w: 90 }],
};
/** A line with a bead on it. */
const string: Form = {
  pieces: [box('line', 100, 300, 38, 42), box('bead', 140, 40, 60, 90), box('bead 2', 340, 40, 20, 60)],
  stops: islands.stops,
};

describe('one dock turning into another', () => {
  it('starts as the old one and ends as the new one', () => {
    const melt = new Melt(islands, tide);
    for (const x of [101, 200, 299, 321, 399]) expect(at(melt, 0, x)).toEqual([[10, 70]]);
    for (const x of [99, 310, 401]) expect(at(melt, 0, x)).toEqual([]);
    for (const x of [61, 200, 311, 439]) expect(at(melt, 1, x)).toEqual([[0, 50]]);
    expect(at(melt, 1, 441)).toEqual([]);
  });

  it('moves every edge with its island', () => {
    const melt = new Melt(islands, tide);
    // Half way the first island is from 95 to 305, and the gap has closed to half its width and height.
    expect(at(melt, 0.5, 96)).toEqual([[5, 60]]);
    expect(at(melt, 0.5, 304)).toEqual([[5, 60]]);
    // Nothing was in the gap, so there the new surface comes up from the edge of the screen.
    expect(at(melt, 0.5, 310)).toEqual([[0, 25]]);
  });

  it('opens a hole where one surface becomes two, and closes it again', () => {
    const melt = new Melt(islands, string);
    expect(at(melt, 0, 160)).toEqual([[10, 51], [51, 70]].map(([lo, hi]) => [expect.closeTo(lo!, 5), expect.closeTo(hi!, 5)]));
    expect(at(melt, 1, 160)).toEqual([[38, 42], [60, 90]]);
    const back = new Melt(string, islands);
    expect(at(back, 1, 160).at(0)![0]).toBeCloseTo(10);
    expect(at(back, 1, 160).at(-1)![1]).toBeCloseTo(70);
  });

  it('can be turned round half way without a jump', () => {
    const melt = new Melt(islands, tide);
    const back = new Melt(melt.form(0.4), islands);
    for (const x of [99, 150, 298, 330, 398]) {
      const [then, now] = [at(melt, 0.4, x), at(back, 0, x)];
      expect(now.length).toBe(then.length);
      for (const [i, [lo, hi]] of now.entries()) {
        expect(lo).toBeCloseTo(then[i]![0], 0);
        expect(hi).toBeCloseTo(then[i]![1], 0);
      }
    }
    for (const x of [101, 200, 321]) expect(at(back, 1, x)).toEqual([[10, 70]]);
  });

  it('never turns inside out when the spring goes past its goal', () => {
    const melt = new Melt(tide, string);
    for (const points of melt.at(1.08)) for (const x of [150, 200, 350]) for (const [lo, hi] of spansAt(points, x)) expect(hi).toBeGreaterThanOrEqual(lo);
    for (const points of melt.at(1.08)) for (const { y } of points) expect(y).toBeGreaterThanOrEqual(0);
  });

  it('keeps the edges of the islands when it leaves columns out', () => {
    const melt = new Melt(islands, tide);
    const [first] = melt.at(0, 4);
    expect(Math.min(...first!.map((p) => p.x))).toBeLessThanOrEqual(100);
    expect(first!.length).toBeLessThan(melt.at(0)[0]!.length / 2);
  });

  it('has an answer for islands only one of them has, and for none at all', () => {
    const more: Form = { pieces: [...tide.pieces], stops: [...tide.stops, { id: 'c', x: 400, w: 40 }] };
    expect(at(new Melt(islands, more), 1, 420)).toEqual([[0, 50]]);
    const none: Form = { pieces: [], stops: [] };
    expect(at(new Melt(islands, none), 1, 200)).toEqual([]);
    expect(at(new Melt(none, islands), 1, 200)).toEqual([[10, 70]]);
  });
});
