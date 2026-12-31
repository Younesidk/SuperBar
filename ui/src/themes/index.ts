import type { Theme, ThemeEntry, ThemeOptions } from './contract';

const found = import.meta.glob<ThemeEntry>('./*/index.ts', { eager: true, import: 'default' });

/** What everyone has who never chose, and what is worn when the chosen one is unknown or cannot be loaded. */
export const DEFAULT_THEME = 'islands';

/** Every theme there is, by id, in the order of the picker. */
export const themes: ReadonlyMap<string, ThemeEntry> = new Map(
  Object.values(found)
    .sort((a, b) => a.order - b.order)
    .map((entry) => [entry.id, entry]),
);

/** The chosen theme, or Islands for a name nobody knows. */
export const entryOf = (id: unknown): ThemeEntry => themes.get(String(id)) ?? themes.get(DEFAULT_THEME)!;

/** The options of a theme, with what was saved where that is one of the possible values. */
export function optionsOf(entry: ThemeEntry, saved: ThemeOptions = {}): ThemeOptions {
  return Object.fromEntries(
    (entry.options ?? []).map((option) => {
      const value = saved[option.key];
      const valid = option.kind === 'switch' ? typeof value === 'boolean' : option.choices.some((c) => c.value === value);
      return [option.key, valid ? value : option.initial];
    }),
  );
}

const made = new Map<string, Promise<Theme>>();

/** Loads a theme once and keeps it. One that cannot be loaded is Islands. */
export function loadTheme(id: unknown, saved?: ThemeOptions): Promise<Theme> {
  const entry = entryOf(id);
  const options = optionsOf(entry, saved);
  const key = `${entry.id} ${JSON.stringify(options)}`;
  let theme = made.get(key);
  if (!theme) {
    theme = entry.load().then(({ default: make }) => make(options));
    if (entry.id !== DEFAULT_THEME)
      theme = theme.catch((error: unknown) => {
        console.error(`the theme ${entry.id} could not be loaded`, error);
        made.delete(key);
        return loadTheme(DEFAULT_THEME);
      });
    made.set(key, theme);
  }
  return theme;
}
