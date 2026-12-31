import type { Appearance } from '$lib/contract/Appearance';
import { app } from '$lib/state.svelte';
import { DEFAULT_THEME, loadTheme } from '.';
import type { Theme } from './contract';

/** The theme the settings ask for, once it is loaded. */
class Worn {
  #theme = $state.raw<Theme>();
  #asked = 0;

  get theme(): Theme {
    if (!this.#theme) throw new Error('The theme is used before `start`.');
    return this.#theme;
  }

  /** Before the first frame. From then on it follows the settings. */
  async start(): Promise<void> {
    await this.ask(app.settings?.appearance);
    $effect.root(() => {
      $effect(() => void this.ask(app.settings?.appearance));
    });
  }

  /** Whoever asks last gets it, however long the others take to load. */
  async ask(appearance: Appearance | undefined): Promise<void> {
    const mine = ++this.#asked;
    const id = appearance?.theme ?? DEFAULT_THEME;
    const theme = await loadTheme(id, appearance?.themeOptions?.[id]);
    if (mine === this.#asked) this.#theme = theme;
  }
}

export const worn = new Worn();
