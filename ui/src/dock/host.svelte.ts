import type { Dock } from '$design/dock.svelte';
import { callFor } from '$design/palette';
import { app } from '$lib/state.svelte';
import { lookOf } from '$lib/theme';
import type { DockIntent } from '$lib/contract/DockIntent';
import type { UpdateIntent } from '$lib/contract/UpdateIntent';
import { islands } from '../islands';
import type { Host, MenuEntry } from '../islands/contract';

const PROBLEM_MS = 8000;

/** Connects one island to the app. */
export class IslandHost implements Host {
  readonly #id: string;
  readonly #dock: Dock;
  readonly #move: (by: -1 | 1) => void;
  #problem = $state.raw<string | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(id: string, dock: Dock, move: (by: -1 | 1) => void) {
    this.#id = id;
    this.#dock = dock;
    this.#move = move;
  }

  get suspended(): boolean {
    return app.dock?.suspended ?? false;
  }

  get call() {
    return callFor(app.settings && app.theme ? lookOf(app.settings, app.theme).seed.hue : 0);
  }
  get mode() {
    return app.settings && app.theme ? lookOf(app.settings, app.theme).mode : 'dark';
  }

  get problem(): string | null {
    return this.#problem;
  }

  get menu(): readonly MenuEntry[] {
    const at = this.#dock.order.findIndex((place) => place.id === this.#id);
    const dock = (intent: DockIntent) => () => this.dock(intent);
    const own: MenuEntry[] = [
      ...(at > 0 ? [{ label: 'Move island left', icon: 'chevron-left' as const, act: () => this.#move(-1), stays: true }] : []),
      ...(at < this.#dock.order.length - 1
        ? [{ label: 'Move island right', icon: 'chevron-right' as const, act: () => this.#move(1), stays: true }]
        : []),
      ...(islands.has(this.#id) && this.#id !== 'apps'
        ? [
            {
              label: 'Hide this island',
              icon: 'eye-off' as const,
              act: () => void app.backend.settings({ type: 'setIslandEnabled', id: this.#id, enabled: false }),
            },
          ]
        : []),
    ];
    return [
      ...own,
      ...(own.length > 0 ? (['line'] as const) : []),
      { label: 'Control Center', icon: 'palette', act: dock({ type: 'openControlCenter', section: null }) },
      // Only next to Start. The menus of the other islands open right under the pointer, and a second click there
      // must never quit anything.
      ...(this.#id === 'apps'
        ? ([
            { label: 'Task Manager', icon: 'pulse', act: dock({ type: 'openTaskManager' }) },
            ...(app.dock?.replacesTaskbar
              ? [{ label: 'Show the Windows taskbar', icon: 'window' as const, act: dock({ type: 'peekTaskbar' }) }]
              : []),
            { label: 'Quit SuperBar', icon: 'power', act: dock({ type: 'quit' }) },
          ] as const)
        : []),
    ];
  }

  async send(intent: unknown): Promise<void> {
    try {
      if (this.#id === 'update') app.backend.update(intent as UpdateIntent);
      else await app.backend.island(this.#id, intent);
      this.#say(null);
    } catch (error) {
      this.#say(typeof error === 'string' ? error : 'That did not work.');
      throw error;
    }
  }

  dock(intent: DockIntent): void {
    app.backend.dock(intent);
  }

  image(key: string): string {
    return app.backend.image(key);
  }

  option(key: string): unknown {
    const saved = app.settings?.islands.find((island) => island.id === this.#id)?.options[key];
    return saved ?? islands.get(this.#id)?.options?.find((option) => option.key === key)?.initial;
  }

  #say(problem: string | null): void {
    clearTimeout(this.#timer);
    this.#problem = problem;
    if (problem) this.#timer = setTimeout(() => (this.#problem = null), PROBLEM_MS);
  }
}
