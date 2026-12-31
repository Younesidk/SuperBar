<script lang="ts">
  import type { Seat } from '../../islands/apps/seat';

  /** One lit window for every open one. The one in front is a tall one. */
  const { seat }: { seat: Seat } = $props();
  const lights = $derived(seat.segments.length > 0 ? seat.segments : seat.pose === 'closed' ? [] : [{ active: seat.pose === 'focused' }]);
</script>

<span class="lights">{#each lights as { active }, i (i)}<i class={{ active }}></i>{/each}</span>

<style>
  .lights {
    position: absolute;
    top: 5px;
    left: 0;
    display: flex;
    width: 100%;
    justify-content: center;
    gap: 4px;
  }

  i {
    width: 7px;
    height: 8px;
    background: var(--sky-light);
  }

  .active {
    height: 12px;
    background: var(--sky-front);
  }
</style>
