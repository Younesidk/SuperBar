# Five new shapes for the dock

Open the Control Center, **Appearance**, at the top: **Theme**. One click, and the whole dock turns into another one.

![All six docks under each other](docs/themes/all.png)

From top to bottom: Islands, Tide, Skyline, Facet, Arches, Comb. Colour, light and dark and your wallpaper work in every one of them, as before.

You start with Islands. To go back to it, choose it in the same place. Your other settings stay.

## The themes

Grades are from a reviewer who built none of them, on a scale where the approved Islands is 8. Every theme went through at least two rounds.

### Tide: 9

One line of water, with a wave for every running app. The app in front is the highest, brightest wave, an app that wants something is a breaking curl, three windows are three lines inside each other. A boat sails along with the song, a buoy marks an empty battery. A card is a swell that rises out of the water.

![Tide at rest](docs/themes/tide.png)
![Tide with the music open](docs/themes/tide-open.png)

### Comb: 9

Six-sided tiles in two rows that fit together like honeycomb. A running app is a filled tile, the one in front has a bright rim, one that wants something is a bigger tile in the warning colour. The clock stands low, the music high. A card is a large tile that pushes its neighbours aside.

![Comb at rest](docs/themes/comb.png)
![Comb with the music open](docs/themes/comb-open.png)

### Skyline: 8.5

A city on the edge of the screen. Every app has its own house with its own roof. A running app has light in its window, the one in front is a tower, one that wants something puts up a flag. The clock is a clock tower, the update a building site with a crane. A card is a house that grows storey by storey.

![Skyline at rest](docs/themes/skyline.png)
![Skyline with the music open](docs/themes/skyline-open.png)

### Facet: 8.5

One long stone, cut into leaning pieces. A running app has a ridge, two or three windows give two or three peaks, the one in front is the tallest and brightest, one that wants something is a splinter that stands out. The ridges of processor and memory rise with the load. A card is a block of the same stone.

![Facet at rest](docs/themes/facet.png)
![Facet with the music open](docs/themes/facet-open.png)

### Arches: 8.5

A stone aqueduct with an app in every arch. A closed app is a walled-up arch with only its crown open, a running one is open to the ground, the one in front is higher and lit, one that wants something gets a keystone. You see your desktop through the arches, and clicks go through them. A card is a second storey with its own arches.

![Arches at rest](docs/themes/arches.png)
![Arches with the music open](docs/themes/arches-open.png)

### Islands: unchanged

![Islands at rest](docs/themes/islands.png)
![Islands with the music open](docs/themes/islands-open.png)

Pictures of every theme by day are next to these, `docs/themes/<name>-light.png`.

## My favourite

**Tide.** It is one calm line, and every sign on it means something: you see at a glance what runs, what is in front and what wants you. The reviewer picked the same one without knowing my choice. If you want people to stop and look, take **Skyline**.

## Numbers

Measured in the finished app on this PC, on the real desktop with a 120 Hz screen, about a minute and a quarter per theme.

| | Islands | Tide | Skyline | Facet | Arches | Comb |
|---|---|---|---|---|---|---|
| Start until the dock stands | 1.11 s | 0.87 s | 0.79 s | 1.08 s | 0.94 s | 0.89 s |
| Processor at rest | 0.54 % | 0.67 % | 0.55 % | 0.47 % | 0.59 % | 0.58 % |
| Memory of its own | 51 MB | 49 MB | 51 MB | 62 MB | 47 MB | 47 MB |
| Picture while a card moves, middle | 8.3 ms | 8.3 ms | 8.3 ms | 8.3 ms | 8.3 ms | 8.3 ms |
| The slowest 1 % of pictures | 16.7 ms | 24.9 ms | 8.8 ms | 16.5 ms | 16.7 ms | 16.6 ms |
| Pictures later than 34 ms | 3 of 906 | 4 of 894 | 0 of 617 | 2 of 605 | 1 of 605 | 1 of 609 |
| From the click to the first picture | 19 ms | 39 ms | 18 ms | 27 ms | 22 ms | 27 ms |

- 8.3 ms is every picture the screen can show. **Tide is the heaviest:** it needs 39 ms instead of 19 until a card starts to move, still too short to notice.
- **Changing the theme** takes 76 to 147 ms from the click until the new dock begins to form, and runs at 92 to 101 pictures a second. The slowest single picture took 108 to 183 ms: a short hitch at the very start, while the new theme is built.
- **The processor figures are higher than in last night's report** (0.09 %). That is not the themes: the app from this morning, without them, measured at the same time, needs 0.37 %, the new one 0.39 %. The PC was busier today, and the island for processor and memory follows it.

**How many apps fit before "+N"** (19 apps, every island switched on, closed / with the music open):

| Screen | Islands | Tide | Skyline | Facet | Arches | Comb |
|---|---|---|---|---|---|---|
| 1366 px | 3 / 1 | 3 / 1 | 4 / 1 | 2 / 1 | 2 / 1 | 4 / 1 |
| 1536 px | 6 / 1 | 6 / 1 | 7 / 1 | 5 / 1 | 5 / 1 | 7 / 1 |
| 1720 px | 10 / 3 | 10 / 3 | 10 / 4 | 9 / 2 | 9 / 2 | 11 / 5 |
| 1920 px | 14 / 7 | 14 / 7 | 14 / 7 | 13 / 6 | 13 / 6 | 15 / 9 |
| 2560 px | 19 / 19 | 19 / 19 | 19 / 19 | 19 / 19 | 19 / 19 | 19 / 19 |

## What was checked

Every theme, each time it was changed:

- **67 states, measured in pictures:** 1, 8 and 30 apps, one island alone, no music, no Bluetooth, low battery, every card and menu, light and dark, 100, 150 and 200 % scaling, small and large dock, dragging, keyboard, reduced motion, in the middle of opening and closing. In all of them: nothing cut off, no place where a click is lost, no words over an edge, contrast of WCAG AA.
- **22 checks of behaviour:** opening, moving, dragging to reorder, auto-hide, keyboard, menus.
- **Full speed:** every single frame of the browser, because slow motion hides faults. This found the worst one, a tower in Arches that flew 100 px beside its card.
- **50 quick changes** through all of them: nothing left behind, nothing moving at rest, memory back where it was.
- **Islands against the original:** 69 of 69 pictures identical, also in the middle of a movement.

In the finished app on the real desktop:

- **11 of 11 with every theme**, with a real mouse and keyboard and the Windows taskbar hidden: opening and closing, the keyboard shortcut, a fullscreen window on top, a restart, hiding automatically, changing the size, and that everything is back at the end.
- **The clickable area is where the dock is drawn**, compared at about 40,000 points per theme, closed and with cards open.
- **Maximised windows** leave the right room: 77 px for Islands, 90 to 103 px for the others, which are taller.
- **A crash of the page or the browser:** the Windows taskbar was back after about one second and after less than a tenth of a second.
- This found one more fault, now fixed: with "hide automatically" on, the dock came up and left again after half a second when the mouse waited at the edge below a floating tile of Comb. The numbers above were measured just before that fix, which changes nothing else.

## What I dropped, and why

Twelve ideas were sketched, seven were not built. None of the five was dropped later.

- **String** (lines with weights on them): the most minimal one, and clear. But its cards were plain sheets with a line on top, too close to Islands. It is the first one I would build next.
- **Folders:** a lovely opening, but its states repeat Skyline's, and the row looks like the tabs of a browser.
- **Ticket:** nice bar codes, but as a shape one long bar.
- **Pebbles:** the app in front and the one that wants something were both just a bigger pebble.
- **Leaf:** the best outline of all, but restless in daily use, and the leaves lay over the text.
- **Pleat:** folded paper, which Facet does better.
- **Jigsaw:** a flat bar with knobs on top.

## What I could not test

- **A second monitor.** This PC has one.
- **150 and 200 % scaling and other screen sizes on a real desktop.** Checked only in the browser test, with invented data.
- **A real low battery, a real update and an app that really asks for attention** in the new themes. Those states were shown with invented data.
- **Long daily use.** The longest run of a new theme in the real app was about a minute and a half.
- **Your eyes.** The grades are from a reviewer who is also an AI, looking at pictures and films.

## Small things I left as they are

- **Tide:** while the music closes, the water ends in a small step for about 80 ms.
- **Facet and Arches** need the most room: at some widths one app fewer than Islands.
- **Facet:** on a very busy wallpaper only the white peak shows which app is in front. The reviewer still finds it clearer than Islands there.
- **On screens of 1366 px** the clock runs off the screen while the music is open and every island is on. Islands does that too, so I left it.
- **Islands has two small flaws of its own.** A card that grows on its way to another app shows its words outside for a moment. And with the islands spread over the screen and "hide automatically" on, the dock leaves again after half a second when the mouse waits at the edge between two islands. You approved it as it is, so I touched neither.
