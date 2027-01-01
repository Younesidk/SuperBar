# SuperBar parity: what the C# app does

Source: the C# / WinUI 3 code at version 0.1.2 (HEAD `810764c`). The code is the truth; the README is outdated in places (see section 5). Nothing here was tested by running the app. Paths are relative to the repository root. "DIP" is a device-independent pixel, "px" a physical pixel.

1. [Release identity](#1-release-identity-must-not-change)
2. [Settings format for the importer](#2-settings-format-for-the-importer)
3. [Logic worth porting](#3-logic-worth-porting)
4. [Parity table](#4-parity-table)
5. [Known bugs and workarounds, and what not to port](#5-known-bugs-and-workarounds)

---

## 1. Release identity (must not change)

An installed 0.1.x only updates to the new app if packId, main exe, runtime, channel and repository stay the same. The version must go up.

| Item | Value | Source |
|---|---|---|
| Velopack packId | `SuperBar` ("Never change it") | `scripts/release.ps1:59-67` |
| packTitle | `SuperBar` | `scripts/release.ps1:59-67` |
| Main exe | `SuperBar.exe` | `scripts/release.ps1:59-67` |
| Runtime | `win-x64` (ARM64 builds, but is not released) | `scripts/release.ps1:59-67` |
| Channel | None passed, so Velopack's Windows default: `win` | `scripts/release.ps1:237-256` |
| Repository | `https://github.com/Younesidk/SuperBar` | `src/SuperBar.App/VelopackUpdateService.cs:16` |
| Feed | GitHub Releases: `new UpdateManager(new GithubSource(RepositoryUrl, accessToken: null, prerelease: false))` | `src/SuperBar.App/VelopackUpdateService.cs:34` |
| Current version | `0.1.2` | `Directory.Build.props` |
| Velopack library and `vpk` | both `1.2.161` | `Directory.Packages.props`, `dotnet-tools.json` |
| Icon | `src\SuperBar.App\Assets\SuperBar.ico` (16, 24, 32, 48, 64, 256) | `scripts/release.ps1:59-67` |
| Code signing | **None.** SmartScreen warns on the first install. | `scripts/release.ps1:237-256` |
| Install location | `%LocalAppData%\SuperBar\current\SuperBar.exe`. Per user, no admin. The path is stable across versions. | Velopack default |
| Data location | `%LocalAppData%\SuperBarData` (deliberately not the install folder) | `src/SuperBar.Infrastructure/AppPaths.cs:17` |
| Tag and release title | `v<version>` / `SuperBar <version>` | `scripts/release.ps1:295-322` |
| Minimum OS | 10.0.17763; built against the 19041 SDK; manifest is PerMonitorV2 | App csproj and manifest |

**Feed files.** The updater reads the release assets, not a fixed URL. It lists the releases through the GitHub API without a token, skips prereleases and reads `releases.win.json` from them. Uploaded files: `SuperBar-win-Setup.exe`, `SuperBar-win-Portable.zip`, `releases.win.json`, `assets.win.json`, `RELEASES`, `SuperBar-<ver>-full.nupkg`, `SuperBar-<ver>-delta.nupkg` (when a previous release exists).

**Version rule.** The next version must be higher than 0.1.2. A version containing `-` is published as a prerelease, and installed apps do not see it.

### Release script: `scripts/release.ps1`

Parameters: `-Version` (regex `^\d+\.\d+\.\d+(-...)?$`), `-Notes`, `-NotesFile`, `-DryRun`, `-SkipGitTag` (`:40-52`).

| Step | What it does | Line |
|---|---|---|
| 1/7 | Checks tools: dotnet, vpk (pinned local tool first, then a global one), gh login. A real release also needs a clean tree, the commit on GitHub, and no existing tag or release for this version. The repository URL comes from the `origin` remote. | `:127-190` |
| 2/7 | Empties `artifacts\publish` and `artifacts\releases`. | `:193` |
| 3/7 | `vpk download github --repoUrl … --outputDir …`: gets the previous release for the delta. Failing is fatal if a previous release exists. | `:201` |
| 4/7 | `dotnet publish -c Release -r win-x64 --self-contained true -p:Platform=x64 -p:Version=…` | `:223` |
| 5/7 | `vpk pack --packId --packTitle --packVersion --packDir --mainExe --icon --runtime --outputDir [--releaseNotes]` | `:237-256` |
| 6/7 | Checks that Setup.exe, `releases.win.json`, `RELEASES` and the full nupkg exist and that the feed lists a Full package for this version. Picks only this version's nupkgs for upload. | `:258-294` |
| 7/7 | `git tag -a v<ver>`, `git push origin v<ver>`, then `gh release create v<ver> … --title "SuperBar <ver>"` with `--notes-file` or `--generate-notes`, `--prerelease` if the version has a `-`, and `--verify-tag` or `--target`. With `-DryRun` it only prints these commands. | `:295-322` |

### Velopack hooks

- `VelopackApp.Build()…Run()` is the first thing in `Main` (`src/SuperBar.App/Program.cs:29-32`). It also installs an update that was downloaded earlier but not applied.
- `OnBeforeUpdateFastCallback`: restores the native taskbar from the recovery record (`src/SuperBar.App/InstallerHooks.cs:22-59`).
- `OnBeforeUninstallFastCallback`: the same, and deletes the `Run` registry value.
- Velopack kills hooks after 15 to 30 seconds. They must be quick, show no UI and never throw.
- Applying: `WaitExitThenApplyUpdates(update, silent: false, restart: true, restartArgs: ["--control-center"])`, then a normal shutdown so the taskbar comes back first (`VelopackUpdateService.cs:135-167`).
- The user's data survives an update and an uninstall because it is not in the install folder.

---

## 2. Settings format for the importer

Checked against a copy of a real `settings.db` written by 0.1.2. The code and the file agree.

### 2.1 Files

Folder: `%LocalAppData%\SuperBarData` (`src/SuperBar.Infrastructure/AppPaths.cs:17`)

| File | Content | Import? |
|---|---|---|
| `settings.db` | SQLite, all settings | Yes |
| `settings.db-wal`, `-shm` | Usually absent: each operation opens and closes its own connection, which checkpoints the WAL. They can exist after a crash. | Copy them together with the db |
| `pin-icons\*.sbic` | Rendered icons of the pins synced from Windows | Optional (a cache) |
| `badges.json` | Last known app badges | No (only valid while the same windows live) |
| `taskbar-recovery.json` | Exists only while the native taskbar is hidden | **Do not import, but honour it**: if it exists at start, restore the taskbar first |
| `logs\superbar-YYYYMMDD.log` | Logs | No |

Very old installs kept the data in `%LocalAppData%\SuperBar`. If `SuperBar\settings.db` exists and `SuperBarData\settings.db` does not, the app moves `settings.db` first, then `-wal`, `-shm`, `-journal`, `taskbar-recovery.json`, `badges.json` and `logs`. It then deletes the old folder if it is empty (`LegacyDataMigration.cs:22-66`). The importer should look in the same second place.

### 2.2 Database

```sql
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS settings (
    key         TEXT PRIMARY KEY NOT NULL,
    value       TEXT NOT NULL,
    updated_utc TEXT NOT NULL
);
```

(`src/SuperBar.Infrastructure/Persistence/SqliteSettingsStore.cs:25-33`). UTF-8, `user_version` 0, `application_id` 0. `updated_utc` looks like `2026-01-31T10:30:33.8360968+00:00` (.NET format "O") and is never read back.

| key | value (JSON text) |
|---|---|
| `meta` | object: `{"schemaVersion":2}` |
| `appearance` | object |
| `behavior` | object |
| `layout` | array |
| `widgets` | array |
| `pinnedApps` | array |
| `widget-state:<instanceId>` | object. Reserved: no built-in widget writes one today (`src/SuperBar.Widgets/Sdk/WidgetStateStore.cs:25-57`) |

(`src/SuperBar.Infrastructure/Persistence/SettingsService.cs:10-15`)

### 2.3 JSON rules

(`SettingsService.cs:17-22`)

- One compact line per value. Property names are camelCase and matched case-sensitively.
- Enums are written as PascalCase strings (`"PrimaryOnly"`). On read, the case does not matter and integers are accepted too (0-based, in the order listed below).
- Nulls are written, not left out. Missing properties get the default. Unknown properties are ignored, except inside `options`.
- Whole numbers have no decimal point (`52`), fractions do (`0.82`). Parse every "double" field as `f64`.
- Non-ASCII and some ASCII characters (`&`, `<`, `>`, `'`, `+`, `"`) are written as `\uXXXX`. Any JSON parser handles this.
- An unknown enum string, or a wrong type, makes the **whole area** (that one row) fail to load. That area then falls back to its defaults and the others stay (`SettingsService.cs:82-122`).
- No `meta` row means a new database: defaults are written for everything. The value of `schemaVersion` is never looked at; the migrations work from the data itself.

### 2.4 Full example (invented values)

Row `meta`:

```json
{"schemaVersion":2}
```

Row `appearance`:

```json
{"height":52,"theme":"Dark","backgroundOpacity":0.82,"useAcrylic":true,"accentColor":"#5B8CFF","itemCornerRadius":10,"itemSpacing":6,"edgePadding":8}
```

Row `behavior`:

```json
{"hideNativeTaskbar":true,"startWithWindows":false,"syncWindowsPins":true,"monitorMode":"PrimaryOnly"}
```

Row `layout` (line breaks added here):

```json
[
  {"id":"start","kind":"Start","zone":"Left","widgetInstanceId":null},
  {"id":"apps","kind":"Applications","zone":"Left","widgetInstanceId":null},
  {"id":"widget-media-1","kind":"Widget","zone":"Center","widgetInstanceId":"media-1"},
  {"id":"widget-resources","kind":"Widget","zone":"Right","widgetInstanceId":"system-resources-1"},
  {"id":"tray","kind":"SystemTray","zone":"Right","widgetInstanceId":null},
  {"id":"clock","kind":"Widget","zone":"Right","widgetInstanceId":"clock-1"}
]
```

Row `widgets`:

```json
[
  {"instanceId":"system-resources-1","typeId":"superbar.system-resources","enabled":true,"width":180,"options":{}},
  {"instanceId":"clock-1","typeId":"superbar.clock","enabled":true,"width":null,"options":{"timeFormat":"TwentyFourHour","showSeconds":false,"showDate":true}},
  {"instanceId":"media-1","typeId":"superbar.media","enabled":true,"width":null,"options":{"hideWhenIdle":true}},
  {"instanceId":"bluetooth-battery-1","typeId":"superbar.bluetooth-battery","enabled":false,"width":null,"options":{"hideWhenEmpty":true,"lowBatteryThreshold":30,"refreshSeconds":30,"compact":false}}
]
```

Row `pinnedApps` (a SuperBar pin, a Windows desktop pin, a packaged app pinned in both, a hidden Windows pin):

```json
[
  {"id":"explorer","displayName":"File Explorer","path":"C:\\Windows\\explorer.exe","arguments":null,"workingDirectory":null,"appUserModelId":null,"shortcutPath":null,"pinnedInWindows":false,"pinnedInSuperBar":true,"hiddenFromBar":false,"windowsOrder":null},
  {"id":"0f1e2d3c4b5a69788796a5b4c3d2e1f0","displayName":"Example Editor","path":"C:\\Program Files\\Example\\editor.exe","arguments":"--profile work","workingDirectory":"C:\\Program Files\\Example","appUserModelId":null,"shortcutPath":"C:\\Example\\TaskBar\\Example Editor.lnk","pinnedInWindows":true,"pinnedInSuperBar":false,"hiddenFromBar":false,"windowsOrder":0},
  {"id":"11112222333344445555666677778888","displayName":"Example Store App","path":"shell:AppsFolder\\Example.App_abc123xyz0000!App","arguments":null,"workingDirectory":null,"appUserModelId":"Example.App_abc123xyz0000!App","shortcutPath":null,"pinnedInWindows":true,"pinnedInSuperBar":true,"hiddenFromBar":false,"windowsOrder":1},
  {"id":"9999888877776666555544443333aaaa","displayName":"Example Chat","path":"C:\\Example\\Chat\\Update.exe","arguments":"--processStart Chat.exe","workingDirectory":"C:\\Example\\Chat\\app-1.2.3","appUserModelId":"com.example.chat","shortcutPath":"C:\\Example\\TaskBar\\Example Chat.lnk","pinnedInWindows":true,"pinnedInSuperBar":false,"hiddenFromBar":true,"windowsOrder":2}
]
```

### 2.5 Fields

Model: `src/SuperBar.Core/Settings/SuperBarSettings.cs`. Ranges: `src/SuperBar.Core/Settings/SettingsNormalizer.cs:17-26`. Values outside a range are clamped.

**appearance** (`SuperBarSettings.cs:41-54`)

| Field | Type | Default | Range and notes |
|---|---|---|---|
| `height` | double | 52 | 32 to 96. NaN or infinite → 52 |
| `theme` | enum | `Dark` | `Dark`, `Light` |
| `backgroundOpacity` | double | 0.82 | 0 to 1. The slider only offers 0.2 to 1 |
| `useAcrylic` | bool | true | false also makes the bar fully opaque |
| `accentColor` | string | `#5B8CFF` | `#RGB`, `#RRGGBB` or `#AARRGGBB` (`ColorHex.cs:14`). Blank → default. An unreadable colour is kept in the file and drawn as the default |
| `itemCornerRadius` | double | 10 | 0 to 24 |
| `itemSpacing` | double | 6 | 0 to 24 |
| `edgePadding` | double | 8 | 0 to 48. No UI for it |

**behavior** (`SuperBarSettings.cs:56-71`)

| Field | Type | Default | Notes |
|---|---|---|---|
| `hideNativeTaskbar` | bool | true | |
| `startWithWindows` | bool | false | The registry `Run` value follows this setting, not the other way round |
| `syncWindowsPins` | bool | true | |
| `monitorMode` | enum | `PrimaryOnly` | `PrimaryOnly`, `AllMonitors`. Stored but never used |

**layout[]** (`SuperBarSettings.cs:73-81`). The array order is the left-to-right order inside each zone. The order between entries of different zones means nothing.

| Field | Type | Default | Notes |
|---|---|---|---|
| `id` | string | new GUID (32 lowercase hex, no dashes) | Known ids: `start`, `apps`, `widget-resources`, `tray`, `clock`, `widget-<instanceId>` |
| `kind` | enum | `Start` | `Start`, `Applications`, `Widget`, `SystemTray`, `Clock` (old schema 1) |
| `zone` | enum | `Left` | `Left`, `Center`, `Right` |
| `widgetInstanceId` | string or null | null | Only for `Widget` |

**widgets[]** (`SuperBarSettings.cs:83-98`)

| Field | Type | Default | Notes |
|---|---|---|---|
| `instanceId` | string | new GUID | In practice `<last part of typeId>-<n>`, e.g. `media-1` |
| `typeId` | string | `""` | See 2.6. Unknown types are kept in the file and not shown |
| `enabled` | bool | true | |
| `width` | double or null | null | DIP. null = the type's default. NaN or ≤ 0 → null. Clamped to the type's range when shown (`WidgetDescriptor.cs:74`) |
| `options` | object | `{}` | The widget's own settings, see 2.6 |

**pinnedApps[]** (`SuperBarSettings.cs:105-153`). The array order is the order on the bar.

| Field | Type | Default | Notes |
|---|---|---|---|
| `id` | string | new GUID | Not used for matching |
| `displayName` | string | `""` | |
| `path` | string | `""` | An exe, a file, or `shell:AppsFolder\<AUMID>` |
| `arguments` | string or null | null | |
| `workingDirectory` | string or null | null | |
| `appUserModelId` | string or null | null | Set for packaged apps and for shortcuts that carry one |
| `shortcutPath` | string or null | null | The `.lnk` Windows keeps for the pin |
| `pinnedInWindows` | bool | false | Pinned in Windows at the last sync |
| `pinnedInSuperBar` | bool | **true** | True when absent (rows older than the Windows sync) |
| `hiddenFromBar` | bool | false | Unpinned here but still pinned in Windows |
| `windowsOrder` | int or null | null | Position on the Windows taskbar at the last sync |

A pin is shown when `pinnedInSuperBar || (syncWindowsPins && pinnedInWindows && !hiddenFromBar)` (`src/SuperBar.Core/Layout/AppOrdering.cs:95`). Keep hidden pins during the import; without them the next sync brings the app back.

### 2.6 Widget types and their options

| typeId | Name | Width | Copies | Options |
|---|---|---|---|---|
| `superbar.system-resources` | System resources | fixed, 156 (112 to 280) | many | none |
| `superbar.clock` | Clock | auto (48 to 320) | one | `timeFormat`: `System` (default), `TwelveHour`, `TwentyFourHour`; `showSeconds`: false; `showDate`: true |
| `superbar.media` | Now Playing | fixed, 250 (180 to 340) | one | `hideWhenIdle`: true |
| `superbar.bluetooth-battery` | Bluetooth Battery | auto (36 to 220) | one | `hideWhenEmpty`: true; `lowBatteryThreshold`: int 30 (5 to 40, step 5); `refreshSeconds`: int 30 (10 to 300, step 10); `compact`: false |

Sources: `src/SuperBar.Widgets/BuiltIn/SystemResources/SystemResourcesWidget.cs:11-16`, `Clock/ClockWidget.cs:14-22,79-102`, `Media/MediaWidget.cs:16-22,126-130`, `BluetoothBattery/BluetoothBatteryWidget.cs:16-23,131-144`.

Reading rules for options (`src/SuperBar.Widgets/Sdk/WidgetSettingsBinder.cs:108-206`):

- Every option can be missing. `{}` is normal and means "all defaults".
- Look a key up as written, then in camelCase, then ignoring case. Old rows have PascalCase keys.
- Schema 1 rows hold **strings**: `"true"`, `"1"`, `"yes"`, `"on"` are true; numbers are parsed from text; enum names ignore case.
- A bad value falls back to that option's default only. The other options keep theirs.
- Unknown keys are kept when saving (`:236-258`).

### 2.7 Defaults for a new install

(`src/SuperBar.Core/Settings/DefaultSettings.cs:11-59`)

- Widgets: `system-resources-1`, `clock-1`.
- Layout: `start` (Left), `apps` (Left), `widget-resources` → `system-resources-1` (Right), `tray` (Right), `clock` → `clock-1` (Right).
- Pins, each only if its file exists: File Explorer (`explorer`), Microsoft Edge in Program Files (x86) (`msedge`), Task Manager (`taskmgr`). The id is the exe name in lower case.

### 2.8 Normaliser: run this after import, in this order

(`src/SuperBar.Core/Settings/SettingsNormalizer.cs`)

1. A null area becomes its default object or an empty list (`:11-15`).
2. Clamp the numbers; blank accent → default (`:17-26`).
3. **Schema 1 → 2, clock** (`:117-148`). For each layout entry of kind `Clock`: if a clock widget is already placed, or one was already migrated, remove the entry. Otherwise turn it into kind `Widget`, keep its id, zone and position, and point it at the existing clock widget or at a new `clock-1`.
4. Widgets (`:31-43`): drop those with a blank `typeId` or `instanceId`; the first of a duplicate id wins; null options → `{}`; bad width → null.
5. Layout (`:48-81`): drop null entries and unknown enum numbers; a blank or duplicate id gets a new GUID; drop a widget entry whose instance is missing; every other kind may appear once (the first wins) and has its `widgetInstanceId` set to null.
6. No Start → insert `start`, Left, at index 0. No Applications → insert `apps` right after Start, in Start's zone (`:84-93`). A missing tray is allowed.
7. Pins (`:98-107`): drop those with a blank path, and those pinned in neither place. `hiddenFromBar` is only valid for a pin that lives in Windows alone; otherwise it becomes false.
8. `schemaVersion` = 2 (`:109`).

The result stays in memory. It is written at the next change, when **all** areas are saved together.

A widget instance with no layout entry is kept but not shown.

### 2.9 Pin icons: `.sbic`

(`src/SuperBar.Infrastructure/Persistence/FilePinIconStore.cs:15-75`)

- File name: the first 32 hex characters, upper case, of `SHA-256(UTF-8(pinKey))`, plus `.sbic`.
- `pinKey` = `aumid:` + lowercase AUMID if the pin has one, else the lowercase path (`AppOrdering.cs:82-89`).
- Layout: bytes `SBIC`, `int32` LE width, `int32` LE height, then `width * height * 4` bytes of BGRA, **straight** alpha, top row first.
- Valid: both sides 1 to 1024 and the exact length. The app writes 64 × 64.
- Only read for pins with `pinnedInWindows`.

### 2.10 Badges and the recovery record

`badges.json` (`JsonBadgeStore.cs`): PascalCase, `[]` when empty.

```json
[{"Window":1311768,"ProcessId":4242,"Icon":{"Width":16,"Height":16,"Bgra":"<base64>"}}]
```

An entry is reused only if the window still exists and belongs to the same process id (`WindowTracker.cs:112-128`).

`taskbar-recovery.json` (`JsonTaskbarRecoveryStore.cs:11-27`): PascalCase, indented, written to a temp file and then moved.

```json
{
  "TaskbarHidden": true,
  "AutoHideChangedBySuperBar": true,
  "OriginalAppBarState": 0,
  "ProcessId": 4242,
  "ChangedAtUtc": "2026-01-31T10:30:33.1234567+00:00"
}
```

A damaged file counts as "hidden, auto-hide not changed". The new app should read this file as it is: the old app may have crashed just before the update.

---

## 3. Logic worth porting

### 3.1 Which windows get a button

`src/SuperBar.Windows/Windows/WindowFilter.cs:19-47`. In this order:

1. No, if it is not visible, is cloaked (`DwmGetWindowAttribute`, `DWMWA_CLOAKED` = 14, any non-zero value), has an empty title, or its class is `Progman`, `WorkerW`, `Shell_TrayWnd`, `Shell_SecondaryTrayWnd` or `Windows.UI.Core.CoreWindow`.
2. Yes, if it has `WS_EX_APPWINDOW`, even when it is owned or a tool window.
3. No, if it has `WS_EX_TOOLWINDOW` or `WS_EX_NOACTIVATE`.
4. Otherwise yes only if it has no owner (`GetWindow(GW_OWNER)` = 0).

SuperBar's own windows are excluded by handle.

**Live updates** (`WindowTracker.cs:47-82,209-261`): `EnumWindows` once, then `RegisterShellHookWindow` on a hidden top-level window and the registered message `SHELLHOOK`. No polling.

| Code | Meaning | Action |
|---|---|---|
| 1 | created | add if eligible |
| 2 | destroyed | remove |
| 4, 0x8004 | activated | add if eligible (UWP windows are cloaked when created and only pass now), stop flashing, update the active window |
| 6 | redraw | re-check eligibility, title and missing app id |
| 0x8006 | flash | re-check, then mark as "needs attention" |
| 13 | replaced | remove |

A window keeps asking for attention until it is activated, even if the app stops flashing. The active window cannot ask for it (`:173-188`).

**Active window** (`:268-284`). The shell reports 0 when SuperBar itself takes focus. Without this rule a click could never minimise a window:

- The activated window is tracked → it is active.
- Otherwise look at the reported window, or the foreground window if that is 0. If it is 0 or belongs to SuperBar, keep the current one (but none if it is minimised).
- Anything else (desktop, Start) → no active window.

**The listener window** must be a real hidden top-level window (`WS_POPUP`, `WS_EX_TOOLWINDOW`), not a message-only one. Message-only windows do not get broadcasts such as `TaskbarCreated` and `WM_DISPLAYCHANGE` (`src/SuperBar.Windows/Shell/ShellMessageWindow.cs:11-88`).

### 3.2 App identity

`src/SuperBar.Windows/Windows/WindowAppIds.cs:20-31`

1. The window's own id: `SHGetPropertyStoreForWindow`, `PKEY_AppUserModel_ID` = `{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}`, 5. Browsers set it for profiles and web apps; many Electron apps set it.
2. Else the package id of the process: `GetApplicationUserModelId`.
3. Else, if the process is `ApplicationFrameHost.exe` (UWP): find the child window of class `Windows.UI.Core.CoreWindow` and ask for that process's id. Do not cache this by process, since one host serves all UWP apps.

A window is "packaged" if step 2 or 3 gave an id, or if the id contains `!`.

An app id can arrive late. It is looked up again on redraw and flash, and for UWP frames on activation (`WindowTracker.cs:331-353`).

Process path: `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION = 0x1000)` and `QueryFullProcessImageName`. Works for elevated processes too.

### 3.3 Grouping and pin matching

`src/SuperBar.Core/Shell/PinMatching.cs`, `src/SuperBar.Runtime/ViewModels/AppsSectionViewModel.cs:129-165`

For each window, `FindPin(windowAppId, processPath)` (`PinMatching.cs:51-84`):

1. If the window has an id: the first pin with the same id, ignoring case.
2. Else, or if none matched, the first pin whose path is the same or that "starts" this process. **Skip** pins with an id when the window has an id as well: both are explicit and they differ. This keeps two browser profiles apart.

No pin: the group key is `aumid:<id lower>`, else the exe path in lower case, else `hwnd:<handle>`.

`StartsProcess` (`:108-131`) handles self-updating apps, where a stub starts the real exe in a versioned folder:

- The expected file name is the pin's own, or the value of `--processStart` in the arguments (regex `--processStart(?:=|\s+)(?:"([^"]+)"|(\S+))`, ignoring case).
- The process must have that name, it must end in `.exe`, and it must lie somewhere below the pin's folder.
- Example: `…\Chat\Update.exe --processStart Chat.exe` owns `…\Chat\app-1.2.3\Chat.exe`.

Path comparison (`:134-147`): expand `%VAR%`, trim spaces and quotes, `/` → `\`, ignore case.

`SameApp(a, b)` for two pins (`:87-95`): if both have an id, the ids decide. Otherwise same path, or either one starts the other.

**Button order** (`AppsSectionViewModel.cs:167-186`): pins in pin order, then other groups in the order their windows were first seen, then arranged by this session's drag order. Items the drag order does not know go to the end. The order of apps that are not pinned is lost at exit; the pin order is saved. When the pin order changes from outside, pins take the slots pins had, and running apps stay put (`AppOrdering.cs:191-238`).

**Click** (`:299-324`): no window → launch. One window → activate, or minimise if it is active. Several → the next one after the active window, wrapping around.

**Pin / unpin** (`:326-353`, `AppOrdering.cs:107-183`): the current order is frozen first so no button jumps. Pinning an app that is already in the list (hidden, or Windows only) turns that entry on and moves it, instead of adding a second one. Unpinning a pin that also lives in Windows hides it (`pinnedInSuperBar` = false, `hiddenFromBar` = true). It never changes the Windows taskbar. A running app is not pinnable if its only path is `ApplicationFrameHost.exe` (`src/SuperBar.Core/Shell/AppIdentity.cs:27`).

### 3.4 Reading the Windows pins

`src/SuperBar.Windows/Apps/WindowsTaskbarPinService.cs`, `TaskbandFavorites.cs`. Read-only: SuperBar never writes there.

**Source.** `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Taskband`, value `Favorites` (REG_BINARY). It is the only place with the right order and with Store apps. Undocumented format (`TaskbandFavorites.cs:20-67`):

```
1 byte   version
repeat:  uint32 LE size, ITEMIDLIST of that size, 1 byte separator 0x00
1 byte   0xFF end
```

Parse it defensively: check that each item list is a valid chain, and return what was read before any damage with "not well formed".

**Per entry** (`:153-231`), on an STA thread:

- `SHGetNameFromIDList` with `SIGDN_NORMALDISPLAY` gives the name. If it fails, the app is not registered yet or is being removed: skip it and mark the read as **partial**.
- `SIGDN_FILESYSPATH` ends in `.lnk` → read the shortcut (below).
- Otherwise it is an AppsFolder item. Read `PKEY_AppUserModel_ID` and `System.Link.TargetParsingPath` (`{B9B4B3FC-2B51-4A42-B5D8-324146AFCF25}`, 2) from its property store; fall back to `SIGDN_PARENTRELATIVEPARSING` for the id.
- An id that is really a path (`{known-folder-guid}\…\app.exe` or `C:\…\app.exe`) is not an explicit id. Store such a pin as a plain exe without an id, or its windows will not match.

**Shortcuts** (`:233-339`): `IShellLinkW` for target, arguments and working directory; `IPropertyStore` for the id.

- A shortcut to another shortcut (JetBrains Toolbox does this) is followed once; values set on the outer one win.
- A shortcut to a shell location (parsing name starts with `::{`, or a folder) → `explorer.exe`.
- A target missing from an existing local drive → skipped, the app was uninstalled. A missing drive or a network path is kept.

**Fallback.** If the registry value is missing or damaged, or the read was partial, `%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\*.lnk` fills the gaps, ordered by creation time. If the read was complete, extra files in that folder are ignored: Windows leaves old ones behind (`:116-134`).

**Watching** (`:414-547`): `RegNotifyChangeKeyValue` on its own thread, plus a file watcher on the folder. Explorer rewrites the key for other reasons, so only different `Favorites` bytes count. Debounce 500 ms; retry after 5 s if the key does not exist.

**Sync** (`src/SuperBar.Runtime/Services/WindowsPinSync.cs`): runs at start, on a change, after an Explorer restart, when the setting is turned on, and after "Reset all settings". Retries on an unreadable or partial result: 1, 2, 4, 8, 15 s at start, 2 s for a change (`:22-25`). A partial read only adds and updates. After the last retry it counts as complete (`:201`). Icons are saved before the pins. A dry run on a copy decides whether anything changed, so the settings are not rewritten for nothing (`:223-234`). One sync at a time; a request during a sync runs once more afterwards.

### 3.5 Merging the Windows pins

`src/SuperBar.Core/Layout/WindowsPinMerge.cs:31-137`. Input: our pins, the Windows pins in order, and `complete`.

0. `firstSync` = none of our pins has `pinnedInWindows`.
1. Match each Windows pin with an entry that is already `pinnedInWindows`: same `pinKey` first, for all of them; then `SameApp` for the rest. Each entry is used once.
2. Match the rest with `SameApp` among our SuperBar-only pins. Such a pair becomes one entry.
3. Did the user reorder in Windows? Take the matched entries that have an old `windowsOrder`, sort by it, and look at their new positions. If these do not only go up, then yes.
4. Only if `complete`: for every `pinnedInWindows` entry that was not matched, clear the Windows flags if it is also pinned in SuperBar, else remove it.
5. Copy name, path, arguments, working directory, app id, shortcut and position from Windows into the matched entries. Insert new ones with `pinnedInSuperBar` = false right after the nearest earlier Windows pin; if there is none, before the first Windows pin.
6. Order. First sync: Windows pins in Windows order, then the SuperBar-only pins. Later: only if the user reordered in Windows, put the Windows pins into the slots Windows pins had, in Windows order. SuperBar-only pins do not move. Otherwise keep our own order, so a drag in SuperBar survives.

### 3.6 Media session

`src/SuperBar.Windows/Media/GsmtcMediaSessionService.cs`. There is no choice of its own: it always follows `GlobalSystemMediaTransportControlsSessionManager.GetCurrentSession()` and `CurrentSessionChanged` (`:80-101`).

- Events: `MediaPropertiesChanged`, `PlaybackInfoChanged`, `TimelinePropertiesChanged`.
- Properties are read asynchronously. A version counter drops a result if a newer read started or the session changed (`:197-242`). Without it, fast skipping shows an old title.
- Artist empty → album artist. Thumbnail over 4 MB → none. Thumbnail key = the first 8 bytes of its SHA-256, so the image is only decoded when it changed.
- Position = `Position - StartTime`; duration = `EndTime - StartTime`; negative → 0.
- Progress (`MediaWidget.cs:59-116`): anchor at the last reported position and time, and add the elapsed time while playing. A new report moves the anchor. Pause or resume without a new report anchors at the value on screen, not at the old report. One tick per second, only while playing and with a known duration.
- Commands: `TryTogglePlayPauseAsync`, `TrySkipNextAsync`. Nothing else.

### 3.7 Bluetooth battery

`src/SuperBar.Windows/Bluetooth/PnpBluetoothBatteryService.cs`. Windows already collects the levels; SuperBar reads them from the PnP device tree. No GATT.

1. `DeviceInformation.FindAllAsync` with kind `DeviceContainer` and this filter (`:39-53`):
   `System.Devices.Connected:=System.StructuredQueryType.Boolean#True AND System.Devices.Paired:=System.StructuredQueryType.Boolean#True`
2. For each container: `FindAllAsync` with kind `Device`, filter `System.Devices.ContainerId:="{guid}"` (`:84-88`) and these properties:

| Property | Key | Type |
|---|---|---|
| Battery level | `{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2` | byte, percent |
| Bluetooth address | `{2BD67D8B-8BEB-48D5-87E0-6CDA3428040A} 1` | string |
| Class of device | `{2BD67D8B-8BEB-48D5-87E0-6CDA3428040A} 10` | uint32 |
| Setup class | `System.Devices.ClassGuid` | GUID |

3. Merge (`:171-195`): only containers with a Bluetooth address on some node. One device per container. Readings outside 0 to 100 are dropped. **The lowest valid reading wins**: safe for a pair of earbuds or a node with an old value. No reading → the device is not shown. Sort by level, name, id.

Why containers and not association endpoints (AEP): an AEP query waits for the radio, about 30 s. The container query answers in under 100 ms (`:20-23`).

**Kind** (`:208-232`), first hit wins:

1. The name says earbuds: `buds`, `airpods`, `earbud`, `tws`. Earbuds report themselves as a headset, so this goes first.
2. Class of device. major = `(cod >> 8) & 0x1F`, minor = `(cod >> 2) & 0x3F`. Major 4: minor 1, 2, 6 headphones; 5, 7, 10 speaker. Major 5: `(minor >> 4) & 3` = 1 or 3 keyboard, 2 mouse; else `minor & 15` = 1 or 2 gamepad.
3. Name: headphones (`headphone`, `headset`, `hands-free`, `wh-1000`, `quietcomfort`), mouse (`mouse`, `mx master`, `mx anywhere`, `trackball`), `keyboard`, gamepad (`controller`, `gamepad`, `dualsense`, `dualshock`, `joy-con`), speaker (`speaker`, `soundbar`, `soundlink`, `boombox`).
4. A node in the Mouse class `{4d36e96f-e325-11ce-bfc1-08002be10318}` → mouse. Then Keyboard class `{4d36e96b-…}` → keyboard. Mouse first, because mice often add a keyboard node.

Polling: every `refreshSeconds`, 15 s timeout, and at once when the flyout opens. Polling stops while a fullscreen app runs.

### 3.8 App bar: reserving the screen edge

`src/SuperBar.Windows/AppBar/AppBarService.cs`, `AppBarGeometry.cs`

Window subclass with a registered callback message `SuperBar.AppBarCallback`. `SHAppBarMessage` codes: NEW 0, REMOVE 1, QUERYPOS 2, SETPOS 3, ACTIVATE 6, WINDOWPOSCHANGED 9.

**Order at start** (`src/SuperBar.Runtime/TaskbarRuntime.cs:129-147`): place the window at the bottom edge → show it without activation → hide the native taskbar → register the app bar.

**Position** (`AppBarService.cs:112-190`):

1. Thickness = height in DIP × monitor scale, rounded half up, at least 1 px.
2. Proposed = full monitor width at the bottom of `rcMonitor`. Never `rcWork`: it already excludes the bar.
3. `ABM_QUERYPOS`, then force our thickness onto the answer.
4. If the native taskbar is hidden we **own the edge**: use the proposed rectangle whatever the shell said. Otherwise use the shell's answer, and the bar sits above the taskbar.
5. `ABM_SETPOS`, then `SetWindowPos` with `HWND_TOPMOST` (`HWND_NOTOPMOST` in fullscreen) and `SWP_NOACTIVATE`.

If `ABM_NEW` fails the bar is still placed; no space is reserved.

**Late-release workaround** (`AppBarGeometry.cs:28-36`, `AppBarService.cs:240-245`; commit `74dc0d1`, fixed in 0.1.1). On a PC whose taskbar is not set to auto-hide, SuperBar switches it to auto-hide and then registers. Explorer needs a moment, and `ABM_QUERYPOS` still reports the old strip as taken. The bar ended up one taskbar height above the edge and stayed there. The fix has two parts:

- The "owns the edge" rule in step 4.
- `WM_SETTINGCHANGE` with `SPI_SETWORKAREA` (0x2F) and `WM_DISPLAYCHANGE` post a "verify" message. Verify does nothing if the shell's answer, our last rectangle and the real window rectangle all still match. That check matters: our own `ABM_SETPOS` causes the same broadcast, and the bar would loop.

**Other triggers:**

| Trigger | Action |
|---|---|
| `ABN_POSCHANGED` | Reposition, through `PostMessage` so the shell is never re-entered |
| `WM_DPICHANGED` | Let the framework handle it, then reposition |
| `WM_POWERBROADCAST` 0x12 or 7 (resume) | Reposition |
| `WM_ACTIVATE` | `ABM_ACTIVATE` |
| `WM_WINDOWPOSCHANGED` | Default handling, then `ABM_WINDOWPOSCHANGED` |
| `TaskbarCreated` (Explorer restarted) | Remove and register again: the shell forgot us |
| `WM_DISPLAYCHANGE` | After 300 ms of quiet, target the current primary monitor |
| `WM_NCDESTROY` | Unregister |

**Fullscreen** (`:296-386`). `ABN_FULLSCREENAPP` is not trusted alone. The shell also sends it for the desktop (Win+D) and then never sends the "closed" message. So: while the shell reports fullscreen, hook `EVENT_SYSTEM_FOREGROUND` and check on every change that the foreground window covers all of `rcMonitor`, is on the bar's monitor, is not `Progman` or `WorkerW`, and is not ours.

- Enter: `HWND_NOTOPMOST`, then `SetWindowPos` directly behind the fullscreen window. Leaving topmost alone is not enough: the bar would be first in the normal band, still above it.
- Leave: `HWND_TOPMOST`.
- While fullscreen, the preview hides and all widgets and timers stop (`TaskbarRuntime.cs:280-292`).

### 3.9 Hiding and restoring the native taskbar

`src/SuperBar.Windows/Taskbar/NativeTaskbarController.cs`, `TaskbarRecovery.cs`

**Hide** (`NativeTaskbarController.cs:55-95`):

1. `FindWindow("Shell_TrayWnd")`; `ABM_GETSTATE` (4) = original state.
2. Write `taskbar-recovery.json` **before** changing anything.
3. If auto-hide is off: `ABM_SETSTATE` (10) with `original | ABS_AUTOHIDE` (1). Needed because a taskbar that is only hidden still reserves its space. Explorer saves this setting for good, so it must always be undone.
4. `SetWinEventHook(EVENT_OBJECT_SHOW = 0x8002)` for Explorer's taskbar thread.
5. `ShowWindow(SW_HIDE)`.
6. Take over the badge messages (3.10).

**Keep it hidden:**

- The hook hides it again on every show (`:219-226`).
- Safety net: on each "window activated" shell message, hide it if it is visible (`:163-192`). Explorer was seen leaving it visible after a quick exit and restart of SuperBar. The hook missed that, and every Win key press showed the taskbar again.
- After `TaskbarCreated`: new hook, hide, take over the badges again (`:134-155`).

**Restore** (`:97-112`, `TaskbarRecovery.cs:29-53`): remove the hook (only on the thread that set it) → give the badges back → if we changed auto-hide, `ABM_SETSTATE` with `original & ~ABS_AUTOHIDE` → `ShowWindow(SW_SHOWNOACTIVATE)` → delete the record. If the taskbar window does not exist, keep the record while auto-hide still needs to be undone.

**When restore runs:** exit, "SuperBar is active" off, "Hide the Windows taskbar" off, the About page button, an unhandled exception, process exit, `finally` in `Main`, before an update, before an uninstall, `SuperBar.exe --restore-taskbar`, and at the next start if a record exists (`Program.cs:38-90`, `src/SuperBar.App/App.xaml.cs:57-89`).

`--restore-taskbar` runs before the single-instance check and without any UI, so it works when the app is stuck.

Other monitors: `Shell_SecondaryTrayWnd` is not hidden. Those taskbars follow the auto-hide setting.

### 3.10 App badges (overlay icons)

`src/SuperBar.Windows/Shell/TaskbarListHost.cs`. Undocumented.

`ITaskbarList3::SetOverlayIcon` runs inside the calling app. It sends a message to the window stored in the `TaskbandHWND` window property of `Shell_TrayWnd`.

1. Claim (`:64-89`): remember the current value (or `GetTaskmanWindow()` if that window is dead), then `SetProp` to our own window. Allow the message through `ChangeWindowMessageFilterEx`.
2. Send `TaskbarButtonCreated` (registered message) to all tracked windows with `SendNotifyMessage`. Apps answer by setting their badge again.
3. Receive `WM_USER + 79`: wParam = the app's window, lParam = HICON, 0 = clear. Convert the icon **at once**; the app may destroy it when the call returns. `WM_USER + 85` (the description) is ignored. Older notes mention +75; Windows 11 does not use it.
4. Release (`:95-114`): put Explorer's window back. It also repairs a value left by a crash.

A group shows the badge of its active window, else the first one that has a badge (`AppsSectionViewModel.cs:266-268`). Badges are saved 500 ms after a change, because apps do not always send them again after a restart.

### 3.11 Opening the Windows flyouts

`src/SuperBar.Windows/Apps/ShellCommands.cs`. All of them are native; SuperBar presses keys with `SendInput`.

| Button | Keys | Line |
|---|---|---|
| Start | Win | `:69-80` |
| Quick settings | Win+A | `:115-121` |
| Clock → notification center | Win+N | `:107-113` |
| Task Manager | Ctrl+Shift+Esc | `:123` |
| Hidden icons | Win+B, then Enter | `:273-325` |

**Closing with the same button.** The mouse press already closes an open flyout, because it loses focus. The key would open it again. So when the bar is activated by a click, note which flyout was open (`:126-168`):

- Start: `IAppVisibility::IsLauncherVisible`, CLSID `{7E5FE3D9-985F-4908-91F9-EE19F9FD1514}`, IID `{2246EA2D-CAEA-4444-A3C4-6DE827E44313}`.
- Overflow: window class `TopLevelWindowForOverflowXamlIsland` is visible.
- Quick settings and notifications have no API. Use the last foreground window of another process (from an `EVENT_SYSTEM_FOREGROUND` hook with "skip own process"): class `ControlCenterWindow`, or process `ShellExperienceHost.exe`.

The note is valid for 400 ms. If the flyout of the clicked button was open → do nothing. If another one is closing → wait 250 ms before sending keys, or the shell drops them. Start sometimes ignores the click: check after 350 ms and send Win if it is still open.

The buttons must act on **press**, not on release. The bar must be able to take focus: without that the flyouts do not close and text input in widget flyouts does not work (`src/SuperBar.Windows/Windows/WindowChrome.cs:46`).

**Tray overflow** (`:273-341`):

1. Remember the cursor. Send Win+B; it works while the taskbar is hidden.
2. Wait up to 600 ms until `Shell_TrayWnd` is in front. If not, stop: Enter must never go to the user's app.
3. Wait 40 ms, send Enter.
4. Wait up to 800 ms for the overflow window, checking every 15 ms.
5. Move it above the bar, centred on the cursor and kept inside the work area (`:397-422`).

Close: Esc if it has focus, else `SW_HIDE`.

### 3.12 Network and battery icons

`src/SuperBar.Core/Shell/SystemStatus.cs`, `src/SuperBar.Windows/SystemStatus/`

**Which connection** (`SystemStatus.cs:105-131`):

1. The internet profile (`GetInternetConnectionProfile`) wins: that is Windows' default route.
2. If that is a virtual adapter (VPN), show the best physical link instead, with the better of the two reach values, and "Routed through X" in the tooltip. No physical link → show the virtual one.
3. No internet profile → the best physical link: by reach, then Ethernet, Wi-Fi, cellular, other. Virtual adapters never count here, since Hyper-V and WSL adapters always say "connected".
4. Nothing → disconnected.

Virtual (`WinRtNetworkStateService.cs:21-159`): IANA type 24, 53 or 131, a tunnel adapter, or a known word in the adapter description or name (Hyper-V, vEthernet, Virtual, VMware, VirtualBox, WSL, Docker, Loopback, Npcap, TAP-, Tunnel, WireGuard, Wintun, Tailscale, ZeroTier, OpenVPN, VPN, WAN Miniport, Fortinet, AnyConnect, Juniper, NordLynx, ExpressVPN, Mullvad).

Type: WLAN or IANA 71 Wi-Fi; WWAN or 243, 244 cellular; 6 Ethernet. Event: `NetworkStatusChanged`, then wait 300 ms for quiet.

**Glyphs** (Segoe Fluent Icons, `:171-201`): Wi-Fi E872, E873, E874, E701 (with E701 behind at 30 % as the empty bars); Wi-Fi without internet EB60 to EB63; cellular E86C to E870; Ethernet E839, without internet EB56; other E774; offline F384. Signal bars to Wi-Fi level: unknown → full, ≤ 1, 2, 3, ≥ 4.

**Battery** (`WinRtBatteryStateService.cs:20-117`): `PowerManager` events (100 ms quiet time) and `Battery.AggregateBattery`. No battery → no icon. Estimates of 2 days or more are ignored. Time to full = (full − remaining) / charge rate.

Fill colour, first match (`SystemStatus.cs:203-207`): plugged in or charging → green; ≤ 10 % → red; energy saver → orange; else the text colour.

### 3.13 Layout

- **Zones** (`src/SuperBar.Core/Layout/ZoneLayoutCalculator.cs:12-42`): the right zone always keeps its full width at the edge. The left zone shrinks if needed. The centre zone is centred on the *bar*, pushed aside by its neighbours, and shrinks last. There is no overflow menu; what does not fit is cut off.
- **Moving a section one step** (`SectionOrdering.cs:62-112`): swap with the neighbour in the same zone. At the end of a zone, cross into the next one and enter at the near end.
- **Drag target**: the slot whose centre is nearest to the dragged item's centre (`AppOrdering.cs:36-47`, `SectionOrdering.cs:200-215`).
- **Sizes** (`src/SuperBar.Runtime/Theming/TaskbarTheme.cs:108-113`): item = max(24, height − 12); icon = round(item × 0.62), 16 to 40.
- **Preview cards** (`PreviewLayout.cs:21-78`): thumbnail fitted into 200 × 120 DIP; unknown size → 16:10; card at least 140 wide; if the row is too wide all cards shrink by one factor, not below 0.25.

### 3.14 Widget host safety

`src/SuperBar.Widgets/Hosting/`

- Every widget callback is guarded. An exception puts that widget in a "Widget error" state, not the bar.
- Automatic restarts after 30 s, 2 min and 10 min, then only by click. The counter resets after 30 healthy minutes (`WidgetHost.cs:51-58`).
- Start timeout 30 s; a callback over 50 ms is logged.
- Polling never overlaps. Default timeout 10 s. After failures the wait doubles, up to 5 min. A hung call blocks new ones instead of piling up (`WidgetScope.cs:13-14,204-266`).
- Everything a widget started is cancelled when it stops: disabled, removed, or a fullscreen app.

---

## 4. Parity table

`src/` is left out in the Source column where the file name is unique: `App` = `src/SuperBar.App`, `Core` = `src/SuperBar.Core`, `Infra` = `src/SuperBar.Infrastructure`, `Runtime` = `src/SuperBar.Runtime`, `Win` = `src/SuperBar.Windows`, `Widgets` = `src/SuperBar.Widgets`, `CC` = `src/SuperBar.ControlCenter`.

| # | Area | Feature | Old behaviour | Source | New app | Status |
|---|---|---|---|---|---|---|
| 1 | Bar | Bar window | Full width, bottom edge, primary monitor, always on top, not in Alt+Tab, shown without taking focus | `Runtime/Views/TaskbarWindow.xaml.cs:45-67`, `Win/Windows/WindowChrome.cs:30-67` | One transparent window as wide as the monitor; only the islands exist for the mouse. Not in Alt+Tab, takes no focus | done, checked on the desktop |
| 2 | Bar | Cannot be closed | Alt+F4 and close are refused unless SuperBar is stopping | `Runtime/Views/TaskbarWindow.xaml.cs:56-67` | Alt+F4 is refused; "Quit SuperBar" is in the Start menu of the dock | done |
| 3 | Bar | Height | 52 DIP, 32 to 96, changes live | `Core/Settings/SuperBarSettings.cs:43-46`, `Runtime/TaskbarRuntime.cs:235` | Three sizes: small, medium, large. The old height is imported as the nearest one | done, checked on the desktop |
| 4 | Bar | Three zones | Left, centre, right; right has priority; centre is centred on the bar | `Core/Layout/ZoneLayoutCalculator.cs:12` | One row, centred, in the order you drag it. "Spread out" puts apps left and the rest right | changed on purpose |
| 5 | Bar | Dark and light theme | Surface `#1A1D24` / `#F3F4F7`, text `#F2F4F8` / `#14171F`, subtle `#9AA3B2` / `#5C6473` | `Runtime/Theming/TaskbarTheme.cs:26-32` | Light, dark or as Windows. Every colour comes from the wallpaper or a colour you pick | done, checked on the desktop |
| 6 | Bar | Blur and opacity | Acrylic with adjustable tint; without blur the bar is opaque; blur stays on when the bar is not focused | `Runtime/Theming/TaskbarTheme.cs:92`, `Runtime/Theming/TaskbarAcrylicBackdrop.cs` | Opaque card. Glass and blur are what every other dock does, and matte stays readable | dropped on purpose |
| 7 | Bar | Accent colour | Start logo, active pill, progress | `Runtime/Theming/TaskbarTheme.cs:105` | From the wallpaper, or chosen by hand | done |
| 8 | Bar | Item look | Corner radius, spacing, edge padding from settings; 1 px top border | `Runtime/Theming/TaskbarTheme.cs:108-113` | The shapes belong to the design and are not settings | dropped on purpose |
| 9 | Bar | Button feedback | Hover and pressed colours; press scales to 0.94 in 80 ms | `Runtime/Views/TaskbarWindow.xaml:21-78` | Hover, pressed, focus, dragging for every control, with springs | done |
| 10 | Bar | Right-click menu | Widget's own items first, then Control Center, Task Manager, Exit SuperBar (restore Windows taskbar) | `Runtime/Views/TaskbarWindow.xaml.cs:93-117` | Right click on any island: its own entries, then Control Center. Task Manager, Windows taskbar and Quit sit on Start | done |
| 11 | Work area | Reserved strip | AppBar at the bottom; maximised windows stop above the bar | `Win/AppBar/AppBarService.cs:112-190` | 77 px at medium size; 0 while it hides automatically | done, checked on the desktop |
| 12 | Work area | Flush with the edge | Bar owns the edge when the taskbar is hidden, even if the shell reports it as taken | `Win/AppBar/AppBarGeometry.cs:28-36` | Same rule | done, checked on the desktop |
| 13 | Work area | Stacks above the taskbar | When "Hide the Windows taskbar" is off | `Runtime/TaskbarRuntime.cs:221` | Same rule. Not tried with a taskbar that is always visible: this PC keeps it on auto-hide | done, one case untested |
| 14 | Work area | Resume from sleep | Re-anchors | `Win/AppBar/AppBarService.cs:247` | Anchors again and repaints the page | done, not triggered tonight |
| 15 | Work area | Explorer restart | Registers again, hides the taskbar again, takes badges again | `Runtime/TaskbarRuntime.cs:255-266`, `Win/Taskbar/NativeTaskbarController.cs:134` | Registers again and hides the taskbar again. Explorer was not restarted tonight: reviewed, not triggered | done, not triggered tonight |
| 16 | Fullscreen | Steps behind fullscreen apps | Checked against the real foreground window, not only the shell message | `Win/AppBar/AppBarService.cs:304-386` | Same double check | done, checked on the desktop |
| 17 | Fullscreen | Pauses work | Widgets and timers stop, preview hides | `Runtime/TaskbarRuntime.cs:280-292` | Islands sleep, open cards close, the page stops | done, checked on the desktop |
| 18 | Monitors | Primary only | One bar; follows the primary monitor after a change (300 ms) | `Runtime/TaskbarRuntime.cs:65,268-278` | Follows the primary monitor | done, one monitor here |
| 19 | Monitors | DPI | Per-monitor V2; sizes in DIP, rounding in px | `Win/AppBar/AppBarService.cs:232`, `Core/Geometry/DpiScale.cs` | Checked in a browser from 100 to 200 %; the real monitor is at 100 % | done, 100 % on the desktop |
| 20 | Native taskbar | Hide | Auto-hide plus hidden window, kept hidden | `Win/Taskbar/NativeTaskbarController.cs:55-95` | Same method, plus a guard against Explorer showing it again | done, checked on the desktop |
| 21 | Native taskbar | Restore on exit | Original auto-hide setting comes back | `Win/Taskbar/TaskbarRecovery.cs:29-53` | The original auto-hide setting comes back | done, checked on the desktop |
| 22 | Native taskbar | Crash recovery | Restored by crash handlers, or at the next start from the record | `App/Program.cs:59-90`, `App/App.xaml.cs:57-89` | A watchdog process gives the taskbar back about 0.15 s after a forced kill, plus the record for the next start | done, checked on the desktop |
| 23 | Native taskbar | `--restore-taskbar` | Restores and exits, no UI, before the single-instance check | `App/Program.cs:42-47` | Same switch; also works while SuperBar is running | done, checked on the desktop |
| 24 | Native taskbar | Live switch | "Hide the Windows taskbar" can be changed while running | `Runtime/TaskbarRuntime.cs:240-252` | In the Control Center, section Dock | done |
| 25 | Start | Start button | Four-square accent logo, tooltip "Start", opens and closes Start with the Win key | `Runtime/Views/TaskbarWindow.xaml:106-116`, `Win/Apps/ShellCommands.cs:69` | The SuperBar mark opens and closes Start | done, checked on the desktop |
| 26 | Apps | Running apps | One button per app, live | `Win/Windows/WindowTracker.cs:47-261` | Same, one button per app, live | done, checked on the desktop |
| 27 | Apps | Window filter | See 3.1 | `Win/Windows/WindowFilter.cs:28` | Same rules, as unit-tested functions | done, checked on the desktop |
| 28 | Apps | Grouping | By app id, else exe; see 3.3 | `Runtime/ViewModels/AppsSectionViewModel.cs:129` | Same rules, as unit-tested functions | done, checked on the desktop |
| 29 | Apps | Store and UWP apps | Own button, logo and name instead of ApplicationFrameHost | `Win/Windows/WindowAppIds.cs:92`, `Runtime/ViewModels/AppsSectionViewModel.cs:284` | Own name and logo, not ApplicationFrameHost | done, checked on the desktop |
| 30 | Apps | Browser web apps and profiles | Separate buttons | `Core/Shell/PinMatching.cs:51-84` | Separate buttons, also when the browser names the window late | done, checked on the desktop |
| 31 | Apps | Electron and Squirrel apps | Window joins its pin although the exe is in a versioned folder | `Core/Shell/PinMatching.cs:108-131` | Same matching | done, checked on the desktop |
| 32 | Apps | Click | Launch, activate, minimise, or cycle through several windows | `Runtime/ViewModels/AppsSectionViewModel.cs:299-324` | Same: launch, bring to front, minimise, next window | done, checked on the desktop |
| 33 | Apps | Running mark | 6 px dot; 16 px accent bar when active; 3 px high; 150 ms | `Runtime/Views/TaskbarControls.cs:73-141` | A recessed seat and a dim piece of the edge above; the seat fills with colour when the app is in front, and the piece lights up. No dots | changed on purpose |
| 34 | Apps | Several windows | A second plate shows 4 px to the right, on hover or when active | `Runtime/Views/TaskbarControls.cs:52-70` | The seat splits into 2, 3 or 4 segments (4 means "4 or more"), with a notch above and below the icon | changed on purpose |
| 35 | Apps | Needs attention | Red plate, 4 pulses of 1.1 s, stays until activated | `Runtime/Views/TaskbarControls.cs:148-214` | The whole seat turns coral once, joined to its piece of the edge, and stays until you look. Crimson or orange where the accent is close to coral. No pulsing | changed on purpose |
| 36 | Apps | Open and close animation | Appear 240 ms, disappear 200 ms, from scale 0.5; none in the first 2 s | `Runtime/Views/TaskbarControls.cs:225-385` | The seat appears at once, icons slide to make room | changed on purpose |
| 37 | Apps | Badges | App overlay icons, 16 px, bottom right; kept across restarts | `Win/Shell/TaskbarListHost.cs`, `Win/Windows/WindowTracker.cs:87-171` | Same method (`ITaskbarList` through a helper window), 18 px, top right | done |
| 38 | Apps | Icons | Window 48 px; pins 64 px from the shell; first letter if none | `Win/Apps/IconProvider.cs:12-86`, `Win/Apps/ShellImages.cs:14-119` | Up to 256 px from the shell; icons in one colour are inverted where they would vanish; first letter if none | done, checked on the desktop |
| 39 | Apps | Tooltip | App name, only when not running (running apps show previews) | `Runtime/ViewModels/AppsSectionViewModel.cs:417` | A tab grows out of the edge: the name, or the pictures of the windows | done, checked on the desktop |
| 40 | Apps | App menu | Name (disabled), Open new window, Pin / Unpin | `Runtime/Views/TaskbarWindow.xaml.cs:147-169` | One card: the windows, new window, pin or unpin, run as administrator, open file location, close | done, checked on the desktop |
| 41 | Apps | Drag to reorder | Left mouse, 5 DIP threshold, lift 1.1, neighbours slide 160 ms, saved for pins | `Runtime/Views/AppDragController.cs:24-352` | Same threshold; lift and slide with springs; Esc puts it back; Ctrl + arrow keys do it too | done, checked on the desktop |
| 42 | Pins | Pin and unpin | From the app menu and the Control Center; keeps the position | `Core/Layout/AppOrdering.cs:107-183` | Same, plus "Pin an app" from a file | done |
| 43 | Pins | Windows pin sync | Same apps and order, live, read-only | `Runtime/Services/WindowsPinSync.cs`, `Core/Layout/WindowsPinMerge.cs` | Same, live, read-only | done, checked on the desktop |
| 44 | Pins | Hidden Windows pins | Unpinning here hides the app and leaves Windows alone | `Core/Layout/AppOrdering.cs:160-183` | Same; they come back from the Control Center | done, checked on the desktop |
| 45 | Pins | Pin icon cache | Icons show at once at start | `Infra/Persistence/FilePinIconStore.cs` | Same | done, checked on the desktop |
| 46 | Launch | Pin with a shortcut | Runs the `.lnk` itself: keeps arguments, app id, "Run as administrator" | `Win/Apps/AppServices.cs:14-21` | Same | done, checked on the desktop |
| 47 | Launch | Store apps | `IApplicationActivationManager` `{45BA127D-10A8-46EA-8AB7-56EA9078943C}`, else `explorer.exe shell:AppsFolder\<id>` | `Win/Apps/AppServices.cs:23-62` | Same | done, checked on the desktop |
| 48 | Launch | Plain exe | ShellExecute; working directory is the given one or the exe's folder; UAC cancel is not an error | `Win/Apps/AppServices.cs:64-95` | Same | done, checked on the desktop |
| 49 | Launch | New window | Starts the app again; closed pins and running apps | `Runtime/ViewModels/AppsSectionViewModel.cs:355` | Same, also with a middle click | done, checked on the desktop |
| 50 | Launch | Run as admin | **Not in the menu.** Only through a shortcut that has the flag | `Runtime/Views/TaskbarWindow.xaml.cs:147-169` | New: in the menu of every app that has a file | new, the Windows prompt was not confirmed tonight |
| 51 | Launch | Open file location | **Does not exist** | `Runtime/Views/TaskbarWindow.xaml.cs:147-169` | New: opens the folder with the file selected | done, checked on the desktop |
| 52 | Previews | Hover thumbnails | Live DWM thumbnails, one card per window, after 400 ms; hide after 300 ms | `Runtime/Views/WindowPreviewPopup.cs:33-58`, `Win/Windows/WindowThumbnails.cs` | Live pictures after 350 ms, gone 280 ms after leaving | done, checked on the desktop |
| 53 | Previews | Card | 16 px icon, title, close button on hover, active window marked, click activates | `Runtime/Views/WindowPreviewPopup.cs` | Title, live picture, close button on hover, the front window marked, click brings it to the front. Middle click closes | done, checked on the desktop |
| 54 | Previews | Close from preview | Posts `WM_SYSCOMMAND` / `SC_CLOSE`; the popup stays usable for the next card | `Win/Apps/AppServices.cs:130-137` | Same message; the others move up | done |
| 55 | Previews | Motion | Open 180 ms with a 10 DIP rise, close 130 ms, switch app 80 + 200 ms | `Runtime/Views/WindowPreviewPopup.cs:41-46` | Rises from behind the edge in 250 ms, the picture fades in | changed on purpose |
| 56 | Previews | No thumbnail | Shows a 32 px icon | `Runtime/Views/WindowPreviewPopup.cs` | The app icon, also for minimised windows | done, checked on the desktop |
| 57 | Tray | Hidden icons | Chevron opens Explorer's own overflow, moved above the bar | `Win/Apps/ShellCommands.cs:82-105,273-341` | The arrow opens Windows' own overflow, above the dock | done, checked on the desktop |
| 58 | Tray | Own tray icons | **None hosted.** Icons shown directly on the native taskbar are not reachable | `Win/Apps/ShellCommands.cs:268-272` | Same: the icons stay Explorer's. "Show the Windows taskbar" reaches the ones that are not in the overflow | done |
| 59 | Tray | Quick settings | One button with the network, volume and battery icons; opens the native flyout (Win+A) | `Runtime/Views/TaskbarWindow.xaml:208-236` | The system island opens into its own quick settings. Windows' own are in the right-click menu | done, checked on the desktop |
| 60 | Tray | Network icon | Live type, strength and internet state, tooltip with name | `Win/SystemStatus/WinRtNetworkStateService.cs`, `Core/Shell/SystemStatus.cs:171-287` | Glyph with strength; "Offline" or "No internet" in words | done, checked on the desktop |
| 61 | Tray | VPN | Shows the physical link and "Routed through …" | `Core/Shell/SystemStatus.cs:115-128` | Shows the VPN as connected | done, no VPN here to try |
| 62 | Tray | Volume icon | **Static picture** (E995), tooltip "Volume"; no level, no mute, no scroll | `Runtime/Views/TaskbarWindow.xaml:221-223` | Live level, "Muted" in words, mouse wheel, slider, output picker | done, checked on the desktop |
| 63 | Tray | Battery icon | Drawn fill level, bolt, green / red / orange, tooltip with time left; hidden without a battery | `Runtime/Views/BatteryIcon.cs`, `Core/Shell/SystemStatus.cs:203-252` | Level and percentage, charging, time left; warns at 20 and 10 % | done, on mains power tonight |
| 64 | Tray | Placement | The tray can be moved to another zone but not removed in the UI | `CC/ViewModels/ControlCenterViewModels.cs:557-855` | The system island can be moved, and switched off | done |
| 65 | Notifications | Notification center | Clicking the clock opens the native one (Win+N); no bell, no count, no Do Not Disturb state | `Win/Apps/ShellCommands.cs:107` | The clock in the card opens the native notification centre; do not disturb is shown | done, checked on the desktop |
| 66 | Flyouts | Second click closes | A click on the same button closes the native flyout and does not reopen it | `Win/Apps/ShellCommands.cs:126-201` | A second click closes the native flyout | done, checked on the desktop |
| 67 | Clock | Time and date | Two lines, right aligned; 12 or 24 h or system; optional seconds and date | `Widgets/BuiltIn/Clock/ClockWidget.cs:23-154` | 12 or 24 h or as Windows, optional seconds and date | done |
| 68 | Clock | Exact ticks | Wakes just after the next minute or second | `Widgets/BuiltIn/Clock/ClockWidget.cs:40-46` | Wakes just after the minute or second, no polling | done |
| 69 | Clock | Tooltip and menu | Long date; "Show seconds" in the right-click menu | `Widgets/BuiltIn/Clock/ClockWidget.cs:37` | The long date is in the label; "Show seconds" is an option of the island | done |
| 70 | Resources | CPU and RAM | Two bars with percent, every 2 s; tooltip with GB used | `Widgets/BuiltIn/SystemResources/SystemResourcesWidget.cs:17-59`, `Win/Apps/AppServices.cs:140-170` | Own island, off for new users: both figures, the last minute of the processor; opens into the five heaviest apps | done, checked on the desktop |
| 71 | Media | Now playing | Cover, title, artist, thin progress bar | `Runtime/Widgets/Media/MediaView.cs`, `Win/Media/GsmtcMediaSessionService.cs` | Cover, title, artist; the edge of the island is the progress | done, checked on the desktop |
| 72 | Media | Controls | Play / pause, next. No previous, no seek, no click to open the app | `Win/Media/GsmtcMediaSessionService.cs:46-48` | Also previous, seek, all players, and a click opens the app | done, previous and seek only tried with test data |
| 73 | Media | Hide when idle | Takes no room without a session (setting) | `Widgets/BuiltIn/Media/MediaWidget.cs:57,126-130` | Always: no music, no island | done, checked on the desktop |
| 74 | Bluetooth | Battery levels | Up to 2 devices inline, else the lowest and "+N" | `Widgets/BuiltIn/BluetoothBattery/BluetoothBatteryWidget.cs:24-130` | Up to 4 devices, lowest first, else 3 and "+N" | done, no device connected tonight |
| 75 | Bluetooth | Warning colours | Amber at or below the threshold, red at or below half of it | `Widgets/BuiltIn/BluetoothBattery/BluetoothBatteryWidget.cs:147-190` | Amber level and figure at 20 % or less, with "Charge it soon", and "Nearly empty" at 10 % | done |
| 76 | Bluetooth | Flyout | List of devices with bars and a refresh button | `Runtime/Widgets/BluetoothBattery/BluetoothBatteryView.cs` | The island opens into a list; it refreshes by itself | done |
| 77 | Bluetooth | Menu | "Compact" toggle, "Refresh" | `Widgets/BuiltIn/BluetoothBattery/BluetoothBatteryWidget.cs:44-45` | "Compact" is gone: the row is always compact. Refreshing is automatic | changed on purpose |
| 78 | Bluetooth | Hide when empty | Takes no room without a device (setting) | `Widgets/BuiltIn/BluetoothBattery/BluetoothBatteryWidget.cs:131-144` | Always | done, checked on the desktop |
| 79 | Widgets | Drag on the bar | 6 DIP threshold, inside its own zone only; Start and Apps are barriers; the tray moves aside | `Runtime/Views/WidgetDragController.cs:33-399` | Any island goes anywhere in the row, neighbours make room | done |
| 80 | Widgets | Snap glow | Two blue lines flash at the drop | `Runtime/Views/WidgetDragController.cs:394-497` | The spring shows where it lands | changed on purpose |
| 81 | Widgets | Flyouts | One at a time, 8 DIP from the edge, closes on outside click, Esc, drag, fullscreen | `Widgets/Hosting/WidgetFlyoutCoordinator.cs:16-179`, `Runtime/Widgets/Hosting/WidgetFlyoutSurface.cs` | Islands open in place, one at a time; click elsewhere, Esc, drag and fullscreen close them | done, checked on the desktop |
| 82 | Widgets | Fault isolation | "Widget error", retries, click to restart | `Widgets/Hosting/WidgetHost.cs:51-58,589` | A provider that panics is caught and restarted; the island says so in words | done |
| 83 | Widgets | Add, remove, on / off, width | Live from the Control Center | `Core/Settings/WidgetInstances.cs:12-41` | Islands on or off, order, their options. No free width: content decides it | changed on purpose |
| 84 | Control Center | Window | 980 × 680, min 760 × 540, one instance, always dark, Mica | `CC/Views/ControlCenterWindow.xaml.cs`, `CC/ControlCenterService.cs` | 920 x 660, min 720 x 520, from 1240 px on a layout of its own, one instance, wears the same colours as the dock. Opens in 0.3 s, gone when closed | done, checked on the desktop |
| 85 | Control Center | Open | Bar menu, or start with `--control-center` | `Runtime/Views/TaskbarWindow.xaml.cs:112`, `App/Program.cs:20` | Right click on any island, or start SuperBar a second time | done, checked on the desktop |
| 86 | Control Center | Footer | "SuperBar Active" / "Paused", version, Exit with confirm | `CC/ViewModels/ControlCenterViewModels.cs:75-79`, `CC/Views/ControlCenterWindow.xaml:874` | Version and Quit are in About | changed on purpose |
| 87 | General | SuperBar is active | Turns the bar off and brings the Windows taskbar back; not saved | `CC/Views/ControlCenterWindow.xaml:36`, `Runtime/TaskbarRuntime.cs:160` | Dropped: "Hide the Windows taskbar" and "Quit" say more clearly what happens | dropped on purpose |
| 88 | General | Hide the Windows taskbar | `hideNativeTaskbar` | `CC/Views/ControlCenterWindow.xaml:50` | In Dock | done, checked on the desktop |
| 89 | General | Start with Windows | `startWithWindows`; disabled in development builds | `CC/ViewModels/ControlCenterViewModels.cs:239` | In Dock; only the installed app may change it | done, not exercised on this PC |
| 90 | General | Show apps pinned to the Windows taskbar | `syncWindowsPins` | `CC/Views/ControlCenterWindow.xaml:78` | In Apps: "Also show apps pinned to the Windows taskbar" | done |
| 91 | General | Reset all settings | With confirm; resets everything, then syncs the Windows pins again | `CC/ViewModels/ControlCenterViewModels.cs:253` | In About, asks once more; your pins stay | changed on purpose |
| 92 | Appearance | Bar height | Slider 32 to 96, step 2 | `CC/Views/ControlCenterWindow.xaml:119` | Three sizes instead of 33: small, medium, large | changed on purpose |
| 93 | Appearance | Background opacity | Slider 0.2 to 1, step 0.01 | `CC/Views/ControlCenterWindow.xaml:133` | Opaque on purpose, see row 6 | dropped on purpose |
| 94 | Appearance | Blur | Toggle | `CC/Views/ControlCenterWindow.xaml:143` | Opaque on purpose, see row 6 | dropped on purpose |
| 95 | Appearance | Corner radius, spacing | Sliders 0 to 24 | `CC/Views/ControlCenterWindow.xaml:156-166` | See row 8 | dropped on purpose |
| 96 | Appearance | Dark theme | Toggle for the bar; the Control Center stays dark | `CC/Views/ControlCenterWindow.xaml:180` | Light, dark or like Windows, for the dock and the Control Center | done, checked on the desktop |
| 97 | Appearance | Accent colour | 6 swatches: `#5B8CFF`, `#8B6CFF`, `#2FBF9B`, `#F2A541`, `#F2545B`, `#E8E8EC`; no free picker | `CC/ViewModels/ControlCenterViewModels.cs:299-556` | From the wallpaper, or any hue and strength you like, plus ready-made ones | done |
| 98 | Layout page | Preview and three zones | Buttons: earlier, later, move to zone; follows live changes | `CC/ViewModels/ControlCenterViewModels.cs:557-855` | The Islands page shows the real islands in their order; "Together" or "Spread out" is in Dock | changed on purpose |
| 99 | Widgets page | List and inspector | On / off, zone, slot width (fixed-width widgets), the widget's own settings | `CC/ViewModels/WidgetsPageViewModels.cs:61-822` | On or off, order, and the options of each island next to it | done, checked on the desktop |
| 100 | Widgets page | Add widget | Catalog; single widgets show "Already on bar" | `CC/ViewModels/WidgetsPageViewModels.cs:329-373` | All islands are listed; switching one on is adding it | changed on purpose |
| 101 | Widgets page | Remove from bar | With confirm; deletes its settings | `CC/ViewModels/WidgetsPageViewModels.cs:176` | Switching it off keeps its options | changed on purpose |
| 102 | Applications page | Pins | Cards with icon, "Missing" mark, Unpin | `CC/ViewModels/ControlCenterViewModels.cs:855-1058` | Tiles with icon and name, drag to order, unpin; a missing file is marked | done |
| 103 | Applications page | Pin application | From the running apps, or browse for an `.exe` | `CC/Views/ControlCenterWindow.xaml.cs:65-130` | "Pin an app" opens a file dialog; running apps are pinned from the dock itself | done |
| 104 | About page | Updates | Check, Download, Restart to update, progress and state text | `CC/ViewModels/ControlCenterViewModels.cs:1059-1244` | Own section, with release notes | done |
| 105 | About page | Data and diagnostics | Paths, open data folder, open log folder | `CC/Views/ControlCenterWindow.xaml:775` | In About: open settings folder, open log folder, import from SuperBar 0.1 again | done |
| 106 | About page | Restore Windows taskbar | Turns `hideNativeTaskbar` off and restores at once; the command can be copied | `CC/ViewModels/ControlCenterViewModels.cs:1119-1242` | "Show it for a moment", "Hide the Windows taskbar" as a switch, and the command written out in About | changed on purpose |
| 107 | Settings | Storage | SQLite, all areas saved on every change, a damaged area falls back alone | `Infra/Persistence/SettingsService.cs:82-122` | One readable JSON file, written atomically; a damaged file is kept aside and defaults are used | done |
| 108 | Settings | Live | Every change applies at once, no restart | `Runtime/TaskbarRuntime.cs:224-253` | Same | done, checked on the desktop |
| 109 | App | Single instance | Mutex `Local\SuperBar.SingleInstance`; the second one exits with code 1 and does nothing else | `App/Program.cs:49-55` | A second start opens the Control Center of the first; the switches still work | done |
| 110 | App | Start with Windows | `HKCU\…\CurrentVersion\Run`, value `SuperBar` = quoted exe path; repaired at start | `Win/Startup/RunKeyStartupRegistration.cs:15-66` | Same Run value; only the installed app may touch it | done, not exercised on this PC |
| 111 | App | Logging | Daily file, 7 kept, 10 MB limit, `--verbose` for debug | `Infra/Logging/LoggingConfiguration.cs:9-23` | Rotating files of 1 MB; no titles, names or tracks in them | done |
| 112 | App | UI errors | Logged; the app keeps running | `App/App.xaml.cs:145-158` | Logged; the island is restarted, the dock stays | done |
| 113 | Install | Installer | Velopack Setup.exe, per user, no admin | `scripts/release.ps1:237` | Same installer type; needs WebView2, which Windows 11 has | done, tested with a test id |
| 114 | Install | Hooks | Restore the taskbar before an update or uninstall; uninstall removes the `Run` value | `App/InstallerHooks.cs:22-59` | Same hooks | done, tested with a test id |
| 115 | Updates | Check | Only when the About page opens (once per run) or by button. **No background check** | `CC/ViewModels/ControlCenterViewModels.cs:1195-1207` | One minute after start, then every six hours; quiet unless you asked | changed on purpose |
| 116 | Updates | Apply | Download with progress, restart into the Control Center; otherwise installed at the next start | `App/VelopackUpdateService.cs:135-167`, `App/Program.cs:27-32` | A small island says "Update ready"; it installs only when you click | done, tested with a test id |

**Does not exist in the old app** (so not a parity gap): bar auto-hide, several bars, top or side position, jump lists, "Close window", middle-click or Shift-click, button progress bars, thumbnail toolbar buttons, Aero Peek, keyboard-language indicator, show-desktop corner, search or task view buttons, volume mixer, keyboard navigation of the previews, translations (the UI is English only).

---

## 5. Known bugs and workarounds

There are no TODO, FIXME or HACK comments in `src/`, `scripts/` or `build/`. The list below comes from reading the code.

### Workarounds to keep, and why

| Workaround | Why | Source |
|---|---|---|
| The bar ignores the shell's answer when it owns the edge | Explorer releases its space late after the switch to auto-hide | `Win/AppBar/AppBarGeometry.cs:28-36` |
| "Verify" does nothing when nothing changed | Our own `ABM_SETPOS` causes the broadcast that triggers it | `Win/AppBar/AppBarService.cs:105-111` |
| Fullscreen is checked against the foreground window | The shell reports the desktop as fullscreen and never takes it back | `Win/AppBar/AppBarService.cs:296-303` |
| Second check that the taskbar is hidden, on each activation | The show hook missed one case after a quick restart | `Win/Taskbar/NativeTaskbarController.cs:157-162` |
| Recovery record is written before the first change | A crash at any point stays repairable | `Win/Taskbar/NativeTaskbarController.cs:74` |
| Flyout state is captured on press, valid 400 ms | The click itself closes the flyout; the key would reopen it | `Win/Apps/ShellCommands.cs:126-201` |
| Enter is only sent once the tray has focus | Otherwise it goes to the user's app | `Win/Apps/ShellCommands.cs:298-303` |
| The bar can take focus (no `WS_EX_NOACTIVATE`) | Text input in flyouts and closing by outside click need it | `Win/Windows/WindowChrome.cs:46` |
| Window styles are enforced in `WM_STYLECHANGING` | The UI framework puts the frame back | `Win/Windows/WindowChrome.cs:145-176` |
| Reading a window icon times out after 50 ms | A hung app would freeze the bar | `Win/Apps/IconProvider.cs:12-30` |
| HICON is converted at once | The app may destroy it after the call | `Win/Shell/TaskbarListHost.cs:137` |
| Bluetooth: containers, not AEP | 30 s against under 100 ms | `Win/Bluetooth/PnpBluetoothBatteryService.cs:20-23` |
| Pin sync: retries, and "partial" reads never unpin | At sign-in Explorer and Store apps are not ready yet | `Runtime/Services/WindowsPinSync.cs:22-25,200` |
| Data is outside the install folder | The installer wipes `%LocalAppData%\SuperBar` | `Infra/AppPaths.cs:17` |
| The preview keeps its old area as "hovered" after a card is closed | The popup shrinks under the mouse and would close | `Runtime/Views/WindowPreviewPopup.cs` |
| Nothing may be drawn over a thumbnail | DWM draws thumbnails above the popup's own content | `Runtime/Views/WindowPreviewPopup.cs` |

### Bugs and limits

| Problem | Detail |
|---|---|
| Tray icons are not hosted | Only the overflow is reachable. Icons the user moved out of the overflow onto the native taskbar cannot be reached at all. |
| Tray overflow depends on key presses | Win+B and Enter with fixed waits. It fails if focus is slow, and does nothing when there are no hidden icons. |
| Volume icon is fake | It never changes. |
| A second start does nothing | It exits without a message. Starting SuperBar again does not open the Control Center. |
| Hard kill (Task Manager) | No handler runs, so auto-hide stays on until the next SuperBar start or `--restore-taskbar`. The sources disagree about the window: the code comment says it stays hidden until then or until Explorer restarts (`NativeTaskbarController.cs:24-27`); the README says it comes back by itself, "verified on Windows 11". Not tested again for this document. Plan for the worse case. |
| Other monitors | Their taskbars switch to auto-hide while SuperBar runs, because the setting is global. |
| No updates in the background | Users who never open About never learn about a new version. |
| Bar too narrow | Buttons are cut off; there is no overflow. |
| Elevated windows | Windows may refuse to minimise or close windows of elevated apps. There is no code for it, and nobody tested it. |
| Settings without UI | `edgePadding`, `monitorMode`, and opacity below 0.2. |
| Drag order of unpinned apps | Lost at exit. |
| Outdated text in the app | Applications page: "Planned: import pins from the Windows taskbar, …" (`ControlCenterWindow.xaml:721`), already done. About: "Foundation milestone." |
| Outdated README | It names previews and drag and drop as features at the top, and as "not implemented yet" further down (also `.lnk` matching). All three exist. |
| Undocumented parts that Windows can break | `Taskband\Favorites` format, `TaskbandHWND`, `GetTaskmanWindow`, `WM_USER+79`, the window classes `ControlCenterWindow` and `TopLevelWindowForOverflowXamlIsland`. |

### Look and behaviour NOT to port

- **WinUI workarounds.** New menu objects on every right-click (a reused one stops reacting to clicks, `TaskbarWindow.xaml.cs:89-91`), `WidgetSlot` re-parenting (`TaskbarControls.cs:433`), manual binding start (`TaskbarWindow.xaml.cs:45-47`), ignoring late `Unloaded` events, the custom acrylic controller, premultiplying icon pixels (`IconCache.cs:119-139`; a browser takes straight alpha).
- **Settings forms generated by reflection** from C# attributes (`WidgetSettingsSchema.cs`). There are four widgets with eight options in total. Write the forms by hand.
- **The widget SDK as a public framework** (attributes, registries, custom editors). Keep only the safety rules in 3.14.
- **Texts:** "Foundation milestone", all "Planned: …" hints, "Slot width".
- **The look of the Control Center:** default Fluent cards, always dark whatever the theme, six fixed accent colours.
- **The static volume icon.** Make it real or leave it out.
- **The silent second start.** Open the Control Center of the running app instead.
- **The three-column layout page** with arrow buttons as the only way to move something across zones.
- **Keep the feel of these:** the drag and drop motion, the preview timing, the running pill and the attention pulse. Their numbers are in section 4.
