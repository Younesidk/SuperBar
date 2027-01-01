<script lang="ts">
  import type { Chapter } from '$lib/notes';

  /** Release notes. The headings only come where there is room for them. */
  const { chapters }: { chapters: readonly Chapter[] } = $props();

  let notes: HTMLElement;
  /** The letters of a command are there before the window is large enough to show it in them, or it would change a moment later. */
  $effect(() => {
    if (chapters.some((chapter) => chapter.notes.some((note) => note.code)))
      void document.fonts.load(`400 14px ${getComputedStyle(notes).getPropertyValue('--font-figure')}`);
  });
</script>

<div class="notes" bind:this={notes}>
  {#each chapters as { title, notes }, i (i)}
    {#if title}<h3>{title}</h3>{/if}
    <ul>
      {#each notes as { text, deep, code }, k (k)}
        <li class={{ deep, code }}>{#if code}{#each text.split(' ') as word, w (w)}{w > 0 ? ' ' : ''}<span>{word}</span>{/each}{:else}{text}{/if}</li>
      {/each}
    </ul>
  {/each}
</div>

<style>
  .notes {
    display: grid;
    padding-top: 12px;
    gap: 8px;
  }

  h3 {
    display: none;
  }

  ul {
    display: grid;
    padding-left: 18px;
    gap: 8px;
  }

  li {
    position: relative;
    max-width: 64ch;
  }

  li::before {
    position: absolute;
    top: 9px;
    left: -18px;
    width: 8px;
    height: 3px;
    background: var(--accent);
    content: '';
  }

  @media (width >= 1240px) {
    /* As many columns as there is paper for, like in a newspaper. */
    .notes {
      display: block;
      padding-top: 14px;
      column-gap: 48px;
      columns: 3 400px;
    }

    ul {
      display: block;
    }

    h3 {
      display: block;
      margin-bottom: 12px;
      break-after: avoid;
      color: var(--ink-soft);
      font: 500 15px/20px var(--font-ui);
    }

    ul + h3 {
      margin-top: 28px;
    }

    li {
      margin-bottom: 12px;
      break-inside: avoid;
      max-width: 47ch;
      font: 400 16px/25px var(--font-ui);
    }

    li::before {
      top: 11px;
    }

    .deep {
      margin-left: 18px;
      color: var(--ink-soft);
      font: 400 15px/23px var(--font-ui);
    }

    .deep::before {
      width: 5px;
      background: var(--ink-soft);
    }

    /* Never broken inside of a word: "--" at the end of a line is lost when someone copies it by eye. */
    .code {
      width: fit-content;
      max-width: 100%;
      padding: 9px 14px;
      border-radius: 3px;
      margin-left: -18px;
      background: var(--seat);
      font: 400 14px/20px var(--font-figure);
      user-select: text;
      cursor: text;
    }

    .code::before {
      display: none;
    }

    .code span {
      white-space: nowrap;
    }
  }
</style>
