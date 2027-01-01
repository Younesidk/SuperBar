//! What the apps island and the UI say to each other.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AppsState {
    /// In dock order.
    pub items: Vec<AppItem>,
    /// Pinned in Windows, hidden here. Only the Control Center shows them.
    pub hidden: Vec<HiddenApp>,
}

/// One app: a pin, or a group of windows that belong together, or both.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AppItem {
    /// Stays the same while the app is pinned or running.
    pub key: String,
    pub name: String,
    /// An `image.localhost` key, or `null` when the app has no icon: show its first letter. A key that ends in
    /// `-white` or `-black` belongs to an icon in only that colour: invert it where it would not be seen.
    pub icon: Option<String>,
    pub pinned: bool,
    /// Empty when the app is not running. In the order they were opened.
    pub windows: Vec<AppWindow>,
    /// The overlay an app put on its taskbar button (unread count and the like): an `image.localhost` key.
    pub badge: Option<String>,
    /// The pinned file is gone.
    pub missing: bool,
    /// There is an exe behind it: "run as administrator" and "open file location" make sense.
    pub has_file: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AppWindow {
    /// The window handle.
    pub id: u32,
    pub title: String,
    /// In front right now.
    pub active: bool,
    pub minimised: bool,
    /// The app asks to be looked at.
    pub attention: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct HiddenApp {
    pub key: String,
    pub name: String,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum AppsIntent {
    /// The plain click: launch, bring to the front, minimise, or go to the next window.
    Click {
        key: String,
    },
    NewWindow {
        key: String,
    },
    RunAsAdmin {
        key: String,
    },
    OpenLocation {
        key: String,
    },
    FocusWindow {
        window: u32,
    },
    CloseWindow {
        window: u32,
    },
    CloseAll {
        key: String,
    },
    /// Also brings back an app that was hidden.
    Pin {
        key: String,
    },
    /// Hides an app that is still pinned in Windows. Never changes the Windows taskbar.
    Unpin {
        key: String,
    },
    /// All keys in their new order.
    Reorder {
        keys: Vec<String>,
    },
    /// What stands on the dock, from left to right, then what is behind "+N". Windows + number counts like this. Only the
    /// page knows it: closed apps make room for running ones.
    Seen {
        keys: Vec<String>,
    },
    /// Opens a file dialog and pins what is picked.
    PinFile,
    /// Live pictures of these windows, exactly there, and no others. An empty list takes them all away.
    /// They lie over the page and do not move with it: take them away before anything moves.
    ShowPreviews {
        previews: Vec<Preview>,
    },
}

/// Where a window is pictured, in physical pixels from the top left corner of the dock window.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Preview {
    pub window: u32,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}
