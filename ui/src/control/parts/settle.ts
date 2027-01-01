import { flushSync } from 'svelte';
import type { Dock } from '$design/dock.svelte';

/** The docks that are in the page. */
const docks = new Set<Dock>();

/** A dock of this page. Call the result when it leaves. */
export function settles(dock: Dock): () => void {
  docks.add(dock);
  return () => docks.delete(dock);
}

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
    for (const dock of docks) dock.remeasure();
    flushSync();
    // What ends may start the next one: an island waits for a moment before it rises.
    for (let i = 0; i < 4 && document.getAnimations().filter(end).length > 0; i++) flushSync();
  });
  last.observe(document.documentElement);
}
