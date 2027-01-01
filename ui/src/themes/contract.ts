import type { Component } from 'svelte';
import type { Dock } from '$design/dock.svelte';
import type { Size } from '$design/layout';
import type { Stage } from '$design/morph';
import type { Pace, SpringSpec } from '$design/spring';
import type { Seat } from '../islands/apps/seat';
import type { IslandOption } from '../islands/contract';

/**
 * A theme is one folder here. It decides what the dock is made of, how it moves and how it shows what an app is doing.
 * The islands decide what is on the dock, and `palette()` decides the colours: every theme uses the same names.
 *
 * `index.ts` exports a `ThemeEntry`, which is small and always there. The rest is loaded when it is first worn.
 */
export interface ThemeEntry {
  readonly id: string;
  readonly name: string;
  /** One plain line for the Control Center. */
  readonly about: string;
  /** Its place in the picker. Islands is 0. */
  readonly order: number;
  /** When set, the Small/Large size control is disabled and shows this short reason. */
  readonly fixedSize?: string;
  /** Two at most, and only where they really add something. */
  readonly options?: readonly ThemeOption[];
  readonly load: () => Promise<{ readonly default: MakeTheme }>;
}

export type ThemeOption = IslandOption;
export type ThemeOptions = Readonly<Record<string, unknown>>;
export type MakeTheme = (options: ThemeOptions) => Theme;

export interface Theme {
  readonly id: string;
  readonly geometry: Geometry;
  readonly motion: Motion;
  /** What one island is made of. It draws the shape and takes it from the size of the row to the size of the card. */
  readonly Surface: Component<SurfaceProps, SurfaceApi>;
  /** One thing behind all islands, such as a line or a wave. */
  readonly Backdrop?: Component<{ dock: Dock }>;
  /** How an app shows whether it is closed, running, in front, open several times or asking. Lies behind its icon. */
  readonly AppMark: Component<AppMarkProps>;
  /** How the contents travel between row and card. Without it they grow into each other. */
  readonly passage?: Passage;
  /** The shape of the dock with everything standing still: for the mouse, and for turning into another theme. */
  readonly outline: (view: DockView) => readonly Piece[];
}

/** All in CSS pixels. */
export interface Geometry {
  /** Between the islands and the edge of the screen. For the mouse it still belongs to them. */
  readonly bottom: number;
  /** Height of a row, which every island lays its contents out for. Also there as `--row`. */
  readonly row: number;
  /** How far the surface of every island stands above its row. */
  readonly above: number;
  /** Between neighbours. Negative: they overlap. */
  readonly gap: number;
  /** The gap on a full dock. */
  readonly leastGap: number;
  /** Kept free at both ends of the screen. */
  readonly side: number;
  /** How much higher than the others an island stands, by its place in the row. Its card goes up with it. */
  readonly lift?: (place: number, id: string) => number;
  /** Where an opening island grows to. */
  readonly grow: 'right' | 'both';
  /** From the edge of the screen to where maximised windows end: the highest thing on the resting dock and a little air. */
  readonly reserve: number;
  /** When true, total resting height and reserved space match the native Windows taskbar on the current monitor. */
  readonly matchTaskbar?: boolean;
  /** How far the dock moves down to be out of sight. */
  readonly away: number;
  /**
   * `outline`: everything further than `shade` from the outline belongs to the desktop, also between the islands.
   * `box`: every island is a rectangle.
   */
  readonly hit: 'outline' | 'box';
  /** Shadows need window to be drawn on, and the mouse cannot get through it. What reaches further is cut off. */
  readonly shade: { readonly side: number; readonly top: number };
  readonly apps: {
    /** From one app to the next. */
    readonly cell: number;
    /** Before the first app. The start button is in it. */
    readonly start: number;
    /** After the last app. */
    readonly end: number;
    readonly icon: number;
    /** How far the shape of an app stands above the row. Names, window pictures and perched cards start there. */
    readonly top: (seat: Seat, index: number) => number;
    /** What the last corner takes off the top of the island. Names and window pictures keep clear of it. */
    readonly corner: number;
    /**
     * `row`: a card stands on the whole row and is at least as wide.
     * `perch`: it stands on the app it is about, this far above the shape of the app. Negative: it starts behind it.
     */
    readonly card: 'row' | { readonly perch: number };
  };
}

export interface Motion {
  /** An island opening into its card. */
  readonly open: Pace;
  /** The same island folding back. */
  readonly close: Pace;
  /** Neighbours giving way, apps changing places. Also there as `--spring-slide`. */
  readonly slide: SpringSpec;
  /** Hover, press, switches. Also there as `--spring-nudge`. */
  readonly nudge: SpringSpec;
}

/** The one thing an island says with its shape: a song that has played this far, an update, a battery running out. */
export interface Message {
  readonly tone: 'plain' | 'part' | 'full' | 'warn';
  /** For `part`: 0 to 1. */
  readonly value: number;
}

export interface SurfaceProps {
  readonly dock: Dock;
  /** `dock.nameOf(id)` is what the island is called. */
  readonly id: string;
  readonly message: Message;
  readonly open: boolean;
  readonly face: 'card' | 'menu';
  /** This is the card that stands on one app, not an island. It grows out of that app and disappears into it. */
  readonly perched?: boolean;
}

/** A surface is laid out from its bottom left corner, which stays where it is while the size changes. */
export interface SurfaceApi {
  /** Jumps to a size. */
  set(size: Size): void;
  /** Springs to a size, from wherever it is and as fast as it is moving. */
  morph(to: Size, pace: Pace, now?: number): Animation[];
  target(): Size;
}

export interface AppMarkProps {
  readonly dock: Dock;
  readonly kind: 'start' | 'app' | 'more';
  readonly seat: Seat;
  /** For something that differs from app to app and stays with it. */
  readonly name: string;
  /** Its place in the row. -1 for the start button. */
  readonly index: number;
  /** It was clicked and has no window yet. */
  readonly starting: boolean;
  /** Its card or its windows are on show. */
  readonly chosen: boolean;
  readonly dragging: boolean;
}

/** What the apps island tells everything that draws around it. */
export interface AppsView {
  readonly width: number;
  readonly apps: readonly { readonly name: string; readonly seat: Seat }[];
  /** The last cell stands for the apps that did not fit: closed, or asking when one of them does. Null if all fit. */
  readonly more: Seat | null;
  /** The app in front, or -1. */
  readonly front: number;
  /** The app whose card or windows are on show, or -1. One more than the last app: the cell for the rest. */
  readonly chosen: number;
  /** The app under the hand, and how far it is from the place of the first one. */
  readonly drag: { readonly index: number; readonly x: number } | null;
}

/** Everything an outline may depend on. x runs from the left edge of the screen. */
export interface DockView {
  readonly viewport: number;
  readonly geometry: Geometry;
  readonly islands: readonly IslandView[];
  readonly apps: AppsView | null;
}

export type Place = 'only' | 'first' | 'middle' | 'last';

export interface IslandView extends Size {
  readonly id: string;
  readonly x: number;
  /** How much higher than the others it stands. See `lift`. */
  readonly y: number;
  readonly message: Message;
  readonly open: boolean;
  readonly face: 'card' | 'menu';
  /** Where it stands among the islands on its side of the screen. */
  readonly place: Place;
  /** Its size when it is not open. */
  readonly rest: Size;
  /** The card that stands on one app: from the left edge of the screen and up from the row's lower edge. */
  readonly perch: Perch | null;
}

export interface Perch extends Size {
  readonly x: number;
  readonly y: number;
  /** The app it stands on. */
  readonly anchor: { readonly x: number; readonly w: number };
}

export interface Point {
  readonly x: number;
  /** Up from the edge of the screen. */
  readonly y: number;
}

/** One closed shape of the dock. The same `key` in two views is the same thing. */
export interface Piece {
  readonly key: string;
  readonly points: readonly Point[];
  /** A small thing that stands on the dock and is not made of it, like a flag. It gets its window, and the change into another theme leaves it out. */
  readonly apart?: boolean;
}

/** One opening or closing. Everything has to be a function of the two springs, so that it can turn round half way. */
export interface PassageStage extends Stage {
  readonly row: HTMLElement;
  /** Inside of `inner`, which is inside of `outer`. Moving those two against each other cuts the card off. */
  readonly card: HTMLElement;
}

export interface Passage {
  /** The row stays in sight on the open card. `[data-open] [data-part='row']` says where. */
  readonly keepsRow?: boolean;
  /** Only while it moves: at the end every animation is taken away and the stylesheet has the last word. Default: `grow.play`. */
  readonly play?: (stage: PassageStage) => Animation[];
  /** The same for a card that stands on one app. Default: `grow.stand`, out of the app upwards and to both sides. */
  readonly perched?: (stage: PerchStage) => Animation[];
}

export interface PerchStage extends PassageStage {
  /** The box of the card's surface. The surface inside it sets off by itself. */
  readonly ground: HTMLElement;
  /** The box around `outer`. */
  readonly cutter: HTMLElement;
  /** From the left edge of the apps island and up from its row. */
  readonly perch: Perch;
}

export const defineTheme = (entry: ThemeEntry): ThemeEntry => entry;
