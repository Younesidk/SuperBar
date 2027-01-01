<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { AppsIntent } from '$lib/contract/AppsIntent';
  import type { AppsState } from '$lib/contract/AppsState';
  import { app } from '$lib/state.svelte';
  import { merged } from '../../islands/apps/fit';
  import { ask, change } from '../change.svelte';
  import DockPicture from '../parts/DockPicture.svelte';
  import Group from '../parts/Group.svelte';
  import { enabled as standing, MyDock } from '../parts/mydock.svelte';
  import { inGrid, settle, Sorter } from '../parts/sort.svelte';
  import Switch from '../parts/Switch.svelte';
  import AppTile from './AppTile.svelte';
  import HiddenApp from './HiddenApp.svelte';

  const enabled = $derived(app.settings!.islands.some((island) => island.id === 'apps' && island.enabled));
  const data = $derived(enabled ? (app.islands.apps as AppsState | null | undefined) : null);
  const send = (intent: AppsIntent) => ask('apps', intent);

  const sorter = new Sorter(inGrid, (keys) =>
    // Running apps without a pin stand between the pins. They keep their places.
    send({ type: 'reorder', keys: merged((data?.items ?? []).map((item) => item.key), keys) }),
  );
  const pins = $derived(sorter.sorted((data?.items ?? []).filter((item) => item.pinned), (item) => item.key));

  /** In a large window the dock stands below, and its apps change places with these. */
  const mine = new MyDock(standing, { close: true, apps: () => data && { ...data, items: inOrder(data.items) } });
  /** The pins as they lie here. What runs without one keeps its place between them. */
  function inOrder(items: AppsState['items']): AppsState['items'] {
    const next = pins.values();
    return items.map((item) => (item.pinned ? (next.next().value ?? item) : item));
  }

  function key(event: KeyboardEvent, at: { key: string; name: string }) {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key] as -1 | 1 | undefined;
    if (!by || !event.ctrlKey) return;
    event.preventDefault();
    void sorter.step(at.key, by, at.name);
  }
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && sorter.cancel()} />

<div class="apps">
  {#if data}
    <section class="leaflet" aria-labelledby="pins">
      <header>
        <h2 id="pins">Pinned to the dock</h2>
        <p class="note">Drag to change the order</p>
      </header>
      <ul class="grid" {@attach sorter.home} onpointermove={sorter.move} onpointerup={sorter.up} onpointercancel={sorter.cancel}>
        {#each pins as item, i (item.key)}
          {const held = $derived(sorter.held?.id === item.key ? sorter.held : null)}
          <li data-sort={item.key} data-held={held !== null} animate:settle>
            <!-- svelte-ignore a11y_no_static_element_interactions -- the pointer's way to do what the buttons do -->
            <div
              class={['pin', { held }]}
              style:transform={held ? `translate(${held.x}px, ${held.y}px)` : undefined}
              onpointerdown={(event) => sorter.down(event, item.key)}
              onkeydown={(event) => key(event, item)}
            >
              <AppTile name={item.name} icon={item.icon} missing={item.missing}>
                <button class="mini unpin" aria-label="Unpin {item.name}" onclick={() => void send({ type: 'unpin', key: item.key })}>
                  <Icon name="unpin" size={18} />
                </button>
                <button class="mini left" aria-label="Move {item.name} left" aria-disabled={i === 0} onclick={() => void sorter.step(item.key, -1, item.name)}>
                  <Icon name="chevron-left" size={18} />
                </button>
                <button class="mini right" aria-label="Move {item.name} right" aria-disabled={i === pins.length - 1} onclick={() => void sorter.step(item.key, 1, item.name)}>
                  <Icon name="chevron-right" size={18} />
                </button>
              </AppTile>
            </div>
          </li>
        {/each}
        <li>
          <button class="add" onclick={() => void send({ type: 'pinFile' })}><Icon name="plus" size={24} /><span>Pin an app</span></button>
        </li>
      </ul>
      <p class="unseen" aria-live="polite">{sorter.news}</p>
    </section>
  {:else}
    <section class="away leaflet">
      <h2>{enabled ? 'The apps are on their way' : 'The Apps island is off'}</h2>
      <p class="note">{enabled ? 'SuperBar is still looking at what is pinned and running.' : 'Pinned apps have no place on the dock without it.'}</p>
      {#if !enabled}
        <button class="act" onclick={() => void change({ type: 'setIslandEnabled', id: 'apps', enabled: true })}><Icon name="apps" size={20} />Turn it on</button>
      {/if}
    </section>
  {/if}

  <Group name="From Windows">
    <Switch
      icon="pin"
      label="Also show apps pinned to the Windows taskbar"
      note="What you pin or unpin there changes here as well."
      on={app.settings!.apps.followWindowsPins}
      onchange={(follow) => void change({ type: 'setFollowWindowsPins', follow })}
    />
    {#if data && data.hidden.length > 0}
      <div class="hidden">
        <p class="note">Pinned in Windows, hidden here</p>
        <ul>
          {#each data.hidden as item (item.key)}
            <li><HiddenApp {item} onshow={() => void send({ type: 'pin', key: item.key })} /></li>
          {/each}
        </ul>
      </div>
    {/if}
  </Group>

  <div class="whole"><DockPicture {mine} /></div>
</div>

<style>
  section {
    margin-bottom: 28px;
  }

  header {
    display: flex;
    align-items: baseline;
    padding-bottom: 12px;
    gap: 14px;
  }

  h2 {
    font: var(--type-title);
  }

  .grid {
    position: relative;
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(auto-fill, minmax(126px, 1fr));
  }

  .pin {
    position: relative;
    border-radius: 3px;
    transition: transform var(--spring-slide), z-index 0s 250ms;
  }

  .pin:hover,
  .pin:has(:focus-visible) {
    background: var(--seat);
  }

  .pin.held {
    z-index: 2;
    background: var(--surface-raised);
    box-shadow: var(--elevation);
    transition: none;
  }

  li:has(.held) {
    position: relative;
    z-index: 2;
  }

  .mini {
    position: absolute;
    opacity: 0;
  }

  .pin:hover .mini,
  .pin:has(:focus-visible) .mini {
    opacity: 1;
  }

  .mini:hover {
    background: var(--surface);
  }

  .pin .mini[aria-disabled='true'] {
    background: none;
    opacity: 0;
  }

  .unpin {
    top: 0;
    right: 0;
  }

  .left {
    top: 24px;
    left: 0;
  }

  .right {
    top: 24px;
    right: 0;
  }

  .add {
    display: grid;
    width: 100%;
    height: 116px;
    padding-top: 28px;
    border-radius: 3px 14px 3px 3px;
    color: var(--ink-soft);
    corner-top-right-shape: bevel;
    align-content: start;
    font: 500 14px/18px var(--font-ui);
    gap: 14px;
    justify-items: center;
  }

  .add :global(svg) {
    transition: transform var(--spring-nudge);
  }

  .add:hover :global(svg) {
    transform: translateY(-3px);
  }

  .hidden ul {
    display: grid;
    gap: 8px 24px;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  }

  .hidden .note {
    padding: 10px 0;
  }

  .away {
    display: grid;
    justify-items: start;
    gap: 4px;
  }

  .away .act {
    margin-top: 12px;
  }

  /* The apps lie on a sheet, and below it the dock they stand on, which makes room for them when they are many. */
  @media (width >= 1240px) {
    .apps {
      display: grid;
      align-items: start;
      min-height: calc(var(--room) - 38px);
      gap: 32px var(--gutter);
      grid-template-columns: minmax(0, 1fr) clamp(280px, 22vw, 420px);
      grid-template-rows: auto minmax(150px, 1fr);
      /* From the top of a tile to the middle of its icon. */
      --tile: clamp(136px, 9vw, 196px);
      --middle: calc(var(--tile) * 0.4);
    }

    section {
      --leaflet: var(--surface-raised);
      --edge: var(--accent-soft);

      position: relative;
      min-height: calc(var(--room) - 75px - 36vh);
      padding: 18px 24px 20px;
      margin: 5px 0 0;
      border-radius: 3px 20px 3px 3px;
      corner-top-right-shape: bevel;
      align-content: start;
    }

    .whole {
      --picture: 100%;

      align-self: stretch;
      grid-column: 1 / -1;
    }

    .grid {
      grid-template-columns: repeat(auto-fill, minmax(clamp(126px, 8vw, 200px), 1fr));
    }

    .add {
      height: var(--tile);
      padding-top: calc(var(--middle) - 12px);
      gap: calc(var(--tile) * 0.14);
    }

    .left,
    .right {
      top: calc(var(--middle) - 18px);
    }

    .apps > :global(.group) {
      padding-top: 11px;
      grid-template-columns: minmax(0, 1fr);
    }

    .hidden ul {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
