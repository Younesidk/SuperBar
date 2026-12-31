<script lang="ts">
  import { onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
  import type { Message, Perch, SurfaceApi } from '../../themes/contract';
  import type { Dock } from './dock.svelte';
  import type { Size } from './layout';
  import { clock, lastWord, play, reducedMotion, REDUCED_FADE, Track } from './motion';
  import { grow, NUB, planMorph, playReach, SLACK, type MorphPlan } from './morph';
  import { acrossOf, Spring, upOf } from './spring';

  interface Props {
    dock: Dock;
    id: string;
    /** What a screen reader says for the whole island, with its current value: "Music, Low Tide". */
    label: string;
    message?: Message;
    /** The compact row. */
    row: Snippet;
    /** The card. Leave it out for an island that does not open. */
    card?: Snippet<[close: () => void]>;
    /**
     * A card that stands on the row instead of replacing it: the island grows upwards and the row stays in use.
     * The island does not open by itself then; call `dock.open(id)`.
     */
    above?: Snippet<[close: () => void]>;
    /** What a right click opens, in the same place. */
    menu?: Snippet<[close: () => void]>;
    onwheel?: (event: WheelEvent) => void;
  }

  const { dock, id, label, message = { tone: 'plain', value: 0 }, row, card, above, menu, onwheel }: Props = $props();

  const theme = $derived(dock.theme);
  const Surface = $derived(theme.Surface);

  let root: HTMLElement | undefined;
  let restEl: HTMLElement;
  let hit = $state<HTMLButtonElement>();
  let outer = $state<HTMLElement>();
  let inner = $state<HTMLElement>();
  let cardEl = $state<HTMLElement>();
  let surface = $state<SurfaceApi>();

  const face = $derived(dock.face === 'menu' && menu ? 'menu' : 'card');
  const content = $derived(face === 'menu' ? menu : (above ?? card));
  /** Whether the row stays in use under what is open. */
  const standing = $derived(above !== undefined && face === 'card');
  const open = $derived(dock.openId === id && content !== undefined);
  /** The card stands on one app instead of on the whole row, and brings its own surface. */
  const perching = $derived(standing && theme.geometry.apps.card !== 'row');
  let perchSurface = $state<SurfaceApi>();
  let perchEl = $state<HTMLElement>();
  let ground = $state<HTMLElement>();
  let cutter = $state<HTMLElement>();
  let rowWidth = $state(0);
  let cardSize = $state.raw<Size>({ w: 0, h: 0 });
  /** The card stays in the page until it has folded away. */
  let lingering = $state(false);
  let settled = $state<'row' | 'card' | null>('row');
  /** Built ahead of the click, while the pointer or the focus is on the island. */
  let warm = $state(false);
  const mounted = $derived(open || lingering || warm);

  const x = new Track(0);
  const y = new Track(0);
  const progress = new Track(0);
  /** The same, sideways. */
  const spread = new Track(0);
  const perchX = new Track(0);
  const perchY = new Track(0);
  let placed = false;
  let plan: MorphPlan | undefined;
  let running: Animation[] = [];
  /** The open card on its way to another app. */
  let travelling: Animation[] = [];
  let sliding: Animation | undefined;
  let run = 0;

  const sizeOf = (el: HTMLElement): Size => ({ w: el.offsetWidth, h: el.offsetHeight });

  function stop() {
    for (const animation of running) animation.cancel();
    running = [];
  }

  async function finish(animations: Animation[], done: () => void) {
    const mine = ++run;
    try {
      await Promise.all(animations.map((a) => a.finished));
    } catch {
      return; // Cancelled: another morph took over.
    }
    if (mine === run) done();
  }

  /** Whether something may stand on the edge of the open card. */
  const reaches = () => outer !== undefined && Number.parseFloat(getComputedStyle(outer).paddingTop) > 0;

  function morph(opening: boolean) {
    if (!cardEl || !outer || !inner) return;
    const now = clock();
    const to = opening ? 1 : 0;
    const pace = dock.pace;
    const perch = perching ? dock.perch : null;
    const shape = perch ? perchSurface : surface;

    // Measure only while everything stands still; an interrupted morph keeps its plan.
    const still = settled !== null;
    if (!plan || still) {
      plan = planMorph(restEl, cardEl, perch ? { w: perch.anchor.w, h: NUB } : sizeOf(restEl), sizeOf(cardEl), !reaches());
      if (perch && opening) shape?.set(plan.from);
    }
    const target = opening ? plan.to : plan.from;
    settled = null;

    if (reducedMotion()) {
      progress.set(to);
      spread.set(to);
      stop();
      if (!perch || opening) shape?.set(target);
      const fade = (el: HTMLElement, end: number) =>
        play(el, [{ opacity: 1 - end }, { opacity: end }], { duration: REDUCED_FADE, fill: 'both' }, now);
      const row = theme.passage?.keepsRow || perch ? [] : [fade(restEl, 1 - to)];
      running = [...row, fade(cardEl, to), ...(ground ? [fade(ground, to)] : [])];
    } else {
      const up = progress.to(to, upOf(pace), now);
      const across = spread.to(to, acrossOf(pace), now);
      const ms = Math.max(up.settle(0.0012), across.settle(0.0012));
      const stage = { row: restEl, card: cardEl, outer, inner, plan, up, across, ms, now, still };
      const next = perch && ground && cutter
        ? (theme.passage?.perched ?? grow.stand)({ ...stage, ground, cutter, perch })
        : (theme.passage?.play ?? grow.play)(stage);
      stop();
      shape?.morph(target, pace, now);
      running = lastWord(next);
    }

    void finish(running, () => {
      settled = opening ? 'card' : 'row';
      if (!opening) lingering = false;
      stop();
      resize();
    });
  }

  // Looked at before the page updates: a card that turns inert loses its focus at once.
  let hadFocus = false;
  /** What had the focus before the card took it. */
  let opener: HTMLElement | null = null;
  $effect.pre(() => {
    const at = root?.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    if (open) opener = at;
    else hadFocus = at !== null;
  });

  // Opening and closing.
  let was = false;
  $effect(() => {
    if (open === was) return;
    was = open;
    untrack(() => {
      if (open) {
        lingering = true;
        measureCard();
      }
      morph(open);
      if (open && dock.byKeyboard)
        void tick().then(() => (cardEl?.querySelector<HTMLElement>('[role=menuitem]') ?? cardEl)?.focus({ preventScroll: true }));
      // After the update: until then the row is still hidden and cannot take it.
      if (!open && hadFocus)
        void tick().then(() => (opener?.isConnected ? opener : hit)?.focus({ preventScroll: true }));
    });
  });

  function measureCard(changed = false) {
    const size = sizeOf(cardEl!);
    cardSize = size;
    const { card } = theme.geometry.apps;
    if (!perching || card === 'row' || !dock.anchor) {
      dock.measure('card', id, size, changed);
      return;
    }
    // It may stand over its neighbours, so nobody has to give way.
    const { x: at, w, top } = dock.anchor;
    const left = dock.x(id) ?? 0;
    const x = Math.round(Math.max(dock.side - left, Math.min(dock.viewport - dock.side - left - size.w, at + (w - size.w) / 2)));
    const y = theme.geometry.row + top + card.perch;
    const before = dock.perch;
    dock.perch = { x, y, ...size, anchor: { x: at, w } };
    const still = reducedMotion();
    const now = clock();
    if (changed && !still && before && before.anchor.x !== at) hop(before, size, now);
    if (!changed || settled !== 'card' || still) return perchX.set(x), perchY.set(y);
    const { slide } = dock.theme.motion;
    const [across, up] = [perchX.to(x, slide, now), perchY.to(y, slide, now)];
    // One curve for both, from the one with the longer way.
    const spring = Math.abs(across.to - across.from) >= Math.abs(up.to - up.from) ? across : up;
    const ms = spring.settle(0.2);
    for (const animation of travelling) animation.cancel();
    travelling = [perchEl, cutter].flatMap((el) =>
      el ? [play(el, [{ translate: `${across.from - x}px ${y - up.from}px` }, { translate: '0px 0px' }], { duration: ms, easing: spring.easing(ms) }, now)] : [],
    );
  }

  /** The open card goes to another app: its surface sets off for the new size, and nothing of the new contents stands outside of it. */
  function hop(before: Perch, to: Size, now: number) {
    let from: Size = before;
    if (settled === null) {
      // It was still on its way up. From here on it is open, wherever it has got to.
      const [up, across] = [progress.at(now).position, spread.at(now).position];
      const start = plan?.from ?? before;
      from = { w: start.w + (before.w - start.w) * across, h: start.h + (before.h - start.h) * up };
      perchX.set(before.x + (before.anchor.x - before.x) * (1 - across));
      perchY.set(before.y - NUB * (1 - up));
      run++;
      progress.set(1);
      spread.set(1);
      settled = 'card';
    }
    stop();
    fit(perchSurface, to);
    if (cardEl) running = playReach(cardEl, from, to, new Spring(dock.theme.motion.slide, 0, 1), now);
  }

  $effect.pre(() => dock.say(id, message));

  // Another app's card in the same place, or the same one after its island has moved.
  $effect(() => {
    void dock.anchor;
    void dock.x(id);
    untrack(() => {
      if (open && was && perching && cardEl) measureCard(true);
    });
  });

  // Sliding along the dock.
  const held = $derived(dock.held?.id === id ? dock.held.x : undefined);
  $effect(() => {
    const target = held ?? dock.x(id);
    const high = dock.y(id);
    if (target === undefined) return;
    const follow = held !== undefined;
    untrack(() => slide(target, high, follow));
  });

  /** `follow` puts the island where the hand is, at once. */
  function slide(target: number, high: number, follow: boolean) {
    if (placed && target === x.target && high === y.target) return;
    if (!root) return;
    const place = (x: number | string, y: number) => (y === 0 ? `translateX(${x}px)` : `translate(${x}px, ${-y}px)`);
    root.style.transform = place(target, high);
    if (!placed || follow || reducedMotion()) {
      sliding?.cancel();
      placed = true;
      x.set(target);
      y.set(high);
      return;
    }
    const now = clock();
    const across = x.to(target, acrossOf(dock.pace), now);
    const up = y.to(high, acrossOf(dock.pace), now);
    // One curve for both, from the one with the longer way.
    const spring = Math.abs(across.to - across.from) >= Math.abs(up.to - up.from) ? across : up;
    const ms = spring.settle(0.2);
    const frames = [place(across.from.toFixed(3), up.from), place(across.to.toFixed(3), up.to)].map((transform) => ({ transform }));
    sliding?.cancel();
    sliding = play(root, frames, { duration: ms, easing: spring.easing(ms) }, now);
  }

  /** The content changed size on its own: a new track title, a list that finished loading. */
  function resize() {
    const rest = sizeOf(restEl);
    dock.measure('rest', id, rest, true);
    rowWidth = rest.w;
    if (perching) fit(surface, rest);
    if (settled === null) return;
    const el = settled === 'card' ? cardEl : restEl;
    if (!el) return;
    if (settled === 'card') measureCard(true);
    fit(settled === 'card' && perching ? perchSurface : surface, sizeOf(el));
  }

  /** Closed at once, without the movement. For a dock that is turning into another one. */
  function fold() {
    if (open || settled === 'row') return;
    run++;
    stop();
    progress.set(0);
    spread.set(0);
    settled = 'row';
    lingering = false;
  }

  function fit(shape: SurfaceApi | undefined, size: Size) {
    if (!shape) return;
    const target = shape.target();
    if (size.w === target.w && size.h === target.h) return;
    if (reducedMotion()) shape.set(size);
    else shape.morph(size, dock.theme.motion.slide);
  }

  // The first surface, and every one that comes with another theme.
  $effect(() => {
    const shape = surface;
    if (shape) untrack(() => shape.set(sizeOf(restEl)));
  });

  onMount(() => {
    const size = sizeOf(restEl);
    dock.measure('rest', id, size);
    rowWidth = size.w;

    const leave = dock.join(id, () => {
      fold();
      const rest = sizeOf(restEl);
      dock.measure('rest', id, rest);
      rowWidth = rest.w;
      surface?.set(rest);
    });
    const watcher = new ResizeObserver(resize);
    watcher.observe(restEl);
    $effect(() => {
      if (cardEl) watcher.observe(cardEl);
    });
    return () => {
      watcher.disconnect();
      leave();
    };
  });

  onDestroy(() => dock.forget(id));

  const close = () => dock.close();

  let idle = 0;
  function warmUp() {
    if (card) idle = requestIdleCallback(() => (warm = true), { timeout: 60 });
  }
  function coolDown() {
    cancelIdleCallback(idle);
    warm = false;
  }

  function activate(event: MouseEvent) {
    dock.toggle(id, 'card', event.detail === 0);
  }

  function showMenu(event: MouseEvent) {
    if (!menu || event.defaultPrevented) return;
    event.preventDefault();
    // The menu key and Shift + F10 also arrive here, without a mouse button.
    dock.open(id, 'menu', event.button !== 2);
  }

  /** Islands come up from behind the edge of the screen, and go back there. */
  function rise(_: Element) {
    if (reducedMotion()) return { duration: REDUCED_FADE, css: (t: number) => `opacity: ${t}` };
    const spring = new Spring(dock.theme.motion.slide, 40, 0);
    const duration = spring.settle(0.2);
    return {
      duration,
      css: (t: number) => `opacity: ${Math.min(1, t * 2.5)}; translate: 0 ${spring.at(t * duration).position.toFixed(2)}px`,
    };
  }
</script>

<section
  class={['island', { open: open || lingering, held: held !== undefined }]}
  data-island={id}
  data-place={dock.standing(id)}
  data-open={open ? face : undefined}
  data-tone={message.tone}
  role="group"
  aria-label={card ? undefined : label}
  bind:this={root}
  onpointerenter={warmUp}
  onpointerleave={coolDown}
  oncontextmenu={showMenu}
  {onwheel}
  transition:rise|global
  style:--card-w={open || lingering ? `${cardSize.w}px` : null}
  style:--card-h={open || lingering ? `${cardSize.h}px` : null}
>
  <div data-part="surface"><Surface bind:this={surface} {dock} {id} {message} open={open && !perching} {face} /></div>
  {#if mounted && content && perching}
    <div
      class={['perch', { waiting: !open && !lingering }]}
      style:left="{dock.perch?.x ?? 0}px"
      style:bottom="{dock.perch?.y ?? 0}px"
      bind:this={perchEl}
    >
      <div bind:this={ground}><Surface bind:this={perchSurface} {dock} {id} {message} {open} {face} perched /></div>
    </div>
  {/if}

  <div
    class={['row', { gone: settled === 'card' && !standing && !theme.passage?.keepsRow }]}
    data-part="row"
    bind:this={restEl}
    inert={open && !standing}
  >
    {#if card}
      <button
        class="hit"
        bind:this={hit}
        aria-expanded={open}
        aria-label={label}
        onclick={activate}
        onfocus={warmUp}
        onblur={coolDown}
      ></button>
    {/if}
    {@render row()}
  </div>

  {#if mounted && content}
    <div
      class={['cutter', { perching, waiting: !open && !lingering }]}
      style:left={perching ? `${dock.perch?.x ?? 0}px` : null}
      style:bottom={perching ? `${dock.perch?.y ?? 0}px` : null}
      style:width={perching ? `${cardSize.w + SLACK}px` : null}
      style:height={perching ? `${cardSize.h + SLACK}px` : null}
      bind:this={cutter}
    >
      <div class="outer" bind:this={outer}>
        <div class="inner" bind:this={inner}>
          <div
            class={['card', { standing: standing && !perching }]}
            data-part="card"
            role="dialog"
            aria-label={label}
            tabindex="-1"
            bind:this={cardEl}
            inert={!open}
            style:min-width={(standing && !perching) || theme.passage?.keepsRow ? `${rowWidth}px` : undefined}
          >
            {#if standing}
              <div class="over">{@render content(close)}</div>
            {:else}
              {@render content(close)}
            {/if}
          </div>
        </div>
      </div>
    </div>
  {/if}
</section>

<style>
  .island {
    position: absolute;
    bottom: 0;
    left: 0;
    color: var(--ink);
  }

  .island.open {
    z-index: 2;
  }

  .island.held {
    z-index: 3;
    cursor: grabbing;
  }

  .row {
    position: absolute;
    bottom: 0;
    left: 0;
    width: max-content;
    border-radius: var(--row-radius, 0);
    corner-shape: var(--row-corner, round);
    isolation: isolate;
  }

  /* The ground under the row answers the pointer. The button itself lies above the contents. */
  .row::before {
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--surface-raised);
    corner-shape: inherit;
    content: '';
    opacity: 0;
  }

  .row:has(> .hit:hover)::before {
    opacity: 1;
  }

  .row:has(> .hit:active)::before {
    background: var(--seat);
  }

  .row.gone {
    visibility: hidden;
  }

  .hit {
    position: absolute;
    inset: 0;
    z-index: 1;
    border-radius: inherit;
    corner-shape: inherit;
  }

  /* Above everything in the row except the row's own controls, however the contents are positioned. */
  .row :global(:where(button, a, [role='slider']):where(:not(.hit))) {
    position: relative;
    z-index: 2;
  }

  .perch,
  .cutter.perching {
    position: absolute;
  }

  .cutter.perching {
    overflow: clip;
    pointer-events: none;
  }

  .perch.waiting,
  .cutter.waiting {
    visibility: hidden;
  }

  /* 8 px of slack on the closed sides, so the overshoot never uncovers the corner it grew from. */
  .outer {
    position: absolute;
    bottom: -8px;
    left: -8px;
    /* Room above the card for what stands on its edge, such as the tab of a slider. */
    padding-top: var(--card-reach, 0);
    overflow: clip;
    pointer-events: none;
  }

  .inner {
    padding: 0 0 8px 8px;
  }

  .card {
    position: relative;
    width: max-content;
    outline: none;
    pointer-events: auto;
  }

  /* The row shows and works underneath. */
  .card.standing {
    padding-bottom: var(--row);
    pointer-events: none;
  }

  .over {
    pointer-events: auto;
  }
</style>
