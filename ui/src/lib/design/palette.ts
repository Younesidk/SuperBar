/**
 * The dock's colours, derived from one hue and one chroma taken from the wallpaper.
 * All work happens in OKLCH; every result is an sRGB hex that has been measured, not assumed.
 */

export interface Seed {
  /** OKLCH hue in degrees. */
  readonly hue: number;
  /** OKLCH chroma, 0 to about 0.37. How colourful the wallpaper is. */
  readonly chroma: number;
  /** The same for the card itself. Less than `chroma` when only a small part of the wallpaper is colourful. */
  readonly tint?: number;
}

export type Mode = 'light' | 'dark';

export interface Lch {
  readonly l: number;
  readonly c: number;
  readonly h: number;
}

export type Rgb = readonly [number, number, number];

/** Used for grey wallpapers: a warm lichen, quiet enough to sit on anything. */
export const FALLBACK_SEED: Seed = { hue: 128, chroma: 0.05 };

// ---- OKLCH <-> sRGB -------------------------------------------------------------------------

const toLinearChannel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGammaChannel = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function lchToLinear({ l, c, h }: Lch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

export function rgbToLch(rgb: Rgb): Lch {
  const [r, g, b] = rgb.map(toLinearChannel) as unknown as Rgb;
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S;
  const a = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S;
  const bb = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S;
  const c = Math.hypot(a, bb);
  const h = c < 1e-5 ? 0 : ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360;
  return { l, c, h };
}

const inGamut = (rgb: Rgb) => rgb.every((v) => v >= -0.0002 && v <= 1.0002);

/** Lowers chroma until the colour exists in sRGB. Hue and lightness never move. */
export function fitGamut(colour: Lch): Lch {
  if (inGamut(lchToLinear(colour))) return colour;
  let lo = 0;
  let hi = colour.c;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(lchToLinear({ ...colour, c: mid }))) lo = mid;
    else hi = mid;
  }
  return { ...colour, c: lo };
}

/** OKLCH to 8-bit sRGB, gamut-mapped. */
export function lchToRgb(colour: Lch): Rgb {
  const linear = lchToLinear(fitGamut(colour));
  return linear.map((v) => Math.round(toGammaChannel(Math.min(1, Math.max(0, v))) * 255) / 255) as unknown as Rgb;
}

export const rgbToHex = (rgb: Rgb) =>
  `#${rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

export function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// ---- contrast ---------------------------------------------------------------------------------

export function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(toLinearChannel) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Moves lightness in `direction` until the colour reaches `ratio` on every background. */
function clampContrast(colour: Lch, backgrounds: readonly Rgb[], ratio: number, direction: 1 | -1): Rgb {
  for (let l = colour.l; l >= 0 && l <= 1; l += direction * 0.005) {
    const rgb = lchToRgb({ ...colour, l });
    if (backgrounds.every((bg) => contrast(rgb, bg) >= ratio)) return rgb;
  }
  return direction > 0 ? [1, 1, 1] : [0, 0, 0];
}

/** The lightness between `lo` and `hi` where this hue is most colourful. */
function liveliest(h: number, lo: number, hi: number, cap: number): Lch {
  let best: Lch = { l: (lo + hi) / 2, c: 0, h };
  for (let l = lo; l <= hi + 1e-9; l += 0.01) {
    const c = fitGamut({ l, c: cap, h }).c;
    // Near-ties go to the lighter one: it reads better as a graphic on a dark surface.
    if (c > best.c - 0.002) best = { l, c: Math.max(c, best.c), h };
  }
  return fitGamut(best);
}

// ---- the palette ------------------------------------------------------------------------------

export const CSS_VARS = [
  '--surface', '--surface-raised', '--seat', '--seat-active', '--seat-level', '--seat-warm', '--seat-low', '--low',
  '--ink', '--ink-soft', '--line',
  '--accent', '--accent-ink', '--accent-soft', '--accent-mid',
  '--ok', '--warn', '--danger', '--danger-ink',
  '--highlight', '--seat-shade', '--shadow', '--shadow-near', '--focus',
] as const;

export type CssVar = (typeof CSS_VARS)[number];
export type Palette = Record<CssVar, string>;

const wrap = (h: number) => ((h % 360) + 360) % 360;
/** Degrees between two hues, 0 to 180. */
export const apart = (a: number, b: number) => 180 - Math.abs(Math.abs(wrap(a) - wrap(b)) - 180);
/** Coral, crimson, orange: an app asks for you in the one that is least like the accent. */
const CALLS = [42, 12, 62];
export const callFor = (accent: number): number =>
  CALLS.find((hue) => apart(hue, accent) >= 40) ??
  CALLS.reduce((best, hue) => (apart(hue, accent) > apart(best, accent) ? hue : best));
const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const alpha = (rgb: Rgb, a: number) => `rgb(${rgb.map((v) => Math.round(v * 255)).join(' ')} / ${a})`;

export function palette(seed: Seed, mode: Mode): Palette {
  const h = wrap(seed.hue);
  const dark = mode === 'dark';

  // How strongly the wallpaper colours the material. A grey wallpaper leaves almost nothing.
  const material = seed.tint ?? seed.chroma;
  const tint = dark ? between(material * 0.45, 0.005, 0.046) : between(material * 0.3, 0.006, 0.032);
  // Dark pink and red read as brown. A little towards violet, and they are clean.
  const body = dark ? wrap(h - 28 * Math.max(0, 1 - apart(h, 4) / 50)) : h;
  const at = (l: number, k: number): Rgb => lchToRgb({ l, c: tint * k, h: body });

  const surface = dark ? at(0.325, 1) : at(0.952, 1);
  const raised = dark ? at(0.385, 1.15) : at(0.992, 0.3);
  const seat = dark ? at(0.205, 0.8) : at(0.85, 1.5);

  // The accent keeps some life even when the wallpaper has little.
  const cap = between(seed.chroma * 1.6, 0.085, 0.15);
  const base = dark ? liveliest(h, 0.74, 0.85, cap) : liveliest(h, 0.5, 0.6, cap);
  const accentInk = dark ? lchToRgb({ l: 0.2, c: Math.min(0.04, cap), h }) : lchToRgb({ l: 0.99, c: 0.008, h });
  const accent = dark
    ? clampContrast(base, [accentInk], 5.5, 1)
    : clampContrast(base, [accentInk, surface], 4.6, -1);

  // The filled seat: the accent, sunk most of the way back into the surface.
  const seatActive = dark
    ? lchToRgb({ l: 0.52, c: Math.min(base.c, 0.135), h })
    : lchToRgb({ l: 0.75, c: Math.min(base.c, 0.13), h });
  const accentSoft = dark
    ? lchToRgb({ l: 0.46, c: Math.min(base.c * 0.6, 0.075), h })
    : lchToRgb({ l: 0.82, c: Math.min(base.c * 0.6, 0.08), h });
  // Between the two: a figure that changes all the time, and running apps on the edge.
  const seatLevel = dark
    ? lchToRgb({ l: 0.4, c: Math.min(base.c * 0.65, 0.085), h })
    : lchToRgb({ l: 0.79, c: Math.min(base.c * 0.5, 0.07), h });
  const accentMid = dark
    ? lchToRgb({ l: 0.63, c: Math.min(base.c * 0.75, 0.1), h })
    : lchToRgb({ l: 0.665, c: Math.min(base.c * 0.8, 0.11), h });
  // Somebody asks for you: coral, unless the dock itself has nearly that colour. A graphic, never a ground for text.
  const call = callFor(h);
  const seatWarm = lchToRgb({ l: (dark ? 0.67 : 0.63) - (call === 12 ? 0.09 : 0), c: call === 12 ? 0.21 : 0.17, h: call });
  // Something runs out: amber. Bright on the edge, and as the filled part of a seat with text on it.
  const low = lchToRgb({ l: dark ? 0.82 : 0.77, c: 0.155, h: 80 });
  const seatLow = dark ? lchToRgb({ l: 0.545, c: 0.118, h: 70 }) : lchToRgb({ l: 0.8, c: 0.145, h: 82 });

  // Soft ink is for the quiet grounds only. On a filled seat, text is ink.
  const quiet = [surface, raised, seat];
  const toward = dark ? 1 : -1;
  const ink = clampContrast({ l: dark ? 0.965 : 0.235, c: dark ? 0.012 : tint * 1.1, h }, [...quiet, seatActive], 4.6, toward);
  const inkSoft = clampContrast({ l: dark ? 0.77 : 0.47, c: Math.min(tint * 1.1, 0.032), h }, quiet, 4.6, toward);
  const signal = (hue: number, c: number) =>
    clampContrast({ l: dark ? 0.8 : 0.52, c, h: hue }, [surface, raised, seat], 4.6, toward);

  const danger = signal(25, 0.15);
  const shade: Rgb = lchToRgb({ l: dark ? 0.08 : 0.28, c: tint * 0.8, h });

  return {
    '--surface': rgbToHex(surface),
    '--surface-raised': rgbToHex(raised),
    '--seat': rgbToHex(seat),
    '--seat-active': rgbToHex(seatActive),
    '--seat-level': rgbToHex(seatLevel),
    '--seat-warm': rgbToHex(seatWarm),
    '--seat-low': rgbToHex(seatLow),
    '--low': rgbToHex(low),
    '--ink': rgbToHex(ink),
    '--ink-soft': rgbToHex(inkSoft),
    '--line': alpha(ink, dark ? 0.13 : 0.14),
    '--accent': rgbToHex(accent),
    '--accent-ink': rgbToHex(accentInk),
    '--accent-soft': rgbToHex(accentSoft),
    '--accent-mid': rgbToHex(accentMid),
    '--ok': rgbToHex(signal(152, 0.13)),
    '--warn': rgbToHex(signal(68, 0.14)),
    '--danger': rgbToHex(danger),
    '--danger-ink': rgbToHex(clampContrast({ l: dark ? 0.2 : 0.99, c: 0.02, h: 25 }, [danger], 4.6, dark ? -1 : 1)),
    '--highlight': dark ? 'rgb(255 255 255 / 0.1)' : 'rgb(255 255 255 / 0.9)',
    '--seat-shade': alpha(shade, dark ? 0.4 : 0.18),
    '--shadow': alpha(shade, dark ? 0.5 : 0.26),
    '--shadow-near': alpha(shade, dark ? 0.4 : 0.18),
    '--focus': rgbToHex(ink),
  };
}
