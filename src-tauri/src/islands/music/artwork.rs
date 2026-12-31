//! Fetching the picture of a song and getting it ready for the UI.

use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::time::Duration;

use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
use windows::core::{Interface, Result};
use windows_future::IAsyncOperation;

use super::song::Artwork;
use crate::colour::seed_of;
use crate::contract::Seed;
use crate::images::Images;
use crate::islands::common::wait;
use crate::picture;

const PREFIX: &str = "music/";
/// Sharp at the size of the open island on a 200 % display.
const MAX_SIDE: u32 = 600;
/// A cover is far below this. More is a mistake of the player.
const MAX_BYTES: u64 = 12 * 1024 * 1024;
/// The size the colour is taken from, as for the wallpaper.
const COLOUR_SIDE: u32 = 96;
/// Skipping back finds the picture ready, and the UI can still fade out an old one.
const KEPT: usize = 8;
const LIMIT: Duration = Duration::from_secs(1);

/// The pictures that are in `Images` now, newest last.
pub struct Gallery {
    images: Images,
    kept: VecDeque<Artwork>,
}

impl Gallery {
    pub fn new(images: Images) -> Self {
        Self { images, kept: VecDeque::new() }
    }

    /// `None` when there is no readable picture. The song shows without one then.
    pub fn fetch(&mut self, source: &IRandomAccessStreamReference) -> Option<Artwork> {
        let bytes = read(source).map_err(|e| log::debug!("no artwork: {}", e.code())).ok()?;
        self.add(bytes)
    }

    fn add(&mut self, bytes: Vec<u8>) -> Option<Artwork> {
        let mut hasher = DefaultHasher::new();
        bytes.hash(&mut hasher);
        let key = format!("{PREFIX}{:016x}", hasher.finish());
        let artwork = if let Some(at) = self.kept.iter().position(|known| known.key == key) {
            self.kept.remove(at)?
        } else {
            let (file, colour) = prepare(bytes)?;
            self.images.put(&key, file);
            Artwork { key, colour }
        };
        self.kept.push_back(artwork.clone());
        Some(artwork)
    }

    /// Drops old pictures that nobody uses.
    pub fn tidy(&mut self, used: impl Fn(&str) -> bool) {
        while self.kept.len() > KEPT
            && let Some(at) = self.kept.iter().position(|artwork| !used(&artwork.key))
        {
            self.kept.remove(at);
        }
        self.images.retain(PREFIX, |key| self.kept.iter().any(|artwork| artwork.key == key));
    }
}

impl Drop for Gallery {
    fn drop(&mut self) {
        self.images.retain(PREFIX, |_| false);
    }
}

fn read(source: &IRandomAccessStreamReference) -> Result<Vec<u8>> {
    let stream = wait(&source.OpenReadAsync()?, LIMIT)?;
    let size = stream.Size()?;
    if size == 0 || size > MAX_BYTES {
        return Ok(Vec::new());
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let loaded = wait(&reader.LoadAsync(size as u32)?.cast::<IAsyncOperation<u32>>()?, LIMIT)?;
    let mut bytes = vec![0; loaded as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

/// The bytes to serve and the picture's own colour. Small files in a web format stay as they are.
fn prepare(bytes: Vec<u8>) -> Option<(Vec<u8>, Option<Seed>)> {
    // One pixel more than allowed tells a picture that just fits from one that was scaled down.
    let picture = picture::read_bytes(&bytes, MAX_SIDE + 1)
        .map_err(|e| log::debug!("the artwork cannot be decoded: {}", e.code()))
        .ok()?;
    let colour = picture::read_bytes(&bytes, COLOUR_SIDE).ok().and_then(|small| seed_of(&small));
    let fits = picture.width.max(picture.height) <= MAX_SIDE;
    let file = if fits && is_web_format(&bytes) { bytes } else { picture::to_png(&picture).ok()? };
    Some((file, colour))
}

fn is_web_format(bytes: &[u8]) -> bool {
    matches!(
        bytes,
        [0x89, b'P', b'N', b'G', ..]
            | [0xFF, 0xD8, 0xFF, ..]
            | [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..]
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::{ComThread, Picture};

    fn png(side: u32, bgra: [u8; 4]) -> Vec<u8> {
        let picture = Picture { width: side, height: side, bgra: bgra.repeat((side * side) as usize) };
        picture::to_png(&picture).unwrap()
    }

    #[test]
    fn small_pictures_stay_and_large_ones_are_scaled() {
        let _com = ComThread::new();
        let small = png(MAX_SIDE, [30, 60, 220, 255]);
        let (file, colour) = prepare(small.clone()).unwrap();
        assert_eq!(file, small);
        assert!(colour.is_some_and(|seed| seed.chroma > 0.1));
        let (file, _) = prepare(png(900, [30, 60, 220, 255])).unwrap();
        assert_eq!(picture::read_bytes(&file, 2000).unwrap().width, MAX_SIDE + 1);
        assert!(prepare(b"not a picture".to_vec()).is_none());
        assert!(prepare(Vec::new()).is_none());
    }

    #[test]
    fn the_same_bytes_are_one_picture_and_old_ones_go() {
        let _com = ComThread::new();
        let images = Images::default();
        let mut gallery = Gallery::new(images.clone());
        let first = gallery.add(png(4, [1, 2, 3, 255])).unwrap();
        assert_eq!(gallery.add(png(4, [1, 2, 3, 255])).unwrap(), first);
        assert_eq!(gallery.kept.len(), 1);
        let others: Vec<_> = (10..30).map(|n| gallery.add(png(4, [n, 2, 3, 255])).unwrap()).collect();
        gallery.tidy(|key| key == first.key);
        assert_eq!(gallery.kept.len(), KEPT);
        assert!(images.contains(&first.key) && images.contains(&others[19].key) && !images.contains(&others[0].key));
        drop(gallery);
        assert!(!images.contains(&first.key));
    }
}
