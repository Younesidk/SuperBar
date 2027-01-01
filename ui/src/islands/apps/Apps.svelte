<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import Icon from '$design/Icon.svelte';
  import type { AppItem } from '$lib/contract/AppItem';
  import type { AppsIntent } from '$lib/contract/AppsIntent';
  import type { AppsState } from '$lib/contract/AppsState';
  import Menu from '$lib/ui/Menu.svelte';
  import { reorder, step } from '$lib/reorder';
  import type { IslandProps } from '../contract';
  import Stock from '../Stock.svelte';
  import AppCard from './AppCard.svelte';
  import AppIcon from './AppIcon.svelte';
  import { fit, merged, sorted } from './fit';
  import { arrange, over } from './pictures';
  import Pictures from './Pictures.svelte';
  import { rise, TIME } from './rise';
  import { seatOf, seatText, type Seat } from './seat';

  const { dock, data, host }: IslandProps<AppsState, AppsIntent> = $props();

  const DRAG_PX = 5;

  const theme = $derived(dock.theme);
  const AppMark = $derived(theme.AppMark);
  const shape = $derived(theme.geometry.apps);
  const cell = $derived(shape.cell);
  const first = $derived(shape.start);
  /** Cards stand on one app instead of on the whole row. */
  const perched = $derived(shape.card !== 'row');
  const at = $derived(dock.x('apps') ?? 0);
  /** The most a card may take: up to the neighbours, or over them. */
  const limit = $derived(perched ? dock.viewport - 2 * dock.side : dock.room('apps'));

  const send = (intent: AppsIntent) => host.send(intent).catch(() => {});

  // ---- what stands where ----
  /** The order the hand just made, until Windows' side agrees. */
  let wanted = $state.raw<readonly string[] | null>(null);
  const items = $derived(sorted(data.items, wanted));
  const cells = $derived(Math.floor((dock.room('apps') - first - shape.end) / cell));
  /** The apps without a place in the row. During a drag nobody joins or leaves them: not under the hand. */
  let away = $state.raw<ReadonlySet<string> | null>(null);
  const row_ = $derived(away ? { shown: items.filter((i) => !away!.has(i.key)), rest: items.filter((i) => away!.has(i.key)) } : fit(items, cells));
  const shown = $derived(row_.shown);
  const rest = $derived(row_.rest);
  $effect(() => {
    // Confirmed, or changed by someone else: either way it is no longer up to us.
    void data;
    if (!untrack(() => drag)) wanted = null;
  });

  const carded = $derived(dock.openId === 'apps');

  // ---- starting ----
  /** Apps that were clicked and have no window yet. */
  const starting = new SvelteMap<string, ReturnType<typeof setTimeout>>();
  function start(key: string) {
    clearTimeout(starting.get(key));
    starting.set(key, setTimeout(() => starting.delete(key), 8000));
  }

  function click(item: AppItem) {
    if (dragged) return;
    dock.close();
    if (item.windows.length === 0) start(item.key);
    void send({ type: 'click', key: item.key });
  }

  function another(item: AppItem) {
    dock.close();
    start(item.key);
    void send({ type: 'newWindow', key: item.key });
  }

  // ---- moving an app ----
  let drag = $state.raw<{ key: string; x: number; before: readonly string[] } | null>(null);
  /**
   * During a drag the elements stay where they are in the page and only move on the screen: an element that is taken
   * out and put back somewhere else loses the pointer.
   */
  const rendered = $derived(drag ? sorted(shown, drag.before) : shown);
  const placeOf = $derived(new Map(shown.map((item, i) => [item.key, i])));

  const NOBODY: Seat = { pose: 'closed', segments: [] };
  /** The apps that did not fit, as if they were one. */
  const restSeat = $derived<Seat>(rest.some((item) => seatOf(item).pose === 'attention') ? { pose: 'attention', segments: [] } : NOBODY);

  // ---- what is under the pointer: its name, or its windows ----
  const NAME_DELAY = 350;
  /** Long enough to get from the app to a picture, past the corner of the app beside it. */
  const LEAVE_DELAY = 280;
  const CROSS_DELAY = 90;
  let named = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const nameAt = $derived(named === null ? -1 : shown.findIndex((item) => item.key === named));
  const nameText = $derived(host.problem ?? shown[nameAt]?.name);

  function hover(key: string | null) {
    clearTimeout(timer);
    const to = (delay: number) => (timer = setTimeout(() => (named = key), delay));
    if (key === null) to(pictured ? LEAVE_DELAY : 120);
    else if (named === null) to(NAME_DELAY);
    else if (pictured && key !== named) to(CROSS_DELAY);
    else named = key;
  }
  /** On the way up to the pictures the pointer may pass over the app beside; that one has to wait. */
  function aim(event: PointerEvent, key: string) {
    if (pictured && key !== named && event.movementY < 0) hover(key);
  }
  const calm = $derived(!drag && dock.openId !== 'apps' && !host.suspended);
  const pictured = $derived(calm && !host.problem && nameAt >= 0 && shown[nameAt]!.windows.length > 0 ? shown[nameAt]! : null);
  const nameShown = $derived(calm && !pictured && nameAt >= 0);

  /** The straight part of the edge. A tab stands on it and never beside it. */
  const width = $derived(first + (shown.length + (rest.length > 0 ? 1 : 0)) * cell + shape.end);
  const straight = $derived(width - shape.corner);
  const middle = $derived(first + Math.max(0, nameAt) * cell + cell / 2);
  const topOf = (index: number) => shape.top(shown[index] ? seatOf(shown[index]) : restSeat, index);
  const tiles = $derived(pictured ? arrange(pictured.windows.length, perched ? limit : straight) : null);
  const tilesAt = $derived(tiles ? over(middle, tiles.w, perched ? dock.side - at : 0, perched ? dock.viewport - dock.side - at : straight) : 0);
  /** Where a name or the window pictures begin: above the app, and the pictures above everyone they stand over. */
  const height = $derived.by(() => {
    if (nameAt < 0) return 0;
    if (!tiles) return topOf(nameAt);
    const under = shown.map((_, i) => i).filter((i) => first + (i + 1) * cell > tilesAt && first + i * cell < tilesAt + tiles.w);
    return Math.max(topOf(nameAt), ...under.map(topOf));
  });
  $effect(() => {
    const stem = { id: 'apps', from: height, on: { x: middle - cell / 2, w: cell } };
    if (tiles) dock.reach = { ...stem, x: tilesAt, w: tiles.w, h: height + tiles.h };
    else dock.reach = nameShown ? { ...stem, x: middle - 165, w: 330, h: height + 30 } : null;
  });

  // ---- what stands above the row, or on one app of it ----
  type Panel = { kind: 'app'; key: string } | { kind: 'dock' } | { kind: 'rest' };
  let panel = $state.raw<Panel>({ kind: 'dock' });
  const chosen = $derived(panel.kind === 'app' ? data.items.find((item) => item.key === (panel as { key: string }).key) : undefined);
  $effect(() => {
    // The app the card was about is gone.
    if (panel.kind === 'app' && !chosen && dock.openId === 'apps') dock.close();
  });

  function show(next: Panel, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    hover(null);
    named = null;
    const same = dock.openId === 'apps' && JSON.stringify(next) === JSON.stringify(panel);
    if (same) return dock.close();
    panel = next;
    // The menu key and Shift + F10 come without the right mouse button.
    dock.open('apps', 'card', event.type === 'click' ? event.detail === 0 : event.button !== 2);
  }

  /** A click follows every release; the one after a drag must not start anything. */
  let dragged = false;
  let press: { key: string; from: number; at: number; pointer: number } | null = null;

  const slots = $derived(shown.map((item) => ({ id: item.key, w: cell })));

  function down(event: PointerEvent, item: AppItem, index: number) {
    dragged = false;
    if (event.button !== 0 || dock.openId === 'apps') return;
    // The island must not be dragged along.
    event.stopPropagation();
    press = { key: item.key, from: event.clientX, at: index * cell, pointer: event.pointerId };
  }

  function move(event: PointerEvent) {
    if (!press) return;
    // The button came up where nobody told us, over the desktop.
    if (!(event.buttons & 1)) return drop(true);
    const dx = event.clientX - press.from;
    if (!drag && Math.abs(dx) < DRAG_PX) return;
    if (!drag) {
      (event.currentTarget as HTMLElement).setPointerCapture(press.pointer);
      away = new Set(rest.map((item) => item.key));
    }
    dragged = true;
    const x = Math.min((shown.length - 1) * cell, Math.max(0, press.at + dx));
    drag = { key: press.key, x, before: drag?.before ?? shown.map((item) => item.key) };
    const next = reorder(slots, press.key, x, 0).map((slot) => slot.id);
    if (next.some((key, i) => key !== shown[i]?.key)) wanted = merged(items.map((i) => i.key), next);
  }

  function drop(keep: boolean) {
    press = null;
    if (!drag) return;
    drag = null;
    away = null;
    setTimeout(() => (dragged = false), 0);
    if (keep && wanted) void send({ type: 'reorder', keys: [...wanted] });
    else wanted = null;
  }

  function key(event: KeyboardEvent, item: AppItem) {
    if (event.key === 'Escape' && drag) return drop(false);
    if (!event.ctrlKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    event.stopPropagation();
    const next = step(slots, item.key, event.key === 'ArrowLeft' ? -1 : 1).map((slot) => slot.id);
    wanted = merged(items.map((i) => i.key), next);
    void send({ type: 'reorder', keys: [...wanted] });
    // Moving the element in the page takes its focus away.
    const el = event.currentTarget as HTMLElement;
    void tick().then(() => el.focus());
  }

  /** Windows + number counts what is in sight, and only this page knows that. */
  let told = '';
  $effect(() => {
    if (drag) return;
    const keys = [...shown, ...rest].map((item) => item.key);
    if (keys.join('\n') === told) return;
    told = keys.join('\n');
    void send({ type: 'seen', keys });
  });

  // ---- what the theme draws around the apps ----
  const isChosen = (item: AppItem) => (carded && chosen?.key === item.key) || pictured?.key === item.key;
  $effect.pre(() => {
    dock.apps = {
      width,
      apps: shown.map((item) => ({ name: item.key, seat: seatOf(item) })),
      more: rest.length > 0 ? restSeat : null,
      front: shown.findIndex((item) => seatOf(item).pose === 'focused'),
      chosen: carded && panel.kind === 'rest' ? shown.length : shown.findIndex(isChosen),
      drag: drag && { index: placeOf.get(drag.key) ?? 0, x: drag.x },
    };
  });

  $effect.pre(() => {
    if (!perched) return;
    const index = panel.kind === 'app' ? shown.findIndex((item) => item.key === (panel as { key: string }).key) : panel.kind === 'rest' ? shown.length : -1;
    dock.anchor = index < 0 ? { x: 0, w: first, top: shape.top(NOBODY, -1) } : { x: first + index * cell, w: cell, top: topOf(index) };
  });

  $effect(() => () => {
    clearTimeout(timer);
    for (const t of starting.values()) clearTimeout(t);
    dock.reach = null;
    dock.apps = null;
    dock.anchor = null;
  });
</script>

<div class="apps" data-part="apps" data-carded={carded || undefined} data-spread={pictured ? '' : undefined}>
  <Stock {dock} {host} id="apps" label="Apps">
    {#snippet row()}
      <div
        class="row-line"
        role="toolbar"
        tabindex="-1"
        aria-label="Apps"
        style:width="{width}px"
        oncontextmenu={(event) => show({ kind: 'dock' }, event)}
      >
        <button class="start" data-part="start" style:width="{first}px" aria-label="Start" onclick={() => host.dock({ type: 'openStart' })}>
          <AppMark {dock} kind="start" seat={NOBODY} name="start" index={-1} starting={false} chosen={carded && panel.kind === 'dock'} dragging={false} />
          <span class="glyph" data-part="glyph"><Icon name="start" size={26} /></span>
        </button>
        {#each rendered as item (item.key)}
          {const i = $derived(placeOf.get(item.key) ?? 0)}
          {const seat = $derived(seatOf(item))}
          {const mine = $derived(drag?.key === item.key)}
          {const waits = $derived(starting.has(item.key) && item.windows.length === 0)}
          {const shows = $derived(isChosen(item))}
          <button
            class={['app', seat.pose, { dragging: mine, missing: item.missing }]}
            data-part="app"
            data-pose={seat.pose}
            data-windows={seat.segments.length || undefined}
            data-chosen={shows || undefined}
            style:width="{cell}px"
            style:transform="translateX({first + (mine ? drag!.x : i * cell)}px)"
            style:--windows={seat.segments.length || null}
            aria-label={seatText(item)}
            onclick={() => click(item)}
            onauxclick={(event) => event.button === 1 && another(item)}
            oncontextmenu={(event) => show({ kind: 'app', key: item.key }, event)}
            onpointerdown={(event) => down(event, item, i)}
            onpointermove={(event) => (move(event), aim(event, item.key))}
            onpointerup={() => drop(true)}
            onpointercancel={() => drop(false)}
            onpointerenter={() => hover(item.key)}
            onpointerleave={() => hover(null)}
            onkeydown={(event) => key(event, item)}
          >
            <AppMark {dock} kind="app" {seat} name={item.key} index={i} starting={waits} chosen={shows} dragging={mine} />
            <span class="icon" data-part="icon"><AppIcon {item} src={item.icon ? host.image(item.icon) : null} size={shape.icon} /></span>
            {#if item.badge}<img class="badge" data-part="badge" src={host.image(item.badge)} alt="" />{/if}
          </button>
        {/each}
        {#if rest.length > 0}
          <button
            class={['app rest', { asks: restSeat.pose === 'attention' }]}
            data-part="more"
            style:width="{cell}px"
            style:transform="translateX({first + shown.length * cell}px)"
            aria-label="{rest.length} more apps"
            onclick={(event) => show({ kind: 'rest' }, event)}
          >
            <AppMark {dock} kind="more" seat={restSeat} name="more" index={shown.length} starting={false} chosen={carded && panel.kind === 'rest'} dragging={false} />
            <span class="icon" data-part="icon"><b>+{rest.length}</b></span>
          </button>
        {/if}
      </div>
      <!-- The edge grows a tab: the name, or a picture of every window. -->
      <div class="names" data-part="names" style:--app-top="{height}px" aria-hidden="true">
        <span data-part="name" data-shown={nameShown || undefined} class={['tab', { shown: nameShown, wrong: host.problem !== null }]} style:translate="calc({middle}px - 50%) 0">{nameText}</span>
        {#each pictured ? [pictured] : [] as item (item.key)}
          {let pictures = $state<Pictures>()}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="windows"
            data-part="windows"
            style:left="{tilesAt}px"
            transition:rise
            onintrostart={() => pictures?.show()}
            onoutrostart={() => pictures?.clear()}
            onpointerenter={() => hover(item.key)}
            onpointerleave={() => hover(null)}
            onpointerdown={(event) => event.stopPropagation()}
            oncontextmenu={(event) => show({ kind: 'app', key: item.key }, event)}
          >
            <Pictures bind:this={pictures} {item} {host} at={tiles ?? arrange(item.windows.length, perched ? limit : straight)} live tab settle={TIME + 15} place={at + tilesAt} mouseOnly onpick={() => (hover(null), (named = null))} />
          </div>
        {/each}
      </div>
    {/snippet}

    {#snippet above(close)}
      {#if panel.kind === 'app' && chosen}
        <AppCard item={chosen} {host} open={carded} room={width} {limit} place={perched && dock.perch ? at + dock.perch.x : dock.x('apps')} {close} onnew={() => another(chosen)} />
      {:else if panel.kind === 'rest'}
        <div class="more">
          {#each rest as item (item.key)}
            <button class={['name-row', seatOf(item).pose]} data-fade onclick={() => click(item)} oncontextmenu={(event) => show({ kind: 'app', key: item.key }, event)}>
              <AppIcon {item} src={item.icon ? host.image(item.icon) : null} size={24} />
              <span class="clip">{item.name}</span>
              {#if item.windows.length > 0}<b>{item.windows.length}</b>{/if}
            </button>
          {/each}
        </div>
      {:else}
        <Menu entries={[{ label: 'Pin an app', icon: 'plus', act: () => void send({ type: 'pinFile' }) }, ...host.menu]} {close} flow="columns" />
      {/if}
    {/snippet}
  </Stock>
</div>

<style>
  .row-line {
    position: relative;
  }

  .start {
    display: grid;
    position: relative;
    height: var(--row);
    color: var(--accent);
    place-items: center;
  }

  .start .glyph {
    display: grid;
    position: relative;
  }

  .start .glyph :global(svg),
  .icon {
    transition: transform var(--spring-nudge);
  }

  .start:focus-visible {
    outline-offset: -4px;
  }

  .start:hover .glyph :global(svg) {
    transform: translateY(-3px);
  }

  .start:active .glyph :global(svg) {
    transform: translateY(1px);
  }

  .app {
    position: absolute;
    top: 0;
    left: 0;
    display: grid;
    height: var(--row);
    place-items: center;
    transition: transform var(--spring-slide);
  }

  .app.dragging {
    z-index: 3;
    transition: none;
  }

  .icon {
    position: relative;
    display: grid;
    place-items: center;
  }

  .app:hover .icon {
    transform: translateY(-3px);
  }

  .app:active .icon {
    transform: translateY(1px);
  }

  .app:hover + .app .icon {
    transform: translateX(2px);
  }

  .app:has(+ .app:hover) .icon {
    transform: translateX(-2px);
  }

  .app.dragging .icon {
    transform: translateY(-6px) scale(1.06);
  }

  .missing .icon {
    opacity: 0.45;
  }

  .badge {
    position: absolute;
    top: 5px;
    right: 2px;
    width: 18px;
    height: 18px;
  }

  .rest b {
    font: 700 16px/20px var(--font-figure);
    letter-spacing: -0.04em;
  }

  .asks b {
    color: var(--warn);
  }

  /* ---- the name: it comes up from behind the edge it stands on ---- */
  .names {
    position: absolute;
    bottom: calc(var(--row) + var(--app-top));
    left: 0;
    width: 0;
    height: 34px;
    overflow: visible;
    clip-path: inset(-100vh -100vw 0 -100vw);
    pointer-events: none;
  }

  .tab {
    position: absolute;
    bottom: 0;
    left: 0;
    max-width: 320px;
    padding: 0 11px;
    overflow: hidden;
    border-radius: var(--r) var(--r) 0 0;
    background: var(--accent-soft);
    color: var(--ink);
    font: 500 13px/29px var(--font-ui);
    text-overflow: ellipsis;
    transform: translateY(100%);
    transition: transform var(--spring-nudge);
    white-space: nowrap;
  }

  .tab.shown {
    transform: none;
    transition:
      transform var(--spring-nudge),
      translate var(--spring-nudge);
  }

  .windows {
    position: absolute;
    bottom: 0;
    border-radius: var(--r) var(--r) 0 0;
    background: var(--accent-soft);
    pointer-events: auto;
  }

  /* ---- the rest ---- */
  .more {
    display: grid;
    max-height: 460px;
    padding: 10px;
    gap: 4px;
    grid-template-columns: repeat(2, minmax(200px, 1fr));
    overflow-y: auto;
  }

  .name-row {
    display: flex;
    align-items: center;
    min-width: 0;
    height: 44px;
    padding: 0 12px;
    gap: 12px;
    border-radius: var(--r-s);
  }

  .name-row .clip {
    flex: 1;
  }

  .name-row b {
    font: 700 14px/20px var(--font-figure);
  }

  .name-row:not(.closed) {
    background: var(--seat);
  }

  .name-row.focused {
    background: var(--seat-active);
  }

  .name-row:hover {
    background: var(--surface-raised);
  }
</style>
