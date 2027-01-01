<script lang="ts">
  import type { Arrangement } from '$lib/contract/Arrangement';
  import Desk from './Desk.svelte';

  /** A monitor seen from far away: only where the islands stand matters. */
  const { arrangement }: { arrangement: Arrangement } = $props();
</script>

<span class={['screen', arrangement]} aria-hidden="true">
  <Desk>
    <span class="row">
      <i class="apps"></i>
      <i class="music"></i>
      <i class="system"></i>
    </span>
  </Desk>
</span>

<style>
  .screen {
    display: block;
    height: 118px;
  }

  .screen :global(.desk) {
    height: 100%;
  }

  @media (width >= 1240px) {
    /* Of the sun only a splinter would be left at the edge. */
    .screen :global(circle) {
      display: none;
    }
  }

  .row {
    position: absolute;
    right: 5px;
    bottom: 5px;
    left: 5px;
    display: flex;
    justify-content: center;
    gap: 5px;
  }

  .spread .apps {
    margin-right: auto;
  }

  i {
    height: 16px;
    border-top: 3px solid var(--accent);
    border-radius: 2px 6px 2px 2px;
    background: var(--surface);
    corner-top-right-shape: bevel;
  }

  .apps {
    width: 84px;
  }

  .music {
    width: 38px;
  }

  .system {
    width: 46px;
    border-top-right-radius: 2px;
  }
</style>
