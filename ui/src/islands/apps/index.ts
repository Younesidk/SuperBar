import type { AppsIntent } from '$lib/contract/AppsIntent';
import type { AppsState } from '$lib/contract/AppsState';
import { defineIsland } from '../contract';
import Apps from './Apps.svelte';

export default defineIsland<AppsState, AppsIntent>({
  id: 'apps',
  name: 'Apps',
  about: 'Start, your pinned apps and everything that is open.',
  icon: 'apps',
  component: Apps,
  visible: () => true,
});
