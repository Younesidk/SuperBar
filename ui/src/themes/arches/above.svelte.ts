import type { Reach } from '$design/dock.svelte';

/** The pictures of an app's windows, while they stand on the row. An outline is told about everything but them. */
export const above: { pictures: Reach | null } = $state({ pictures: null });
