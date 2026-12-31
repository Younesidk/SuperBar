/** Release notes are Markdown on GitHub. In the dock they are a short list of plain sentences. */
export function notesOf(markdown: string | null): string[] {
  return (markdown ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^(#|---|\*\*Full Changelog)/.test(line))
    .map((line) =>
      line
        .replace(/^[-*+]\s+/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1'),
    );
}
