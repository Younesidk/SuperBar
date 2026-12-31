import type { SettingsIntent } from '$lib/contract/SettingsIntent';
import { app } from '$lib/state.svelte';

/** Why the last change did not work, as a sentence. The next one that works clears it. */
class Trouble {
  text = $state<string | null>(null);
}

export const trouble = new Trouble();

export const sentence = (error: unknown): string => (typeof error === 'string' ? error : 'That did not work.');

async function attempt(work: Promise<void>): Promise<void> {
  try {
    await work;
    trouble.text = null;
  } catch (error) {
    trouble.text = sentence(error);
  }
}

/** Every setting goes through here and is saved the moment Rust has it. Never rejects: the window shows what failed. */
export const change = (intent: SettingsIntent): Promise<void> => attempt(app.backend.settings(intent));

export const ask = (island: string, intent: unknown): Promise<void> => attempt(app.backend.island(island, intent));
