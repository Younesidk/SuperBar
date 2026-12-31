import type { Theme, ThemeEntry } from '../src/themes/contract';
import { loadTheme, themes } from '../src/themes';

/** Sketches: the same as a theme, in a folder of their own, and in no build. There are none now; twelve are in commit c8745a1. */
const sketches = import.meta.glob<ThemeEntry>('./sketches/*/index.ts', { eager: true, import: 'default' });

export const all: readonly ThemeEntry[] = [...themes.values(), ...Object.values(sketches).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))];

export async function load(entry: ThemeEntry): Promise<Theme> {
  if (themes.has(entry.id)) return loadTheme(entry.id);
  const options = Object.fromEntries((entry.options ?? []).map((option) => [option.key, option.initial]));
  return (await entry.load()).default(options);
}
