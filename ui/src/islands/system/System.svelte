<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { IconName } from '$design/icons';
  import { Clock, dateText, timeText } from '$lib/clock.svelte';
  import type { SystemIntent } from '$lib/contract/SystemIntent';
  import type { SystemState } from '$lib/contract/SystemState';
  import { Pending } from '$lib/pending.svelte';
  import Slider from '$lib/ui/Slider.svelte';
  import type { IslandProps, MenuEntry } from '../contract';
  import Problem from '../Problem.svelte';
  import Stock from '../Stock.svelte';
  import { networkIcon, networkText, networkTrouble, outputIcon, powerCharge, powerText, soundIcon } from './words';

  const { dock, data, host }: IslandProps<SystemState, SystemIntent> = $props();

  const send = (intent: SystemIntent) => void host.send(intent).catch(() => {});
  const settings = (page: string) => host.dock({ type: 'openWindowsSettings', page });

  // ---- time ----
  const clock = new Clock();
  const seconds = $derived(host.option('showSeconds') === true);
  const hours = $derived(host.option('clock'));
  $effect(() => (host.suspended ? undefined : clock.run(seconds ? 'second' : 'minute')));
  const time = $derived(
    timeText(clock.now, {
      locale: data.region.locale,
      hour12: hours === '12h' || (hours !== '24h' && data.region.hour12),
      seconds,
    }),
  );
  const date = $derived(dateText(clock.now, data.region.locale, 'short').split(/,?\s+(.*)/s));

  // ---- sound ----
  const level = new Pending<number>((v) => host.send({ type: 'setVolume', level: v }));
  const volume = $derived(data.volume && { ...data.volume, level: level.over(data.volume.level) });
  const outputs = $derived(data.outputs);
  const output = $derived(outputs.find((o) => o.current));
  let choosing = $state(false);

  /** The figure shows while it changes, whoever changes it, and leaves again. */
  let changing = $state(false);
  let known: number | undefined;
  $effect(() => {
    const now = volume?.level;
    const before = known;
    known = now;
    if (before === undefined || now === undefined || now === before) return;
    changing = true;
  });
  $effect(() => {
    if (!changing) return;
    void volume?.level;
    const timer = setTimeout(() => (changing = false), 1600);
    return () => clearTimeout(timer);
  });

  function wheel(event: WheelEvent) {
    if (!volume || event.deltaY === 0) return;
    level.set(Math.min(100, Math.max(0, volume.level - Math.sign(event.deltaY) * 2)));
  }

  const bright = new Pending<number>((v) => host.send({ type: 'setBrightness', level: v }));
  const brightness = $derived(data.brightness === null ? null : bright.over(data.brightness));

  // ---- network and power ----
  const trouble = $derived(networkTrouble(data.network));
  const charge = $derived(data.power ? powerCharge(data.power) : 'fine');
  const battery = $derived<IconName>(data.power?.charging ? 'battery-charging' : 'battery');

  const open = $derived(dock.openId === 'system');
  $effect(() => {
    if (!open) choosing = false;
  });

  const label = $derived(
    [
      `${time.time}${time.period ? ` ${time.period}` : ''}, ${dateText(clock.now, data.region.locale, 'long')}`,
      `Network: ${networkText(data.network)}`,
      volume && (volume.muted ? 'Sound muted' : `Volume ${volume.level} %`),
      data.power && `Battery ${data.power.level} %`,
    ]
      .filter(Boolean)
      .join('. '),
  );

  const entries = $derived<MenuEntry[]>([
    { label: 'Notifications and calendar', icon: 'bell', act: () => host.dock({ type: 'openNotifications' }) },
    { label: 'Windows quick settings', icon: 'settings', act: () => host.dock({ type: 'openQuickSettings' }) },
    { label: 'Date and time settings', icon: 'external', act: () => settings('dateandtime') },
  ]);

  function tray(event: MouseEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    host.dock({ type: 'openTray', x: box.left + box.width / 2 });
  }
</script>

{#snippet leaf(card: boolean)}
  <span class={['leaf', { card }]} data-part="leaf">
    <i data-morph="leaf" data-stretch></i>
    <span class="hours" data-morph="hours">{time.time}{#if time.period}<small>{time.period.toLowerCase()}</small>{/if}</span>
    {#if card || host.option('showDate') !== false}<span class="date" data-morph="date">{date[0]}<br />{date[1]}</span>{/if}
  </span>
{/snippet}

<!-- `astray`: switched on, and still not doing what it is for. -->
{#snippet seat(name: string, note: string, icon: IconName, on: boolean | null, change: (() => void) | null, page: string, morph?: string, astray = false)}
  <div class={['seat', { on: on === true && !astray, astray }]}>
    <i class="plate" data-part="plate" data-fade="ground"></i>
    <button
      class="main"
      role={change ? 'switch' : undefined}
      aria-checked={change ? on === true : undefined}
      aria-label={change ? name : `${name}, ${note}. Opens the Windows settings`}
      onclick={() => (change ? change() : settings(page))}
    >
      {#if morph}<span class="tight" data-morph={morph}><Icon name={icon} size={22} /></span>{:else}<span data-fade><Icon name={icon} size={22} /></span>{/if}
      <span class="what" data-fade><b class="clip">{name}</b><small class="clip">{note}</small></span>
    </button>
    {#if change}
      <button class="more" data-fade aria-label="{name} settings" onclick={() => settings(page)}><Icon name="chevron-right" size={18} /></button>
    {/if}
  </div>
{/snippet}

<Stock {dock} {host} id="system" {label} tone={trouble || charge === 'empty' ? 'warn' : 'plain'} {entries} onwheel={open ? undefined : wheel}>
  {#snippet row()}
    <div class="row-line rest">
      {#if host.option('showTray') !== false}
        <button class="press tray" aria-label="Hidden icons" data-fade onclick={tray}><Icon name="chevron-up" size={20} /></button>
      {/if}
      {#if data.doNotDisturb}<span data-fade><Icon name="moon" size={20} label="Do not disturb is on" /></span>{/if}
      <span data-morph="network"><Icon name={networkIcon(data.network)} size={20} /></span>
      {#if trouble}<span class="word" data-fade>{trouble}</span>{/if}
      {#if volume}
        <span data-morph="volume"><Icon name={soundIcon(volume)} size={20} /></span>
        {#if volume.muted}<span class="word" data-fade>Muted</span>
        {:else if changing && !open}<b class="figure" data-fade>{volume.level}</b>{/if}
      {/if}
      {#if data.power}
        <span class={['power', charge]} data-morph="charge"><Icon name={battery} size={22} level={data.power.level / 100} /></span>
        <b class={['figure', charge]} data-morph="percent">{data.power.level}</b>
      {/if}
      {@render leaf(false)}
    </div>
  {/snippet}

  {#snippet card()}
    <div class="settings">
      <div class="seats">
        {#if data.wifi}
          {const wifi = $derived(data.wifi)}
          {@render seat(
            'Wi-Fi',
            wifi.on ? networkText(data.network) : 'Off',
            wifi.on ? networkIcon(data.network) : 'wifi-off',
            wifi.on,
            wifi.canChange ? () => send({ type: 'setWifi', on: !wifi.on }) : null,
            'network-wifi',
            'network',
            wifi.on && trouble !== null,
          )}
        {:else}
          {@render seat('Network', networkText(data.network), networkIcon(data.network), trouble === null, null, 'network-status', 'network')}
        {/if}
        {#if data.bluetooth}
          {const bluetooth = $derived(data.bluetooth)}
          {@render seat(
            'Bluetooth',
            bluetooth.on ? 'On' : 'Off',
            'bluetooth',
            bluetooth.on,
            bluetooth.canChange ? () => send({ type: 'setBluetooth', on: !bluetooth.on }) : null,
            'bluetooth',
          )}
        {/if}
        {@render seat(
          'Do not disturb',
          data.doNotDisturb === null ? 'In Settings' : data.doNotDisturb ? 'On' : 'Off',
          'moon',
          data.doNotDisturb,
          null,
          'notifications',
        )}
      </div>

      {#if host.problem}<div data-fade><Problem text={host.problem} /></div>{/if}

      {#if volume}
        <div class="slide">
          <Slider class="amount" value={volume.muted ? 0 : volume.level / 100} label="Volume" text={volume.muted ? 'Muted' : `${volume.level} %`} onchange={(v) => level.set(Math.round(v * 100))}>
            <span class="bar" data-fade="ground"><i></i></span>
          </Slider>
          <button class="glyph" aria-label={volume.muted ? 'Turn sound on' : 'Mute'} aria-pressed={volume.muted} onclick={() => send({ type: 'setMuted', muted: !volume.muted })}>
            <span class="tight" data-morph="volume"><Icon name={soundIcon(volume)} size={22} /></span>
          </button>
          <b class={['amount-figure', { word: volume.muted }]} data-fade>{volume.muted ? 'Muted' : volume.level}</b>
        </div>
      {/if}

      {#if outputs.length > 0}
        <div class="outputs">
          <button class="output" data-fade aria-expanded={choosing} disabled={outputs.length < 2} onclick={() => (choosing = !choosing)}>
            <Icon name={output ? outputIcon[output.kind] : 'speaker'} size={20} />
            <span class="clip">{output?.name ?? 'Choose where sound plays'}</span>
            {#if outputs.length > 1}<Icon name={choosing ? 'chevron-up' : 'chevron-down'} size={18} />{/if}
          </button>
          {#if choosing}
            <div role="radiogroup" aria-label="Sound output" class="choices">
              {#each outputs.filter((o) => !o.current) as other (other.id)}
                <button class="output" role="radio" aria-checked="false" onclick={() => (send({ type: 'setOutput', id: other.id }), (choosing = false))}>
                  <Icon name={outputIcon[other.kind]} size={20} /><span class="clip">{other.name}</span>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}

      {#if brightness !== null}
        <div class="slide">
          <Slider class="amount" value={brightness / 100} label="Brightness" text="{brightness} %" onchange={(v) => bright.set(Math.round(v * 100))}>
            <span class="bar" data-fade="ground"><i></i></span>
          </Slider>
          <span class="glyph" data-fade><Icon name="sun" size={22} /></span>
          <b class="amount-figure" data-fade>{brightness}</b>
        </div>
      {/if}

      <div class="foot" data-part="foot">
        {#if data.power}
          <button class="energy" aria-label="Battery settings" onclick={() => settings('batterysaver')}>
            <span class={charge} data-morph="charge"><Icon name={battery} size={28} level={data.power.level / 100} /></span>
            <span>
              <b class={['percent', charge]} data-morph="percent">{data.power.level}</b>
              <small data-fade>{powerText(data.power)}</small>
            </span>
          </button>
        {:else}
          <button class="energy" data-fade onclick={() => host.dock({ type: 'openQuickSettings' })}>
            <Icon name="settings" size={22} /><span>All quick settings</span>
          </button>
        {/if}
        <button class="time" aria-label="Notifications and calendar" onclick={() => host.dock({ type: 'openNotifications' })}>
          {@render leaf(true)}
        </button>
      </div>
    </div>
  {/snippet}
</Stock>

<style>
  .rest {
    padding-left: 14px;
    gap: 10px;
  }

  .tray {
    margin: 0 -4px 0 -8px;
  }

  .word {
    margin-left: -3px;
    font: 500 13px/17px var(--font-ui);
  }

  .figure {
    margin-left: -4px;
    font: 700 16px/16px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .low,
  .empty,
  .astray .what small {
    color: var(--warn);
  }


  /* A travelling glyph must not carry the empty rest of its cell: its width decides how much it grows. */
  .tight {
    display: grid;
    width: max-content;
    justify-self: start;
  }

  .glyph .tight {
    justify-self: center;
  }

  .leaf {
    --k: 1;
    position: relative;
    display: flex;
    align-items: center;
    height: calc((var(--row) - 12px) * var(--k));
    padding: 0 calc(18px * var(--k)) 0 calc(14px * var(--k));
    margin: 0 6px 0 4px;
    gap: calc(10px * var(--k));
  }

  .leaf i {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    background: var(--surface-raised);
  }

  .leaf span {
    position: relative;
  }

  .leaf.card {
    --k: 1.54;
    margin: 0;
  }

  .hours {
    font: 700 calc(26px * var(--k)) / 1 var(--font-figure);
    letter-spacing: -0.04em;
  }

  .hours small {
    margin-left: 0.2em;
    font: 500 0.5em/1 var(--font-ui);
    letter-spacing: 0;
  }

  .date {
    color: var(--ink-soft);
    font: 400 calc(13px * var(--k)) / calc(16px * var(--k)) var(--font-ui);
  }

  .leaf.card .date {
    font: 400 16px/20px var(--font-ui);
  }

  /* ---- the card ---- */
  .settings {
    display: grid;
    width: 432px;
    padding: 14px 14px 0;
    gap: 10px;
  }

  .seats {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: 8px;
  }

  .seat {
    position: relative;
    height: 76px;
  }

  .plate {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    background: var(--seat);
    transition: background-color 120ms linear;
  }

  .on > .plate {
    background: var(--seat-active);
  }

  .main {
    position: absolute;
    inset: 0;
    display: grid;
    padding: 12px;
    border-radius: var(--r);
    align-content: space-between;
  }

  .main :global(svg) {
    transition: transform var(--spring-nudge);
  }

  .main:hover :global(svg) {
    transform: translateY(-1px);
  }

  .main:active :global(svg) {
    transform: translateY(1px);
  }

  .what {
    display: grid;
    min-width: 0;
  }

  .what b {
    font: 500 14px/17px var(--font-ui);
  }

  .what small {
    font: 400 13px/16px var(--font-ui);
  }

  .seat .more {
    position: absolute;
    top: 0;
    right: 0;
    display: grid;
    width: 36px;
    height: 36px;
    border-radius: var(--r);
    opacity: 0.75;
    place-items: center;
  }

  .seat .more:hover {
    opacity: 1;
  }

  .slide {
    position: relative;
    height: 44px;
  }

  .slide :global(.amount) {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--r);
  }

  .bar,
  .bar i {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--r);
    background: var(--seat);
  }

  .bar i {
    border-radius: 0;
    background: var(--seat-active);
    transform: translateX(calc((var(--v) - 1) * 100%));
  }

  /* The end of the fill is what the hand holds. */
  .bar i::after {
    position: absolute;
    inset: 0 0 0 auto;
    width: 4px;
    background: var(--accent);
    content: '';
  }

  .glyph {
    position: absolute;
    inset: 0 auto 0 0;
    display: grid;
    width: 48px;
    border-radius: var(--r);
    place-items: center;
  }

  span.glyph {
    pointer-events: none;
  }

  .amount-figure {
    position: absolute;
    right: 14px;
    font: 700 24px/44px var(--font-figure);
    letter-spacing: -0.04em;
    pointer-events: none;
  }

  .amount-figure.word {
    font: 500 15px/44px var(--font-ui);
    letter-spacing: 0;
  }

  .outputs {
    display: grid;
    margin-top: -4px;
  }

  .output {
    display: flex;
    align-items: center;
    width: 100%;
    height: 36px;
    padding: 0 12px 0 14px;
    gap: 12px;
    border-radius: var(--r);
  }

  .output .clip {
    flex: 1;
  }

  .output:not(:disabled):hover {
    background: var(--seat);
  }

  .foot {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    padding-bottom: 14px;
    gap: 8px;
  }

  .energy {
    display: flex;
    flex: 1;
    align-items: center;
    padding-left: 12px;
    gap: 14px;
    border-radius: var(--r);
  }

  .energy:hover {
    background: var(--seat);
  }

  .energy > span {
    display: grid;
  }

  .percent {
    font: 700 24px/26px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .energy small {
    color: var(--ink-soft);
    font: 400 13px/17px var(--font-ui);
  }

  .time {
    border-radius: var(--r);
  }

  .time:hover .hours {
    color: var(--accent);
  }

  /* A small screen or a high scaling: the apps need the room more. */
  @media (width < 1240px) {
    .rest .date {
      display: none;
    }
  }
</style>
