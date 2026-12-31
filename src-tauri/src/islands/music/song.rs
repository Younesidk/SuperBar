//! Which picture belongs to which song.
//!
//! Browsers send the new title first and the new artwork later, and in between Windows still hands out the previous
//! picture. So the picture of the song before is held back for a moment: a new one replaces it, or it turns out to be
//! right (two songs with the same cover).

use std::time::{Duration, Instant};

use crate::contract::Seed;

const DOUBT: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Song {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
}

impl Song {
    /// The artist often arrives after the title. That is still the same song.
    fn is_same_as(&self, other: &Self) -> bool {
        self.title == other.title
            && match (&self.artist, &other.artist) {
                (Some(a), Some(b)) => a == b,
                _ => true,
            }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Artwork {
    pub key: String,
    pub colour: Option<Seed>,
}

#[derive(Debug, Default)]
pub struct Sleeve {
    pub song: Song,
    pub artwork: Option<Artwork>,
    /// The last picture Windows gave us, whether it was shown or not.
    latest: Option<String>,
    /// The picture of the song before, and until when it is doubtful.
    doubtful: Option<(String, Instant)>,
    held: Option<Artwork>,
}

impl Sleeve {
    /// Takes what Windows reports now. True when another song began.
    pub fn update(&mut self, song: Song, artwork: Option<Artwork>, now: Instant) -> bool {
        let another = !song.is_same_as(&self.song);
        if another {
            let same_album = song.album.is_some() && song.album == self.song.album;
            self.doubtful = self.latest.clone().filter(|_| !same_album).map(|key| (key, now + DOUBT));
            self.artwork = None;
            self.held = None;
        }
        self.song = song;
        // No picture for the same song: apps clear it for a moment before they set it again. Keep what we have.
        if let Some(artwork) = artwork {
            self.latest = Some(artwork.key.clone());
            if self.doubtful.as_ref().is_some_and(|(key, until)| *key == artwork.key && now < *until) {
                self.held = Some(artwork);
            } else {
                self.artwork = Some(artwork);
                self.held = None;
            }
        }
        another
    }

    pub fn due(&self) -> Option<Instant> {
        self.held.as_ref().and(self.doubtful.as_ref()).map(|(_, until)| *until)
    }

    /// No other picture came: the held one is right after all.
    pub fn settle(&mut self, now: Instant) {
        if self.due().is_some_and(|due| due <= now) {
            self.artwork = self.held.take();
            self.doubtful = None;
        }
    }

    pub fn uses(&self, key: &str) -> bool {
        [&self.artwork, &self.held].into_iter().flatten().any(|artwork| artwork.key == key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(title: &str, artist: &str, album: &str) -> Song {
        let some = |text: &str| (!text.is_empty()).then(|| text.to_owned());
        Song { title: title.to_owned(), artist: some(artist), album: some(album) }
    }

    fn picture(key: &str) -> Option<Artwork> {
        Some(Artwork { key: key.to_owned(), colour: None })
    }

    fn shown(sleeve: &Sleeve) -> Option<&str> {
        sleeve.artwork.as_ref().map(|artwork| artwork.key.as_str())
    }

    #[test]
    fn the_previous_picture_never_shows_with_the_new_title() {
        let now = Instant::now();
        let mut sleeve = Sleeve::default();
        assert!(sleeve.update(song("One", "A", ""), picture("one"), now));
        assert_eq!(shown(&sleeve), Some("one"));
        // The title changed, the picture did not yet.
        assert!(sleeve.update(song("Two", "A", ""), picture("one"), now));
        assert_eq!(shown(&sleeve), None);
        assert!(!sleeve.update(song("Two", "A", ""), picture("two"), now));
        assert_eq!(shown(&sleeve), Some("two"));
        assert_eq!(sleeve.due(), None);
    }

    #[test]
    fn skipping_quickly_keeps_the_old_picture_away() {
        let now = Instant::now();
        let mut sleeve = Sleeve::default();
        sleeve.update(song("One", "A", ""), picture("one"), now);
        sleeve.update(song("Two", "A", ""), picture("one"), now);
        sleeve.update(song("Three", "B", ""), None, now);
        sleeve.update(song("Three", "B", ""), picture("one"), now);
        assert_eq!(shown(&sleeve), None);
    }

    #[test]
    fn the_same_cover_is_accepted_after_a_moment_or_at_once_within_an_album() {
        let now = Instant::now();
        let mut sleeve = Sleeve::default();
        sleeve.update(song("One", "A", ""), picture("cover"), now);
        sleeve.update(song("Two", "A", ""), picture("cover"), now);
        let due = sleeve.due().unwrap();
        sleeve.settle(now);
        assert_eq!(shown(&sleeve), None);
        sleeve.settle(due);
        assert_eq!(shown(&sleeve), Some("cover"));

        let mut album = Sleeve::default();
        album.update(song("One", "A", "Album"), picture("cover"), now);
        album.update(song("Two", "A", "Album"), picture("cover"), now);
        assert_eq!(shown(&album), Some("cover"));
    }

    #[test]
    fn a_late_artist_and_a_cleared_picture_change_nothing() {
        let now = Instant::now();
        let mut sleeve = Sleeve::default();
        sleeve.update(song("One", "", ""), picture("one"), now);
        assert!(!sleeve.update(song("One", "A", ""), None, now));
        assert_eq!(shown(&sleeve), Some("one"));
        assert_eq!(sleeve.song.artist.as_deref(), Some("A"));
        assert!(sleeve.update(song("One", "B", ""), None, now));
        assert_eq!(shown(&sleeve), None);
    }
}
