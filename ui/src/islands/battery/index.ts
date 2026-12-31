import type { BatteryIntent } from '$lib/contract/BatteryIntent';
import type { BatteryState } from '$lib/contract/BatteryState';
import { defineIsland } from '../contract';
import Battery from './Battery.svelte';

export default defineIsland<BatteryState, BatteryIntent>({
  id: 'battery',
  name: 'Bluetooth batteries',
  about: 'How full your connected devices are, the lowest first.',
  icon: 'headphones',
  component: Battery,
  visible: (state) => state.phase === 'ready' && state.devices.length > 0,
});
