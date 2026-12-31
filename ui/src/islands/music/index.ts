import type { MusicIntent } from '$lib/contract/MusicIntent';
import type { MusicState } from '$lib/contract/MusicState';
import { defineIsland } from '../contract';
import Music from './Music.svelte';

export default defineIsland<MusicState, MusicIntent>({
  id: 'music',
  name: 'Music',
  about: 'What is playing. It leaves when nothing is.',
  icon: 'music',
  component: Music,
  visible: (state) => state.sessions.length > 0,
});
