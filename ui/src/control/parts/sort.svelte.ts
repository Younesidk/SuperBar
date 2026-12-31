import { tick } from 'svelte';
import { Spring, springs } from '$design/spring';
import { reducedMotion } from '$design/motion';
import { reorder } from '$lib/reorder';

/** Closer than this it was a click with a shaky hand. */
const DRAG_PX = 5;

export interface Cell {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The order for a thing whose top left corner is held at `x`, `y`. `cells` are where everything lies now. */
export type Rule = (cells: readonly Cell[], id: string, x: number, y: number) => string[];

/** One above the other, of any height. */
export const inList: Rule = (cells, id, _x, y) => {
  const gap = cells.length > 1 ? cells[1]!.y - cells[0]!.y - cells[0]!.h : 0;
  return reorder(cells.map((cell) => ({ id: cell.id, w: cell.h })), id, y - (cells[0]?.y ?? 0), gap).map((slot) => slot.id);
};

/** Rows of equal tiles. The held one goes where most of it is. */
export const inGrid: Rule = (cells, id, x, y) => {
  const ids = cells.map((cell) => cell.id);
  const held = cells.find((cell) => cell.id === id);
  if (!held) return ids;
  const middle = { x: x + held.w / 2, y: y + held.h / 2 };
  const far = (cell: Cell) => Math.hypot(cell.x + cell.w / 2 - middle.x, cell.y + cell.h / 2 - middle.y);
  const nearest = cells.reduce((best, cell) => (far(cell) < far(best) ? cell : best), held);
  const rest = ids.filter((other) => other !== id);
  rest.splice(ids.indexOf(nearest.id), 0, id);
  return rest;
};

/**
 * Putting things in order, by hand or by keyboard. The items are children of one element and carry `data-sort`. The new
 * order shows at once and is given back once Rust has answered.
 */
export class Sorter {
  /** What the hand holds, and how far it is from its place. */
  held = $state.raw<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
  /** Said to a screen reader after a move. */
  news = $state('');
  #wanted = $state.raw<readonly string[] | null>(null);
  #press: { id: string; pointer: number; x: number; y: number; fromX: number; fromY: number } | null = null;
  #home: HTMLElement | undefined;
  readonly #rule: Rule;
  readonly #commit: (order: string[]) => Promise<void>;

  constructor(rule: Rule, commit: (order: string[]) => Promise<void>) {
    this.#rule = rule;
    this.#commit = commit;
  }

  /** `items` the way they should lie right now. Something that arrived since goes to the end. */
  sorted<T>(items: readonly T[], idOf: (item: T) => string): readonly T[] {
    const wanted = this.#wanted;
    if (!wanted) return items;
    const at = (item: T) => (wanted.includes(idOf(item)) ? wanted.indexOf(idOf(item)) : wanted.length);
    return [...items].sort((a, b) => at(a) - at(b));
  }

  readonly home = (el: HTMLElement) => {
    this.#home = el;
  };

  #cells(): Cell[] {
    return [...(this.#home?.children ?? [])]
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.sort !== undefined)
      .map((el) => ({ id: el.dataset.sort!, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
  }

  #point(event: PointerEvent): { x: number; y: number } {
    // Against the home, not the window: it may scroll away under a hand that holds something.
    const box = this.#home!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  down(event: PointerEvent, id: string): void {
    if (event.button !== 0 || this.held) return;
    const cell = this.#cells().find((other) => other.id === id);
    if (!cell) return;
    const { x, y } = this.#point(event);
    this.#press = { id, pointer: event.pointerId, x, y, fromX: cell.x, fromY: cell.y };
  }

  readonly move = (event: PointerEvent): void => {
    const press = this.#press;
    if (!press || !this.#home) return;
    // The button came up where nobody told us, outside the window.
    if (!(event.buttons & 1)) return this.up();
    const point = this.#point(event);
    const dx = point.x - press.x;
    const dy = point.y - press.y;
    if (!this.held) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      // The list stays where it is while its children change places; one of them would lose the pointer.
      this.#home.setPointerCapture(press.pointer);
    }
    const cells = this.#cells();
    const x = press.fromX + dx;
    const y = press.fromY + dy;
    const order = this.#rule(cells, press.id, x, y);
    if (order.some((id, i) => id !== cells[i]?.id)) this.#wanted = order;
    this.held = { id: press.id, x: this.held?.x ?? 0, y: this.held?.y ?? 0 };
    void tick().then(() => {
      const place = this.#cells().find((cell) => cell.id === press.id);
      if (place && this.#press === press) this.held = { id: press.id, x: x - place.x, y: y - place.y };
    });
  };

  readonly up = (): void => {
    this.#press = null;
    if (!this.held) return;
    this.held = null;
    // The release of a drag is also a click on what lies under it.
    const swallow = (event: Event) => (event.stopPropagation(), event.preventDefault());
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }), 0);
    if (this.#wanted) void this.#send([...this.#wanted]);
  };

  readonly cancel = (): void => {
    this.#press = null;
    this.held = null;
    this.#wanted = null;
  };

  /** One place on, with a key or a button. */
  async step(id: string, by: -1 | 1, name: string): Promise<void> {
    const order = this.#cells().map((cell) => cell.id);
    const from = order.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to]!, order[from]!];
    // Moving an element in the page takes the focus away from what is inside it.
    const focused = document.activeElement as HTMLElement | null;
    this.#wanted = order;
    await tick();
    if (focused?.isConnected) focused.focus();
    this.news = `${name}, ${to + 1} of ${order.length}`;
    await this.#send(order);
  }

  async #send(order: string[]): Promise<void> {
    await this.#commit(order);
    // Someone may already hold the next one.
    if (!this.held && this.#wanted?.join() === order.join()) this.#wanted = null;
  }
}

/** For `animate:`. Neighbours slide to their new place on the dock's own spring; what the hand holds is left alone. */
export function settle(el: Element, { from, to }: { from: DOMRect; to: DOMRect }) {
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  if (reducedMotion() || (el as HTMLElement).dataset.held === 'true' || (dx === 0 && dy === 0)) return { duration: 0 };
  const spring = new Spring(springs.slide, 1, 0);
  const duration = spring.settle(0.002);
  return {
    duration,
    css: (t: number) => {
      const left = spring.at(t * duration).position;
      return `transform: translate(${(dx * left).toFixed(2)}px, ${(dy * left).toFixed(2)}px)`;
    },
  };
}
