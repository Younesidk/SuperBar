<script lang="ts">
  import type { Dock } from '$design/dock.svelte';
  import type { Theme } from '../../themes/contract';
  import Desk from '../parts/Desk.svelte';
  import { cast } from './cast.svelte';
  import Scene, { spanOf } from './Scene.svelte';

  /** A small desk with a dock in one theme on it. While it plays, its widget is open. */
  interface Props {
    /** Nothing stands on the desk until it is loaded. */
    theme: Theme | undefined;
    width: number;
    height: number;
    playing: boolean;
    /** Scrolled out of sight. */
    away: boolean;
  }

  const { theme, width, height, playing, away }: Props = $props();

  /** Wide enough for the widest theme, and the same for all, so that every icon has the same size. */
  const FAR = 476;
  /** Beside an open card: its neighbour looks into the picture. */
  const BESIDE = 36;
  /** Above everything. */
  const ABOVE = 10;

  function view(dock: Dock) {
    const open = dock.openId === null ? undefined : dock.layout.rects.get(dock.openId);
    if (open) {
      // The outline knows about everything that stands on top of the card.
      const top = Math.max(...dock.theme.outline(dock.view()).flatMap((piece) => piece.points.map((point) => point.y)));
      return { x: open.x + open.w / 2, scale: Math.min(width / (open.w + 2 * BESIDE), height / (top + ABOVE)) };
    }
    const { left, right } = spanOf(dock);
    return { x: (left + right) / 2, scale: width / Math.max(FAR, right - left + 16) };
  }
</script>

<div class={['picture', { away }]} inert aria-hidden="true">
  <Desk>
    {#if theme && width > 0}
      <Scene {theme} ids={['apps', cast.star]} {width} {view} open={playing ? cast.star : null} />
    {/if}
  </Desk>
</div>

<style>
  .picture {
    height: var(--picture);
  }

  /* A colour that is being pulled goes through everything on the page, but not through this. `auto` keeps far too much around the window. */
  .away {
    content-visibility: hidden;
  }

  .picture > :global(.desk) {
    height: 100%;
    border-radius: 2px;
    contain: strict;
  }
</style>
