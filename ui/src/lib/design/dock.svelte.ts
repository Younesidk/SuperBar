import { SvelteMap } from 'svelte/reactivity';
import type { AppsView, DockView, IslandView, Message, Perch, Place as Standing, Theme } from '../../themes/contract';
import { layoutIslands, type Layout, type Size, type Zone } from './layout';
import type { Pace } from './spring';

/** For a dock that is not the dock: one island on show, a preview. */
export interface DockOverrides {
  readonly gap?: number;
  readonly side?: number;
  readonly anchor?: Zone;
}

export interface Place {
  readonly id: string;
  readonly zone?: Zone;
}

/** What an open island shows: its card, or its menu. */
export type Face = 'card' | 'menu';

/** Something an island raises above its edge for a moment, such as a name, from its left edge and its row upwards. */
export interface Reach {
  readonly id: string;
  readonly x: number;
  readonly w: number;
  readonly h: number;
  /** Where it begins, up from the same place as `h`, and what it stands on. Between the two the pointer has to get through. */
  readonly from: number;
  readonly on: { readonly x: number; readonly w: number };
}

const QUIET: Message = { tone: 'plain', value: 0 };

/** What the islands of one dock share: the theme, their sizes, their order, and which one is open. */
export class Dock {
  readonly #overrides: DockOverrides;
  theme: Theme = $state.raw() as Theme;
  /** Width of the screen in CSS pixels. */
  viewport = $state(1920);
  dpr = $state(1);
  /** Height of the native Windows taskbar in CSS pixels at zoom 1. */
  taskbarHeight = $state(48);
  /** Ids in reading order, with the zone each belongs to. Leaving one out removes its island. */
  order = $state.raw<readonly Place[]>([]);
  /** The island under the hand and its left edge. It follows the pointer, not the layout. */
  held = $state.raw<{ readonly id: string; readonly x: number } | null>(null);
  /**
   * The spring behind the current rearrangement. The surface that opens, the one that closes and every
   * neighbour share it, so the gaps between them stay constant all the way through.
   */
  pace: Pace;

  /** Only the window needs to know. */
  reach = $state.raw<Reach | null>(null);
  /** The apps and what each is doing, for whatever draws around them. */
  apps = $state.raw<AppsView | null>(null);
  /** The app a card is going to stand on, from the left edge of the apps island and up from its row. */
  anchor = $state.raw<{ readonly x: number; readonly w: number; readonly top: number } | null>(null);
  /** The card that stands on it. */
  perch = $state.raw<Perch | null>(null);
  /** What an island is called, for a theme that writes it on them. */
  nameOf: (id: string) => string = () => '';
  /** The last opening came from the keyboard, so the focus should move along. */
  byKeyboard = false;

  #openId = $state<string | null>(null);
  #face = $state<Face>('card');
  readonly #rest = new SvelteMap<string, Size>();
  readonly #card = new SvelteMap<string, Size>();
  readonly #said = new SvelteMap<string, Message>();
  readonly #measurers = new Map<string, () => void>();

  readonly layout: Layout = $derived.by(() => {
    const id = this.#openId;
    const open = id === null ? undefined : this.#card.get(id);
    return this.arrange(this.order, open && id !== null ? { id, ...open } : null);
  });

  constructor(theme: Theme, overrides: DockOverrides = {}) {
    this.theme = theme;
    this.#overrides = overrides;
    this.pace = theme.motion.slide;
  }

  /** Kept free at both ends of the screen. */
  get side(): number {
    return this.#overrides.side ?? this.theme.geometry.side;
  }

  /** Effective resting row height in CSS pixels. Follows the native taskbar for taskbar-height themes. */
  get row(): number {
    const { matchTaskbar, row, reserve } = this.theme.geometry;
    if (!matchTaskbar) return row;
    const headroom = Math.max(0, reserve - row);
    return Math.max(30, this.taskbarHeight - headroom);
  }

  /** Space reserved at the bottom edge in CSS pixels. */
  get reserve(): number {
    return this.theme.geometry.matchTaskbar ? this.taskbarHeight : this.theme.geometry.reserve;
  }

  /** Where the islands would stand in this order. */
  arrange(order: readonly Place[], expanded: (Size & { readonly id: string }) | null = null): Layout {
    const { gap, leastGap, grow } = this.theme.geometry;
    return layoutIslands({
      gap: this.#overrides.gap ?? gap,
      leastGap,
      grow,
      margin: this.side,
      anchor: this.#overrides.anchor,
      viewport: this.viewport,
      dpr: this.dpr,
      islands: order.flatMap(({ id, zone }) => {
        const size = this.#rest.get(id);
        return size ? [{ id, zone, ...size }] : [];
      }),
      expanded,
    });
  }

  x(id: string): number | undefined {
    return this.layout.rects.get(id)?.x;
  }

  /** How much higher than the others it stands. */
  y(id: string): number {
    const { lift } = this.theme.geometry;
    return lift?.(this.order.findIndex((place) => place.id === id), id) ?? 0;
  }

  /** What an island says with its shape, for outlines that depend on it. */
  say(id: string, message: Message): void {
    this.#said.set(id, message);
  }

  restWidth(id: string): number {
    return this.#rest.get(id)?.w ?? 0;
  }

  /** The most this island may take, with every neighbour as it is, open or not, and the gaps at their smallest. */
  room(id: string): number {
    const others = this.order.filter((place) => place.id !== id);
    const width = (id: string) => (id === this.#openId ? this.#card.get(id)?.w : undefined) ?? this.restWidth(id);
    const taken = others.reduce((sum, place) => sum + width(place.id), 0);
    return this.viewport - 2 * this.side - taken - this.theme.geometry.leastGap * others.length;
  }

  /** Where an island stands among the ones on its side of the screen. */
  standing(id: string): Standing {
    const zoneOf = (place: Place) => place.zone ?? 'center';
    const mine = this.order.find((place) => place.id === id);
    const group = mine ? this.order.filter((place) => zoneOf(place) === zoneOf(mine) && this.#rest.has(place.id)) : [];
    if (group.length < 2) return 'only';
    return group[0]!.id === id ? 'first' : group.at(-1)!.id === id ? 'last' : 'middle';
  }

  /** The dock as an outline sees it: everything where it is going to stand. */
  view(): DockView {
    const islands = [...this.layout.rects.values()].map(({ id, x, w, h }): IslandView => {
      const at = this.held?.id === id ? this.held.x : x;
      const y = this.y(id);
      const perch = id === 'apps' && this.#openId === 'apps' ? this.perch : null;
      return {
        id, x: at, y, w, h,
        message: this.#said.get(id) ?? QUIET,
        open: this.#openId === id,
        face: this.#face,
        place: this.standing(id),
        rest: this.#rest.get(id) ?? { w, h },
        perch: perch && { ...perch, x: at + perch.x, y: y + perch.y, anchor: { ...perch.anchor, x: at + perch.anchor.x } },
      };
    });
    const geometry = this.theme.geometry.matchTaskbar
      ? { ...this.theme.geometry, row: this.row, reserve: this.reserve }
      : this.theme.geometry;
    return { viewport: this.viewport, geometry, islands, apps: this.apps };
  }

  get openId(): string | null {
    return this.#openId;
  }

  get face(): Face {
    return this.#face;
  }

  open(id: string, face: Face = 'card', byKeyboard = false): void {
    this.byKeyboard = byKeyboard;
    this.pace = this.theme.motion.open;
    this.#face = face;
    this.#openId = id;
  }

  close(): void {
    if (this.#openId === null) return;
    this.pace = this.theme.motion.close;
    this.#openId = null;
  }

  toggle(id: string, face: Face = 'card', byKeyboard = false): void {
    if (this.#openId === id && this.#face === face) this.close();
    else this.open(id, face, byKeyboard);
  }

  /** Islands report their measured sizes here. A change of content moves the neighbours too. */
  measure(kind: 'rest' | 'card', id: string, size: Size, changed = false): void {
    const map = kind === 'rest' ? this.#rest : this.#card;
    const known = map.get(id);
    if (known?.w === size.w && known.h === size.h) return;
    if (changed) this.pace = this.theme.motion.slide;
    map.set(id, size);
  }

  /** Every island measures itself now instead of when the browser tells it to. */
  remeasure(): void {
    for (const measure of this.#measurers.values()) measure();
  }

  /** An island says how it is measured. Call the result when it leaves. */
  join(id: string, measure: () => void): () => void {
    this.#measurers.set(id, measure);
    return () => this.#measurers.delete(id);
  }

  forget(id: string): void {
    this.#rest.delete(id);
    this.#card.delete(id);
    this.#said.delete(id);
    this.pace = this.theme.motion.slide;
    if (this.#openId === id) this.#openId = null;
  }
}
