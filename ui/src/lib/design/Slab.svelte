<script lang="ts">
  import { onMount } from 'svelte';
  import { minSize, SlabMotion, slabParts, type CornerName, type Corners, type SlabPart } from './slab';
  import type { Size } from './layout';
  import type { Pace } from './spring';

  interface Props {
    corners: Corners;
    /** Extra pieces that follow the slab, drawn behind it. Styled by `.slab-<name>`. */
    behind?: readonly SlabPart[];
  }

  const { corners, behind = [] }: Props = $props();

  const parts = $derived([...behind, ...slabParts(corners)]);
  const ORDER = { tl: 'top-left', tr: 'top-right', br: 'bottom-right', bl: 'bottom-left' } as const;

  let shadows = $state<HTMLElement[]>([]);
  let pieces = $state<HTMLElement[]>([]);
  let motion: SlabMotion | undefined;

  onMount(() => {
    motion = new SlabMotion(
      { parts: parts.map((part, i) => ({ el: pieces[i]!, part })), shadows: [shadows[0]!, shadows[1]!] },
      minSize(corners),
    );
  });

  export const set = (size: Size) => motion?.set(size);
  export const morph = (to: Size, pace: Pace, now?: number): Animation[] => motion?.morph(to, pace, now) ?? [];
  export const target = (): Size => motion?.target ?? { w: 0, h: 0 };

  /** Gives a corner tile its own corner, or a shadow all four. */
  const shape = (only: CornerName | 'all' | undefined) => (el: HTMLElement) => {
    for (const [i, key] of (['tl', 'tr', 'br', 'bl'] as const).entries()) {
      if (only !== 'all' && only !== key) continue;
      const corner = corners[i]!;
      el.style.setProperty(`border-${ORDER[key]}-radius`, `${corner.rx}px ${corner.ry}px`);
      if (corner.shape === 'bevel') el.style.setProperty(`corner-${ORDER[key]}-shape`, 'bevel');
    }
  };
</script>

<div class="slab" aria-hidden="true">
  {#each [0, 1] as i (i)}
    <div class="shadow" bind:this={shadows[i]} {@attach shape('all')}></div>
  {/each}
  {#each parts as part, i (part.name)}
    <div
      class={['piece', `slab-${part.name}`, { sheet: part.name.startsWith('sheet-') }]}
      bind:this={pieces[i]}
      {@attach shape(part.corner)}
    ></div>
  {/each}
</div>

<style>
  .slab,
  .shadow,
  .piece {
    position: absolute;
    bottom: 0;
    left: 0;
    pointer-events: none;
  }

  .shadow,
  .piece {
    transform-origin: 0 100%;
  }

  /* Filled, because a box-shadow leaves its own box empty: where a stretched shadow and the slab
     disagree about a corner, the wallpaper would show through. */
  .shadow {
    background: var(--shadow);
    box-shadow: var(--slab-shadow, var(--elevation));
  }

  .piece {
    background: var(--slab-colour, var(--surface));
  }

  .sheet {
    background: var(--sheet-colour, var(--accent-soft));
  }

  /* One pixel of light on the top edge, following the corners. */
  .slab-tl,
  .slab-tr {
    box-shadow: inset 0 1px 0 var(--highlight);
  }

  .slab-shine {
    background: var(--highlight);
  }
</style>
