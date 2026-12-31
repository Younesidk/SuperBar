<script lang="ts">
  import Icon from '$design/Icon.svelte';
  import type { AppItem } from '$lib/contract/AppItem';
  import type { AppsIntent } from '$lib/contract/AppsIntent';
  import Menu from '$lib/ui/Menu.svelte';
  import type { Host, MenuEntry } from '../contract';
  import Problem from '../Problem.svelte';
  import AppIcon from './AppIcon.svelte';
  import { arrange } from './pictures';
  import Pictures from './Pictures.svelte';

  /** One app: its windows, and what can be done with it. */
  interface Props {
    item: AppItem;
    host: Host<AppsIntent>;
    open: boolean;
    /** How long the row is that the card stands on. */
    room: number;
    /** The most the card may take without pushing another island off the screen. */
    limit: number;
    /** Where the card stands. */
    place: number | undefined;
    close: () => void;
    onnew: () => void;
  }

  const single = (width: number) => ({ columns: 1, width, height: Math.round((width * 9) / 16), count: 1, w: 0, h: 0 });
  /** The actions with everything around them. */
  const ACTIONS = 286;
  /** On a short row the card may stick out this far, so that three windows still stand side by side. */
  const LEAST = 754;

  const { item, host, open, room, limit, place, close, onnew }: Props = $props();

  const send = (intent: AppsIntent) => void host.send(intent).catch(() => {});
  const running = $derived(item.windows.length > 0);
  /** More windows than this are easier to find by their title. */
  const PICTURES = 4;
  const at = $derived(item.windows.length === 1 ? single(Math.max(180, Math.min(400, limit - ACTIONS - 16))) : arrange(item.windows.length, Math.min(Math.max(room, LEAST), limit) - ACTIONS));
  const note = $derived(
    item.missing ? 'The app was not found' : !running ? 'Not running' : item.windows.length === 1 ? '1 window' : `${item.windows.length} windows`,
  );

  const entries = $derived<MenuEntry[]>([
    ...(item.missing ? [] : [{ label: running ? 'New window' : 'Open', icon: 'window-new' as const, main: !running, act: onnew }]),
    item.pinned
      ? { label: 'Unpin', icon: 'unpin', act: () => send({ type: 'unpin', key: item.key }) }
      : { label: 'Keep in the dock', icon: 'pin', act: () => send({ type: 'pin', key: item.key }) },
    ...(item.hasFile && !item.missing
      ? ([
          { label: 'Run as administrator', icon: 'shield', act: () => send({ type: 'runAsAdmin', key: item.key }) },
          { label: 'Open file location', icon: 'folder', act: () => send({ type: 'openLocation', key: item.key }) },
        ] as const)
      : []),
    ...(running
      ? ([
          'line',
          {
            label: item.windows.length > 1 ? 'Close all windows' : 'Close window',
            icon: 'close',
            danger: true,
            act: () => send({ type: 'closeAll', key: item.key }),
          },
        ] as const)
      : []),
  ]);
</script>

<div class={['card', { running }]} style:max-width={running ? null : `${limit}px`}>
  <header>
    <span data-fade><AppIcon {item} src={item.icon ? host.image(item.icon) : null} size={40} /></span>
    <div data-fade>
      <h2 class="clip">{item.name}</h2>
      <p class="soft">{note}</p>
    </div>
  </header>
  {#if host.problem}<div class="wrong" data-fade><Problem text={host.problem} /></div>{/if}

  {#if running && item.windows.length <= PICTURES}
    <div class="pictures"><Pictures {item} {host} {at} live={open} settle={340} {place} onpick={close} /></div>
  {:else if running}
    <ul class="windows" aria-label="Windows">
      {#each item.windows as window (window.id)}
        <li class={{ active: window.active }} data-fade>
          <button class="title" onclick={() => (send({ type: 'focusWindow', window: window.id }), close())}>
            <span class={['clip', { away: window.minimised }]}>{window.title || item.name}</span>
          </button>
          <button class="shut" aria-label="Close {window.title || item.name}" onclick={() => send({ type: 'closeWindow', window: window.id })}>
            <Icon name="close" size={18} />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="menu"><Menu {entries} {close} label="{item.name}, actions" flow={running ? 'list' : 'row'} /></div>
</div>

<style>
  .card {
    display: grid;
    align-items: start;
    padding: 6px;
    column-gap: 14px;
    grid-template:
      'head menu' auto
      'wrong menu' auto
      'windows menu' 1fr / auto minmax(220px, 1fr);
  }

  /* The actions stand right after what they are about, and near the row the hand comes from. */
  .running .menu {
    align-self: end;
  }

  .card:not(.running) {
    align-items: center;
    grid-template: 'head menu' auto 'wrong wrong' auto / auto 1fr;
  }

  header {
    display: flex;
    align-items: center;
    min-width: 0;
    padding: 16px 14px 10px 16px;
    gap: 14px;
    grid-area: head;
  }

  header div {
    min-width: 0;
  }

  h2 {
    max-width: 260px;
    font: var(--type-title);
  }

  .wrong {
    max-width: 320px;
    padding: 0 16px 8px;
    grid-area: wrong;
  }

  .menu {
    grid-area: menu;
  }

  .pictures {
    padding: 0 6px 6px;
    grid-area: windows;
  }

  .windows {
    display: grid;
    min-width: 320px;
    max-height: 340px;
    padding: 0 8px 8px;
    gap: 4px;
    grid-area: windows;
    overflow-y: auto;
  }

  li {
    display: flex;
    align-items: center;
    min-width: 0;
    height: 40px;
    border-radius: var(--r-s);
    background: var(--seat);
  }

  li.active {
    background: var(--seat-active);
  }

  .title {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 4px 0 12px;
    border-radius: var(--r-s);
  }

  .title .clip {
    display: block;
    max-width: 260px;
  }

  .away {
    color: var(--ink-soft);
  }

  li.active .away {
    color: var(--ink);
  }

  .title:hover .clip {
    color: var(--accent);
  }

  li.active .title:hover .clip {
    color: var(--ink);
  }

  .shut {
    display: grid;
    flex: none;
    width: 36px;
    height: 36px;
    margin-right: 2px;
    border-radius: var(--r-s);
    opacity: 0.6;
    place-items: center;
  }

  .shut:hover,
  .shut:focus-visible {
    background: var(--danger);
    color: var(--danger-ink);
    opacity: 1;
  }
</style>
