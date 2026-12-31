import type { Backend } from './types';

export type { Backend } from './types';

/** The app talks to Rust. A plain browser gets the mock, and only from the development server. */
export async function loadBackend(): Promise<Backend> {
  if ('__TAURI_INTERNALS__' in window) return (await import('./tauri')).tauri;
  if (import.meta.env.DEV) return (await import('./mock')).createMock();
  throw new Error('This page only works inside SuperBar.');
}
