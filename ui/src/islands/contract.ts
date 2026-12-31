import type { Component } from 'svelte';
import type { Dock } from '$design/dock.svelte';
import type { IconName } from '$design/icons';
import type { Mode } from '$design/palette';
import type { DockIntent } from '$lib/contract/DockIntent';

/**
 * An island is one folder here, with an `index.ts` that exports one of these, and one folder in
 * `src-tauri/src/islands` that provides its state. The dock and the Control Center find it by themselves.
 *
 * Components get everything through their props. They know nothing about Tauri, so they also run in a plain page.
 */
export interface IslandDefinition<State = unknown, Intent = unknown> {
  readonly id: string;
  readonly name: string;
  /** One line for the Control Center. */
  readonly about: string;
  readonly icon: IconName;
  readonly component: Component<IslandProps<State, Intent>>;
  /** An island with nothing to say is not there. */
  readonly visible: (state: State) => boolean;
  readonly options?: readonly IslandOption[];
}

export type IslandOption = {
  readonly key: string;
  readonly label: string;
  readonly note?: string;
} & (
  | { readonly kind: 'switch'; readonly initial: boolean }
  | { readonly kind: 'choice'; readonly initial: string; readonly choices: readonly { readonly value: string; readonly label: string }[] }
);

export interface IslandProps<State = unknown, Intent = unknown> {
  readonly dock: Dock;
  readonly data: State;
  readonly host: Host<Intent>;
}

/** What an island may ask for. */
export interface Host<Intent = unknown> {
  /** Nothing should tick or move: a fullscreen app is in front, or the PC is locked. */
  readonly suspended: boolean;
  readonly mode: Mode;
  /** The hue in which an app asks for attention. Nothing else on the dock should have it. */
  readonly call: number;
  /** Entries every island's menu ends with. */
  readonly menu: readonly MenuEntry[];
  /** Why the last action failed, as a sentence. Gone after a few seconds. */
  readonly problem: string | null;
  send(intent: Intent): Promise<void>;
  dock(intent: DockIntent): void;
  image(key: string): string;
  option(key: string): unknown;
}

export interface MenuAction {
  readonly label: string;
  readonly icon: IconName;
  readonly act: () => void;
  readonly danger?: boolean;
  /** The one thing most people come for. */
  readonly main?: boolean;
  /** Leaves the menu open. */
  readonly stays?: boolean;
}

export type MenuEntry = MenuAction | 'line';

/** Keeps the types of state and intent inside the island's folder. */
export const defineIsland = <State, Intent>(definition: IslandDefinition<State, Intent>): IslandDefinition =>
  definition as unknown as IslandDefinition;
