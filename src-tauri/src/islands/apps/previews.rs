//! Live pictures of windows. Windows itself draws them onto the dock window, over the page: the page only says where.
//! They cost us nothing while they are there, and nothing exists while nobody looks.

use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HWND, RECT, SIZE};
use windows::Win32::Graphics::Dwm::{
    DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_VISIBLE, DwmQueryThumbnailSourceSize,
    DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
};
use windows::core::Result;

use super::super::common::{Inbox, Next, Worker};
use super::contract::Preview;

const FADE: Duration = Duration::from_millis(110);
const FRAME: Duration = Duration::from_millis(12);

pub struct Previews {
    worker: Option<Worker<Vec<Preview>>>,
}

impl Previews {
    pub const fn new() -> Self {
        Self { worker: None }
    }

    /// Shows exactly these. `dock` is the window the page lives in.
    pub fn show(&mut self, dock: HWND, previews: Vec<Preview>) {
        if self.worker.is_none() && previews.is_empty() {
            return;
        }
        let dock = dock.0 as isize;
        let worker = self.worker.get_or_insert_with(|| Worker::start("previews", move |inbox, _| run(inbox, dock)));
        worker.send(previews);
    }

    /// Takes them all away, without waiting.
    pub fn clear(&self) {
        if let Some(worker) = &self.worker {
            worker.send(Vec::new());
        }
    }

    /// Takes them all away and ends the thread.
    pub fn stop(&mut self) {
        self.worker = None;
    }
}

fn run(inbox: &Inbox<Vec<Preview>>, dock: isize) {
    let dock = HWND(dock as *mut _);
    let mut shown: Vec<Thumbnail> = Vec::new();
    loop {
        let fading = shown.iter().any(|thumbnail| thumbnail.opacity() < u8::MAX);
        match inbox.next(fading.then(|| Instant::now() + FRAME)) {
            Next::Stop => return,
            Next::Message(wanted) => {
                shown.retain(|thumbnail| wanted.iter().any(|preview| preview.window == thumbnail.window));
                for preview in wanted {
                    match shown.iter_mut().find(|thumbnail| thumbnail.window == preview.window) {
                        Some(thumbnail) => thumbnail.place = area(&preview),
                        None => match Thumbnail::new(dock, &preview) {
                            Ok(thumbnail) => shown.push(thumbnail),
                            // The page shows the app's icon in this place already.
                            Err(e) => log::debug!("no preview for a window: {}", e.code()),
                        },
                    }
                }
            }
            Next::Due => {}
        }
        for thumbnail in &shown {
            thumbnail.draw();
        }
    }
}

struct Thumbnail {
    /// The registration with the desktop's compositor.
    handle: isize,
    window: u32,
    place: RECT,
    since: Instant,
}

impl Thumbnail {
    fn new(dock: HWND, preview: &Preview) -> Result<Self> {
        let window = HWND(preview.window as usize as *mut _);
        // SAFETY: no pointers; a window that is gone gives an error.
        let handle = unsafe { DwmRegisterThumbnail(dock, window) }?;
        Ok(Self { handle, window: preview.window, place: area(preview), since: Instant::now() })
    }

    fn opacity(&self) -> u8 {
        let part = self.since.elapsed().as_secs_f64() / FADE.as_secs_f64();
        (part.min(1.0) * f64::from(u8::MAX)) as u8
    }

    fn draw(&self) {
        // SAFETY: a registration we hold.
        let Ok(size) = (unsafe { DwmQueryThumbnailSourceSize(self.handle) }) else { return };
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY,
            rcDestination: fit(size, self.place),
            opacity: self.opacity(),
            fVisible: true.into(),
            ..DWM_THUMBNAIL_PROPERTIES::default()
        };
        // SAFETY: a registration we hold and a structure that outlives the call.
        let _ = unsafe { DwmUpdateThumbnailProperties(self.handle, &properties) };
    }
}

impl Drop for Thumbnail {
    fn drop(&mut self) {
        // SAFETY: registered by us and given back once.
        let _ = unsafe { DwmUnregisterThumbnail(self.handle) };
    }
}

fn area(preview: &Preview) -> RECT {
    RECT {
        left: preview.x,
        top: preview.y,
        right: preview.x.saturating_add(preview.width.max(0)),
        bottom: preview.y.saturating_add(preview.height.max(0)),
    }
}

/// The largest place inside `place` with the window's own proportions, in the middle, never larger than the window.
fn fit(size: SIZE, place: RECT) -> RECT {
    let (width, height) = (place.right - place.left, place.bottom - place.top);
    if size.cx <= 0 || size.cy <= 0 {
        return place;
    }
    let scale = (f64::from(width) / f64::from(size.cx)).min(f64::from(height) / f64::from(size.cy)).min(1.0);
    let (w, h) = ((f64::from(size.cx) * scale).round() as i32, (f64::from(size.cy) * scale).round() as i32);
    let (left, top) = (place.left + (width - w) / 2, place.top + (height - h) / 2);
    RECT { left, top, right: left + w, bottom: top + h }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_preview_keeps_the_proportions_of_its_window() {
        let place = RECT { left: 100, top: 50, right: 300, bottom: 150 };
        let at = |cx, cy| {
            let r = fit(SIZE { cx, cy }, place);
            (r.left, r.top, r.right - r.left, r.bottom - r.top)
        };
        assert_eq!(at(2000, 1000), (100, 50, 200, 100));
        assert_eq!(at(1000, 1000), (150, 50, 100, 100));
        assert_eq!(at(2000, 500), (100, 75, 200, 50));
        assert_eq!(at(100, 40), (150, 80, 100, 40), "a small window is not blown up");
        assert_eq!(at(0, 0), (100, 50, 200, 100));
    }
}
