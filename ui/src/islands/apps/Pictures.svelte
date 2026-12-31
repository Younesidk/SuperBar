<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import Icon from '$design/Icon.svelte';
  import type { AppItem } from '$lib/contract/AppItem';
  import type { AppsIntent } from '$lib/contract/AppsIntent';
  import type { Host } from '../contract';
  import AppIcon from './AppIcon.svelte';
  import { previewsOf, type Arrangement } from './pictures';

  /**
   * One tile per window: its title and a live picture. Windows paints the pictures over the page and they do not
   * move with it, so they are asked for when everything stands still and taken away before anything moves.
   * Below each picture the page has the app's icon, for windows that have none.
   */
  interface Props {
    item: AppItem;
    host: Host<AppsIntent>;
    at: Arrangement;
    /** The tiles stand still, or will soon. */
    live: boolean;
    /** How long the movement takes that brings them in, in ms. */
    settle: number;
    /** Changes when the tiles are somewhere else. */
    place?: number;
    onpick: () => void;
    /** They stand on a tab of their own, whose corner is cut. */
    tab?: boolean;
    /** Only for the mouse; the same windows can be reached with the keyboard elsewhere. */
    mouseOnly?: boolean;
  }

  const { item, host, at, live, settle, place = 0, onpick, tab = false, mouseOnly = false }: Props = $props();

  const windows = $derived(item.windows.slice(0, at.count));
  const frames = new SvelteMap<number, HTMLElement>();
  const send = (intent: AppsIntent) => void host.send(intent).catch(() => {});

  let asked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  export function clear() {
    clearTimeout(timer);
    if (asked) send({ type: 'showPreviews', previews: [] });
    asked = false;
  }

  /** On a busy PC the movement can start late and still be under way when its time is over. */
  const moving = () => {
    const [first] = frames.values();
    return document.getAnimations().some(({ playState, effect }) => {
      const at = playState === 'running' && effect instanceof KeyframeEffect ? effect.target : null;
      return !!first && !!at?.contains(first);
    });
  };

  export function show(wait = settle, more = 20) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (more > 0 && moving()) return show(16, more - 1);
      const previews = previewsOf(windows, (id) => frames.get(id)?.getBoundingClientRect(), devicePixelRatio);
      if (previews.length === 0) return clear();
      asked = true;
      send({ type: 'showPreviews', previews });
    }, wait);
  }

  // Titles change all the time and move nothing.
  const what = $derived([at.width, at.columns, place, ...windows.map((w) => (w.minimised ? -w.id : w.id))].join());
  $effect(() => {
    void what;
    const wanted = live && !host.suspended;
    untrack(() => {
      clear();
      if (wanted) show();
    });
  });
  $effect(() => clear);

  const frame = (id: number) => (el: HTMLElement) => {
    frames.set(id, el);
    return () => void frames.delete(id);
  };
</script>

<ul style:grid-template-columns="repeat({at.columns}, {at.width + 8}px)" aria-label="Windows">
  {#each windows as window, i (window.id)}
    {const title = $derived(window.title || item.name)}
    <li class={{ active: window.active, away: window.minimised, asks: window.attention }} data-corner={(tab && i === at.columns - 1) || undefined} data-fade>
      <button
        class="pick"
        tabindex={mouseOnly ? -1 : undefined}
        aria-label={window.minimised ? `${title}, minimised` : title}
        onclick={() => (send({ type: 'focusWindow', window: window.id }), onpick())}
        onauxclick={(event) => event.button === 1 && send({ type: 'closeWindow', window: window.id })}
      >
        <span class="title clip">{title}</span>
        <span class="frame" style:height="{at.height}px" {@attach frame(window.id)}>
          <AppIcon {item} src={item.icon ? host.image(item.icon) : null} size={32} />
        </span>
      </button>
      <button class="shut" tabindex={mouseOnly ? -1 : undefined} aria-label="Close {title}" onclick={() => send({ type: 'closeWindow', window: window.id })}>
        <Icon name="close" size={16} />
      </button>
    </li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    padding: 4px;
    gap: 4px;
  }

  li {
    position: relative;
    border-radius: var(--r-s);
    background: var(--seat);
  }

  li.active {
    background: var(--seat-active);
  }

  li.asks {
    box-shadow: inset 0 3px 0 var(--seat-warm);
  }

  .pick {
    display: block;
    width: 100%;
    padding: 0 4px 4px;
    border-radius: var(--r-s);
    text-align: left;
  }

  .title {
    display: block;
    padding: 0 30px 0 6px;
    font: 500 13px/28px var(--font-ui);
  }

  .away .title {
    color: var(--ink-soft);
  }

  .frame {
    display: grid;
    place-items: center;
  }

  .away .frame :global(*) {
    opacity: 0.55;
  }

  .shut {
    position: absolute;
    top: 0;
    right: 0;
    display: grid;
    width: 32px;
    height: 28px;
    border-radius: var(--r-s);
    opacity: 0;
    place-items: center;
  }

  li:hover .shut {
    opacity: 1;
  }

  .shut:hover,
  .shut:focus-visible {
    background: var(--danger);
    color: var(--danger-ink);
    opacity: 1;
  }

  li:not(.active) .pick:hover .title {
    color: var(--accent);
  }
</style>
