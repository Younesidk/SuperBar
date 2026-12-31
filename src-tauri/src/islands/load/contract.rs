//! What the load island and the UI say to each other.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct LoadState {
    /// Percent, over the time since the last reading. `null` until there are two readings.
    pub processor: Option<u8>,
    /// The last readings in percent, oldest first, at most 40.
    pub history: Vec<u8>,
    /// Percent of the memory that is in use.
    pub memory: u8,
    /// In MB.
    pub memory_used: u32,
    pub memory_total: u32,
    /// The apps that use the most memory. Only read while someone looks, otherwise empty.
    pub heaviest: Vec<HeavyApp>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct HeavyApp {
    pub name: String,
    /// In MB, all of its processes together.
    pub memory: u32,
    /// Percent of the whole processor.
    pub processor: u8,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum LoadIntent {
    /// The card is open (true): read more, and more often.
    Watch { on: bool },
}
