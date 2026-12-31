import type { IslandDefinition } from './contract';
import Update from './update/Update.svelte';

const found = import.meta.glob<IslandDefinition>('./*/index.ts', { eager: true, import: 'default' });

/** Every island there is, by id. */
export const islands: ReadonlyMap<string, IslandDefinition> = new Map(
  Object.values(found).map((definition) => [definition.id, definition]),
);

/** News about SuperBar itself. It comes by itself, always stands last and cannot be switched off. */
export const update: IslandDefinition = {
  id: 'update',
  name: 'Updates',
  about: '',
  icon: 'download',
  visible: () => true,
  component: Update as unknown as IslandDefinition['component'],
};
