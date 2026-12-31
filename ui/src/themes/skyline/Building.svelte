<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Size } from '$design/layout';
  import { SlabMotion, type Box } from '$design/slab';
  import type { SurfaceApi, SurfaceProps } from '../contract';
  import { CRANE, hang, makeRoom, PANE, PITCH, sign, site, strips, towerOf, towerRoof, warnAt, wideRoof, type Growth } from './buildings';
  import { MAST, ROW, SHADE } from './city';
  import { measured } from './measured.svelte';
  import Roof from './Roof.svelte';

  /** A large building. Everything on it is a part that is moved and stretched, and nothing is ever painted twice. */
  const { dock, id, message, face }: SurfaceProps = $props();

  let root: HTMLElement;
  let motion: SlabMotion | undefined;
  let size: Size = { w: 0, h: ROW };
  /** The size it had with its last card on. Until it has had one, it has only its row. */
  let card: Size = { w: 0, h: 0 };
  /** Which face it had then: on the way down it is still that one. */
  let shown: 'card' | 'menu' = 'card';

  const rest = $derived(dock.restWidth(id) || 200);
  const roof = $derived(wideRoof(id, rest));
  const tower = $derived(towerRoof(measured.row));
  const lit = $derived(message.tone === 'full' ? 1 : message.tone === 'part' ? message.value : 0);
  const growth = (): Growth => ({ id, face: shown, rest: { w: rest, h: ROW }, card });

  const boxes: Record<string, (size: Size) => Box> = {
    walls: ({ w, h }) => ({ l: 0, b: 0, w, h }),
    shade: ({ w, h }) => ({ l: w - SHADE, b: 0, w: SHADE, h }),
    roof: ({ w, h }) => ({ l: 0, b: h - 3, w, h: roof.high + 3 }),
    tower: (size) => {
      const { l, w, h } = towerOf(growth(), size);
      return { l, b: size.h - 4, w, h: h + 4 };
    },
    'tower-shade': (size) => ({ l: size.w - SHADE, b: size.h - 4, w: SHADE, h: towerOf(growth(), size).h + 4 }),
    'tower-roof': (size) => {
      const { l, w, h } = towerOf(growth(), size);
      return { l, b: size.h + h - 3, w, h: tower.high + 3 };
    },
    sign,
    site,
    crane: ({ h }) => ({ l: 0, b: h, w: CRANE.w, h: CRANE.high }),
    dark: (size) => strips(growth(), size, lit).dark.clip,
    'dark-panes': (size) => strips(growth(), size, lit).dark.panes,
    lit: (size) => strips(growth(), size, lit).lit.clip,
    'lit-panes': (size) => strips(growth(), size, lit).lit.panes,
    mast: (size) => {
      const { x, y } = warnAt(id, growth(), size);
      return { l: x - MAST.lamp / 2, b: y, w: MAST.lamp, h: MAST.high };
    },
  };

  /** The parts that are there: a warning comes and goes. */
  function gather() {
    const els = [...root.querySelectorAll<HTMLElement>('[data-box]')];
    const [a, b] = root.querySelectorAll<HTMLElement>('.nothing');
    motion = new SlabMotion({ parts: els.map((el) => ({ el, part: { name: el.dataset.box!, box: boxes[el.dataset.box!]! } })), shadows: [a!, b!] });
  }
  const warns = $derived(message.tone === 'warn');
  // Only for that. Started over in the middle of a movement it would forget how far the building is.
  $effect(() => {
    void warns;
    untrack(() => {
      const at = motion?.size() ?? size;
      motion?.set(at);
      gather();
      motion!.set(at);
      if (at.w !== size.w || at.h !== size.h) motion!.morph(size, dock.theme.motion.slide);
    });
  });
  // While the building moves it keeps the light it had: that is a third of a second.
  let busy = 0;
  $effect(() => {
    void lit;
    if (!busy) motion!.set(size);
  });

  /** The day is shorter than the date beside it, in most languages by something else, and both together stand in the middle. */
  let balanced = false;
  function balance(island: HTMLElement) {
    for (const el of island.querySelectorAll<HTMLElement>("[data-morph='date']")) {
      const [day, date] = [...el.childNodes].flatMap((node) => {
        if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) return [];
        const range = document.createRange();
        range.selectNode(node);
        return range.getBoundingClientRect().width;
      });
      if (!day || !date) continue;
      const { columnGap, fontSize } = getComputedStyle(el);
      const column = (el.offsetWidth - Number.parseFloat(columnGap)) / 2;
      const spare = (column * Math.max(0, 1 - day / date)) / Number.parseFloat(fontSize);
      island.style.setProperty('--sky-day', spare.toFixed(3));
      balanced = true;
      return;
    }
  }
  onMount(() => {
    const island = root.closest<HTMLElement>("[data-island='system']");
    const leaf = island?.querySelector("[data-part='row'] [data-part='leaf']");
    if (!island || !leaf) return;
    const watcher = new MutationObserver(() => balance(island));
    watcher.observe(leaf, { characterData: true, childList: true, subtree: true });
    void document.fonts.ready.then(() => balance(island));
    return () => watcher.disconnect();
  });

  function measure(to: Size) {
    if (to.h > ROW) [card, shown] = [to, face];
    const island = root.closest<HTMLElement>('[data-island]')!;
    if (id === 'battery') measured.silos = island.querySelectorAll("[data-part='row'] [data-part='cell']").length;
    if (id !== 'system') return;
    if (!balanced) balance(island);
    const [row, large] = ['row', 'card'].map((part) => island.querySelector<HTMLElement>(`[data-part='${part}'] [data-part='leaf']`)?.offsetWidth);
    if (row) measured.row = row + 2 * 6 + SHADE;
    if (large) measured.card = large + 2 * 6 + SHADE;
  }
  export const set: SurfaceApi['set'] = (to) => (measure(to), (size = to), motion?.set(to));
  export const morph: SurfaceApi['morph'] = (to, pace, now) => {
    measure(to);
    if (now === undefined && size.h > ROW) makeRoom(motion, to);
    size = to;
    const moves = motion?.morph(to, pace, now) ?? [];
    busy++;
    void Promise.allSettled(moves.map((move) => move.finished)).then(() => {
      if (--busy === 0) motion?.set(size);
    });
    return moves;
  };
  export const target: SurfaceApi['target'] = () => size;
</script>

<div class="skyline-building" bind:this={root} aria-hidden="true">
  <i class="nothing"></i><i class="nothing"></i>
  {#if warns}<i class="mast" data-box="mast"></i>{/if}
  {#if id === 'update'}
    <div class="floor" data-box="site"></div>
    <div data-box="crane">
      <svg width={CRANE.w} height={CRANE.high} viewBox="0 {-CRANE.high} {CRANE.w} {CRANE.high}">
        <path class="ties" d="M{CRANE.x} {-CRANE.high + 1}L6 {-CRANE.jib - 3}M{CRANE.x} {-CRANE.high + 1}L{CRANE.w - 6} {-CRANE.jib - 3}" />
        <path class="load" style:transform="translateY({hang(message)}px)" d="M{CRANE.load.x + 5.5} {-CRANE.jib - 1 - 8}h2v9h5.5v{CRANE.load.h}h-13v{-CRANE.load.h}h5.5Z" />
        <path class="steel" d="M{CRANE.x - 2} {-CRANE.high}h4V0h-4ZM0 {-CRANE.jib - 4}H{CRANE.w}v4H11v6H0Z" />
      </svg>
    </div>
  {/if}
  {#if id === 'music'}<div class="floor" data-box="sign"></div>{/if}
  <div class="walls" data-box="walls"></div>
  <div class="shade" data-box="shade"></div>
  <div data-box="roof"><Roof paint={roof.paint} w={rest} high={roof.high} /></div>
  {#if id === 'system'}
    <div class="walls" data-box="tower"></div>
    <div class="shade" data-box="tower-shade"></div>
    <div data-box="tower-roof"><Roof paint={tower.paint} w={measured.row} high={tower.high} /></div>
  {/if}
  {#if id === 'music' || id === 'update'}
    {#each ['dark', 'lit'] as row (row)}
      <div class="clip" data-box={row}><div class={['panes', row]} data-box="{row}-panes" style:--pane="{PANE}px" style:--pitch="{PITCH}px"></div></div>
    {/each}
  {/if}
</div>

<style>
  .skyline-building,
  [data-box] {
    position: absolute;
    bottom: 0;
    left: 0;
    pointer-events: none;
  }

  [data-box] {
    transform-origin: 0 100%;
  }

  .nothing {
    display: none;
  }

  .walls,
  .floor {
    background: var(--sky-wall);
    transition: background-color 120ms linear;
  }

  .shade {
    background: var(--sky-shade);
    transition: background-color 120ms linear;
  }

  svg {
    display: block;
    overflow: visible;
  }

  /* ---- a floor of windows: the lit ones say how far it is ---- */
  .clip {
    overflow: hidden;
  }

  .panes {
    background: repeating-linear-gradient(90deg, var(--sky-glass) 0 var(--pane), #0000 0 var(--pitch));
  }

  .panes.lit {
    background: repeating-linear-gradient(90deg, var(--accent) 0 var(--pane), #0000 0 var(--pitch));
  }

  .floor {
    box-shadow: inset 0 3px 0 var(--sky-cap);
  }

  .mast {
    background:
      linear-gradient(var(--low) 0 0) 0 0 / 100% 12px no-repeat,
      linear-gradient(var(--ink-soft) 0 0) 50% 0 / 4px 100% no-repeat;
  }

  .steel {
    fill: var(--accent);
  }

  .ties {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }

  .load {
    fill: var(--accent);
    transition: transform var(--spring-slide);
  }
</style>
