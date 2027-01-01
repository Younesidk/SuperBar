import { flushSync } from 'svelte';
import type { Dock } from '$design/dock.svelte';

/** The docks that are in the page, and where their islands are. */
const docks = new Map<Dock, () => HTMLElement | undefined>();

/** A dock of this page. Call the result when it leaves. */
export function settles(dock: Dock, root: () => HTMLElement | undefined): () => void {
  docks.set(dock, root);
  return () => docks.delete(dock);
}

/** Something on it has another width than it knows. */
const isOff = (dock: Dock, root: HTMLElement | undefined): boolean =>
  [...(root?.querySelectorAll<HTMLElement>('[data-island]') ?? [])].some(
    (island) => !island.inert && island.querySelector<HTMLElement>(':scope > .row')?.offsetWidth !== dock.restWidth(island.dataset.island!),
  );

/** Puts a movement where it was going, and whoever waits for that knows at once instead of in the next picture. */
function end(animation: Animation): boolean {
  const then = animation.onfinish;
  if (animation.playState === 'finished' && !then) return false;
  if (!Number.isFinite(animation.effect?.getComputedTiming().endTime)) return false;
  animation.finish();
  animation.onfinish = null;
  then?.call(animation, new AnimationPlaybackEvent('finish'));
  return true;
}

/**
 * The window has another size, and everything is at once where it belongs. A dock takes its time when something on it
 * gets wider. Here only the window did, and its first picture would show every island on its way.
 *
 * To be called when the window says so. That is before the picture is made, but after it the parts of the page learn
 * their sizes, each from an observer of its own. This one is the newest and has its turn after all of them.
 */
export function settle(): void {
  const last = new ResizeObserver(() => {
    last.disconnect();
    flushSync();
    // One dock may ask another: an island of the list is as wide as on the whole dock, and then its apps fit again.
    // All of them are looked at before one is touched, or the browser would lay out the page again for each.
    for (let i = 0; i < 4; i++) {
      const off = [...docks].filter(([dock, root]) => isOff(dock, root()));
      if (off.length === 0) break;
      for (const [dock] of off) dock.remeasure();
      flushSync();
    }
    // What ends may start the next one: an island waits for a moment before it rises.
    for (let i = 0; i < 4 && document.getAnimations().filter(end).length > 0; i++) flushSync();
  });
  last.observe(document.documentElement);
}
