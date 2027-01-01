<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    name: string;
    /** One line, only where the name is not enough. */
    note?: string;
    children: Snippet;
  }

  const { name, note, children }: Props = $props();
  const id = $props.id();
</script>

<section aria-labelledby={id} class="group">
  <header>
    <h2 {id}>{name}</h2>
    {#if note}<p class="note">{note}</p>{/if}
  </header>
  <div class="body">{@render children()}</div>
</section>

<style>
  .group {
    display: grid;
    align-items: start;
    gap: 8px 24px;
    grid-template-columns: 168px minmax(0, 1fr);
  }

  h2 {
    font: var(--type-title);
  }

  header {
    padding-top: 12px;
  }

  .note {
    margin-top: 4px;
  }

  .body {
    display: grid;
    gap: 10px;
  }

  @media (width >= 1240px) {
    .group {
      column-gap: clamp(16px, 1.3vw, 24px);
      grid-template-columns: clamp(118px, 9vw, 168px) minmax(0, 1fr);
    }

    .body {
      max-width: var(--control);
    }
  }

  @media (max-width: 800px) {
    .group {
      column-gap: 16px;
      grid-template-columns: 128px minmax(0, 1fr);
    }
  }
</style>
