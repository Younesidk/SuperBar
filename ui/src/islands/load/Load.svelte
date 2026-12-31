<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { LoadIntent } from '$lib/contract/LoadIntent';
  import type { LoadState } from '$lib/contract/LoadState';
  import type { IslandProps, MenuEntry } from '../contract';
  import Stock from '../Stock.svelte';
  import { amount, skyline, strained } from './words';

  const { dock, data, host }: IslandProps<LoadState, LoadIntent> = $props();

  const IN_CARD = 40;

  const open = $derived(dock.openId === 'load');
  $effect(() => {
    if (!open || host.suspended) return;
    const watch = (on: boolean) => void host.send({ type: 'watch', on }).catch(() => {});
    watch(true);
    return () => watch(false);
  });

  const taskManager = () => {
    host.dock({ type: 'openTaskManager' });
    dock.close();
  };
  const entries: MenuEntry[] = [{ label: 'Task Manager', icon: 'pulse', act: taskManager }];
</script>

{#snippet columns(count: number)}
  <svg viewBox="0 0 {count} 100" preserveAspectRatio="none" aria-hidden="true"><path d={skyline(data.history, count)} /></svg>
{/snippet}

<Stock
  {dock}
  {host}
  id="load"
  label="{data.processor === null ? 'Processor' : `Processor ${data.processor} %`}, memory {data.memory} %"
  tone={strained(data.memory, data.history) ? 'warn' : 'plain'}
  {entries}
>
  {#snippet row()}
    <div class="row-line pair">
      <span class="cell" data-part="cell">
        <span class="ground" data-part="ground" data-fade="ground"><i style:--v={(data.processor ?? 0) / 100}></i></span>
        <span data-fade>CPU</span>
        <b data-morph="processor">{data.processor ?? '–'}</b>
      </span>
      <span class="cell" data-part="cell">
        <span class="ground" data-part="ground" data-fade="ground"><i style:--v={data.memory / 100}></i></span>
        <span data-fade>RAM</span>
        <b data-morph="memory">{data.memory}</b>
      </span>
    </div>
  {/snippet}

  {#snippet card()}
    <div class="sheet">
      <section class="processor">
        <span class="ground" data-fade="ground">{@render columns(IN_CARD)}</span>
        <span class="what" data-fade><Icon name="cpu" size={22} /><span class="name">Processor</span></span>
        <span class="figure"><b data-morph="processor">{data.processor ?? '–'}</b><small data-fade>%</small></span>
      </section>
      <section class="memory">
        <span class="ground across" data-fade="ground"><i style:--v={data.memory / 100}></i></span>
        <span class="what" data-fade>
          <Icon name="memory" size={22} />
          <span class="name">Memory</span>
          <span class="note">{amount(data.memoryUsed, false)} of {amount(data.memoryTotal)}</span>
        </span>
        <span class="figure"><b data-morph="memory">{data.memory}</b><small data-fade>%</small></span>
      </section>
      <ul aria-label="Apps that use the most memory">
        {#each data.heaviest as app (app.name)}
          <li data-fade><span class="clip">{app.name}</span><b>{amount(app.memory)}</b></li>
        {/each}
      </ul>
      <button class="tasks" data-fade onclick={taskManager}><Icon name="pulse" size={20} />Task Manager</button>
    </div>
  {/snippet}
</Stock>

<style>
  .pair {
    padding: 0 6px;
    gap: 4px;
  }

  .cell {
    position: relative;
    display: grid;
    width: 58px;
    height: calc(var(--row) - 12px);
    padding: 5px 7px 4px;
    align-content: space-between;
    font: 500 13px/14px var(--font-ui);
  }

  .cell > span:not(.ground),
  .cell b,
  section > :not(.ground) {
    position: relative;
  }

  .cell b {
    font: 700 16px/16px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .ground {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--r);
    background: var(--seat);
  }

  .ground svg {
    display: block;
    position: absolute;
    bottom: 0;
    width: 100%;
    /* Below the figure, never behind it. */
    height: 54%;
    fill: var(--seat-active);
  }

  .ground i {
    position: absolute;
    inset: 0;
    background: var(--seat-level);
    transform: scaleY(var(--v));
    transform-origin: 0 100%;
    transition: transform var(--spring-slide);
  }

  .ground.across i {
    background: var(--seat-active);
    transform: scaleX(var(--v));
  }

  .sheet {
    display: grid;
    width: 344px;
    padding: 14px;
    gap: 8px;
  }

  section {
    position: relative;
    display: flex;
    justify-content: space-between;
    padding: 0 14px 0 12px;
  }

  .processor {
    height: 104px;
    padding-top: 10px;
  }

  .memory {
    height: 44px;
    align-items: center;
  }

  .what {
    display: flex;
    align-items: center;
    height: 24px;
    gap: 10px;
  }

  .note {
    font: 400 13px/17px var(--font-ui);
  }

  .figure {
    display: flex;
    align-items: baseline;
    gap: 3px;
  }

  small {
    font: 400 16px/20px var(--font-figure);
  }

  .processor b {
    font: 700 36px/32px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .memory b {
    font: 700 24px/24px var(--font-figure);
    letter-spacing: -0.04em;
  }

  /* Room for all five from the start, so the card does not grow once it is open. */
  ul {
    display: grid;
    height: 140px;
    margin: 4px 0 0;
    padding: 0 14px 0 12px;
    align-content: start;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 28px;
    gap: 16px;
  }

  li b {
    font: 400 14px/20px var(--font-figure);
    white-space: nowrap;
  }

  .tasks {
    display: flex;
    align-items: center;
    height: 36px;
    padding: 0 12px;
    gap: 12px;
    border-radius: var(--r);
    font: var(--type-label);
  }

  .tasks:hover {
    background: var(--seat);
  }
</style>
