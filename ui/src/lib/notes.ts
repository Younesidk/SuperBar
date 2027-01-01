export interface Note {
  readonly text: string;
  /** Says more about the one above it. */
  readonly deep: boolean;
  /** Something to copy, such as a command. */
  readonly code?: boolean;
}

export interface Chapter {
  readonly title: string | null;
  readonly notes: readonly Note[];
}

const plain = (line: string): string =>
  line
    .replace(/^[-*+]\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1');

/** Release notes are Markdown on GitHub. Here they are a few short lists of plain sentences. */
export function chaptersOf(markdown: string | null): Chapter[] {
  const chapters: { title: string | null; notes: Note[] }[] = [{ title: null, notes: [] }];
  for (const raw of (markdown ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || /^(---|\*\*Full Changelog)/.test(line)) continue;
    const title = /^#+\s*(.*)$/.exec(line)?.[1];
    if (title !== undefined) chapters.push({ title: plain(title), notes: [] });
    else if (!line.startsWith('#')) {
      const code = /^`[^`]+`$/.test(line);
      chapters.at(-1)!.notes.push({ text: plain(line), deep: /^\s+[-*+]\s/.test(raw), ...(code && { code }) });
    }
  }
  return chapters.filter((chapter) => chapter.notes.length > 0);
}

/** In the dock there is only room for the sentences. */
export const notesOf = (markdown: string | null): string[] => chaptersOf(markdown).flatMap(({ notes }) => notes.map((note) => note.text));
