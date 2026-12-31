import { describe, expect, it } from 'vitest';
import { Spring, bake, springs, toLinear, type SpringSpec } from './spring';

const specs: [string, SpringSpec][] = [
  ...Object.entries(springs),
  ['over-damped', { period: 250, ratio: 1.6 }],
  ['loose', { period: 250, ratio: 0.4 }],
];

describe.each(specs)('spring %s', (_, spec) => {
  it('starts where it is told and ends on the target', () => {
    const s = new Spring(spec, 12, 340, 0.5);
    expect(s.at(0)).toEqual({ position: 12, velocity: 0.5 });
    expect(s.at(5000).position).toBeCloseTo(340, 6);
    expect(s.at(5000).velocity).toBeCloseTo(0, 6);
  });

  it('reports a velocity that is the derivative of its position', () => {
    const s = new Spring(spec, 0, 100, -0.3);
    for (const t of [1, 20, 75, 160, 300]) {
      const h = 1e-3;
      const slope = (s.at(t + h).position - s.at(t - h).position) / (2 * h);
      expect(s.at(t).velocity).toBeCloseTo(slope, 5);
    }
  });

  it('stays within the tolerance after it has settled', () => {
    const s = new Spring(spec, 0, 1, 0.01);
    const end = s.settle(0.002);
    for (let t = end; t < end + 600; t += 3) expect(Math.abs(s.at(t).position - 1)).toBeLessThanOrEqual(0.0021);
  });
});

describe('interruption', () => {
  it('keeps position and velocity when the target changes', () => {
    const opening = new Spring(springs.open, 0, 1);
    const closing = opening.retarget(90, 0, springs.close);
    const before = opening.at(90);
    expect(closing.at(0)).toEqual(before);
    expect(closing.at(1).position).toBeGreaterThan(before.position);
    expect(closing.at(2000).position).toBeCloseTo(0, 6);
  });

  it('is linear: every distance follows the same progress, even after an interruption', () => {
    const p = new Spring(springs.open, 0, 1).retarget(70, 0, springs.close);
    const width = new Spring(springs.open, 280, 420).retarget(70, 280, springs.close);
    for (const t of [0, 30, 80, 200]) {
      expect(width.at(t).position).toBeCloseTo(280 + 140 * p.at(t).position, 8);
    }
  });
});

describe('timeAt', () => {
  it('finds the moment a value is passed', () => {
    const s = new Spring(springs.open, 0, 1);
    const t = s.timeAt(0.6);
    expect(s.at(t).position).toBeCloseTo(0.6, 3);
    expect(new Spring(springs.close, 0, 1).timeAt(1.2)).toBe(Infinity);
  });
});

describe('durations', () => {
  it('keeps every named spring inside 150 to 350 ms, judged at half a percent', () => {
    for (const spec of Object.values(springs)) {
      const ms = new Spring(spec, 0, 1).settle(0.005);
      expect(ms).toBeGreaterThanOrEqual(150);
      expect(ms).toBeLessThanOrEqual(350);
    }
  });
});

describe('easing', () => {
  /** What a browser does with a `linear()` easing. */
  const read = (easing: string, at: number) => {
    const stops = easing.slice(7, -1).split(',').map(Number);
    const i = Math.min(stops.length - 2, Math.floor(at * (stops.length - 1)));
    const f = at * (stops.length - 1) - i;
    return stops[i]! * (1 - f) + stops[i + 1]! * f;
  };

  it('stays within a pixel of the spring over 500 px, interrupted or not', () => {
    const opening = new Spring(springs.open, 56, 556);
    for (const s of [opening, opening.retarget(80, 56, springs.close), opening.retarget(150, 700)]) {
      const ms = s.settle(0.2);
      const easing = s.easing(ms);
      for (let t = 0; t < ms; t += 2.5) {
        const drawn = s.from + (s.to - s.from) * read(easing, t / ms);
        expect(Math.abs(drawn - s.at(t).position)).toBeLessThan(1);
      }
    }
  });

  it('exists when the layout changes there and back within one frame', () => {
    const rested = new Spring(springs.slide, 0, 100).retarget(2000, 140);
    const back = rested.retarget(0, rested.from);
    expect(back.from).toBe(back.to);
    expect(back.velocity).not.toBe(0);
    expect(() => back.easing(back.settle(0.2))).not.toThrow();
  });

  it('is shared by springs of the same pace', () => {
    const p = new Spring(springs.open, 0, 1).retarget(70, 0, springs.close);
    const w = new Spring(springs.open, 280, 420).retarget(70, 280, springs.close);
    expect(w.pace).toBeCloseTo(p.pace, 10);
    expect(w.easing(300)).toBe(p.easing(300));
  });
});

describe('baking', () => {
  it('includes both ends', () => {
    const samples = bake(300, (t) => t);
    expect(samples[0]).toBe(0);
    expect(samples.at(-1)).toBe(300);
    expect(samples.length).toBe(37);
  });

  it('writes a CSS easing that starts at 0 and ends at 1', () => {
    const { easing, duration } = toLinear(springs.nudge);
    expect(easing).toMatch(/^linear\(0, .*, 1\)$/);
    expect(duration).toBeLessThan(300);
  });
});
