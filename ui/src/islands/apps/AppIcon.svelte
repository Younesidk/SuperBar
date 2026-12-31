<script lang="ts">
  /** An app's own icon as it is, or its first letter. Never on a plate. */
  interface Props {
    item: { readonly name: string };
    src: string | null;
    size: number;
  }

  const { item, src, size }: Props = $props();

  let broken = $state<string | null>(null);
</script>

{#if src && src !== broken}
  <img class={{ white: src.endsWith('-white'), black: src.endsWith('-black') }} {src} alt="" width={size} height={size} draggable="false" onerror={() => (broken = src)} />
{:else}
  <span style:width="{size}px" style:font-size="{size * 0.72}px">{(item.name.trim()[0] ?? '?').toUpperCase()}</span>
{/if}

<style>
  img {
    object-fit: contain;
  }

  /* An icon in only one colour would vanish on a card of the same kind. */
  :global(:root[data-mode='light']) .white,
  :global(:root[data-mode='dark']) .black {
    filter: invert(1);
  }

  span {
    font-weight: 600;
    line-height: 1.4;
    text-align: center;
  }
</style>
