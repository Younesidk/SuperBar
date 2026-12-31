<script lang="ts" module>
  import { Dock } from '$design/dock.svelte';

  /** From the first island to the last. */
  export function spanOf(dock: Dock): { readonly left: number; readonly right: number } {
    const rects = [...dock.layout.rects.values()];
    return { left: Math.min(...rects.map((rect) => rect.x)), right: Math.max(...rects.map((rect) => rect.x + rect.w)) };
  }
</script>

<script lang="ts">
  import { mount, onDestroy, unmount, untrack } from 'svelte';
  import { acrossOf, toLinear } from '$design/spring';
  import { Change } from '../../dock/change.svelte';
  import Row from '../../dock/Row.svelte';
  import type { Theme } from '../../themes/contract';
  import { StillHost } from '../islands/StillHost';
  import { cast } from './cast.svelte';

  /** A dock made of the real components on a piece of desk, looked at from nearer or from further away. */
  interface Props {
    theme: Theme;
    ids: readonly string[];
    /** Of the piece of desk. */
    width: number;
    /** What the picture shows: the middle of it on the dock, and how large. Asked again whenever the dock changes. */
    view: (dock: Dock) => { readonly x: number; readonly scale: number };
    /** The island that is open. */
    open?: string | null;
    /** Turns into another theme the way the real dock does. Otherwise it is simply there. */
    turns?: boolean;
  }

  const { theme, ids, width, view, open = null, turns = false }: Props = $props();

  /** Enough for every theme with a card open, so that no app has to step aside. What is not in the picture is cut off. */
  const ROOM = 1400;

  const dock = untrack(() => new Dock(theme));
  dock.viewport = ROOM;
  let scene = $state<HTMLElement>();
  let stand: HTMLElement;
  const change = new Change(dock, () => stand);
  onDestroy(() => change.stop());

  $effect.pre(() => {
    dock.order = ids.map((id) => ({ id, zone: 'center' }));
  });
  $effect(() => {
    const next = theme;
    untrack(() => {
      if (turns) void change.to(next);
      else dock.theme = next;
    });
  });

  const hosts = new Map<string, StillHost>();
  const hostOf = (id: string) => hosts.get(id) ?? hosts.set(id, new StillHost(id, dock)).get(id)!;

  /**
   * On its own instead of as a part of this page: islands rise when they come and sink when they go, and the page would
   * have to wait for all of them before it can be left.
   */
  function raise(node: HTMLElement) {
    stand = node;
    const row = untrack(() => mount(Row, { target: node, props: { dock, hostOf, dataOf: (id) => cast.dataOf(id), get ids() { return ids; } } }));
    return () => void unmount(row);
  }

  // ---- opening ----
  /** From the first opening until everything is back in its place. Until then a new size of the window is followed at once. */
  let moving = $state(false);
  $effect(() => {
    const id = open;
    untrack(() => {
      if (id === null) return dock.close();
      moving = true;
      dock.open(id);
    });
  });

  const at = $derived(dock.layout.rects.size > 0 ? view(dock) : null);
  // `will-change` below: drawn in full size and then made smaller as a whole. Otherwise each part of a shape is rounded on
  // its own and hairlines show between them. Larger than full size that would be blurred.
  /** The eye steps back with the same spring the island opens on. */
  const pace = $derived(toLinear(acrossOf(dock.openId ? dock.theme.motion.open : dock.theme.motion.close)));
</script>

<svelte:boundary onerror={(error) => console.error(`the theme ${theme.id} cannot be drawn`, error)}>
  <div
    class="scene"
    bind:this={scene}
    ontransitionend={(event) => event.target === scene && dock.openId === null && (moving = false)}
    style:width="{ROOM}px"
    style:transform={at ? `translateX(${(width / 2 - at.x * at.scale).toFixed(2)}px) scale(${at.scale.toFixed(4)})` : null}
    style:will-change={at && at.scale <= 1 ? 'transform' : null}
    style:transition={moving ? `transform ${pace.duration}ms ${pace.easing}` : null}
  >
    <div class="stand" style:bottom="{dock.theme.geometry.bottom}px" {@attach raise}></div>
  </div>
  {#snippet failed()}{/snippet}
</svelte:boundary>

<style>
  .scene,
  .stand {
    position: absolute;
    left: 0;
    height: 0;
  }

  .scene {
    bottom: 0;
    transform-origin: 0 100%;
  }

  .scene > .stand {
    width: 100%;
    transition: opacity var(--fade);
  }

  @starting-style {
    .scene > .stand {
      opacity: 0;
    }
  }

  /* Few words, however wide this window is: the picture is about the shape. */
  .scene :global(.rest .words),
  .scene :global(.rest .date) {
    display: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .scene {
      transition: none !important;
    }
  }
</style>
