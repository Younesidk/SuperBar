<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { clock, play, reducedMotion, Track } from '$design/motion';
  import { bake, upOf, type SpringSpec } from '$design/spring';
  import type { AppMarkProps } from '../contract';
  import { CARRY, DEEP, liftOf, MAST, ROOF, roofOf, ROW, STREET, wallsOf, widthOf } from './city';
  import Lights from './Lights.svelte';
  import { city } from './measured.svelte';
  import Roof from './Roof.svelte';

  /** One house. It reaches deep below the edge of the screen and only moves up and down. */
  const { dock, kind, seat, name, starting, chosen, dragging }: AppMarkProps = $props();

  const w = $derived(widthOf(kind));
  const roof = $derived(roofOf(kind, name));
  /** It carries a card, which has taken the roof and the top floor along. */
  const carries = $derived(chosen && dock.openId === 'apps');
  const height = $derived(wallsOf(kind, seat) + (carries ? CARRY : 0));

  const lift = $derived(liftOf(kind, seat, height, carries));

  let house: HTMLElement;
  let running: Animation[] = [];
  let carried = false;
  let carding = false;
  /** The card goes to another house: this one stands until that one is up, or the card would hang in the air. */
  const HOLD = 130;
  const waits = $derived(!carries && dock.openId === 'apps');
  // A house that comes later comes out of the ground, with its roof and its mast.
  const ground = -36;
  const deep = untrack(() => (city.stands && kind === 'app' ? height - ground : 0));
  const level = new Track(untrack(() => height) - deep);
  const inside = new Track(untrack(() => lift) + deep);
  onMount(() => {
    if (kind !== 'start') return;
    const frame = requestAnimationFrame(() => (city.stands = true));
    return () => (cancelAnimationFrame(frame), (city.stands = false));
  });
  /** The way from where it is to somewhere else, as heights, and when it is at them. */
  function way(track: Track, to: number, spec: SpringSpec, now: number, wait: number) {
    const before = wait > 0 ? bake(wait, (t) => track.at(now + t).position) : [];
    const spring = track.to(to, spec, now + wait);
    const ms = spring.settle(0.2);
    if (wait === 0) return { frames: [{ at: spring.from }, { at: spring.to }], timing: { duration: ms, easing: spring.easing(ms) } };
    const after = bake(ms, (t) => spring.at(t).position);
    const part = (values: number[], from: number, long: number) => values.map((at, i) => ({ at, offset: (from + (long * i) / (values.length - 1)) / (wait + ms) }));
    return { frames: [...part(before, 0, wait), ...part(after, wait, ms).slice(1)], timing: { duration: wait + ms } };
  }
  // Under a card it is one building with it, and what lives in it goes up with it: all on one spring that starts at one
  // moment. A CSS transition would start a frame later.
  $effect(() => {
    const [to, at, open] = [height, lift, dock.openId === 'apps'];
    const { slide, nudge } = dock.theme.motion;
    const hop = open && carding && carries !== carried;
    // Whoever takes a card over has to be there quickly. It goes back down like everything that slides.
    const spec = hop && carries ? nudge : hop || carries === carried ? slide : upOf(dock.pace);
    const wait = hop && carried ? HOLD : 0;
    [carried, carding] = [carries, open];
    const button = house.parentElement!;
    button.style.setProperty('--lift', `${at}px`);
    if (to === level.target && at === inside.target) return;
    if (reducedMotion()) {
      for (const animation of running) animation.cancel();
      running = [];
      return level.set(to), inside.set(at);
    }
    const now = clock();
    const [walls, icon] = [way(level, to, spec, now, wait), way(inside, at, spec, now, wait)];
    for (const animation of running) animation.cancel();
    running = [];
    const ride = (el: Element, { frames, timing }: ReturnType<typeof way>, frame: (y: number) => Keyframe) => {
      if (timing.duration > 0) running.push(play(el, frames.map(({ at, ...when }) => ({ ...frame(at), ...when })), timing, now));
    };
    ride(house, walls, (y) => ({ transform: `translateY(${-y}px)` }));
    for (const el of button.children) if (el !== house) ride(el, icon, (y) => ({ translate: `0px ${y}px` }));
  });

  /** The pictures of its windows stand on its roof like a billboard, over everybody else: so high are the legs. */
  const legs = $derived(chosen && !carries && dock.reach ? ROW + dock.reach.from - height : 0);
</script>

<span
  class={['skyline-house', kind, seat.pose, { starting, carries, chosen, dragging }]}
  bind:this={house}
  style:left="{STREET / 2}px"
  style:width="{w}px"
  style:transform="translateY({-height}px)"
  style:--wait="{waits ? HOLD : 0}ms"
  aria-hidden="true"
>
  {#if legs > 0}<i class="legs" style:height="{legs}px"></i>{/if}
  {#if seat.pose === 'attention'}<i class="mast" style:height="{MAST.high}px" style:width="{MAST.lamp}px"></i>{/if}
  <span class="roof" style:top="{-ROOF}px"><Roof paint={roof.paint} {w} high={ROOF} /></span>
  <span class="walls" style:height="{height + (dragging ? 0 : DEEP)}px"></span>
  <Lights {seat} />
  <i class="capital"></i>
  {#if seat.pose === 'focused'}<i class="door" style:top="{height}px"></i>{/if}
  {#if starting}<span class="scaffold" style:height="{height}px"></span>{/if}
</span>

<style>
  .skyline-house {
    position: absolute;
    top: 100%;
    height: 0;
    transition: translate var(--spring-nudge);
  }

  .roof,
  .walls,
  .legs,
  .mast,
  .door,
  .scaffold {
    position: absolute;
    left: 0;
    width: 100%;
  }

  /* The side away from the light. */
  .walls {
    top: 0;
    border-right: 4px solid var(--sky-shade);
    background: var(--sky-wall);
    transition: background-color 160ms linear;
  }

  /* ---- the front door is open, and there is light ---- */
  .door {
    left: calc(50% - 7px);
    width: 14px;
    height: 17px;
    margin-top: -17px;
    border-radius: 7px 7px 0 0;
    background: var(--sky-light);
  }

  /* ---- what a card rests on: it is there when the house has reached the card, and gone when it leaves ---- */
  .capital {
    position: absolute;
    top: 0;
    left: -12px;
    width: calc(100% + 24px);
    height: 9px;
    background: var(--sky-cap);
    clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 12px 100%);
    transform-origin: 50% 0;
    scale: 0.67 0;
    transition: scale 60ms linear var(--wait);
  }

  .carries .capital {
    scale: 1;
    transition: scale 90ms ease-out 120ms;
  }

  /* ---- a mast with a lamp ---- */
  .mast {
    bottom: 8px;
    left: 50%;
    background:
      linear-gradient(var(--sky-lamp) 0 0) 0 0 / 100% 12px no-repeat,
      linear-gradient(var(--ink-soft) 0 0) 50% 0 / 4px 100% no-repeat;
    translate: -50% 0;
  }

  /* ---- what a billboard stands on ---- */
  .legs {
    bottom: 0;
    background: linear-gradient(90deg, var(--ink-soft) 3px, #0000 0 calc(100% - 3px), var(--ink-soft) 0) 50% 0 / 31px 100% no-repeat;
    animation: there 120ms linear;
  }

  @keyframes there {
    from {
      opacity: 0;
    }
  }

  /* ---- clicked, and nobody there yet: they are still at work ---- */
  .scaffold {
    top: 0;
    background:
      linear-gradient(var(--sky-light) 0 0) 3px 0 / 2px 100% no-repeat,
      linear-gradient(var(--sky-light) 0 0) calc(100% - 3px) 0 / 2px 100% no-repeat,
      linear-gradient(var(--sky-light) 0 0) 0 2px / 100% 2px no-repeat,
      linear-gradient(var(--sky-light) 0 0) 0 100% / 100% 3px no-repeat;
  }

  /* The top floor has left with the card, and the door is shut as long. Both are back when the house is down again. */
  .skyline-house :global(.lights),
  .door {
    transition: opacity 0s linear calc(320ms + var(--wait));
  }

  .carries :global(.lights),
  .carries .door {
    opacity: 0;
    transition: none;
  }
</style>
