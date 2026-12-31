<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { BatteryIntent } from '$lib/contract/BatteryIntent';
  import type { BatteryState } from '$lib/contract/BatteryState';
  import type { IslandProps, MenuEntry } from '../contract';
  import Stock from '../Stock.svelte';
  import { atRest, chargeOf, chargeText, deviceIcon } from './look';

  const { dock, data, host }: IslandProps<BatteryState, BatteryIntent> = $props();

  const threshold = $derived(Number(host.option('lowThreshold') ?? 20));
  const devices = $derived(data.devices.map((device) => ({ ...device, charge: chargeOf(device, threshold) })));
  const row_ = $derived(atRest(devices));
  const worst = $derived(devices[0]);
  /** Someone just became low. Said once, then it is only a colour. */
  const news = $derived(devices.find((device) => device.notice));
  const open = $derived(dock.openId === 'battery');

  const NOTICE_MS = 12_000;
  $effect(() => {
    if (!news || host.suspended) return;
    const { id } = news;
    const seen = () => void host.send({ type: 'noticeSeen', device: id }).catch(() => {});
    if (open) return seen();
    const timer = setTimeout(seen, NOTICE_MS);
    return () => clearTimeout(timer);
  });

  const entries: MenuEntry[] = [
    { label: 'Check again now', icon: 'restart', act: () => void host.send({ type: 'refresh' }).catch(() => {}) },
    {
      label: 'Bluetooth settings',
      icon: 'bluetooth',
      act: () => host.dock({ type: 'openWindowsSettings', page: 'bluetooth' }),
    },
  ];
</script>

<Stock
  {dock}
  {host}
  id="battery"
  label="Bluetooth batteries, {worst ? `${worst.name} ${worst.level === null ? 'unknown' : `${worst.level} %`}` : 'nothing connected'}"
  tone={worst?.charge === 'low' || worst?.charge === 'empty' ? 'warn' : 'plain'}
  {entries}
>
  {#snippet row()}
    <div class="row-line cells">
      {#each row_.shown as device (device.id)}
        <span class={['cell', device.charge]} data-part="cell">
          <span class="tank" data-part="ground" data-fade="ground"><i style:--v={(device.level ?? 0) / 100}></i></span>
          <span data-morph={device.id}><Icon name={deviceIcon[device.kind]} size={20} /></span>
          <b data-morph="{device.id} level">{device.level ?? '–'}</b>
        </span>
      {/each}
      {#if row_.more > 0}<b class="more" data-fade>+{row_.more}</b>{/if}
      {#if news && !open}
        <span class="news" data-fade>
          <span class="name clip">{news.name}</span>
          <span class="soft">{chargeText[news.charge]}</span>
        </span>
      {/if}
    </div>
  {/snippet}

  {#snippet card()}
    <ul class="list">
      {#each devices as device (device.id)}
        <li class={['device', device.charge]}>
          <span class="bar" data-fade="ground"><i style:--v={(device.level ?? 0) / 100}></i></span>
          <span class="glyph" data-morph={device.id}><Icon name={deviceIcon[device.kind]} size={24} /></span>
          <span class="who" data-fade>
            <span class="name clip">{device.name}</span>
            <span class="note">{chargeText[device.charge]}</span>
          </span>
          <b class="level" data-morph="{device.id} level">{device.level ?? '–'}</b>
        </li>
      {/each}
    </ul>
  {/snippet}
</Stock>

<style>
  .cells {
    padding: 0 6px;
    gap: 4px;
  }

  .cell {
    position: relative;
    display: grid;
    width: 44px;
    height: calc(var(--row) - 12px);
    padding: 4px 0 3px;
    align-content: space-between;
    justify-items: center;
  }

  .tank {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--r);
    background: var(--seat);
  }

  /* The seat is the gauge: it fills from below. */
  .tank i,
  .bar i {
    position: absolute;
    inset: 0;
    background: var(--seat-active);
    transform: scaleY(var(--v));
    transform-origin: 50% 100%;
    transition: transform var(--spring-slide);
  }

  .cell > span:not(.tank),
  .cell b {
    position: relative;
  }

  .cell b,
  .more {
    font: 700 16px/16px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .more {
    padding: 0 8px 0 4px;
    color: var(--ink-soft);
  }

  /* Running out: what is left is amber, and so is everything that says it. The gauge itself never lies. */
  .low i,
  .empty i {
    background: var(--seat-low);
  }

  /* In the row the figure stands on the level, so there only the picture of the device warns. */
  .cell:is(.low, .empty) > :not(b, .tank),
  .device:is(.low, .empty) .level {
    color: var(--warn);
  }

  .unknown {
    color: var(--ink-soft);
  }

  .news {
    display: grid;
    max-width: 180px;
    padding: 0 12px 0 6px;
  }

  .list {
    display: grid;
    width: 336px;
    padding: 12px;
    gap: 6px;
  }

  .device {
    position: relative;
    display: flex;
    align-items: center;
    height: 56px;
    padding: 0 16px 0 14px;
    gap: 14px;
  }

  .bar {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--r);
    background: var(--seat);
  }

  .bar i {
    transform: scaleX(var(--v));
    transform-origin: 0 50%;
  }

  .glyph,
  .level {
    position: relative;
  }

  .who {
    position: relative;
    display: grid;
    flex: 1;
    min-width: 0;
  }

  .note {
    font: 400 13px/17px var(--font-ui);
  }

  .level {
    font: 700 24px/28px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .device.unknown .who {
    color: var(--ink);
  }
</style>
