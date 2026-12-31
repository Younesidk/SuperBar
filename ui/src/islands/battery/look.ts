import type { IconName } from '$design/icons';
import type { BatteryDevice } from '$lib/contract/BatteryDevice';
import type { DeviceKind } from '$lib/contract/DeviceKind';

export const deviceIcon: Record<DeviceKind, IconName> = {
  headphones: 'headphones',
  earbuds: 'earbuds',
  speaker: 'speaker',
  mouse: 'mouse',
  keyboard: 'keyboard',
  gamepad: 'gamepad',
  pen: 'pen',
  phone: 'phone',
  other: 'device',
};

export type Charge = 'fine' | 'low' | 'empty' | 'unknown';

/** Nearly empty is half of whatever counts as low. */
export function chargeOf({ level, low }: BatteryDevice, threshold = 20): Charge {
  if (level === null) return 'unknown';
  return !low ? 'fine' : level <= threshold / 2 ? 'empty' : 'low';
}

export const chargeText: Record<Charge, string> = {
  fine: 'Connected',
  low: 'Charge it soon',
  empty: 'Nearly empty',
  unknown: 'Does not report its battery',
};

/** At rest there is room for this many; the rest are a number. */
export const AT_REST = 4;

export function atRest<D>(devices: readonly D[]): { shown: readonly D[]; more: number } {
  const shown = devices.length > AT_REST ? devices.slice(0, AT_REST - 1) : devices;
  return { shown, more: devices.length - shown.length };
}
