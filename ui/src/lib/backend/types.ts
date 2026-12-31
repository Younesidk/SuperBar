import type { DockIntent } from '$lib/contract/DockIntent';
import type { SettingsIntent } from '$lib/contract/SettingsIntent';
import type { StateMessage } from '$lib/contract/StateMessage';
import type { UpdateIntent } from '$lib/contract/UpdateIntent';

/** The other side: Rust in the app, invented data in a browser. */
export interface Backend {
  /** Calls `receive` with everything there is now, and then with every change. */
  connect(receive: (message: StateMessage) => void): Promise<void>;
  dock(intent: DockIntent): void;
  /** Rejects with a sentence for the user when the action failed. */
  island(id: string, intent: unknown): Promise<void>;
  /** Rejects with a sentence for the user when the action failed. */
  settings(intent: SettingsIntent): Promise<void>;
  update(intent: UpdateIntent): void;
  /** The first frame of this window is painted. */
  ready(): void;
  image(key: string): string;
}
