import { fitGamut, lchToRgb, palette, rgbToHex, type Mode, type Seed } from '$design/palette';

/** The strongest colour the slider reaches. Beyond it the palette caps everything anyway. */
export const MOST_CHROMA = 0.2;

export interface Preset {
  readonly name: string;
  readonly seed: Seed;
}

/** Spread around the wheel, each at the strength that suits it. */
export const presets: readonly Preset[] = [
  { name: 'Clay', seed: { hue: 40, chroma: 0.1 } },
  { name: 'Straw', seed: { hue: 88, chroma: 0.1 } },
  { name: 'Moss', seed: { hue: 135, chroma: 0.09 } },
  { name: 'Fjord', seed: { hue: 200, chroma: 0.08 } },
  { name: 'Dusk', seed: { hue: 265, chroma: 0.12 } },
  { name: 'Heather', seed: { hue: 320, chroma: 0.1 } },
  { name: 'Slate', seed: { hue: 240, chroma: 0.02 } },
];

export const samePlace = (a: Seed, b: Seed): boolean => Math.abs(a.hue - b.hue) < 0.5 && Math.abs(a.chroma - b.chroma) < 0.002;

const HUES = ['Pink', 'Red', 'Orange', 'Yellow', 'Olive', 'Green', 'Green', 'Teal', 'Blue', 'Blue', 'Violet', 'Purple'];
/** What a screen reader says instead of a number of degrees. */
export const hueName = (hue: number): string => HUES[Math.floor((((hue % 360) + 360) % 360) / 30)]!;

/** What the dock would light its edge with. The strips show these, not the pure hue, because this is what comes out. */
export const accentOf = (seed: Seed, mode: Mode): string => palette(seed, mode)['--accent'];

const HUE_CHIPS = 24;
const CHROMA_CHIPS = 12;

const chip = (hue: number, chroma: number, mode: Mode): string =>
  rgbToHex(lchToRgb(fitGamut({ l: mode === 'dark' ? 0.74 : 0.62, c: chroma, h: hue })));

/** Every hue at the chosen strength, as flat paper chips. Never quite grey, or there would be nothing to choose. */
export const hueStrip = (chroma: number, mode: Mode): string[] =>
  Array.from({ length: HUE_CHIPS }, (_, i) => chip((360 * (i + 0.5)) / HUE_CHIPS, Math.max(0.05, Math.min(0.15, chroma)), mode));

export const chromaStrip = (hue: number, mode: Mode): string[] =>
  Array.from({ length: CHROMA_CHIPS }, (_, i) => chip(hue, (MOST_CHROMA * (i + 0.5)) / CHROMA_CHIPS, mode));
