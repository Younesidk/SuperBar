import { describe, expect, it } from 'vitest';
import { FALLBACK_SEED, lchToRgb } from './palette';
import { seedFromPixels } from './seed';

/** A picture made of `[share, lightness, chroma, hue]` patches. */
function picture(...patches: [number, number, number, number][]): number[] {
  return patches.flatMap(([share, l, c, h]) => {
    const [r, g, b] = lchToRgb({ l, c, h });
    return Array.from({ length: Math.round(share * 5000) }, () => [r * 255, g * 255, b * 255, 255]).flat();
  });
}

describe('seedFromPixels', () => {
  it('finds a single hue', () => {
    const seed = seedFromPixels(picture([1, 0.6, 0.12, 200]));
    expect(Math.abs(seed.hue - 200)).toBeLessThanOrEqual(2);
    expect(seed.chroma).toBeCloseTo(0.12, 1);
  });

  it('takes the neon sign, not the black around it', () => {
    const seed = seedFromPixels(picture([0.98, 0.02, 0, 0], [0.013, 0.65, 0.25, 330], [0.007, 0.8, 0.15, 200]));
    expect(Math.abs(seed.hue - 330)).toBeLessThanOrEqual(3);
  });

  it('handles hues on both sides of zero', () => {
    const seed = seedFromPixels(picture([0.5, 0.6, 0.12, 356], [0.5, 0.6, 0.12, 5]));
    expect(Math.min(seed.hue, 360 - seed.hue)).toBeLessThanOrEqual(4);
  });

  it('falls back on grey, black and empty pictures', () => {
    expect(seedFromPixels(picture([1, 0.5, 0, 0]))).toBe(FALLBACK_SEED);
    expect(seedFromPixels(picture([1, 0.05, 0.01, 40]))).toBe(FALLBACK_SEED);
    expect(seedFromPixels([])).toBe(FALLBACK_SEED);
  });
});
