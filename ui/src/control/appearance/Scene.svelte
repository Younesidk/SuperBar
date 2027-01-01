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
  import { placesOf, type Arrangement } from '../../dock/order';
  import type { Theme } from '../../themes/contract';
  import { settles } from '../parts/settle';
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
    /** What an island has to say. */
    dataOf?: (id: string) => unknown;
    /** For whoever wants to know where the islands stand. */
    dock?: Dock;
    /**
     * The screen it stands on. Without one there is room enough for every theme with a card open, so that no app has to
     * step aside, and few words on the islands: then the picture is about the shape. What is not in the picture is cut off.
     */
    screen?: { readonly width: number; readonly taskbar: number; readonly arrangement: Arrangement } | null;
  }

  const { theme, ids, width, view, open = null, turns = false, dataOf = (id) => cast.dataOf(id), dock: given, screen = null }: Props = $props();

  const ROOM = 1400;

  const dock = untrack(() => given ?? new Dock(theme));
  const room = $derived(screen?.width ?? ROOM);
  let scene = $state<HTMLElement>();
  let stand: HTMLElement;
  const change = new Change(dock, () => stand);
  onDestroy(() => change.stop());
  onDestroy(settles(dock, () => stand));

  $effect.pre(() => {
    dock.viewport = room;
    if (screen) dock.taskbarHeight = screen.taskbar;
  });
  $effect.pre(() => {
    const order = placesOf(ids, screen?.arrangement ?? 'centre');
    untrack(() => {
      dock.pace = dock.theme.motion.slide;
      dock.order = order;
    });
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
    const row = untrack(() => mount(Row, { target: node, props: { dock, hostOf, dataOf: (id: string) => dataOf(id), get ids() { return ids; } } }));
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
  let framed = 0;
  /** A picture that gets another size follows at once, and only what happens in it takes its time. */
  const follows = $derived.by(() => {
    void at;
    const resized = width !== framed;
    // The first time counts as well: until there is something to see, nothing has a place to come from.
    if (at) framed = width;
    return resized;
  });
  // `will-change` below: drawn in full size and then made smaller as a whole. Otherwise each part of a shape is rounded on
  // its own and hairlines show between them. Larger than full size that would be blurred.
  /** The eye steps back with the same spring the island opens on. */
  const pace = $derived(toLinear(acrossOf(dock.openId ? dock.theme.motion.open : dock.theme.motion.close)));
</script>

<svelte:boundary onerror={(error) => console.error(`the theme ${theme.id} cannot be drawn`, error)}>
  <div
    class={['scene', { few: !screen || room < 1240, all: screen && room > 1380 }]}
    bind:this={scene}
    ontransitionend={(event) => event.target === scene && dock.openId === null && (moving = false)}
    style:width="{room}px"
    style:transform={at ? `translateX(${(width / 2 - at.x * at.scale).toFixed(2)}px) scale(${at.scale.toFixed(4)})` : null}
    style:will-change={at && at.scale <= 1 ? 'transform' : null}
    style:transition={moving ? `transform ${pace.duration}ms ${pace.easing}` : follows ? 'none' : null}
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

  /* As much as the dock itself would say on its screen, however wide this window is. */
  .few :global(.rest .words),
  .few :global(.rest .date) {
    display: none;
  }

  .all :global([data-island] .rest .words),
  .all :global([data-island] .rest .date) {
    display: block;
  }

  @media (prefers-reduced-motion: reduce) {
    .scene {
      transition: none !important;
    }
  }
</style>
