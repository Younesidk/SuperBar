import type { Timeline } from './contract/Timeline';
import { positionAt } from './playback';

/**
 * Where the song is. It wakes when the display changes: at the next full second while the figures show, and only
 * when the edge has moved by a pixel while they do not.
 */
export class Playhead {
  #now = $state.raw(Date.now());

  /** Call from an `$effect`. Returns the function that stops it. */
  run(timeline: Timeline, stepSeconds: number): () => void {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      // Reading `this.#now` here would make the calling effect depend on what it sets.
      const now = Date.now();
      this.#now = now;
      timer = setTimeout(tick, untilStep(positionAt(timeline, true, now), timeline.rate, stepSeconds));
    };
    tick();
    return () => clearTimeout(timer);
  }

  at(timeline: Timeline, playing: boolean): number {
    // While it is paused nothing ticks, so a new position must not be measured against an old moment.
    return positionAt(timeline, playing, Math.max(this.#now, playing ? timeline.measuredAt : 0));
  }
}

/** Milliseconds until the position crosses the next multiple of `step` seconds. */
export function untilStep(position: number, rate: number, step: number): number {
  const missing = step - (position % step);
  return Math.max(200, (missing / Math.max(0.1, rate)) * 1000 + 8);
}
