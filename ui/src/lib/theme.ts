import { FALLBACK_SEED, palette, type Mode, type Seed } from '$design/palette';
import type { Settings } from './contract/Settings';
import type { ThemeState } from './contract/ThemeState';

export interface Look {
  readonly seed: Seed;
  readonly mode: Mode;
}

export function lookOf(settings: Settings, theme: ThemeState): Look {
  const { mode, colour } = settings.appearance;
  return {
    seed: colour.source === 'manual' ? { hue: colour.hue, chroma: colour.chroma } : seedOf(theme),
    mode: mode === 'system' ? (theme.windowsDark ? 'dark' : 'light') : mode,
  };
}

/** From this share of colour in the wallpaper on, the card takes on all of it. */
const FULL = 0.3;

/** A black wallpaper with a little pink in it should not make a pink dock, only a pink accent. */
export function seedOf({ wallpaper, coloured }: ThemeState): Seed {
  if (!wallpaper) return FALLBACK_SEED;
  return { ...wallpaper, tint: wallpaper.chroma * Math.min(1, coloured / FULL) };
}

const REMEMBERED = 'look';

/** Writes the colours onto the page. */
export function wear(look: Look): void {
  const root = document.documentElement;
  root.dataset.mode = look.mode;
  for (const [name, value] of Object.entries(palette(look.seed, look.mode))) root.style.setProperty(name, value);
  localStorage.setItem(REMEMBERED, JSON.stringify(look));
}

/** The colours of the last session, so the first frame is not in the default ones. */
export function wearRemembered(): void {
  try {
    const look = JSON.parse(localStorage.getItem(REMEMBERED) ?? '') as Look;
    if (Number.isFinite(look.seed.hue) && Number.isFinite(look.seed.chroma)) wear(look);
  } catch {
    // First start, or someone else's data. tokens.css has colours for that.
  }
}
