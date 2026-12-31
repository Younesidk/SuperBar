<script lang="ts">
  import type { HiddenApp } from '$lib/contract/HiddenApp';
  import { app } from '$lib/state.svelte';
  import AppIcon from '../../islands/apps/AppIcon.svelte';

  const { item, onshow }: { item: HiddenApp; onshow: () => void } = $props();
</script>

<div class="hidden">
  <span class="icon"><AppIcon {item} src={item.icon ? app.backend.image(item.icon) : null} size={28} /></span>
  <span class="name clip">{item.name}</span>
  <button class="act" aria-label="Show {item.name} again" onclick={onshow}>Show again</button>
</div>

<style>
  .hidden {
    display: flex;
    align-items: center;
    min-width: 0;
    padding-left: 12px;
    gap: 14px;
  }

  .icon {
    opacity: 0.6;
  }

  .name {
    flex: 1;
    font: 500 15px/20px var(--font-ui);
  }

  .act {
    min-height: 40px;
    padding: 0 18px 0 14px;
  }
</style>
