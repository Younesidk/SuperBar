import { REDUCED_FADE, reducedMotion } from '$design/motion';
import { Spring, springs } from '$design/spring';
import type { TransitionConfig } from 'svelte/transition';

const spring = new Spring(springs.slide, 0, 1);
/** How long it takes, in ms. */
export const TIME = Math.round(spring.settle(0.004));

/** Comes up from behind the edge it stands on, and goes back there. */
export function rise(_: Element): TransitionConfig {
  if (reducedMotion()) return { duration: REDUCED_FADE, css: (t) => `opacity: ${t}` };
  return { duration: TIME, easing: (t) => Math.min(1, spring.at(t * TIME).position), css: (_, u) => `transform: translateY(${(u * 100).toFixed(2)}%)` };
}
