<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { entryOf, loadTheme, themes } from '../../themes';
  import type { Theme } from '../../themes/contract';
  import { look } from '../look.svelte';
  import type { IdleQueue } from './idle';
  import ThemePicture from './ThemePicture.svelte';

  /** Every theme there is, as a small dock. Pointing at one plays it, a click puts it on. */
  const { queue }: { queue: IdleQueue } = $props();

  const id = $props.id();
  const GAP = 10;
  const PAD = 6;
  /** Narrower than this, a dock is a smudge. */
  const LEAST = 250;
  /** Where there is more room, the pictures get larger instead of more in a row. */
  const MOST = 3;

  const entries = [...themes.values()];
  /** As text: only a real change counts. */
  const saved = $derived(JSON.stringify(look.appearance.themeOptions));
  const worn = $derived(entries.indexOf(entryOf(look.appearance.theme)));

  let room = $state(0);
  const columns = $derived(Math.max(1, Math.min(MOST, Math.floor((room + GAP) / (LEAST + GAP)))));
  const rows = $derived(Math.ceil(entries.length / columns));
  const width = $derived(Math.max(0, (room - (columns - 1) * GAP) / columns - 2 * PAD));
  const height = $derived(Math.round(width * 0.47));

  // ---- drawing: only what somebody can see, one after the other ----
  const drawn = new SvelteMap<string, Theme>();
  const draw = async (name: string) => drawn.set(name, await loadTheme(name, look.appearance.themeOptions[name]));

  const away = new SvelteSet<string>();
  const asked = new Set<string>();

  const watcher = new IntersectionObserver(
    (changes) => {
      for (const { isIntersecting, target } of changes) {
        const name = (target as HTMLElement).dataset.option!;
        if (!isIntersecting) {
          away.add(name);
          continue;
        }
        away.delete(name);
        if (asked.has(name)) continue;
        asked.add(name);
        queue.add(() => draw(name));
      }
    },
    { rootMargin: '120px' },
  );
  onDestroy(() => watcher.disconnect());

  function watch(option: HTMLElement) {
    watcher.observe(option);
    return () => watcher.unobserve(option);
  }

  // A theme with other options is another theme.
  $effect(() => {
    void saved;
    untrack(() => [...drawn.keys()].forEach(draw));
  });

  // ---- playing ----
  /** A hand that only passes by plays nothing. */
  const PASSING_MS = 90;
  let pointed = $state<string | null>(null);
  let focused = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));

  function point(name: string | null) {
    clearTimeout(timer);
    if (name === null) pointed = null;
    else timer = setTimeout(() => (pointed = name), PASSING_MS);
  }

  // ---- choosing ----
  let grid: HTMLElement;
  /** The one the Tab key comes to: where the focus is, or else the one that is worn. */
  const stop = $derived(focused === null ? worn : entries.findIndex((entry) => entry.id === focused));

  /** Looking is free: the arrow keys only play, and nothing is put on before Enter or Space. */
  function key(event: KeyboardEvent) {
    if (event.ctrlKey || event.altKey) return;
    const last = entries.length - 1;
    const down = stop + columns > last && Math.floor(stop / columns) < rows - 1 ? last : stop + columns;
    const to = {
      ArrowRight: stop === last ? 0 : stop + 1,
      ArrowLeft: stop === 0 ? last : stop - 1,
      ArrowDown: down > last ? stop : down,
      ArrowUp: stop < columns ? stop : stop - columns,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    grid.querySelectorAll<HTMLElement>('[role=radio]')[to]!.focus();
  }
</script>

<section aria-labelledby="{id}-name">
  <header>
    <h2 id="{id}-name">Theme</h2>
    <p class="note" id="{id}-note">The shape of your dock and the way it moves. Point at one to see it open.</p>
  </header>
  <div
    class="grid"
    role="radiogroup"
    tabindex="-1"
    aria-labelledby="{id}-name"
    bind:this={grid}
    bind:clientWidth={room}
    onkeydown={key}
    style:--columns={columns}
    style:--gap="{GAP}px"
    style:--pad="{PAD}px"
    style:--picture="{height}px"
  >
    <i
      class="leaf"
      aria-hidden="true"
      style:width="calc((100% - {(columns - 1) * GAP}px) / {columns})"
      style:height="calc((100% - {(rows - 1) * GAP}px) / {rows})"
      style:transform="translate(calc({worn % columns} * (100% + {GAP}px)), calc({Math.floor(worn / columns)} * (100% + {GAP}px)))"
    ></i>
    {#each entries as entry, i (entry.id)}
      <!-- svelte-ignore a11y_no_static_element_interactions -- the button in it is there for the keyboard -->
      <div class="option" data-option={entry.id} {@attach watch} onpointerenter={() => point(entry.id)} onpointerleave={() => point(null)}>
        <ThemePicture theme={drawn.get(entry.id)} {width} {height} away={away.has(entry.id)} playing={pointed === entry.id || focused === entry.id} />
        <button
          role="radio"
          aria-checked={i === worn}
          aria-labelledby="{id}-{entry.id}"
          aria-describedby="{id}-{entry.id}-about"
          tabindex={i === stop ? 0 : -1}
          onclick={() => entry.id !== look.appearance.theme && look.set({ theme: entry.id })}
          onfocus={(event) => (focused = event.currentTarget.matches(':focus-visible') ? entry.id : null)}
          onblur={() => (focused = null)}
        >
          <span class="words">
            <b id="{id}-{entry.id}">{entry.name}</b>
            <span class="about" id="{id}-{entry.id}-about">{entry.about}</span>
          </span>
        </button>
      </div>
    {/each}
  </div>
</section>

<style>
  header {
    padding-bottom: 12px;
  }

  h2 {
    font: var(--type-title);
  }

  .note {
    margin-top: 2px;
  }

  .grid {
    position: relative;
    display: grid;
    margin-top: 5px;
    gap: var(--gap);
    grid-auto-rows: 1fr;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    isolation: isolate;
  }

  .option {
    position: relative;
    display: flex;
    flex-direction: column;
    padding: var(--pad) var(--pad) 0;
    border-radius: 3px;
  }

  /* What is not worn lies in the drawer, and the leaf lies on top of it. */
  .option::before {
    position: absolute;
    inset: 0;
    z-index: -2;
    border-radius: inherit;
    background: var(--seat);
    content: '';
  }

  .leaf {
    position: absolute;
    top: 0;
    left: 0;
    z-index: -1;
    transition: transform var(--spring-slide);
  }

  .leaf::before {
    position: absolute;
    inset: -5px 0 4px;
    border-top: 5px solid var(--accent);
    border-radius: 2px;
    background: var(--surface-raised);
    box-shadow: 0 1px 2px var(--shadow-near);
    content: '';
  }

  button {
    display: grid;
    flex: 1;
    align-content: start;
    padding: 9px 8px 14px;
  }

  /* The whole option is the button. */
  button::after {
    position: absolute;
    inset: 0;
    border-radius: 3px;
    content: '';
  }

  button:focus-visible {
    outline: none;
  }

  button:focus-visible::after {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  .words {
    display: grid;
    gap: 2px;
    transition: transform var(--spring-nudge);
  }

  b {
    font: 500 15px/20px var(--font-ui);
  }

  .about {
    color: var(--ink-soft);
    font: 400 13px/17px var(--font-ui);
  }

  .option:hover button:not([aria-checked='true']) .words {
    transform: translateY(-2px);
  }

  .option button:active .words {
    transform: translateY(1px);
  }
</style>
