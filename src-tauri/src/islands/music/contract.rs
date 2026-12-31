//! What the music island and the UI say to each other.

use serde::{Deserialize, Serialize};

use crate::contract::Seed;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct MusicState {
    /// Empty means: no island. Only sessions with something to show are listed.
    pub sessions: Vec<MusicSession>,
    /// The session the island shows. Always one of `sessions` when there are any.
    pub current: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct MusicSession {
    pub id: String,
    /// The app that plays, by its display name.
    pub app: String,
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    /// An `image.localhost` key.
    pub artwork: Option<String>,
    /// The artwork's own colour, for one accent. `null` for grey artwork.
    pub colour: Option<Seed>,
    pub playing: bool,
    pub can_play_pause: bool,
    pub can_next: bool,
    pub can_previous: bool,
    pub can_seek: bool,
    /// `null` when the app does not report one (many live streams).
    pub timeline: Option<Timeline>,
}

/// Where playback was at one moment. The UI adds the time that has passed since; nothing is sent while a song simply
/// goes on.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Timeline {
    /// Seconds.
    pub position: f64,
    /// Seconds.
    pub duration: f64,
    /// Milliseconds since 1970.
    #[cfg_attr(test, ts(type = "number"))]
    pub measured_at: u64,
    /// Seconds of music per second. 1 for normal playback.
    pub rate: f64,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum MusicIntent {
    PlayPause {
        session: String,
    },
    Next {
        session: String,
    },
    Previous {
        session: String,
    },
    /// Seconds.
    Seek {
        session: String,
        position: f64,
    },
    /// Shows this session from now on, until it ends.
    Select {
        session: String,
    },
    /// Brings the player to the front.
    OpenApp {
        session: String,
    },
}
