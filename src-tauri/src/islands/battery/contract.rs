//! What the Bluetooth battery island and the UI say to each other.
//!
//! Options: `lowThreshold` (percent, 5 to 40, default 20).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct BatteryState {
    pub phase: BatteryPhase,
    /// Connected devices, lowest battery first, those without a level last.
    pub devices: Vec<BatteryDevice>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum BatteryPhase {
    /// No answer from Windows yet.
    #[default]
    Loading,
    Ready,
    BluetoothOff,
    /// This PC has no Bluetooth.
    Unavailable,
    /// Windows did not answer. It is asked again later.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct BatteryDevice {
    pub id: String,
    pub name: String,
    pub kind: DeviceKind,
    /// Percent. `null` when the device does not report one: say so, never guess.
    pub level: Option<u8>,
    pub low: bool,
    /// True once per device and discharge, from the moment it became low until someone has seen it.
    pub notice: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum DeviceKind {
    Headphones,
    Earbuds,
    Speaker,
    Mouse,
    Keyboard,
    Gamepad,
    Pen,
    Phone,
    Other,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum BatteryIntent {
    /// The card was opened: read the levels now.
    Refresh,
    /// The low-battery notice was seen.
    NoticeSeen { device: String },
}
