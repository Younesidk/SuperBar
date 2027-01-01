import { untrack } from 'svelte';
import { Dock } from '$design/dock.svelte';
import { app } from '$lib/state.svelte';
import { islands, update } from '../../islands';
import { worn } from '../../themes/worn.svelte';
import { spanOf } from '../appearance/Scene.svelte';

const NEWS = ['available', 'downloading', 'ready'];
/** Left and right of the dock, where the picture is about it and not about the screen. The buttons that move an island stand there. */
const AIR = 54;
/** Larger than life, but not a poster. */
const MOST = 1.25;

/** The islands that are switched on, in the order of the settings. */
export const enabled = (): string[] => app.settings!.islands.flatMap((island) => (island.enabled ? [island.id] : []));

/** Where one island stands in the picture. */
export interface Spot {
  /** In the dock's own pixels, from the left edge of its screen. */
  readonly x: number;
  readonly width: number;
}

/**
 * The user's own dock on their own screen, as it is at this moment, for a picture of it. Whoever shows more about it,
 * such as one island below the other, asks here where everything stands.
 */
export class MyDock {
  readonly dock = untrack(() => new Dock(worn.theme));
  /** Of the picture. 0 while there is none, because the window is too small for it. */
  room = $state(0);
  /** The page is there, so from now on the dock can be drawn whenever there is room for it. */
  ready = $state(false);
  readonly #ids: () => readonly string[];
  readonly #close: boolean;
  readonly #apps: (() => unknown) | undefined;

  /**
   * `ids`: the islands that are switched on, in order. `close`: as near as the dock allows instead of the whole screen.
   * `apps`: what stands on the apps island, for a page that knows it a moment before Rust does.
   */
  constructor(ids: () => readonly string[], { close = false, apps }: { close?: boolean; apps?: () => unknown } = {}) {
    this.#ids = ids;
    this.#close = close;
    this.#apps = apps;
  }

  readonly screen = $derived({
    width: app.dock?.width ?? 1920,
    taskbar: app.dock?.taskbarHeight ?? 48,
    arrangement: app.settings!.dock.arrangement,
  });

  /** The ones that are really there: an island with nothing to say is not. */
  readonly ids: readonly string[] = $derived.by(() => [
    ...this.#ids().filter((id) => {
      const data = app.islands[id];
      return data != null && islands.get(id)?.visible(data);
    }),
    ...(NEWS.includes(app.update?.phase.name ?? '') ? [update.id] : []),
  ]);

  readonly view = $derived.by(() => {
    const whole = { x: this.screen.width / 2, scale: this.room / this.screen.width };
    if (!this.#close || this.dock.layout.rects.size === 0) return whole;
    const { left, right } = spanOf(this.dock);
    return { x: (left + right) / 2, scale: Math.min(MOST, Math.max(0, this.room - 2 * AIR) / (right - left)) };
  });

  spotOf(id: string): Spot | null {
    const rect = this.dock.layout.rects.get(id);
    return rect && this.room > 0 ? { x: rect.x, width: rect.w } : null;
  }

  dataOf = (id: string): unknown => (id === update.id ? app.update : id === 'apps' && this.#apps ? this.#apps() : app.islands[id]);
}
