<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { Dock } from '$design/dock.svelte';
  import { reducedMotion } from '$design/motion';
  import type { Rect } from '$lib/contract/Rect';
  import { app } from '$lib/state.svelte';
  import { lookOf, wear } from '$lib/theme';
  import { islands, update } from '../islands';
  import { worn } from '../themes/worn.svelte';
  import { AutoHide } from './autohide.svelte';
  import { Change, CHANGE_MS } from './change.svelte';
  import { IslandHost } from './host.svelte';
  import { dragged, mergeOrder, placesOf } from './order';
  import { atRest, edgeOf, partsOf, sameParts, sameRegion, settleTime, sweep, type Part } from './region';
  import Row from './Row.svelte';

  const dock = untrack(() => new Dock(worn.theme));
  const slide = () => dock.theme.motion.slide;
  const backend = app.backend;

  $effect.pre(() => {
    if (app.settings && app.theme) wear(lookOf(app.settings, app.theme));
  });
  $effect.pre(() => {
    if (!app.dock) return;
    dock.viewport = app.dock.width;
    dock.dpr = app.dock.scale;
    dock.taskbarHeight = app.dock.taskbarHeight;
  });

  // ---- which islands, in which order ----
  const NEWS = ['available', 'downloading', 'ready'];
  const hasNews = $derived(NEWS.includes(app.update?.phase.name ?? ''));

  const settled = $derived(
    (app.settings?.islands ?? []).flatMap(({ id, enabled }) => {
      const definition = islands.get(id);
      const data = app.islands[id];
      return enabled && definition && data != null && definition.visible(data) ? [id] : [];
    }),
  );
  /** The order under the hand, while there is one. */
  let wanted = $state.raw<readonly string[] | null>(null);
  $effect(() => {
    void app.settings;
    wanted = null;
  });
  const visible = $derived(wanted?.filter((id) => settled.includes(id)) ?? settled);
  const arrangement = $derived(app.settings?.dock.arrangement ?? 'centre');
  const ids = $derived(hasNews ? [...visible, update.id] : visible);

  $effect.pre(() => {
    const next = placesOf(ids, arrangement);
    untrack(() => {
      const same = next.length === dock.order.length && next.every((p, i) => p.id === dock.order[i]!.id && p.zone === dock.order[i]!.zone);
      if (same) return;
      dock.pace = slide();
      dock.order = next;
    });
  });

  const hosts = new Map<string, IslandHost>();
  function hostOf(id: string): IslandHost {
    let host = hosts.get(id);
    if (!host) hosts.set(id, (host = new IslandHost(id, dock, (by) => shift(id, by))));
    return host;
  }

  function commit(order: readonly string[]) {
    const all = app.settings!.islands.map((island) => island.id);
    void backend.settings({ type: 'setIslandOrder', order: mergeOrder(all, order) });
  }

  function shift(id: string, by: -1 | 1) {
    const order = [...visible];
    const at = order.indexOf(id);
    if (at < 0 || at + by < 0 || at + by >= order.length) return;
    [order[at], order[at + by]] = [order[at + by]!, order[at]!];
    dock.pace = slide();
    wanted = order;
    commit(order);
  }

  // ---- open and closed ----
  const hide = new AutoHide();
  const open = $derived(dock.openId !== null || dock.held !== null);
  $effect(() => {
    backend.dock({ type: 'setOpen', open });
    hide.hold('open', open);
  });
  const autoHide = $derived(app.settings?.dock.autoHide ?? false);
  $effect(() => hide.enable(autoHide));
  $effect(() => {
    // Nothing should be open when the dock comes back from behind a fullscreen app.
    if (app.dock?.suspended) untrack(() => (cancelDrag(), dock.close()));
  });

  let keyboard = $state(false);
  $effect(() => hide.hold('keyboard', keyboard));

  let stage: HTMLElement;
  const stops = () =>
    [...stage.querySelectorAll<HTMLElement>('button, [role=slider]')].filter((el) => !el.closest('[inert]') && el.offsetParent !== null);

  function leaveKeyboard() {
    if (!keyboard) return;
    keyboard = false;
    (document.activeElement as HTMLElement | null)?.blur();
    backend.dock({ type: 'setTyping', typing: false });
  }

  onMount(() =>
    app.onSignal((signal) => {
      switch (signal) {
        case 'escape':
          if (dock.held) cancelDrag();
          else dock.close();
          break;
        case 'clickOutside':
          dock.close();
          break;
        case 'keyboardFocus':
          keyboard = true;
          stops()[0]?.focus();
          break;
        case 'focusLost':
          keyboard = false;
          (document.activeElement as HTMLElement | null)?.blur();
          dock.close();
          break;
      }
    }),
  );

  function key(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      // With an island open, Esc arrives as a signal and closes that first.
      if (!open) leaveKeyboard();
      return;
    }
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by || event.ctrlKey || (event.target as Element).closest('[role=slider], [role=menu]')) return;
    event.preventDefault();
    const all = stops();
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[Math.min(all.length - 1, Math.max(0, at + by))]?.focus();
  }

  // ---- another theme ----
  const change = new Change(dock, () => stage);
  onDestroy(() => change.stop());
  /** Long enough to see what the dock has become before it hides again. */
  const PEEK_MS = CHANGE_MS + 1200;
  let peek: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const { theme } = worn;
    untrack(() => {
      if (theme === dock.theme) return;
      press = null;
      wanted = null;
      void change.to(theme, hide.shown && !app.dock?.suspended);
      hide.hold('change', true);
      clearTimeout(peek);
      peek = setTimeout(() => hide.hold('change', false), PEEK_MS);
    });
  });

  // ---- moving an island ----
  const DRAG_PX = 6;
  let press: { id: string; from: number; at: number; pointer: number } | null = null;

  function down(event: PointerEvent) {
    const target = event.target as Element;
    const id = target.closest<HTMLElement>('[data-island]')?.dataset.island;
    if (event.button !== 0 || !id || id === update.id || dock.openId !== null || target.closest('[role=slider]')) return;
    press = { id, from: event.clientX, at: dock.x(id) ?? 0, pointer: event.pointerId };
  }

  function move(event: PointerEvent) {
    if (!press) return;
    // The button came up where nobody told us, over the desktop.
    if (!(event.buttons & 1)) return drop();
    const dx = event.clientX - press.from;
    if (!dock.held) {
      if (Math.abs(dx) < DRAG_PX) return;
      stage.setPointerCapture(press.pointer);
      dock.pace = slide();
    }
    const { id } = press;
    const x = Math.min(dock.viewport - dock.side - dock.restWidth(id), Math.max(dock.side, press.at + dx));
    dock.held = { id, x };
    const next = dragged(visible, id, x, (order) => dock.arrange(placesOf(hasNews ? [...order, update.id] : order, arrangement)));
    if (next.some((other, i) => other !== visible[i])) wanted = next;
  }

  function drop() {
    press = null;
    if (!dock.held) return;
    dock.pace = slide();
    dock.held = null;
    // The release of a drag is also a click on whatever is under it. It must not open anything.
    const swallow = (event: Event) => (event.stopPropagation(), event.preventDefault());
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
    if (wanted) commit(wanted);
  }

  function cancelDrag() {
    press = null;
    dock.pace = slide();
    dock.held = null;
    wanted = null;
  }

  // ---- which parts of the window exist ----
  const height = $derived(app.dock?.height ?? 680);
  let known: readonly Part[] = [];
  const still = $derived.by(() => {
    const parts = partsOf(dock.theme, dock.view(), dock.reach);
    // An app that comes to the front, a new title: most changes leave the shape as it is.
    return sameParts(parts, known) ? known : (known = parts);
  });
  /** The shapes something may still be on its way from, each with the time it is safe to forget it. */
  let trail: { parts: readonly Part[]; until: number }[] = [];
  let before: readonly Part[] = [];
  let sent: readonly Rect[] | null = null;
  let shrink: ReturnType<typeof setTimeout> | undefined;

  function tell(rects: Rect[]) {
    if (sent && sameRegion(sent, rects)) return;
    sent = rects;
    backend.dock({ type: 'setRegion', rects });
  }

  $effect(() => {
    if (change.preparing) return;
    const after = still;
    const { geometry, motion } = dock.theme;
    const stageSize = { width: dock.viewport, height, geometry };
    const { passing } = change;
    const settle = Math.max(settleTime(motion), passing.length > 0 ? CHANGE_MS + 40 : 0);
    // An outline may be open below. A mouse that waits there at the edge would lose the dock it has just called, and get
    // it back, and lose it. So the line stays as long as the dock can hide.
    const edge = geometry.hit === 'outline' && autoHide ? [edgeOf(after, stageSize)] : [];
    clearTimeout(shrink);
    if (hide.shown) {
      // First enough room for the whole movement, then, once everything stands still, only what is there.
      const now = performance.now();
      trail = [...trail.filter(({ until }) => until > now), { parts: before, until: now + settle }];
      tell([...sweep([...trail.map(({ parts }) => parts), passing, after], stageSize), ...edge]);
      before = after;
      shrink = setTimeout(() => {
        trail = [];
        tell([...atRest(after, stageSize), ...edge]);
      }, settle);
      return;
    }
    shrink = setTimeout(() => tell([edgeOf(after, stageSize)]), settle);
  });

  $effect(() => backend.dock({ type: 'reserve', height: autoHide ? 0 : dock.reserve }));
</script>

<svelte:document onpointerenter={() => hide.pointer(true)} onpointerleave={() => hide.pointer(false)} />
<svelte:window onkeydown={key} oncontextmenu={(event) => event.preventDefault()} />

<main
  bind:this={stage}
  class={['stage', { away: !hide.shown, still: reducedMotion() }]}
  style:bottom="{dock.theme.geometry.bottom}px"
  style:--away="{dock.theme.geometry.away}px"
  aria-label="SuperBar"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={drop}
  onpointercancel={cancelDrag}
>
  <Row {dock} {ids} {hostOf} dataOf={(id) => (id === update.id ? app.update : app.islands[id])} />
</main>

<style>
  .stage {
    position: absolute;
    left: 0;
    width: 100%;
    height: 0;
    transition: transform var(--spring-slide);
  }

  .stage.away {
    transform: translateY(var(--away));
  }
</style>
