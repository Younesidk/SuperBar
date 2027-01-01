const files = import.meta.glob<string>('../../../../docs/release-notes-*.md', { query: '?raw', import: 'default' });

/** What came with a version. This copy of SuperBar carries its own release notes and those before it. */
export const notesFor = async (version: string): Promise<string | null> =>
  (await files[`../../../../docs/release-notes-${version}.md`]?.()) ?? null;
