import { describe, expect, it } from 'vitest';
import { chaptersOf, notesOf } from './notes';

const NOTES = [
  'SuperBar is new.',
  '',
  '## New',
  '- **Windows + number** opens [your apps](https://example.com)',
  '  - Add `Shift` for a new window',
  '',
  '## Empty',
  '',
  '### Fixed',
  '* One thing',
  '---',
  '**Full Changelog**: https://example.com',
].join('\r\n');

describe('chaptersOf', () => {
  it('keeps headings that have something below them, and what belongs to the line above', () => {
    expect(chaptersOf(NOTES)).toEqual([
      { title: null, notes: [{ text: 'SuperBar is new.', deep: false }] },
      { title: 'New', notes: [{ text: 'Windows + number opens your apps', deep: false }, { text: 'Add Shift for a new window', deep: true }] },
      { title: 'Fixed', notes: [{ text: 'One thing', deep: false }] },
    ]);
  });

  it('knows a command from a sentence', () => {
    expect(chaptersOf('Run this:\n\n`"SuperBar.exe" --restore-taskbar`\n\nNot `this` one')[0]!.notes.map((note) => note.code ?? false)).toEqual([false, true, false]);
  });

  it('has nothing to say about nothing', () => {
    expect(chaptersOf(null)).toEqual([]);
    expect(chaptersOf('## Only a heading')).toEqual([]);
  });
});

describe('notesOf', () => {
  it('is the sentences alone', () => {
    expect(notesOf(NOTES)).toEqual(['SuperBar is new.', 'Windows + number opens your apps', 'Add Shift for a new window', 'One thing']);
  });
});
