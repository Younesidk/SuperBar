//! Everything that crosses between Rust and the UI. Rust owns the state; the UI renders it and sends intents.
//!
//! `cargo test` turns these types into TypeScript (`ui/src/lib/contract/`), so the two sides cannot drift.
//! An island's own state and intents live in its folder and travel here as JSON (`IslandState::data`), which keeps
//! this file unchanged when an island is added.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};

/// The one event the UI listens to. Its payload is a `StateMessage`.
pub const STATE_EVENT: &str = "state";

/// One changed piece of state. A snapshot is simply the latest message of every topic.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "topic", content = "value", rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum StateMessage {
    Settings(Settings),
    Theme(ThemeState),
    Dock(DockState),
    Update(UpdateState),
    Island(IslandState),
    /// Something that happened, not something that is. Never part of a snapshot.
    Signal(Signal),
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct IslandState {
    pub id: String,
    /// The island's own state type. `null` until its provider has something to say.
    #[cfg_attr(test, ts(type = "unknown"))]
    pub data: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum Signal {
    /// Esc was pressed while an island was open.
    Escape,
    /// The mouse went down outside the dock while an island was open.
    ClickOutside,
    /// The keyboard shortcut for the dock was pressed: the dock now has focus.
    KeyboardFocus,
    /// The dock lost the keyboard focus it had.
    FocusLost,
}

// ----- Dock ----------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct DockState {
    /// Size of the dock's own window in CSS pixels: the full monitor width, and room for the tallest card.
    pub width: f64,
    pub height: f64,
    pub scale: f64,
    /// Height of the native Windows taskbar on this monitor, in CSS pixels at the monitor's own scaling (zoom 1).
    pub taskbar_height: f64,
    /// Nothing should move, tick or load while this is true: a fullscreen app is in front, or the PC is locked.
    pub suspended: bool,
    /// False while the Windows taskbar is visible as well.
    pub replaces_taskbar: bool,
}

/// A rectangle in CSS pixels, relative to the dock window.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum DockIntent {
    /// The first frame is painted: the window may be shown.
    Ready,
    /// The parts of the window that exist for the mouse and the eye. Everything else is desktop.
    SetRegion {
        rects: Vec<Rect>,
    },
    /// How much of the bottom edge maximised windows must leave free, in CSS pixels. 0 frees it.
    Reserve {
        height: f64,
    },
    /// An island opened or closed. While one is open, Esc and outside clicks are reported as signals.
    SetOpen {
        open: bool,
    },
    /// A text field needs the keyboard (true) or is done with it (false).
    SetTyping {
        typing: bool,
    },
    OpenStart,
    OpenQuickSettings,
    OpenNotifications,
    /// The hidden tray icons, in Windows' own flyout. `x` is where to centre it, in CSS pixels.
    OpenTray {
        x: f64,
    },
    /// Shows the Windows taskbar until something else gets the focus.
    PeekTaskbar,
    OpenTaskManager,
    OpenControlCenter {
        section: Option<String>,
    },
    /// A page of the Windows Settings app, without the `ms-settings:` prefix.
    OpenWindowsSettings {
        page: String,
    },
    Quit,
}

// ----- Theme ---------------------------------------------------------------------------------------------------

/// The colour everything is derived from, in OKLCH terms.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Seed {
    /// 0 to 360.
    pub hue: f64,
    /// 0 (grey) to about 0.3.
    pub chroma: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ThemeState {
    /// Taken from the wallpaper. `null` when the wallpaper is grey or cannot be read: use the fallback colour.
    pub wallpaper: Option<Seed>,
    /// How much of the wallpaper has a colour at all, 0 to 1. Little: the card stays nearly grey, only accents are
    /// colourful.
    pub coloured: f64,
    /// Whether Windows itself (taskbar, Start) is dark.
    pub windows_dark: bool,
}

// ----- Settings ------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Settings {
    pub schema: u32,
    pub appearance: Appearance,
    pub dock: DockSettings,
    /// In dock order, left to right.
    pub islands: Vec<IslandSettings>,
    pub apps: AppsSettings,
    pub updates: UpdateSettings,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Appearance {
    pub mode: Mode,
    pub colour: Colour,
    pub size: DockSize,
    /// The shape of the dock: the name of a folder in `ui/src/themes`. Only the page knows which there are, and it shows
    /// Islands for any other.
    #[serde(deserialize_with = "or_default_theme")]
    pub theme: String,
    /// What was chosen for the themes' own options, by theme.
    #[serde(deserialize_with = "or_default")]
    #[cfg_attr(test, ts(type = "Record<string, Record<string, unknown> | undefined>"))]
    pub theme_options: Map<String, Value>,
}

/// What everyone has who never chose.
pub const DEFAULT_THEME: &str = "islands";

/// Themes whose total height is locked to the native Windows taskbar and never scaled by Small/Large.
const FIXED_SIZE_THEMES: [&str; 1] = ["ledge"];

impl Appearance {
    /// The zoom factor applied to the dock window. Taskbar-height themes always stay at 1.0.
    pub fn effective_zoom(&self) -> f64 {
        if FIXED_SIZE_THEMES.contains(&self.theme.as_str()) { 1.0 } else { self.size.zoom() }
    }
}

/// A theme that cannot be understood costs the theme, not all the other settings.
fn or_default_theme<'de, D: Deserializer<'de>>(from: D) -> Result<String, D::Error> {
    let name = Value::deserialize(from)?;
    let name = name.as_str().unwrap_or_default().trim();
    let known = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
    let valid = (1..=40).contains(&name.len()) && name.chars().all(known);
    Ok(if valid { name } else { DEFAULT_THEME }.to_owned())
}

fn or_default<'de, D: Deserializer<'de>, T: Default + DeserializeOwned>(from: D) -> Result<T, D::Error> {
    Ok(serde_json::from_value(Value::deserialize(from)?).unwrap_or_default())
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum Mode {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "source", rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum Colour {
    #[default]
    Wallpaper,
    Manual(Seed),
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum DockSize {
    Small,
    #[default]
    Medium,
    Large,
}

impl DockSize {
    /// The dock's page is zoomed as a whole, so nothing in it has to know about sizes.
    pub fn zoom(self) -> f64 {
        match self {
            Self::Small => 0.9,
            Self::Medium => 1.0,
            Self::Large => 1.2,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum Arrangement {
    /// All islands together in the middle.
    #[default]
    Centre,
    /// Apps on the left, everything after them on the right.
    Spread,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct DockSettings {
    pub arrangement: Arrangement,
    pub hide_taskbar: bool,
    pub auto_hide: bool,
    pub start_with_windows: bool,
    /// Ctrl + Alt + D moves the keyboard focus to the dock.
    pub keyboard_shortcut: bool,
    /// Windows + number opens the app at that position on the dock.
    pub number_keys: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct IslandSettings {
    pub id: String,
    pub enabled: bool,
    /// The island's own options. Each island documents its keys in its folder.
    #[serde(default)]
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub options: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AppsSettings {
    /// In dock order.
    pub pins: Vec<Pin>,
    /// Also show what is pinned to the Windows taskbar, and follow changes there.
    pub follow_windows_pins: bool,
}

/// The same facts the 0.1 app stored, so an import loses nothing.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Pin {
    pub id: String,
    pub name: String,
    /// An exe, a file, or `shell:AppsFolder\<app id>`.
    pub path: String,
    pub arguments: Option<String>,
    pub working_directory: Option<String>,
    pub app_id: Option<String>,
    /// The `.lnk` Windows keeps for the pin.
    pub shortcut: Option<String>,
    pub pinned_in_windows: bool,
    pub pinned_here: bool,
    /// Unpinned here, still pinned in Windows.
    pub hidden: bool,
    pub windows_order: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct UpdateSettings {
    pub check_automatically: bool,
}

/// Applied at once and saved. There is no "save" anywhere.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum SettingsIntent {
    SetAppearance {
        appearance: Appearance,
    },
    SetDock {
        dock: DockSettings,
    },
    SetUpdates {
        updates: UpdateSettings,
    },
    /// Every island id in its new order. Unknown ids are ignored, missing ones keep their place at the end.
    SetIslandOrder {
        order: Vec<String>,
    },
    SetIslandEnabled {
        id: String,
        enabled: bool,
    },
    SetIslandOption {
        id: String,
        key: String,
        #[cfg_attr(test, ts(type = "unknown"))]
        value: Value,
    },
    SetFollowWindowsPins {
        follow: bool,
    },
    /// Reads the 0.1 app's settings again and replaces the current ones with them.
    ImportLegacy,
    Reset,
    OpenDataFolder,
    OpenLogFolder,
}

// ----- Updates -------------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct UpdateState {
    pub current_version: String,
    pub phase: UpdatePhase,
    /// Milliseconds since 1970, of the last check that got an answer.
    #[cfg_attr(test, ts(type = "number | null"))]
    pub last_checked: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "name", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum UpdatePhase {
    /// Running from a folder, not from an installation: there is nothing to update.
    NotInstalled,
    Idle,
    Checking,
    UpToDate,
    Available {
        version: String,
        notes: Option<String>,
    },
    Downloading {
        version: String,
        notes: Option<String>,
        percent: u8,
    },
    /// Downloaded. Installs when the user says so.
    Ready {
        version: String,
        notes: Option<String>,
    },
    Failed {
        message: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum UpdateIntent {
    Check,
    Download,
    RestartAndInstall,
}

// ----- Defaults ------------------------------------------------------------------------------------------------

pub const SCHEMA: u32 = 1;

/// The islands a new installation starts with, left to right.
pub const DEFAULT_ISLANDS: [&str; 5] = ["apps", "music", "battery", "load", "system"];
/// Useful to some, noise to others: these wait in the Control Center.
const OFF_AT_FIRST: [&str; 1] = ["load"];

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema: SCHEMA,
            appearance: Appearance::default(),
            dock: DockSettings::default(),
            islands: DEFAULT_ISLANDS.into_iter().map(IslandSettings::new).collect(),
            apps: AppsSettings::default(),
            updates: UpdateSettings::default(),
        }
    }
}

impl IslandSettings {
    pub fn new(id: &str) -> Self {
        Self { id: id.to_owned(), enabled: !OFF_AT_FIRST.contains(&id), options: Map::new() }
    }
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            mode: Mode::System,
            colour: Colour::Wallpaper,
            size: DockSize::Medium,
            theme: DEFAULT_THEME.to_owned(),
            theme_options: Map::new(),
        }
    }
}

impl Default for DockSettings {
    fn default() -> Self {
        Self {
            arrangement: Arrangement::Centre,
            hide_taskbar: true,
            auto_hide: false,
            start_with_windows: false,
            keyboard_shortcut: true,
            number_keys: true,
        }
    }
}

impl Default for AppsSettings {
    fn default() -> Self {
        Self { pins: Vec::new(), follow_windows_pins: true }
    }
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self { check_automatically: true }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_size_themes_ignore_small_and_large_zoom() {
        let mut appearance = Appearance { size: DockSize::Large, ..Appearance::default() };
        assert!((appearance.effective_zoom() - 1.2).abs() < f64::EPSILON);
        appearance.theme = "ledge".into();
        assert!((appearance.effective_zoom() - 1.0).abs() < f64::EPSILON);
        appearance.size = DockSize::Small;
        assert!((appearance.effective_zoom() - 1.0).abs() < f64::EPSILON);
        appearance.theme = "islands".into();
        assert!((appearance.effective_zoom() - 0.9).abs() < f64::EPSILON);
    }
}
