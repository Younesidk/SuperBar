import type { Dock } from '$design/dock.svelte';
import { IslandHost } from '../../dock/host.svelte';

/** An island on show: it looks as it does on the dock, but its clock stands still and it asks for nothing. */
export class StillHost extends IslandHost {
  constructor(id: string, dock: Dock) {
    super(id, dock, () => {});
  }

  override get suspended(): boolean {
    return true;
  }

  override send(): Promise<void> {
    return Promise.resolve();
  }

  override dock(): void {}
}
