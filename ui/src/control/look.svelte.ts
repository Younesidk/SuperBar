import { seedOf } from '$lib/theme';
import { FALLBACK_SEED, lchToRgb, rgbToHex, type Mode, type Seed } from '$design/palette';
import type { Appearance } from '$lib/contract/Appearance';
import type { Settings } from '$lib/contract/Settings';
import { Pending } from '$lib/pending.svelte';
import { app } from '$lib/state.svelte';
import { lookOf, type Look } from '$lib/theme';
import { change } from './change.svelte';

const pending = new Pending<Appearance>((appearance) => change({ type: 'setAppearance', appearance }));

/**
 * What SuperBar looks like, including what the hand changed a moment ago. Section and window read the same value, so
 * a colour never runs ahead of the page that shows it.
 */
export const look = {
  get appearance(): Appearance {
    return pending.over((app.settings as Settings).appearance);
  },
  get now(): Look | null {
    return app.settings && app.theme ? lookOf({ ...app.settings, appearance: this.appearance }, app.theme) : null;
  },
  get wallpaper(): Seed {
    return app.theme ? seedOf(app.theme) : FALLBACK_SEED;
  },
  set(patch: Partial<Appearance>): void {
    pending.set({ ...this.appearance, ...patch });
  },
};

const TONES = {
  light: { '--sky': [0.9, 0.5], '--sun': [0.95, 0.3], '--hill-far': [0.83, 0.75], '--hill-mid': [0.76, 0.95], '--hill-near': [0.68, 1.05] },
  dark: { '--sky': [0.36, 0.55], '--sun': [0.52, 0.5], '--hill-far': [0.31, 0.6], '--hill-mid': [0.26, 0.6], '--hill-near': [0.2, 0.55] },
} as const;

/**
 * A desktop cut out of paper, in the hue of the real wallpaper. It keeps that hue when the dock gets a colour of its
 * own, because the real wallpaper does too.
 */
export function deskColours(wallpaper: Seed, mode: Mode): Record<string, string> {
  return Object.fromEntries(
    Object.entries(TONES[mode]).map(([name, [l, k]]) => [
      name,
      rgbToHex(lchToRgb({ l, c: Math.min(0.11, wallpaper.chroma) * k, h: wallpaper.hue })),
    ]),
  );
}
