# Decisions

Two lines each: what, and why. Newest at the bottom of each group.

## Project

- **The new app lives at the root of this branch** (`ui/` for Svelte, `src-tauri/` for Rust), and the C# source is gone from it, in one commit of its own.
  It is kept on the branch `legacy/winui`. Two apps in one tree would leave two release scripts to mix up.
- **Tauri 2.13.1, not 3.0 alpha.** The brief says Tauri 2, and 3.0 is still an alpha.
- **`velopack` crate 1.2.161**, the same version as the pinned `vpk` tool and the old app's library.
  Updating from 0.1.2 then crosses no Velopack version boundary.
- **Version 1.0.0.** It has to be higher than 0.1.2, and a full rewrite deserves the next major number.
- **`ts-rs` generates the TypeScript types** (test-only dependency). `tauri-specta` does more, but is still a release candidate.
- **`playwright-core`** (dev only) drives the browser playground for screenshots. It uses the Chromium that is already installed.
- **Fonts are copied into `ui/src/assets/fonts`** with their licences, not installed as packages. Six files, no CDN.

## Architecture (from the four spikes, tested on the real desktop)

- **One transparent window with a window region (`SetWindowRgn`)**, as wide as the monitor. Tested: clicks in the gaps and above the dock reach the desktop, islands get theirs. `set_ignore_cursor_events` is never used.
  The region is a list of rectangles: enlarged before an island opens, reduced after it closes. Setting it takes under 7 ms.
- **The page never resizes for a morph.** Transform animations ran at 120 fps (8.3 ms per frame), first frame 12 ms after the press.
  The window is always tall enough for the largest card.
- **`WS_EX_NOACTIVATE` + `MA_NOACTIVATE`, lifted only while a text field is in use.** Tested: clicking an island leaves the foreground window alone, and typing in a field works.
  Because the dock has no focus, Esc comes from a hotkey that exists only while an island is open, and outside clicks from raw input.
- **Strict CSP without `unsafe-inline` for styles.** Tauri adds a nonce, so static `style=""` attributes are ignored by the browser.
  Styles go through classes, CSS variables and CSSOM.
- **One event, `state`, one hub.** Every message is `{topic, value}`, a snapshot is the latest message per topic, unchanged values are dropped.
  A window that opens late or wakes up asks for the snapshot and is up to date; nothing polls.
- **The app bar belongs to a hidden window, not to the dock window.** The dock window is 680 px tall, the reserved strip about 76.
- **Pictures go through `http://image.localhost/<key>`** instead of base64 in the state. The webview caches them, the state stays small.
- **WIC decodes pictures, not the `image` crate.** Windows already has every codec, including HEIC and WebP.
- **The new data folder is `%LocalAppData%\SuperBarIslands`.** The old `SuperBarData` stays exactly as it is, so going back to 0.1 loses nothing.
- **SuperBar refuses to run beside the old 0.1 app.** Both would fight over the taskbar.
- **After every "Explorer showed the taskbar" event, a timer checks for one second that it stays hidden.** One hide per event was not enough, measured.
- **`@sveltejs/ts-content-mapper` 0.2.2** (dev only). `svelte-check` needs it to check `.svelte` files with TypeScript 7; its README asks for it.

## Settings, updates, packing

- **The import reads a copy of `settings.db` with Windows' own SQLite (`winsqlite3.dll`), six functions.** Bundling SQLite for one import would add over 1 MB, and opening the original could create files next to it.
- **The old default accent (#5B8CFF) is imported as "follow the wallpaper".** Every 0.1 installation had it, so it is not a choice. Any other accent becomes the manual colour.
- **A widget that was switched off in 0.1 stays off; one that was never added starts on.** The first is a decision, the second is not.
- **Velopack's "apply on start" is off.** An update installs when the user clicks, never as a surprise at sign-in.
- **The first automatic check runs after one minute, then every six hours, and never reports a failure.** Only a check the user asked for may show an error.
- **Only an installation touches the autostart entry, under its own id**, and it only removes an entry that points to itself. The real app's is `SuperBar`, as in 0.1. Build folders and test packages cannot damage the user's setup.
- **`SUPERBAR_UPDATE_FEED` (a folder as update feed) works for test ids only.** The real app always asks GitHub.
- **The package declares `webview2` as a prerequisite.** Windows 11 has it; on an older Windows the installer fetches it.

## Design

- **Exploration B, "Card stock", is the one that gets built.** A critic who had not seen the code, the document or the maker's favourite scored the three (distinctive 8 against 5 and 6) and picked it too: "the only one whose shape does a job".
  A looked closest to macOS and Android, C read as a dashboard. From A come filled sliders and battery seats that fill, from C the words "Offline" and "Muted".
- **Changed after the critique of the explorations:** lighter and more tinted dark surfaces, running seats at 1.4:1 instead of 1.1:1, a visible edge at rest, the cut corner only on apps, music and news, a system card without toggles and hairlines, a warm lower third instead of a fully orange seat.
  The seat contrasts are now a unit test over 504 palettes.
- **The dock is centred, as the brief says; "spread out" is a setting.** The explorations had the apps on the left and the rest on the right, which also looks good on wide screens.
- **An app's menu and its windows are one card, above a row that stays usable.** Two different popups for left and right click would be two things to learn, and the island only has to open once.
- **Changed after the first critique of the real app:** every island has the cut corner; coral asks for you, amber runs out; running apps also show on the edge; windows are split by notches; islands grow to the right.
  An almost colourless wallpaper now tints the material much less than a colourful one with the same hue. The critic's answer to "macOS? Lumabar?" was "No" twice.
- **Changed after the second critique of the real app:** livelier colours on dark surfaces, a hue for "asks for you" that keeps away from the accent, a battery gauge that shows the real level instead of a full amber seat, an outline for the app a card is about, even edges.
  Both critics said "No" to "macOS?" and "No" to "Lumabar?". The full list is in the commit.
- **Neighbours keep sliding aside when an island opens**, although the second critic would rather have them stand still. The brief asks for exactly this, and it is what makes an island one surface instead of a popup.
- **Opening to the right instead of from the middle.** What was clicked stays under the pointer, and only the islands on one side move.
- **The settings window is called "Control Center"**, although macOS uses the same words. It is the name in 0.1 and in the brief.
- **One-colour icons are turned around where they would vanish.** A white icon on a light card was invisible; every other icon stays exactly as it is.
- **At full size the Control Center shows more, not the same larger.** Two directions were drawn for 1920 x 1032 ([the sheet](docs/design/control-center/two-directions.png)): "bench", with the choices on one side and what they do on the other, and "window", with the picture across and everything below it.
  The bench won for Appearance, Apps, Updates and About. The whole dock is too wide for half a page, so on Dock and Islands it goes across.
- **Islands shows the dock taken apart.** Each island in the list stands exactly under its place on the whole dock. A list beside a preview would leave it to the user to find out which is which.
- **One layout step, at 1240 px, and nothing changes below it.** The normal size is approved. 86 states of it are compared to the pixel.
- **Changed after the critique of the full size:** larger app icons and a lower landscape on Apps, release notes in columns, one dividing line for Appearance, Dock and About, a logo and its name that belong together, a hidden dock of which only the edge shows.
  Not followed: wider pictures for the arrangement at 2560 px, because they are buttons, and those do not stretch.
- **The release notes of the installed version are inside the app.** At full size Updates would otherwise be half empty whenever there is nothing new, which is most of the time.
- **A small screen (under 1240 px of dock) drops the music title and the date first.** The apps are what a dock is for.
- **Sizes are a zoom of the whole page (90, 100, 120 %).** Every measure, font and hit area grows together and stays sharp; no component knows about it.

## Islands

- **Changing the sound output uses `IPolicyConfig`, an interface Microsoft does not document.** Windows offers no public way, every volume tool uses this one, and if it ever disappears the card opens the sound settings instead.
- **The hidden tray icons stay Explorer's: the arrow opens its own overflow window above the dock.** Hosting tray icons ourselves would mean injecting into or imitating Explorer; the old app decided the same.
- **Do not disturb is read, and switched on the settings page.** Windows gives apps no supported way to switch it. Showing the true state is more useful than a switch that sometimes lies.
- **`windows-core`, `windows-collections` and `windows-future` are named as dependencies.** They are parts of the `windows` crate that is already there; naming them only makes their types reachable.
- **A device without a readable battery level is not shown.** No estimates, no "unknown" rows.
- **Window previews are DWM thumbnails, drawn by Windows onto the dock's window.** They are live and cost nothing while hidden. Pictures taken by us would be old, slow or blocked by some apps.
- **The extra island is processor and memory, off by default.** A developer or student looks at it daily, and it needs no account and no network. It starts on for people who had the CPU or memory widget in 0.1.

- **While an app with administrator rights is in front, a click on the dock takes the focus from it.** Otherwise Windows refuses to bring any other window forward. Every other app keeps the focus, as before.
- **A pinned app that starts with arguments is its own pin.** Two shortcuts to one program, such as two browser profiles, must not become one button.
- **Windows + number comes from a keyboard hook** (`shell/number_keys.rs`). Explorer holds these hotkeys even while its taskbar is hidden, so `RegisterHotKey` fails for all of them (error 1409, tried). `DisabledHotkeys` in the registry needs a restart of Explorer, and we promise neither.
  The hook exists only while the dock stands in for the taskbar. It looks at the ten keys of the number row, passes everything else on, and stores and logs nothing.
- **The state of Win, Shift, Ctrl and Alt is asked for at the press, not counted along.** A key that comes up on the lock screen is never seen, and Win would seem held for ever: then a typed 1 would open an app.
- **The harmless key that keeps Start closed is sent inside the hook.** Everything else is handed over, but this cannot wait: Win may come up right after the hook returns.
- **A number means what is seen: the row, then what is behind "+N".** Closed apps make room for running ones, and only the page knows which, so it tells the order (`seen`). In the list of the apps the numbers would be wrong as soon as "+N" appears.
- **After a flyout closes, the app we brought forward is watched for a quarter of a second.** Windows gives the focus back to the app from before, about 16 ms after Start is gone and whoever has it by then. Found by `numbercheck.mjs`. Clicks on the dock had it too: with Start open, 8 of 12 lost the focus in 1.1.0, and none do now.
- **With an app with administrator rights in front, Windows + number stays Explorer's.** Windows shows our hook nothing then. Asking for admin rights for this would be out of proportion, so it is in the README.

## When something breaks

- **A dead page is loaded again, a dead browser restarts SuperBar, and before both the Windows taskbar comes back.** Tested by killing them. After more than three crashes in a minute SuperBar says so and quits, so nobody is stuck in a loop.
- **The graphics process of the browser stays separate, which costs about 30 MB.** `--in-process-gpu` would save it, but then a graphics driver that resets, for example after sleep, takes the page with it. I could not test sleep, a dock that vanishes is worse than 30 MB, and at rest the dock is far below the limit anyway (next point).
- **A wake-up is noticed in two ways and handled once** (`shell/wake.rs`). In a real Modern Standby sleep the plain broadcast never came, so SuperBar registers for it, and the screen coming back on counts as well. Whatever comes within a moment is one wake-up, and in the dark it waits for the screen. The log names every message (`power:`), and `wakecheck.mjs` plays them.
- **After 30 quiet seconds the browser is told to save memory (`MemoryUsageTargetLevel`), and an opening island takes that back.** Without it, a few minutes of constant use left the dock at 250 MB.
  Part of this is freed, part only leaves the RAM until it is needed. The price: the first opening after a rest starts after 64 to 104 ms instead of 32 to 72.
- **The network part of the browser runs in its main process** (`NetworkServiceInProcess2`). The pages load nothing from the network, and it saves 4 MB.
- **Settings that cannot be read are set aside with a new name and SuperBar starts with the defaults.** Nothing is deleted.

## Dock themes

- **A theme is one folder in `ui/src/themes` with a contract** (`contract.ts`): measures, motion, the surface of an island, the mark behind an app, how contents travel, and the outline. Widgets know nothing about themes.
  Everything around it follows from the outline: the clickable region, the hit test, the reserved space and the change into another theme.
- **An outline is a list of polygons, not a second drawing.** It is written by hand per theme and checked against the real picture by `scripts/dev/themecheck.mjs`, so a dead or a cut spot is found by a script and not by a user.
- **Colours keep one set of names for every theme.** `palette()` decides them, a theme only decides what they lie on. Light, dark and the wallpaper colour work in all of them without extra work.
- **The dock turns into another theme as one sheet of paper that changes its shape column by column, while the icons and figures travel to their new places.** The old surfaces leave in 110 ms, the new ones arrive in the second half.
  Fading one picture into the other would have been simple and would have looked like two docks. Cutting the shapes into pairs only works for shapes that are alike.
- **An open card closes at once when the theme changes.** Morphing a card between two themes doubles every case for a moment nobody sees: the Control Center has the focus then, and the card is closed already.
- **A hidden dock (auto-hide) comes up for the change and leaves again.** Otherwise someone with auto-hide picks a theme and sees nothing.
- **The clickable region now remembers the shape something is still coming from.** Found on the way, and it was in the approved version too: closing the music card cut its upper part off after 10 ms, because the row changed its width in between.
  The pictures of Islands at rest and in movement are otherwise the same to the pixel.
- **The settings window loads every theme, the dock only the one that is worn.** The previews have to be the real thing.
- **Twelve sketches, five get built: Facet, Arches, Tide, Skyline, Comb.** A reviewer who had made none of them scored silhouette, difference, states, cards, beauty, use, widgets and finish, and I agree after looking again: sharp, stately, calm, playful, graphic, and no two can be mixed up as black shapes. All twelve are in commit c8745a1.
- **String is the reserve.** The most minimal one and clear in its states, but its cards are plain sheets with a line on top, too close to Islands.
- **Not built:** Folders (lovely opening, but its states repeat Skyline's and the row looks like browser tabs), Ticket (nice bar codes on what is one long bar as a silhouette), Pebbles (in front and asking are both just a larger stone), Leaf (the best outline of all, restless in use, leaves lie over text), Pleat (Facet does folded planes better), Jigsaw (a flat bar with balls on top).
- **A card that goes from one app to another travels there, and its new contents wait until it has come.** Only in themes whose cards stand on the dock (`hop` in `Island.svelte`). Before, the contents of the second app stood outside the card for a tenth of a second.
  Islands has the same flaw in small, when a card grows on its way to another app. It stays as it is, because Islands is approved.
- **Live pictures of windows wait until their frame stands still.** They came after a fixed time. On a busy PC the frame was still moving then, and the picture lay 3 to 9 px too low until the next change. This one is fixed in Islands too: nothing changes there as long as the PC keeps up.
- **The clickable area of a moving dock is worked out on a coarser grid (4 px instead of 2).** It has 8 px to spare all around while something moves, and it was half of all the script time of an opening in the new themes. At rest the grid is as fine as before and the result is the same number for number.
- **Every theme is looked at by somebody who has not built it, on a scale where Islands is 8.** First round: Skyline 8.5, Comb 8, Facet 7. Each went back to its builder with a list of at most ten points. After the last round: Tide 9, Comb 9, Facet 8.5, Arches 8.5, Skyline 8.5. None had to be dropped.
- **When two animations want the same property of the same element, the engine keeps only the later one** (`lastWord` in `motion.ts`). The reviewer saw contents run ahead of their card at full speed, in Facet by up to 58 px. The browser moves an element on the graphics card only if nobody else moves the same property; otherwise it does it by itself, one frame later. Slow motion hides that, so there are two new checks: `together.mjs` and `real.mjs`. Islands never had it and is the same picture for picture.
- **A theme shows as many apps as Islands before "+N" appears, at most one fewer.** Tide was the prettiest dock and showed 10 of 19 apps where Islands shows 14. Beauty that hides your apps is a bad dock, so its waves had to come closer. `fits.mjs` counts it.
- **Every measured thing in Facet is its own stone.** After two rounds the left half was a row of cut stones and the right half one long flat plate, so the outline only spoke where the apps are. Each device, processor, memory and the clock now has its own peak, and the peak of processor and memory moves with the load, in coarse steps.
- **The sketches are out of the source again.** They cost time in every check and nobody uses them. A new sketch goes into `ui/playground/sketches/<name>`, where the playground finds it by itself.
- **The real app is only tested while nobody uses the PC.** A second dock reserves its own room, so every maximised window jumps. `themedesk.mjs` does everything in one go, without mouse and keyboard.
- **With auto-hide on, the line at the edge that calls the dock stays while the dock is there.** Comb floats, so below its upper tiles nothing belonged to the dock: it came up, lost the mouse and left again after half a second. Only `deskcheck.mjs` with a real mouse showed it, and only in Comb; `dockcheck.mjs` now looks for openings in every theme.
  Islands does the same when its islands are spread over the screen. It is approved as it is, so the rule leaves it out (`geometry.hit === 'outline'` in `Dock.svelte`); taking that condition away fixes it there too.

## Logo

- **Hooks: two islands with a cut corner lock into an S.** Chosen by the owner from five ideas (`design/logo/`). Afterwards the outer corners were trimmed, because the first drawing could be read as a 5 at 16 px.
- **In the app the logo takes the colours of the wallpaper, as everything does. The app icon has fixed ones** (teal on a dark card), because Windows shows it on any taskbar, light or dark.
- **The Control Center gets its icons in both sizes from the exe** (`wear_icon`). Tauri hands Windows only one, the first in the file, which was the 16 px one: enlarged and blurred in the taskbar.
