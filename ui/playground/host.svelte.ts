import type { Dock } from '$design/dock.svelte';
import { IslandHost } from '../src/dock/host.svelte';

/** Like on the real dock, except that nothing can be moved. */
export class SketchHost extends IslandHost {
  constructor(id: string, dock: Dock) {
    super(id, dock, () => {});
  }
}
