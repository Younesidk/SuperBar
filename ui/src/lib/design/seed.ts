import { FALLBACK_SEED, rgbToLch, type Seed } from './palette';

const BINS = 36;

/**
 * The wallpaper's colour: the hue most of its colourful pixels agree on.
 *
 * Colourful pixels count more than dull ones, so a black wallpaper with a small neon sign gives the
 * colour of the sign, and a photo of a beach gives the sand rather than an average of sand and sea.
 * Pass a small thumbnail (about 96 px wide is plenty). Grey wallpapers give `FALLBACK_SEED`.
 *
 * @param rgba 8-bit RGBA pixels, as from `CanvasRenderingContext2D.getImageData`
 */
export function seedFromPixels(rgba: ArrayLike<number>): Seed {
  const weight = new Float64Array(BINS);
  const chroma = new Float64Array(BINS);
  const x = new Float64Array(BINS);
  const y = new Float64Array(BINS);
  const count = Math.floor(rgba.length / 4);
  let total = 0;

  for (let i = 0; i < count; i++) {
    const r = rgba[i * 4]! / 255;
    const g = rgba[i * 4 + 1]! / 255;
    const b = rgba[i * 4 + 2]! / 255;
    const { l, c, h } = rgbToLch([r, g, b]);
    // Hue is noise in near-greys and in near-black.
    if (c < 0.025 || l < 0.12) continue;
    const w = c ** 1.5;
    const bin = Math.floor((h / 360) * BINS) % BINS;
    weight[bin]! += w;
    chroma[bin]! += w * c;
    x[bin]! += w * Math.cos((h * Math.PI) / 180);
    y[bin]! += w * Math.sin((h * Math.PI) / 180);
    total += w;
  }

  // Under a third of a percent of the picture at full colour: treat it as grey.
  if (count === 0 || total / count < 0.00025) return FALLBACK_SEED;

  // The busiest 30 degrees win: one bin and its neighbours.
  const around = (a: Float64Array, i: number) => a[(i + BINS - 1) % BINS]! + a[i]! + a[(i + 1) % BINS]!;
  let best = 0;
  for (let i = 1; i < BINS; i++) if (around(weight, i) > around(weight, best)) best = i;

  const hue = (Math.atan2(around(y, best), around(x, best)) * 180) / Math.PI;
  return { hue: Math.round((hue + 360) % 360), chroma: Number((around(chroma, best) / around(weight, best)).toFixed(3)) };
}
