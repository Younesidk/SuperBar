<p align="center">
  <img src="src-tauri/icons/icon.png" alt="SuperBar icon" width="128" height="128">
</p>

<h1 align="center">SuperBar</h1>

<p align="center">
  <strong>A dock of small islands instead of the Windows taskbar.</strong><br>
  Built with Rust, Tauri 2 and Svelte 5 · for Windows 11 (Windows 10 is untested)
</p>

<p align="center">
  <a href="https://github.com/Younesidk/SuperBar/releases/latest"><strong>Download the latest version</strong></a>
  ·
  <a href="https://superbar.younesidk.dev"><strong>Website</strong></a>
</p>

![The dock in the colours of a dark wallpaper](docs/pictures/rest-dark.png)
![The same dock over a light wallpaper](docs/pictures/rest-light.png)
![The system island, opened](docs/pictures/system-dark.png)

---

## What is SuperBar?

SuperBar replaces the Windows taskbar with a row of separate islands. Each one is about one thing: your apps, the music
that is playing, the batteries of your Bluetooth devices, the network, sound and time. Between them you see your desktop.

- **Islands open where they are.** Click one and that same island grows into its card. Click elsewhere or press Esc and
  it folds back. There is no second window.
- **It wears your wallpaper's colour.** Change the wallpaper and the dock changes with it. You can also pick a colour,
  and light, dark or whatever Windows uses.
- **Six shapes to choose from:** Islands, Tide, Skyline, Facet, Arches and Comb. [Here they are](THEMES.md).
- **You see what your apps are doing.** A running app sits in a seat, the app in front fills it with colour, and
  several windows split it. Rest the pointer on an app to see its windows live.
- **Windows + number opens your apps**, as on the Windows taskbar: Windows + 1 is the first app on the dock, 0 the
  tenth, and with Shift you get a new window.
- **Islands leave when they have nothing to say.** No music, no music island.
- **Your taskbar always comes back.** When SuperBar closes, is killed or crashes, Windows' own taskbar returns: after a
  second or two when it is killed, after about a second when only the page behind the dock crashes.

Drag an island or an app to move it. Right-click an app for its windows and actions, or an empty part of the apps
island for the **Control Center**, where every setting is. Changes show at once; there is no Save button.

## Get SuperBar

1. Download **`SuperBar-win-Setup.exe`** from the [latest release](https://github.com/Younesidk/SuperBar/releases/latest).
2. Run it. It installs just for you, needs no admin rights, and starts SuperBar.

> Windows may show a SmartScreen warning the first time, because the installer is not code-signed yet.
> Choose **More info → Run anyway** to continue.

Settings from SuperBar 0.1 are taken over on the first start. To uninstall, remove SuperBar under
**Settings → Apps → Installed apps**.

**You want the normal Windows taskbar back?** Right-click the S at the start of the dock and choose **Quit SuperBar**.
If it ever stays away, press Windows + R and run `"%LocalAppData%\SuperBar\current\SuperBar.exe" --restore-taskbar`.

## What it does not do

- The dock is on one monitor, the one with the main taskbar. Other monitors keep Windows' own taskbar,
  which hides itself until you point at the edge while SuperBar runs.
- Icons of other apps in the notification area stay in Windows' own window. The arrow in the system island opens it.
- While an app with administrator rights is in front, Windows + number belongs to Windows and opens the apps pinned
  there. Windows hides the keys from other apps then, and SuperBar does not ask for more rights.
- Do not disturb is shown, but switched on Windows' settings page: apps have no supported way to switch it.

---

## For developers

### Build, run, test

You need Rust (stable, MSVC), Node 24 and the WebView2 runtime that comes with Windows 11.

```powershell
npm install
npm run build                              # the UI goes into the exe, so always build it first
cargo build --manifest-path src-tauri/Cargo.toml
npm run check; npm test                    # types and unit tests of the UI
cd src-tauri; cargo test; cargo clippy --all-targets -- -D warnings; cargo fmt --check
```

`npx vite --port 5320` serves the dock (`/index.html`) and the Control Center (`/control.html`) in a normal browser with
invented data. `?mode=light&hue=140&width=1366` changes what it looks like.

| Switch or variable | Effect |
|---|---|
| `--control-center` | opens the Control Center at the start |
| `--restore-taskbar` | brings the Windows taskbar back, also while SuperBar runs, and ends |
| `SUPERBAR_KEEP_TASKBAR=1` | leaves the Windows taskbar alone. Use this while developing |
| `SUPERBAR_DATA_DIR` | another data folder, and with it an instance of its own |

Data is in `%LocalAppData%\SuperBarIslands`: `settings.json`, `logs\` and the browser's profile. The data of 0.1 in
`%LocalAppData%\SuperBarData` is only read.

### How it is put together

| Folder | What it does |
|---|---|
| `src-tauri/src/` | owns all state: settings, colour, updates, the window and its region |
| `src-tauri/src/shell/`, `taskbar.rs`, `watchdog.rs` | the app bar, fullscreen, keys (Windows + number too), and hiding and restoring the Windows taskbar |
| `src-tauri/src/islands/<id>/` | where an island's facts come from. Events where Windows has them |
| `ui/src/islands/<id>/` | what an island looks like, at rest and open |
| `ui/src/lib/design/` | colours, type, springs, the card and how it opens. Rules: [docs/DESIGN.md](docs/DESIGN.md) |
| `ui/src/dock/`, `ui/src/control/` | the two pages |
| `ui/src/lib/contract/` | the types both sides share, written by `cargo test` from the Rust types |

Rust sends one kind of message, `{topic, value}`, whenever something changed; a page that opens asks once for the latest
of each. Pages send intents back. The dock is one see-through window with a window region, so clicks between the
islands reach the desktop.

**A new island** is a folder on each side and one line in `src-tauri/src/islands/mod.rs`: a `Provider` that publishes a
state, and an `index.ts` that names the component for it.

Why things are the way they are: [DECISIONS.md](DECISIONS.md). What became of every feature of 0.1:
[docs/PARITY.md](docs/PARITY.md).

### How the taskbar is replaced, and comes back

1. Before anything changes, SuperBar writes down how the taskbar was, and starts a small second process that waits for it.
2. It sets the taskbar to auto-hide through the official API, so it no longer reserves space, hides its window and
   registers an app bar of its own.
3. On the way out it puts everything back. If it is killed, the second process does. If both are killed, the next start
   does, or `--restore-taskbar`.
4. If the page behind the dock dies, the taskbar comes back first and the dock is loaded again.

None of this edits the registry or restarts Explorer. Only "Start with Windows" adds an entry, the usual one under
`Run` for your account.

### Release

```powershell
dotnet tool restore                                                 # once: the pinned vpk
.\scripts\pack.ps1 -NotesFile .\release-notes.md -FetchPrevious     # builds and packs, uploads nothing
```

The script checks that all version numbers agree, packs with [Velopack](https://velopack.io) and prints the commands that
publish the release. `node scripts/dev/update-test.mjs` installs, updates and removes a test copy under another name.
