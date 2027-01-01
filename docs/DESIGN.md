# SuperBar design system

The dock is a row of separate islands with desktop between them. Each island is one thing. It opens in place, wears the wallpaper's colour, and shows app state as a seat.

Code: `ui/src/lib/design/`, the islands in `ui/src/islands/`, the themes in `ui/src/themes/`. Why it looks like this, and what critics changed: `DECISIONS.md`. The three explorations it was chosen from: pictures in `docs/design/explorations/`.

**What holds for every theme:** colour (2), type (3), what is on an island and in its card (7), states of controls (8), icons, words and accessibility (9 to 11). **What a theme decides for itself:** form, depth, seats and motion. For those, sections 1, 4, 5 and 6 describe Islands, the default. How a theme is made: section 13.

## 1. Form: card stock (the theme Islands)

Every island is two sheets of card. The front sheet carries the content. The coloured sheet behind it shows 5 px above the top, and that **edge** tells one thing per island:

| Island | Edge |
|---|---|
| Apps | a 44 px piece above every running app: `--accent-mid`, `--accent` for the app in front, `--seat-warm` for one that asks. The piece of an app that asks reaches down into its seat. With a card open the pieces come down to their seats, and an ink outline marks the app the card is about |
| Music | accent, as long as the track has played; in the card it is the seek bar |
| Update | accent, full length |
| Processor and memory | plain |
| Batteries, system | plain; `--low` when a battery is low |

Shape: every island is the same material, so every island has its top right corner cut; the other corners are 4 px. The sheet behind is cut at 18 px and the front sheet at 20, which makes the edge as wide along the cut as along the top. What lies in that corner follows it: things 6 px further in are cut at 16 px (the last battery, the first bar of a card), the time leaf at 20.

Radius scale: 4 card, 3 button and seat in a card, 2 app seat, badge and segment. An inner radius is never larger than the one around it.

| Measure | px |
|---|---|
| Island height at rest | 56, plus 5 of edge |
| Gap between islands, distance to the screen edge | 14, 10 |
| App cell, start cell | 50 x 56, 60 x 56 |
| App icon, system glyph | 30, 20 (22 battery, 26 start) |
| Smallest target | 32 x 32 |

The row is centred. As a setting it can be spread out: apps on the left, the rest on the right. The size setting zooms the whole page to 90, 100 or 120 %, so no component knows about sizes.

## 2. Colour

`palette({ hue, chroma }, mode)` returns every colour as a CSS variable. Work in OKLCH, lower chroma until the colour fits sRGB, then move lightness until contrast holds on the 8-bit colours.

Seed, in this order: manual choice, `seedFromPixels(wallpaper)`, `FALLBACK_SEED` (hue 128, chroma 0.05) for grey wallpapers. Mode: light, dark, or what Windows uses for apps. The manual choice is a hue and how much of it, in the Control Center.

How much colour the material takes depends on how much of the wallpaper is coloured: `tint = chroma x min(1, coloured share / 0.3)`. A black picture with one pink flower gives a pink accent on an almost grey card. Rust measures the share together with the hue.

Tint `t`: dark `clamp(tint x 0.45, 0.005, 0.046)`, light `clamp(tint x 0.3, 0.006, 0.032)`. Dark red and pink are brown, so dark surfaces and seats lean up to 28 degrees towards violet there. The accent keeps its hue.

| Token | Dark (L, C) | Light (L, C) | Use |
|---|---|---|---|
| `--surface` | .325, t | .952, t | front sheet |
| `--surface-raised` | .385, 1.15t | .992, .3t | time leaf |
| `--seat` | .205, .8t | .85, 1.5t | running app, grooves, what is off |
| `--seat-active` | .52, max .135 | .75, max .13 | app in front, what is on, filled part of a slider |
| `--seat-level` | .40, max .085 | .79, max .07 | a level that changes all the time: processor and memory |
| `--seat-warm` | .67, .16 | .63, .17 | the seat of an app that asks for you. Coral (hue 42), or crimson or orange where coral is closer than 40 degrees to the accent |
| `--seat-low` | .545, .118, hue 70 | .80, .145, hue 82 | amber: the filled part of a battery that runs out |
| `--low` | .82, .155, hue 80 | .77, .155, hue 80 | the same on the edge |
| `--accent` | .74 to .85 | .50 to .60 | one main action, amounts, the edge |
| `--accent-ink` | .20 | .99 | on accent, at least 4.5:1 |
| `--accent-soft` | .46, max .075 | .82, max .08 | back sheet |
| `--accent-mid` | .63, max .10 | .665, max .11 | running apps on the edge |
| `--ink` | from .965 | from .235 | text, at least 4.5:1 on every ground |
| `--ink-soft` | from .77 | from .47 | second line, at least 4.5:1 on surface, raised, seat, accent-soft |
| `--ok` `--warn` `--danger` | from .80 | from .52 | hues 152, 68, 25, at least 4.5:1 on surface, raised, seat |

Accent chroma is capped at `clamp(chroma x 1.6, 0.085, 0.15)` and takes the lightness at which the hue is liveliest. It reaches at least 3:1 on the surface.

Others: `--line` hairline, `--danger-ink` on danger, `--highlight` top light, `--seat-shade` recess, `--shadow` and `--shadow-near`, `--focus`.

Rules:
- On `--seat-active`, text is `--ink`. Soft ink does not reach AA there. `--seat-warm` never carries text.
- Asking for you and running out (amber) are different things and never share a colour. Nothing else may look like asking: music gives up the colour of its cover when it comes within 25 degrees of it (`host.call`).
- A running seat stands out from the surface by at least 1.35:1, the seat in front by more. A unit test checks this and every text contrast over 1008 palettes.
- One accent-filled button per card.
- Colour never carries a meaning alone. A low battery also says "Charge it soon".

## 3. Type

Outfit for words. Hack for anything that changes while you look at it.

| Token | Size/line, weight | Use |
|---|---|---|
| `--type-note` | 12/16, 400 | second line |
| `--type-body` | 14/20, 400 | text |
| `--type-label` | 14/20, 500 | buttons, names |
| `--type-title` | 18/24, 500 | card heading |
| `--type-display` | 28/32, 600 | large heading |
| `--type-figure-s`, `-figure`, `-figure-l`, `-figure-xl` | 12/16, 15/20, 22/24, 48/48 | figures |

The islands set their own sizes: names 500 15/20, second lines 400 13/17, track title in the card 600 34/40, time 700 26 at rest and 40 in the card, device batteries 700 16. Large figures use -0.04em tracking; small text has none. Nothing in the dock is smaller than 13 px.

Space: `--space-1` to `--space-6` = 4, 8, 12, 16, 24, 32.

## 4. Depth

`--elevation` is one contact shadow and one soft shadow. The slab adds 1 px of `--highlight` along the top. A seat has a 2 px `--seat-shade` at the top. No outlines, gradients, glow, blur or transparency.

## 5. Seats (the theme Islands)

| State | Seat | Icon |
|---|---|---|
| Closed, pinned | none | as it is |
| Running | `--seat`, recessed, 44 x 44, and a dim piece of the edge above | as it is |
| In front | `--seat-active`, plus the lit edge above | as it is |
| Several windows | the seat splits into 2, 3 or 4 segments; 4 means "4 or more". Slits of 3 px run through the edge and 7 px into the seat, like the tabs of an index card, never behind the icon. The segment of the window in front is filled | as it is |
| Attention | the whole seat in `--seat-warm`, joined to its piece of the edge; fades in over 600 ms once, then holds still | as it is |
| Starting | `--seat` at once, half opacity until the first window | as it is |

Badge: 17 px high, `--surface` text on `--ink`, top right of the seat, at most "99+". App icons never get a plate. An icon that is only white or only black is turned around where it would vanish (`AppIcon.svelte`).

## 6. Motion (values of the theme Islands, rules for all)

| Spring | Period, damping ratio | For |
|---|---|---|
| `open` | 300 ms, 0.86 | an island opening |
| `close` | 230 ms, 1 | folding back |
| `slide` | 280 ms, 0.9 | neighbours, content that changes size |
| `nudge` | 190 ms, 0.8 | hover, press, switches |

- Animate `transform` and `opacity` only. No infinite animations and no permanent frame loop.
- While an island opens or closes, `dock.pace` gives its spring to every neighbour, so the gaps stay constant.
- Interrupting reads position and velocity from the spring and starts a new one there. Never wait for an animation to end.
- Hover: icon up 3 px, neighbours 2 px away. Press: icon down 1 px.
- `prefers-reduced-motion`: sizes change at once and contents crossfade in 120 ms.

### How an island opens
1. `Slab` moves four corner tiles and scales three bars, all from the bottom left corner. Corners are never distorted.
2. Elements marked `data-morph="key"` on both sides travel together and look like one element.
   `data-stretch` on both sides lets a plate change its size on the way.
3. Elements marked `data-fade` exist on one side. In the card they appear once the slab covers them and no travelling element crosses them any more. That moment is calculated, so do not add delays.
4. Mark every visible leaf with one of the two. Mark plates and hairlines separately from the text on them.
   Everything is clipped at the slab's own outline, exactly, in every frame. A plate that others stand on is `data-fade="ground"`: it comes before what stands on it.
   `Island` keeps its click target above the row's contents and below the row's own buttons, so contents may be positioned freely.
5. An island grows to the right, so what was clicked stays under the pointer. Only when the screen ends there does it move left. In the spread-out arrangement the right group grows to the left.
6. The host must enlarge the window region before the opening starts and shrink it after the closing ends.

## 7. Islands and cards

An island with nothing to say is not there. Clicking anywhere on it that is not a control opens it. Esc or a click elsewhere closes it. One is open at a time. There is no close button.

| Island | At rest | Card |
|---|---|---|
| Apps | start, then apps; the name appears above on hover | above the row, which stays usable: the app's windows, then its actions. A right click on the background gives the dock's menu |
| Update | glyph, "Update ready" | title, notes, Restart now, Later |
| Music | 56 cover, title and artist, play | 584 wide: cover, title, artist, album; previous, play, next; sources. Seek on the edge |
| Batteries | glyph over percentage, 44 per device, lowest first; the seat fills to the real level, a low one in amber with an amber glyph; its figure stays in `--ink`, which is easier to read | one filled bar per device: name, state, percentage |
| Processor and memory | two seats of 58 x 44 that fill to the level in `--seat-level`; no history. A figure that is not measured yet is "–" | processor with its last 40 readings, in percent, memory, the five apps that weigh most, Task Manager |
| System | tray, network, volume, battery, time leaf | 432 wide: three seats (Wi-Fi, Bluetooth, do not disturb), volume as a filled bar, output, brightness as a filled bar, then battery and time where they stood at rest |

- A seat in a card is on (`--seat-active`) or off (`--seat`). There are no toggle switches in the dock.
- A slider is a filled bar, 44 px high, with its glyph on the left, its value on the right and an upright marker at the end of the fill. Arrow keys and the wheel move it by 2 %, Page up and Page down by 10 %.
- Menu: the island grows into it like a card. Rows of 36, glyph 20, groups divided by `--line`. What destroys comes last in `--danger`.
- A picture of every window appears above an app when the pointer rests on it, on a tab that grows out of the edge; an ink outline marks the app they belong to. The pictures are drawn by Windows and do not move with the page: ask for them when everything stands still, take them away before anything moves (`Pictures.svelte`).
- An app's actions stand beside its windows, one below the other, at the bottom, close to the row the hand comes from. One window gets a picture of 400 x 225, three stand side by side, four in two rows. Where the room is short they get smaller, down to 132 px wide. An app that is closed gets its actions as buttons in one line, "Open" in the accent.
- On a screen narrower than 1240 px, music shows only the cover and its buttons, and system hides the date.
- Overflow: neighbours close their gaps to 4 px first. Then apps move from the right end into a "more" cell. An open neighbour counts with the width of its card, so the apps make room for it (`dock.room`).
- The opened card is always whole on the screen, and never wider than it. Below about 1366 px something at the far end can leave the screen while a card is open; it comes back when the card closes (`layout.ts`).

## 8. States

| State | Look |
|---|---|
| Hover | app icons: see Motion. An island that opens takes `--surface-raised`. Plain buttons take `--seat`. Accent buttons turn `--ink` with `--surface` text |
| Pressed | an island takes `--seat`, a button shrinks to 0.95, a full-width row to 0.985 |
| Keyboard focus | 2 px `--focus` ring, 2 px away, following the shape. Never on a mouse click |
| Dragging | icon up 6 px with `--elevation`, its place stays open as an empty seat, the others move with `slide`. Esc puts it back |
| Loading | keep the last value. After 400 ms without one, show the label with "–". No spinner, no shimmer |
| Error | the second line says what happened and what to do, in `--ink`, with the `warning` glyph |
| Disconnected | `--ink-soft`, glyph 0.6, "–" for the figure, "Not connected" |
| Low | 20 % or less: `--warn` for the glyph, and in the card also for the figure, `--seat-low` for the level. Below 10 % only the words change ("Nearly empty") |
| On, but not working | the seat of what is off, and `--warn` for the reason: Wi-Fi that is on without a connection |
| Off | the label stays, the second line says "Off"; the network glyph gets a slash |
| Disabled | `--ink-soft` and `aria-disabled`; the second line gives the reason |

## 9. Icons

24 x 24 grid, round caps and joins, `currentColor`. The stroke is 1.5 px on screen up to size 24 and 1.5 units above. What is absent is dimmed to 0.3, not removed, so a glyph never changes size. Solid: start mark, transport controls, dots. The start mark is SuperBar's logo and the only glyph with two colours: the upper island `--accent`, the lower one `--ink`. The same drawing on a card is the app icon, `src-tauri/icons/icon.svg`; after a change run `node design/build-app-icon.mjs`. New glyphs go into `icons.ts`; do not mix in another set. A glyph alone needs a `label`.

## 10. Words

Short, plain, sentence case, no full stop on labels. Say what is: "No internet", "3 h 20 min left". Buttons say what they do: "Restart now". Errors say what to do next. No exclamation marks, no "please", no uppercase labels. Percent signs appear only where the unit is unclear.

## 11. Accessibility

- Tab goes through islands and their controls. Enter or Space opens. The focus moves into the card and returns on close.
- An island's label contains its current value: "Music, Low tide by Marit Solheim".
- Switches are `role="switch"`, outputs a `radiogroup`, sliders have a spoken value. In the row of apps the arrow keys move, Ctrl and an arrow key moves the app.
- Sizes are CSS px. Positions snap to device pixels through `dpr`.
- The CSP forbids `style="..."` in markup. Use classes, `style:` directives or the Web Animations API.

## 12. Do and don't (the theme Islands)

| Do | Don't |
|---|---|
| let the desktop show between islands | join islands into one bar |
| grow the island itself | open a second window above it |
| one figure per thing, large | three figures of the same size |
| the edge for one message | the edge as decoration |
| matte, opaque card | glass, blur, glow, gradients |
| seats | dots, plates behind icons, magnification |
| the wallpaper's hue | a fixed blue |

## 13. Themes

A theme gives the dock another shape and character, not other colours. It needs its own answer to five questions: silhouette, structure, opening, app states, motion. If it differs from another one only in radius, spacing or shadow, it is the same theme.

The dock wears one theme and loads only that one. The Control Center loads all of them, for the pictures in Appearance.

### Add a theme

1. **Make a folder** `ui/src/themes/<id>/` with an `index.ts`:

   ```ts
   import { defineTheme } from '../contract';

   export default defineTheme({
     id: 'dune',
     name: 'Dune',
     about: 'One plain line for the picker.',
     order: 9,
     load: () => import('./theme'),
   });
   ```

   That is all the registration there is. The picker, the settings, the fallback to Islands and the scripts below find it by themselves. No other file changes.
2. **Write `theme.ts`.** Its default export is a function that takes the theme's options and returns a `Theme`. Every field is explained in `contract.ts`:

   | Field | Says |
   |---|---|
   | `geometry` | heights, gaps, cells, how high an app or an island stands, what maximised windows leave free, whether a card stands on the whole row or on one app |
   | `motion` | the springs. One for both directions, or `{ across, up }` |
   | `Surface` | what an island is made of. `set(size)` jumps, `morph(size, pace)` springs, from wherever it is |
   | `AppMark` | what an app looks like while it is closed, running, in front, open several times, asking, starting |
   | `Backdrop` | optional: one thing behind all islands |
   | `passage` | optional: `play`, another way for the contents to get from the row to the card, and `perched`, another way for the card of one app to stand up from it |
   | `outline` | the shape of the dock as polygons |

3. **Style it** in a stylesheet that starts with `[data-theme='<id>']`. It lies outside of every CSS layer and therefore wins over the islands' own styles. The hooks are `data-island`, `data-part`, `data-pose`, `data-windows`, `data-tone`, `data-open`, `data-place`, `data-chosen`.
4. **Look at it** in the playground, `npx vite --port 5320 --strictPort` and then `playground.html`: `?sheet=<id>` for nine states, `?only=<id>&black` for the silhouette, `&trace` for the outline over the picture.
5. **Check it:**

   ```
   node scripts/dev/themecheck.mjs <id>          what is cut off, dead to the mouse, unreadable, moving at rest
   THEME=<id> node scripts/dev/dockcheck.mjs     the behaviour of the dock
   node scripts/dev/restless.mjs <id>            whether the dock comes to rest at every width
   node scripts/dev/switching.mjs                50 quick changes between all themes
   node scripts/dev/fits.mjs islands,<id>        how many apps there is room for: at most one fewer than in Islands
   node scripts/dev/profile.mjs islands,<id>     what opening and closing costs, next to Islands
   node scripts/dev/firstframe.mjs islands,<id>  from the click to the first picture, in the finished build
   node scripts/dev/together.mjs <id>            whether all parts of a movement keep up with each other
   node scripts/dev/film.mjs <folder> music open "theme=<id>"     a movement in slow motion
   node scripts/dev/real.mjs <out.png> <id> music close           the same at full speed, frame by frame
   ```

   With `SHEETS=<folder>` in front, `themecheck` also puts all of its 67 states on sheets of pictures. Look at them: numbers do not see ugly.
   Its pictures of a movement are frozen, and what starts a frame later stands in the wrong place there. Judge movement by the film, and look at it at full speed as well.

### What to know

- **The outline is the truth for Windows.** The window exists only there, so what is drawn outside is cut off, and what is empty inside swallows clicks. It is also what the change into another theme is made of. Keep it within 2 px of the picture. Shadows get `geometry.shade`, no more. A small thing that stands on the dock, like a flag, is a piece with `apart: true`: it gets its window, and the change into another theme leaves it out.
- **An outline that follows a value moves in coarse steps.** After every change the window keeps about 10 px of room for half a second, in case something is still on its way. A song that moves the outline every second would keep that room for good. Eight to twelve steps are enough.
- **Ask for what you need, not for more.** An `$effect` on a list that is made anew each time runs whenever anything in the dock moves. Take a word or a number out of it first (`const place = $derived(dock.standing(id))`).
- **Grow with transforms.** Never animate a width, a height or a path. `Slab` cuts a surface into parts that only move and stretch; a theme can also bring its own.
- **One movement per property and element.** With two of them the browser cannot hand the movement to the graphics card and moves the element by itself, one frame late: the contents of a card then run up to 50 px behind its edge, and no slow motion shows it. Inside of a passage the engine leaves out the earlier one (`lastWord`); a theme that moves things elsewhere has to see to it itself.
- **Never move an `<svg>` itself with `translate` or `scale`.** The browser refuses to hand that to the graphics card, with the same result: a tower stood 100 px beside its wall in every picture of a movement. Put the drawing into a plain box and move the box. `together.mjs` finds both.
- **Everything can be interrupted.** Read position and speed from the spring that is running and start the next one there.
- **`clip-path`, `mask` and `filter` cut off or slow down shadows.** `corner-shape` works in WebView2 since 139 and `box-shadow` follows it.
- **The size of a card must not depend on how many apps fit.** The card pushes the apps, the apps push the card, and the dock never comes to rest.
- **Lift with `geometry.lift` and `apps.top`, not with CSS.** Otherwise the outline, the cards and the change do not know about it.
- **The old theme is a copy of the page while it leaves.** So no `<canvas>`, and no state that lives only in JavaScript.
- **An option** (two at most) is declared in `index.ts` and arrives in `theme.ts`. Damaged values never get there.
- A widget is never edited for a theme. If one seems to need it, the contract is missing something.

## 14. The Control Center

A drawer: the tabs stand out of it, the sheet in front scrolls. It was designed for 920 x 660, and at least 720 x 520. At those sizes it is one column of 892 px.

**One step, at 1240 CSS px of window.** From there on things stand side by side. It is the same number as for a small screen, and because it counts CSS pixels it is right at 125 and 150 % as well: a maximised window on a 1920 px screen has 1280 px at 150 %. Between the step and the largest screen, sizes follow the window with `clamp()`, `vw` and `vh`. The measures every page shares (`--page`, `--gutter`, `--halves`, `--control`, `--side`, `--room`) are at the top of `control.css`.

| Page | At full size |
|---|---|
| Appearance | themes, and beside them the dock with everything that colours it. That side stays while the themes scroll |
| Dock | the user's own dock on their whole screen, below it what changes it |
| Islands | the whole dock, and below it every island under its place there. An island that is off leaves an empty shelf |
| Apps | the pins on a sheet, "From Windows" beside it, the dock below. With many pins the dock makes room |
| Updates | version and buttons, and beside them the notes on a sheet, in up to three columns |
| About | the logo in the landscape of the wallpaper, and everything else beside it. The last line stands on the picture's lower edge |

- **Only CSS changes the layout.** The same components stand in other places, so open options, the focus, the scroll position and a running drag survive. What only a large window shows is in the page at every size (`.leaflet`, `DockPicture`), out of sight and out of the browser's way.
- **The first picture after a resize is the last one.** A dock takes its time when something on it gets wider, but not when only the window did. `parts/settle.ts` lets every dock that is off measure itself again, and ends every movement before the picture is made.
- **Previews are the real dock** (`DockPicture`, `MyDock`): real islands, the user's own apps, theme and order. They stand still, answer no pointer, and are drawn when the page is there.
- Text stays under 70 characters a line. Choices and switches stop at 708 px: more room goes to what there is to look at.
- The reading order is the order on the page and the order of the Tab key.

`scripts/dev/controlshots.mjs` takes pictures of every page at 1280, 1366, 1920, 2560 and half a screen, drags the window from the smallest size to the largest, and maximises it in every state. `scripts/dev/controlsame.mjs` proves that two versions look the same below the step, to the pixel.
