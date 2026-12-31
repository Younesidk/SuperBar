import { loadBackend, type Backend } from './backend';
import type { DockState } from './contract/DockState';
import type { Settings } from './contract/Settings';
import type { Signal } from './contract/Signal';
import type { StateMessage } from './contract/StateMessage';
import type { ThemeState } from './contract/ThemeState';
import type { UpdateState } from './contract/UpdateState';

/** What Rust last said, one field per topic. Components read it; only messages from Rust write it. */
class AppState {
  settings = $state.raw<Settings>();
  theme = $state.raw<ThemeState>();
  dock = $state.raw<DockState>();
  update = $state.raw<UpdateState>();
  islands = $state.raw<Readonly<Record<string, unknown>>>({});

  #backend: Backend | undefined;
  readonly #listeners = new Set<(signal: Signal) => void>();

  get backend(): Backend {
    if (!this.#backend) throw new Error('The backend is used before `start`.');
    return this.#backend;
  }

  async start(): Promise<void> {
    this.#backend = await loadBackend();
    await this.#backend.connect((message) => this.#receive(message));
  }

  /** Runs `listener` for every signal until the returned function is called. */
  onSignal(listener: (signal: Signal) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #receive(message: StateMessage): void {
    switch (message.topic) {
      case 'settings':
        this.settings = message.value;
        break;
      case 'theme':
        this.theme = message.value;
        break;
      case 'dock':
        this.dock = message.value;
        break;
      case 'update':
        this.update = message.value;
        break;
      case 'island':
        this.islands = { ...this.islands, [message.value.id]: message.value.data };
        break;
      case 'signal':
        for (const listener of this.#listeners) listener(message.value);
        break;
    }
  }
}

export const app = new AppState();
