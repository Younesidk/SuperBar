import { SvelteSet } from 'svelte/reactivity';
import type { Dock } from '$design/dock.svelte';
import { reducedMotion } from '$design/motion';
import { Spring, type SpringSpec } from '$design/spring';

/** Where the swell is, from the left edge of the screen, and how high: 0 to 1, and a little over. */
type Follower = (x: number, lift: number) => void;

const RISE: SpringSpec = { period: 300, ratio: 0.6 };
/** The swell stays this far behind the pointer, in ms. */
const BEHIND = 26;

/**
 * What the pieces of water on one dock share: the swell under the pointer. It is only there while the pointer is, and
 * nothing runs when it stands still.
 */
export class Sea {
  /** Apps that were clicked and have no window yet. */
  readonly starting = new SvelteSet<string>();
  readonly #followers = new Set<Follower>();
  #x = 0;
  #to = 0;
  #lift = new Spring(RISE, 0, 0);
  /** When the lift last got another goal. */
  #since = 0;
  #frame = 0;
  #last = 0;
  #over = false;
  #calm = false;
  #waking: ReturnType<typeof setTimeout> | undefined;

  join(follower: Follower): () => void {
    this.#followers.add(follower);
    return () => this.#followers.delete(follower);
  }

  move(x: number): void {
    this.#to = x;
    this.#over = true;
    this.#aim();
  }

  leave(): void {
    this.#over = false;
    this.#aim();
  }

  /** While a card is open or an island is in the hand the water lies still. */
  calm(on: boolean, after = 0): void {
    clearTimeout(this.#waking);
    if (!on && after > 0) {
      this.#waking = setTimeout(() => this.calm(false), after);
      return;
    }
    this.#calm = on;
    this.#aim();
  }

  stop(): void {
    clearTimeout(this.#waking);
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  #aim(): void {
    const goal = this.#over && !this.#calm && !reducedMotion() ? 1 : 0;
    const now = performance.now();
    if (goal !== this.#lift.to) {
      if (goal === 1 && Math.abs(this.#lift.at(now - this.#since).position) < 0.05) this.#x = this.#to;
      this.#lift = this.#lift.retarget(now - this.#since, goal);
      this.#since = now;
    } else if (goal === 0) return;
    if (this.#frame) return;
    this.#last = now;
    this.#frame = requestAnimationFrame(this.#step);
  }

  readonly #step = (now: number): void => {
    this.#frame = 0;
    const passed = Math.max(0, now - this.#last);
    this.#last = now;
    this.#x += (this.#to - this.#x) * (1 - Math.exp(-passed / BEHIND));
    let { position } = this.#lift.at(now - this.#since);
    const { velocity } = this.#lift.at(now - this.#since);
    const still = Math.abs(position - this.#lift.to) < 0.004 && Math.abs(velocity) < 0.0001;
    if (still) position = this.#lift.to;
    if (Math.abs(this.#to - this.#x) < 0.2) this.#x = this.#to;
    for (const follow of this.#followers) follow(this.#x, position);
    if (!still || (this.#lift.to === 1 && this.#x !== this.#to)) this.#frame = requestAnimationFrame(this.#step);
  };
}

const seas = new WeakMap<Dock, Sea>();
export function seaOf(dock: Dock): Sea {
  let sea = seas.get(dock);
  if (!sea) seas.set(dock, (sea = new Sea()));
  return sea;
}
