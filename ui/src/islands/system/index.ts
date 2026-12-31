import type { SystemIntent } from '$lib/contract/SystemIntent';
import type { SystemState } from '$lib/contract/SystemState';
import { defineIsland } from '../contract';
import System from './System.svelte';

export default defineIsland<SystemState, SystemIntent>({
  id: 'system',
  name: 'System',
  about: 'Network, sound, battery and time. Opens the quick settings.',
  icon: 'settings',
  component: System,
  visible: () => true,
  options: [
    {
      key: 'clock',
      label: 'Clock',
      kind: 'choice',
      initial: 'system',
      choices: [
        { value: 'system', label: 'Match Windows' },
        { value: '24h', label: '24 hours' },
        { value: '12h', label: '12 hours' },
      ],
    },
    { key: 'showSeconds', label: 'Seconds', note: 'The clock wakes every second instead of every minute.', kind: 'switch', initial: false },
    { key: 'showDate', label: 'Date next to the time', kind: 'switch', initial: true },
    { key: 'showTray', label: 'Button for hidden icons', note: 'Apps that live in the corner of the Windows taskbar.', kind: 'switch', initial: true },
  ],
});
