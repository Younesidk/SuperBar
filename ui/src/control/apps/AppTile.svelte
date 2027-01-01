<script lang="ts">
  import type { Snippet } from 'svelte';
  import { app } from '$lib/state.svelte';
  import AppIcon from '../../islands/apps/AppIcon.svelte';

  /** An app with its name under it, and what can be done with it around it. */
  interface Props {
    name: string;
    icon: string | null;
    missing?: boolean;
    children?: Snippet;
  }

  const { name, icon, missing = false, children }: Props = $props();
</script>

<div class={['tile', { missing }]}>
  <span class="icon"><AppIcon item={{ name }} src={icon ? app.backend.image(icon) : null} size={36} /></span>
  <span class="name clip">{name}</span>
  {#if missing}<span class="gone">Not found</span>{/if}
  {@render children?.()}
</div>

<style>
  .tile {
    position: relative;
    display: grid;
    height: 116px;
    padding: 22px 8px 0;
    border-radius: 3px;
    align-content: start;
    justify-items: center;
  }

  .icon {
    display: grid;
    height: 40px;
    place-items: center;
    transition: transform var(--spring-nudge);
  }

  .tile:hover .icon {
    transform: translateY(-3px);
  }

  .missing .icon {
    opacity: 0.45;
  }

  .name {
    max-width: 100%;
    margin-top: 10px;
    font: 500 14px/18px var(--font-ui);
  }

  .gone {
    color: var(--warn);
    font: 400 13px/17px var(--font-ui);
  }

  @media (width >= 1240px) {
    .tile {
      --times: 1.34;

      height: var(--tile);
      padding-top: calc(var(--middle) - 27px * var(--times) / 1.34);
    }

    /* The letter of an app without an icon grows along. */
    .icon {
      zoom: var(--times);
    }
  }

  /* As large as the window is wide. A browser that cannot divide lengths leaves them at the size above. */
  @supports (zoom: calc(1px / 1px)) {
    @media (width >= 1240px) {
      .tile {
        --times: clamp(1.34, 100vw / 1240px, 1.8);
      }
    }
  }
</style>
