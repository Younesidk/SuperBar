<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { app } from '$lib/state.svelte';
  import { worn } from '../../themes/worn.svelte';
  import { IdleQueue } from '../appearance/idle';
  import Scene from '../appearance/Scene.svelte';
  import Desk from './Desk.svelte';
  import type { MyDock } from './mydock.svelte';

  /**
   * The user's own dock at the bottom of their screen. Only a large window has room for it: where the page does not
   * show it, it is not drawn either. `habits`: it also shows whether the dock hides and whether the taskbar is there.
   */
  const { mine, habits = false }: { mine: MyDock; habits?: boolean } = $props();

  /** The page is there first. A window that is made large later shows all of it in its first picture. */
  const queue = new IdleQueue();
  onDestroy(() => queue.stop());
  untrack(() => queue.add(() => (mine.ready = true)));
  /** Once drawn it stays, so that a window that is made small and large again has nothing to draw. */
  let drawn = $state(false);
  $effect.pre(() => {
    if (mine.ready && mine.room > 0) drawn = true;
  });

  const scale = $derived(mine.view.scale);
  const taskbar = $derived(habits && !app.settings!.dock.hideTaskbar ? mine.screen.taskbar * scale : 0);
  const hides = $derived(habits && app.settings!.dock.autoHide);
  /** Only its coloured edge stays in sight, or nobody would know that there is a dock. */
  const sunk = $derived((mine.dock.row + mine.dock.theme.geometry.bottom) * scale - 7);
</script>

<div class={['picture', { hides }]} aria-hidden="true" bind:clientWidth={mine.room}>
  <div class="glass" inert>
    <Desk>
      {#if drawn}
        <div class="stand" style:--up="{-taskbar}px" style:--down="{sunk}px">
          <Scene
            dock={mine.dock}
            theme={worn.theme}
            ids={mine.ids}
            dataOf={mine.dataOf}
            screen={mine.screen}
            width={mine.room}
            view={() => mine.view}
            turns
          />
        </div>
      {/if}
      {#if habits}
        <div class={['taskbar', { there: taskbar > 0 }]} style:height="{mine.screen.taskbar * scale}px">
          <svg viewBox="0 0 18 18"><path d="M0 0h8v8H0zM10 0h8v8h-8zM0 10h8v8H0zM10 10h8v8h-8z" /></svg>
          <i></i><i></i><i></i>
        </div>
      {/if}
    </Desk>
  </div>
</div>

<style>
  /*
   * Out of the way instead of not displayed: a dock that is not displayed measures itself as nothing, and would come back
   * with everything moving. The browser skips what is in here, so it costs nothing.
   */
  .picture {
    position: absolute;
    width: 0;
    height: 0;
    content-visibility: hidden;
  }

  .glass {
    height: 100%;
  }

  @media (width >= 1240px) {
    .picture {
      position: static;
      width: auto;
      height: var(--picture, 240px);
      content-visibility: visible;
    }
  }

  .glass > :global(.desk) {
    height: 100%;
    contain: strict;
  }

  .stand {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 0;
    transform: translateY(var(--up));
    transition: transform var(--spring-slide);
  }

  .hides:not(:hover) .stand {
    transform: translateY(calc(var(--up) + var(--down)));
  }

  .stand :global(.scene) {
    transition: transform var(--spring-slide);
  }

  /* Windows' own, as four squares and a few apps. */
  .taskbar {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--ink-soft);
    gap: 14px;
    transform: translateY(101%);
    transition: transform var(--spring-slide);
  }

  .taskbar.there {
    transform: none;
  }

  .taskbar svg {
    width: 18px;
    fill: var(--surface);
  }

  i {
    width: 18px;
    height: 18px;
    border-radius: 3px;
    background: var(--surface);
    opacity: 0.55;
  }
</style>
