<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { Dock } from '$design/dock.svelte';
  import { app } from '$lib/state.svelte';
  import { placesOf } from '../src/dock/order';
  import Row from '../src/dock/Row.svelte';
  import { islands, update } from '../src/islands';
  import type { Theme } from '../src/themes/contract';
  import { SketchHost } from './host.svelte';
  import { paint, type Wall } from './walls';

  /** A piece of desktop with a whole dock on it. Everything on it works. */
  interface Props {
    theme: Theme;
    label?: string;
    width: number;
    height: number;
    wall?: Wall;
    /** Only the silhouette, black on white. */
    black?: boolean;
    /** Draws the outline the theme reports over what is really there. */
    trace?: boolean;
    /** `music`, `music menu`, `app 3` or `start`: what is open. */
    open?: string;
    /** Only these islands. */
    only?: readonly string[];
  }

  const { theme, label = theme.id, width, height, wall = 'dark', black = false, trace = false, open, only }: Props = $props();

  const dock = untrack(() => new Dock(theme));
  $effect.pre(() => {
    dock.theme = theme;
    dock.viewport = width;
  });
  const hasNews = $derived(['available', 'downloading', 'ready'].includes(app.update?.phase.name ?? ''));
  const ids = $derived([
    ...(app.settings?.islands ?? []).flatMap(({ id, enabled }) => {
      const data = app.islands[id];
      return enabled && data != null && islands.get(id)?.visible(data) && (!only || only.includes(id)) ? [id] : [];
    }),
    ...(hasNews && (!only || only.includes(update.id)) ? [update.id] : []),
  ]);
  $effect.pre(() => {
    dock.order = placesOf(ids, app.settings?.dock.arrangement ?? 'centre');
  });
  const hosts = new Map<string, SketchHost>();
  const hostOf = (id: string) => hosts.get(id) ?? hosts.set(id, new SketchHost(id, dock)).get(id)!;

  let desk: HTMLElement;
  let canvas: HTMLCanvasElement;
  onMount(() => {
    if (!black) {
      canvas.width = width;
      canvas.height = height;
      const whole = document.createElement('canvas');
      paint(whole, wall, width, Math.round((width * 9) / 16));
      canvas.getContext('2d')!.drawImage(whole, 0, height - whole.height);
    }
    void show();
  });

  async function show() {
    await document.fonts.ready;
    await tick();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (!open) return;
    // The islands have to be there first. After that, scripts/dev/sketch.mjs may stop the opening half way.
    await new Promise((done) => setTimeout(done, 450));
    document.documentElement.dataset.opening = '';
    const [what, more] = open.split(' ');
    const right = (el: Element | null | undefined) => el?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    if (what === 'start') right(desk.querySelector('[data-part=start]'));
    else if (what === 'app') right(desk.querySelectorAll('[data-part=app]')[Number(more ?? 0)]);
    else dock.open(what!, more === 'menu' ? 'menu' : 'card');
  }

  const outline = $derived(trace ? dock.theme.outline(dock.view()) : []);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
  bind:this={desk}
  class={{ black }}
  style:width="{width}px"
  style:height="{height}px"
  data-desk={theme.id}
  onpointerdown={(event) => !(event.target as Element).closest('.island') && dock.close()}
  oncontextmenu={(event) => event.preventDefault()}
>
  <canvas bind:this={canvas}></canvas>
  <p>{label}</p>
  <div class="stage" style:bottom="{theme.geometry.bottom}px">
    <Row {dock} {ids} {hostOf} dataOf={(id) => (id === update.id ? app.update : app.islands[id])} />
  </div>
  {#if trace}
    <svg viewBox="0 0 {width} {height}">
      {#each outline as piece, i (`${piece.key} ${i}`)}<polygon points={piece.points.map((p) => `${p.x},${height - p.y}`).join(' ')} />{/each}
    </svg>
  {/if}
</section>

<style>
  section {
    position: relative;
    overflow: hidden;
  }

  canvas,
  svg {
    position: absolute;
    inset: 0;
  }

  svg {
    pointer-events: none;
  }

  polygon {
    fill: rgb(255 0 0 / 0.25);
    stroke: #f00;
  }

  p {
    position: absolute;
    top: 6px;
    left: 10px;
    padding: 2px 8px;
    background: #000a;
    color: #fff;
    font: 500 13px/20px var(--font-ui);
  }

  .stage {
    position: absolute;
    left: 0;
    width: 100%;
    height: 0;
  }

  .black {
    --surface: #000;
    --surface-raised: #000;
    --seat: #000;
    --seat-active: #000;
    --seat-level: #000;
    --seat-warm: #000;
    --seat-low: #000;
    --seat-shade: #000;
    --low: #000;
    --ink: #000;
    --ink-soft: #000;
    --line: #000;
    --accent: #000;
    --accent-ink: #000;
    --accent-soft: #000;
    --accent-mid: #000;
    --ok: #000;
    --warn: #000;
    --danger: #000;
    --highlight: #000;
    --shadow: #0000;
    --shadow-near: #0000;

    background: #fff;
  }

  /* A song may bring its own accent. */
  .black :global(*) {
    --accent: #000 !important;
  }

  .black :global([data-part='row'] > :not(:has([data-part='app']))),
  .black :global([data-part='card'] > *),
  .black :global(.icon),
  .black :global(.badge),
  .black :global(.glyph) {
    opacity: 0 !important;
  }
</style>
