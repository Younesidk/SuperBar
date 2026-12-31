import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { StateMessage } from '$lib/contract/StateMessage';
import type { Backend } from './types';

/** For intents without an answer. The reason is in the log file; there is nobody here to show it to. */
const send = (command: string, args?: Record<string, unknown>) => {
  invoke(command, args).catch((error: unknown) => console.error(command, error));
};

export const tauri: Backend = {
  async connect(receive) {
    // Listen first: what changes while the snapshot is on its way must not be missed. The snapshot may be older
    // than such a message, so those are kept back and delivered after it.
    let early: StateMessage[] | undefined = [];
    await listen<StateMessage>('state', ({ payload }) => {
      if (early) early.push(payload);
      else receive(payload);
    });
    for (const message of await invoke<StateMessage[]>('snapshot')) receive(message);
    const waiting = early;
    early = undefined;
    waiting.forEach(receive);
  },
  dock: (intent) => send('dock_intent', { intent }),
  island: (id, intent) => invoke('island_intent', { id, intent }),
  settings: (intent) => invoke('settings_intent', { intent }),
  update: (intent) => send('update_intent', { intent }),
  ready: () => send('window_ready'),
  image: (key) => `http://image.localhost/${key}`,
};
