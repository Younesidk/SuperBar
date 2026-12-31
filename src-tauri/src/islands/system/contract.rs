//! What the system island and the UI say to each other. The clock itself runs in the UI.
//!
//! Options (read by the UI only): `showSeconds` (bool, default false), `showDate` (bool, default true),
//! `clock` (`system`, `12h`, `24h`; default `system`).

use serde::{Deserialize, Serialize};

/// `null` always means "this PC does not have it" or "Windows does not say". The UI then leaves it out.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SystemState {
    pub network: Network,
    pub wifi: Option<Switch>,
    pub bluetooth: Option<Switch>,
    pub volume: Option<Volume>,
    pub outputs: Vec<AudioOutput>,
    /// Percent, of the built-in display.
    pub brightness: Option<u8>,
    pub power: Option<Power>,
    /// Whether Windows holds notifications back. Read only: Windows has no public switch for it.
    pub do_not_disturb: Option<bool>,
    pub region: Region,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Network {
    pub kind: NetworkKind,
    /// The Wi-Fi name or the adapter's.
    pub name: Option<String>,
    /// 1 to 4, for Wi-Fi and cellular.
    pub bars: Option<u8>,
    pub internet: bool,
    /// The VPN the traffic goes through.
    pub vpn: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum NetworkKind {
    #[default]
    Offline,
    Ethernet,
    Wifi,
    Cellular,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Switch {
    pub on: bool,
    /// False when Windows will not let apps change it: the UI opens the settings page instead.
    pub can_change: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Volume {
    /// Percent.
    pub level: u8,
    pub muted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct AudioOutput {
    pub id: String,
    pub name: String,
    pub kind: OutputKind,
    /// The one that plays now.
    pub current: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum OutputKind {
    Speakers,
    Headphones,
    Display,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Power {
    /// Percent.
    pub level: u8,
    pub charging: bool,
    pub plugged_in: bool,
    pub saver: bool,
    /// Until empty, or until full while charging. `null` while Windows is still estimating.
    pub minutes_left: Option<u32>,
}

/// How this user writes dates and times.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Region {
    /// A BCP 47 name such as `en-GB`.
    pub locale: String,
    pub hour12: bool,
}

impl Default for Region {
    fn default() -> Self {
        Self { locale: "en-GB".to_owned(), hour12: false }
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[allow(clippy::enum_variant_names)] // They read well in the UI: { type: "setVolume" }.
pub enum SystemIntent {
    /// Percent. Unmutes as well.
    SetVolume {
        level: u8,
    },
    SetMuted {
        muted: bool,
    },
    SetOutput {
        id: String,
    },
    SetBrightness {
        level: u8,
    },
    SetWifi {
        on: bool,
    },
    SetBluetooth {
        on: bool,
    },
}
