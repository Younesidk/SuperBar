<script lang="ts">
  import { onMount } from 'svelte';
  import type { Dock } from '$design/dock.svelte';
  import type { Size } from '$design/layout';
  import type { Pace } from '$design/spring';
  import type { Message } from '../contract';
  import { SwellMotion, type Moving } from './motion';
  import { partsOf, swim, type Moment } from './sea';
  import { shapeOf, swimmerOf } from './shape';
  import { seaOf } from './pointer.svelte';

  /** The water one island is on: a swell with a lighter line along the surface, and what swims on it. */
  interface Props {
    dock: Dock;
    id: string;
    message: Message;
    /** A card on an app: a wave behind the others. */
    behind?: boolean;
  }

  const { dock, id, message, behind = false }: Props = $props();

  let root: HTMLElement;
  let motion: SwellMotion | undefined;
  let size: Size = { w: 0, h: 0 };

  const shape = $derived(shapeOf(id, dock.standing(id)));
  /** With the place of the card, which is only known when it is about to open. */
  const now = () => (behind ? { ...shape, behind: dock.perch } : shape);
  // What they are called and which there are is the same for every swell.
  const parts = partsOf({ first: true, last: true, summit: 0.5 });
  const swimmer = $derived(behind ? null : swimmerOf(message));

  /**
   * The brighter line is drawn in a box, while what is in it stays where it is. It ends at the boat and sails along with
   * it, or reaches past the island where all of the line says something.
   */
  const WAKE = 1200;
  const NOWHERE = 'scale(0)';

  function gather() {
    const el = (name: string) => root.querySelector<HTMLElement>(`[data-water="${name}"]`)!;
    const boxes = parts.map(({ name }, i): Moving => ({ el: el(name), box: (moment) => partsOf(now())[i]!.box(moment) }));
    const wake = (moment: Moment) => (message.tone === 'part' ? swim(moment, now(), 'boat').x : moment.w + 100) - WAKE;
    const lit = () => !behind && message.tone !== 'plain';
    motion = new SwellMotion([
      ...boxes,
      { el: el('wake'), sails: true, pose: (moment) => (lit() ? `translateX(${wake(moment).toFixed(2)}px)` : NOWHERE) },
      { el: el('along'), sails: true, pose: (moment) => (lit() ? `translateX(${(-wake(moment)).toFixed(2)}px)` : '') },
      {
        el: el('swimmer'), sails: true,
        pose: (moment) => {
          if (!swimmer) return NOWHERE;
          const { x, y, tilt } = swim(moment, now(), swimmer);
          return `translate(${x.toFixed(2)}px, ${(-y).toFixed(2)}px) rotate(${tilt.toFixed(2)}deg)`;
        },
      },
    ]);
    motion.sail(message.value);
    motion.set(size);
  }

  onMount(gather);
  $effect(() => motion?.sail(message.value));
  $effect(() => {
    void [shape.first, shape.last, swimmer];
    motion?.refresh();
  });
  onMount(() => (behind ? undefined : seaOf(dock).join((x, lift) => motion?.follow(x - (dock.x(id) ?? 0), lift))));

  export const set = (to: Size) => ((size = to), motion?.set(to));
  export const morph = (to: Size, pace: Pace, at?: number): Animation[] => {
    size = to;
    return motion?.morph(to, pace, at, pace === dock.theme.motion.slide) ?? [];
  };
  export const target = (): Size => size;
</script>

<div class={['tide-swell', message.tone, { behind }]} bind:this={root} aria-hidden="true">
  {#each parts.filter((part) => part.look === 'line') as { name, clip } (name)}<i class="line" data-water={name} style:clip-path={clip}></i>{/each}
  <div class="wake" data-water="wake" style:left="{-WAKE}px" style:width="{WAKE * 2}px">
    <div class="along" data-water="along" style:left="{WAKE}px">
      {#each parts.filter((part) => part.look === 'lit') as { name, clip } (name)}<i class="lit" data-water={name} style:clip-path={clip}></i>{/each}
    </div>
  </div>
  <span class="swimmer" data-water="swimmer">
      {#if swimmer === 'boat'}
        <svg width="28" height="26" viewBox="0 0 28 26"><path d="M13.300 .5C12.500 7 9 12 3 16H13.300ZM15.500 4C19.500 7.500 21.800 11.500 22.300 16H15.500ZM1.500 18H26.500C25.500 21.500 23.500 24.500 21 26H7.500C4.500 24.500 2.500 21.500 1.500 18Z" /></svg>
      {:else if swimmer === 'buoy'}
        <svg width="28" height="26" viewBox="0 0 28 26"><path d="M12 .5H16V4.500H12ZM11.200 6H16.800L17.900 10H10.100ZM9.500 12H18.500L19.700 16.500H24C24 21 21.500 25 19 26H9C6.500 25 4 21 4 16.500H8.300Z" /></svg>
      {:else if swimmer}
        <svg width="28" height="26" viewBox="0 0 28 26"><path d="M12.500 0L26 5.500L15.500 11.500V17H23.500C23.500 21 21.500 24.500 19 26H9C6.500 24.500 4.500 21 4.500 17H12.500Z" /></svg>
      {/if}
  </span>
  {#each parts.filter((part) => part.look === 'water') as { name, clip } (name)}<i class="water" data-water={name} style:clip-path={clip}></i>{/each}
</div>

<style>
  .tide-swell {
    --tide-line: var(--accent-soft);
    --tide-water: var(--surface);
  }

  .behind {
    --tide-water: var(--surface-raised);
  }

  i,
  .wake,
  .along,
  .swimmer {
    position: absolute;
    bottom: 0;
    left: 0;
    pointer-events: none;
    transform-origin: 0 100%;
  }

  .line {
    background: var(--tide-line);
  }

  .lit {
    background: var(--accent);
  }

  .warn .lit {
    background: var(--low);
  }

  .water {
    background: var(--tide-water);
  }

  .wake {
    height: 100vh;
    overflow: clip;
  }

  .along {
    width: 0;
    height: 0;
  }

  /* The hull lies a little in the water. */
  .swimmer {
    width: 0;
    height: 0;
    color: var(--accent);
  }

  .warn .swimmer {
    color: var(--low);
  }

  .swimmer svg {
    position: absolute;
    bottom: -1px;
    left: -14px;
    fill: currentColor;
  }
</style>
