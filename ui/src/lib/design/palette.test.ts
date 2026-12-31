import { describe, expect, it } from 'vitest';
import {
  CSS_VARS, FALLBACK_SEED, contrast, fitGamut, hexToRgb, lchToRgb, palette, rgbToHex, rgbToLch,
  type CssVar, type Mode,
  apart,
  callFor,
} from './palette';

const hues = Array.from({ length: 72 }, (_, i) => i * 5);
const chromas = [0, 0.02, 0.05, 0.1, 0.16, 0.22, 0.32];
const modes: Mode[] = ['light', 'dark'];

/** Every palette under test, built once. */
const everyPalette = modes.flatMap((mode) =>
  chromas.flatMap((chroma) => hues.map((hue) => ({ where: `${mode} h${hue} c${chroma}`, p: palette({ hue, chroma }, mode) }))),
);

/** Calls `check` for each of them, with a contrast helper. */
function everywhere(check: (ratio: (a: CssVar, b: CssVar) => number, where: string) => void): void {
  for (const { where, p } of everyPalette) check((a, b) => contrast(hexToRgb(p[a]), hexToRgb(p[b])), where);
}

describe('colour conversion', () => {
  it('matches the published OKLCH values of the sRGB primaries', () => {
    const red = rgbToLch([1, 0, 0]);
    expect(red.l).toBeCloseTo(0.628, 3);
    expect(red.c).toBeCloseTo(0.2577, 3);
    expect(red.h).toBeCloseTo(29.23, 1);
    const blue = rgbToLch([0, 0, 1]);
    expect(blue.l).toBeCloseTo(0.452, 3);
    expect(blue.h).toBeCloseTo(264.05, 1);
  });

  it('survives a round trip for every colour of a 6-step cube', () => {
    for (let r = 0; r <= 255; r += 51)
      for (let g = 0; g <= 255; g += 51)
        for (let b = 0; b <= 255; b += 51) {
          const hex = rgbToHex([r / 255, g / 255, b / 255]);
          expect(rgbToHex(lchToRgb(rgbToLch(hexToRgb(hex))))).toBe(hex);
        }
  });

  it('maps into the gamut without touching hue or lightness', () => {
    const wild = { l: 0.7, c: 0.4, h: 200 };
    const mapped = fitGamut(wild);
    expect(mapped.c).toBeLessThan(0.4);
    expect(mapped.l).toBe(0.7);
    expect(mapped.h).toBe(200);
  });
});

describe('contrast, for every hue in both modes', () => {
  it('keeps text readable on every surface', () => {
    everywhere((ratio, where) => {
      for (const ground of ['--surface', '--surface-raised', '--seat'] as const) {
        expect(ratio('--ink', ground), `ink on ${ground}, ${where}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio('--ink-soft', ground), `ink-soft on ${ground}, ${where}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio('--ink', '--seat-active'), `ink on --seat-active, ${where}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio('--ink', '--seat-level'), `ink on --seat-level, ${where}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio('--ink', '--seat-low'), `ink on --seat-low, ${where}`).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('keeps text readable on the accent, and the accent visible on the surface', () => {
    everywhere((ratio, where) => {
      expect(ratio('--accent-ink', '--accent'), where).toBeGreaterThanOrEqual(4.5);
      expect(ratio('--accent', '--surface'), where).toBeGreaterThanOrEqual(3);
      expect(ratio('--accent', '--seat'), where).toBeGreaterThanOrEqual(3);
    });
  });

  it('keeps the signal colours readable as text', () => {
    everywhere((ratio, where) => {
      for (const signal of ['--ok', '--warn', '--danger'] as const)
        for (const ground of ['--surface', '--surface-raised', '--seat'] as const)
          expect(ratio(signal, ground), `${signal} on ${ground}, ${where}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio('--danger-ink', '--danger'), where).toBeGreaterThanOrEqual(4.5);
      expect(ratio('--focus', '--surface'), where).toBeGreaterThanOrEqual(3);
    });
  });
});

describe('material', () => {
  it('tells the seats apart: empty, running, in front, asking', () => {
    everywhere((ratio, where) => {
      expect(ratio('--seat', '--surface'), `running, ${where}`).toBeGreaterThanOrEqual(1.28);
      expect(ratio('--seat-active', '--seat'), `in front of running, ${where}`).toBeGreaterThanOrEqual(1.28);
      expect(ratio('--seat-active', '--surface'), `in front, ${where}`).toBeGreaterThanOrEqual(1.7);
      expect(ratio('--seat-warm', '--seat'), `asking, ${where}`).toBeGreaterThanOrEqual(2.2);
      expect(ratio('--accent-soft', '--surface'), `edge, ${where}`).toBeGreaterThanOrEqual(1.35);
      expect(ratio('--accent-mid', '--accent-soft'), `running on the edge, ${where}`).toBeGreaterThanOrEqual(1.45);
      expect(ratio('--accent', '--accent-mid'), `in front on the edge, ${where}`).toBeGreaterThanOrEqual(1.3);
      expect(ratio('--seat-level', '--seat'), `level, ${where}`).toBeGreaterThanOrEqual(1.15);
    });
  });

  it('asks for you in a colour the dock does not already have', () => {
    for (let hue = 0; hue < 360; hue += 5) expect(apart(callFor(hue), hue), `accent at ${hue}`).toBeGreaterThanOrEqual(25);
    expect(callFor(205)).toBe(42);
  });

  it('sinks seats below the surface and raises raised sheets, in both modes', () => {
    for (const mode of modes) {
      const p = palette({ hue: 220, chroma: 0.12 }, mode);
      const l = (v: CssVar) => rgbToLch(hexToRgb(p[v])).l;
      expect(l('--seat')).toBeLessThan(l('--surface'));
      expect(l('--surface-raised')).toBeGreaterThan(l('--surface'));
    }
  });

  it('carries the wallpaper hue into the surface', () => {
    for (const hue of hues) {
      const surface = rgbToLch(hexToRgb(palette({ hue, chroma: 0.15 }, 'dark')['--surface']));
      const off = Math.abs(((surface.h - hue + 540) % 360) - 180);
      // Dark red and pink lean towards violet on purpose: straight, they are brown.
      expect(off).toBeLessThan(apart(hue, 4) < 50 ? 34 : 8);
      expect(surface.c).toBeLessThan(0.05);
    }
  });

  it('returns every variable, and treats hue as a circle', () => {
    expect(Object.keys(palette(FALLBACK_SEED, 'dark')).sort()).toEqual([...CSS_VARS].sort());
    expect(palette({ hue: 380, chroma: 0.1 }, 'dark')).toEqual(palette({ hue: 20, chroma: 0.1 }, 'dark'));
    expect(palette({ hue: -340, chroma: 0.1 }, 'light')).toEqual(palette({ hue: 20, chroma: 0.1 }, 'light'));
  });
});
