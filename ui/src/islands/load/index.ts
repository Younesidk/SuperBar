import type { LoadIntent } from '$lib/contract/LoadIntent';
import type { LoadState } from '$lib/contract/LoadState';
import { defineIsland } from '../contract';
import Load from './Load.svelte';

export default defineIsland<LoadState, LoadIntent>({
  id: 'load',
  name: 'Processor and memory',
  about: 'How busy this PC is, and which apps weigh the most.',
  icon: 'cpu',
  component: Load,
  visible: () => true,
});
