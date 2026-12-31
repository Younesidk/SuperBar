//! Finds the name and the icon of an app. Slow work (up to half a second for a Store app), so it runs on a few
//! threads that only exist while there is something to do.

use std::collections::VecDeque;
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;

use crate::contract::Pin;
use crate::picture::{Picture, read_bytes, to_png};

use super::desktop;
use super::icons::{self, ShellItem};
use super::identity::{self, apps_folder_path, expand, filled, is_exe, is_full_path, is_packaged_id};
use super::launch::file_name_for_people;
use super::rules::Window;
use super::sta;
use super::taskband::is_missing;

const THREADS: usize = 4;

/// What an app's look is read from. When this changes, it is read again.
#[derive(Debug, Clone, Default)]
pub struct Source {
    pinned: bool,
    shortcut: Option<String>,
    app_id: Option<String>,
    package: Option<String>,
    path: Option<String>,
    icon_file: Option<String>,
    name: Option<String>,
    window: isize,
}

/// A second window of the same app does not change its look, so the window itself does not count.
impl PartialEq for Source {
    fn eq(&self, other: &Self) -> bool {
        self.pinned == other.pinned
            && self.shortcut == other.shortcut
            && self.app_id == other.app_id
            && self.package == other.package
            && self.path == other.path
            && self.icon_file == other.icon_file
            && self.name == other.name
    }
}

impl Source {
    pub fn is_pin(&self) -> bool {
        self.pinned
    }

    pub fn has_app_id(&self) -> bool {
        self.app_id.is_some() || self.package.is_some()
    }

    pub fn of_pin(pin: &Pin) -> Self {
        let listed = identity::apps_folder_id(&pin.path);
        Self {
            pinned: true,
            shortcut: filled(pin.shortcut.as_ref()).map(str::to_owned),
            app_id: listed.or(filled(pin.app_id.as_ref()).filter(|id| is_packaged_id(id))).map(str::to_owned),
            path: listed.is_none().then(|| pin.path.clone()),
            ..Self::default()
        }
    }

    pub fn of_window(window: &Window) -> Self {
        Self {
            app_id: filled(window.own_id.as_ref()).map(str::to_owned),
            package: window.package.clone(),
            path: window.path.clone().filter(|path| !identity::is_frame_host(path)),
            icon_file: window.relaunch.icon.clone(),
            name: window.relaunch.name.clone(),
            window: window.id,
            ..Self::default()
        }
    }
}

/// The answer.
#[derive(Default)]
pub struct Found {
    pub name: Option<String>,
    /// PNG.
    pub icon: Option<Vec<u8>>,
    pub missing: bool,
    pub from_window: bool,
}

pub struct Job {
    pub key: String,
    pub source: Source,
    /// Where to keep the icon for the next start.
    pub cache: Option<PathBuf>,
}

type Report = Box<dyn Fn(Job, Found) + Send + Sync>;

struct Shared {
    queue: Mutex<Queue>,
    report: Report,
}

#[derive(Default)]
struct Queue {
    jobs: VecDeque<Job>,
    working: usize,
    paused: bool,
    threads: Vec<JoinHandle<()>>,
}

pub struct Loader(Arc<Shared>);

impl Loader {
    pub fn new(report: impl Fn(Job, Found) + Send + Sync + 'static) -> Self {
        Self(Arc::new(Shared { queue: Mutex::default(), report: Box::new(report) }))
    }

    pub fn push(&self, job: Job) {
        let mut queue = self.0.lock();
        // An older question about the same app is out of date.
        queue.jobs.retain(|waiting| waiting.key != job.key);
        queue.jobs.push_back(job);
        self.wake(&mut queue);
    }

    pub fn pause(&self, paused: bool) {
        let mut queue = self.0.lock();
        queue.paused = paused;
        self.wake(&mut queue);
    }

    fn wake(&self, queue: &mut Queue) {
        queue.threads.retain(|thread| !thread.is_finished());
        let more = if queue.paused { 0 } else { THREADS.saturating_sub(queue.working).min(queue.jobs.len()) };
        for _ in 0..more {
            let shared = self.0.clone();
            match sta::spawn("apps-icons", move || shared.work()) {
                Ok(thread) => {
                    queue.working += 1;
                    queue.threads.push(thread);
                }
                Err(e) => {
                    log::error!("icons cannot be loaded: {e}");
                    return;
                }
            }
        }
    }
}

impl Drop for Loader {
    fn drop(&mut self) {
        let threads = {
            let mut queue = self.0.lock();
            queue.jobs.clear();
            std::mem::take(&mut queue.threads)
        };
        for thread in threads {
            sta::join_soon(thread, Duration::from_millis(500));
        }
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn work(&self) {
        loop {
            let job = {
                let mut queue = self.lock();
                match if queue.paused { None } else { queue.jobs.pop_front() } {
                    Some(job) => job,
                    None => {
                        queue.working -= 1;
                        return;
                    }
                }
            };
            // One broken icon handler must not end the thread, or `working` would never go down again.
            let found = std::panic::catch_unwind(|| find(&job.source)).unwrap_or_default();
            if let (Some(file), Some(png)) = (&job.cache, &found.icon) {
                remember(file, png);
            }
            (self.report)(job, found);
        }
    }
}

pub fn hash_name(value: impl Hash) -> String {
    let mut hasher = DefaultHasher::new();
    value.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// The end of an image's key: says that the icon is only white or only black, so the page can turn it around where it
/// would vanish. Windows does the same with a second file, but only Store apps have one.
pub fn tone_of(png: &[u8]) -> &'static str {
    read_bytes(png, 32).map_or("", |picture| tone(&picture))
}

fn tone(picture: &Picture) -> &'static str {
    let (mut all, mut white, mut black) = (0, 0, 0);
    for pixel in picture.bgra.chunks_exact(4).filter(|pixel| pixel[3] > 128) {
        let (low, high) = (pixel[0].min(pixel[1]).min(pixel[2]), pixel[0].max(pixel[1]).max(pixel[2]));
        all += 1;
        white += u32::from(low > 205);
        black += u32::from(high < 60);
    }
    match all / 50 {
        _ if all == 0 => "",
        few if all - white <= few => "-white",
        few if all - black <= few => "-black",
        _ => "",
    }
}

pub fn cache_file(folder: &Path, key: &str) -> PathBuf {
    folder.join(hash_name(key)).with_extension("png")
}

fn remember(file: &Path, png: &[u8]) {
    if fs::read(file).is_ok_and(|known| known == png) {
        return;
    }
    let result = file.parent().map_or(Ok(()), fs::create_dir_all).and_then(|()| fs::write(file, png));
    if let Err(e) = result {
        log::warn!("an icon could not be kept for the next start: {}", e.kind());
    }
}

/// Deletes the icons of apps that are not pinned any more.
pub fn forget_others(folder: &Path, keep: &[PathBuf]) {
    for file in fs::read_dir(folder).into_iter().flatten().flatten().map(|file| file.path()) {
        if file.extension().is_some_and(|end| end == "png") && !keep.contains(&file) {
            let _ = fs::remove_file(file);
        }
    }
}

/// Needs a thread from `sta`.
pub fn find(source: &Source) -> Found {
    let (picture, mut found) = if source.pinned { find_pin(source) } else { find_window(source) };
    found.icon = picture.map(tighten).and_then(|picture| {
        to_png(&picture).map_err(|e| log::warn!("an icon could not be written as PNG: {}", e.code())).ok()
    });
    found
}

fn listed(app_id: Option<&String>) -> Option<ShellItem> {
    ShellItem::open(&apps_folder_path(app_id?)).ok()
}

fn find_pin(source: &Source) -> (Option<Picture>, Found) {
    let shortcut = source.shortcut.as_deref().filter(|path| Path::new(path).exists());
    let app = listed(source.app_id.as_ref());
    let path = source.path.as_deref().map(expand);
    let missing = match &path {
        Some(path) => is_missing(path),
        None => app.is_none(),
    };
    let picture = shortcut
        .and_then(|path| ShellItem::open(path).ok())
        .and_then(|item| item.picture())
        .or_else(|| app.and_then(|item| item.picture()))
        .or_else(|| path.and_then(|path| from_path(&path)));
    (picture, Found { missing, ..Found::default() })
}

fn from_path(path: &str) -> Option<Picture> {
    // Without this check the shell answers with the plain "some program" picture.
    if is_exe(path) && icons::count(path) == 0 {
        return None;
    }
    ShellItem::open(path).ok()?.picture()
}

fn find_window(source: &Source) -> (Option<Picture>, Found) {
    let window = || (icons::from_window(desktop::handle(source.window)), true);
    let path = source.path.as_deref();
    let app = listed(source.app_id.as_ref()).or_else(|| listed(source.package.as_ref()));
    let is_web_app = source.app_id.as_deref().is_some_and(identity::is_web_app);
    // Programs that run somebody else's app have the wrong name and icon, and so has a browser for its web apps.
    let speaks_for_itself = !is_web_app && !path.is_some_and(identity::is_host);
    let own_name = source.name.as_deref().and_then(plain_text);
    let name = app.as_ref().and_then(ShellItem::name).or(own_name).or_else(|| {
        // Store apps are in a folder that nobody may read.
        path.filter(|path| speaks_for_itself && is_full_path(path)).and_then(file_name_for_people)
    });
    let (picture, from_window) = app
        .and_then(|item| item.picture())
        .or_else(|| source.icon_file.as_deref().and_then(from_resource))
        .or_else(|| path.filter(|_| speaks_for_itself).and_then(from_path))
        .map_or_else(window, |picture| (Some(picture), false));
    (picture, Found { name, from_window, ..Found::default() })
}

/// `C:\...\app.ico,0`. A negative number is a resource id.
fn from_resource(text: &str) -> Option<Picture> {
    let (path, index) = match text.rsplit_once(',') {
        Some((path, index)) if index.trim().parse::<i32>().is_ok() => (path, index.trim().parse().unwrap_or(0)),
        _ => (text, 0),
    };
    icons::from_file(&expand(path.trim().trim_matches('"')), index)
}

/// `@file,-id` would have to be looked up in another program. No app that matters here does that.
fn plain_text(name: &str) -> Option<String> {
    (!name.starts_with('@')).then(|| name.trim().to_owned()).filter(|name| !name.is_empty())
}

/// Programs without a large icon: the shell puts the small one into the middle of a large, empty frame. The small one
/// alone is better.
fn tighten(picture: Picture) -> Picture {
    const FRAME: u32 = 3;
    const SMALL: u32 = 64;
    let (width, height) = (picture.width, picture.height);
    if width < 128 || height < 128 {
        return picture;
    }
    let (mut left, mut top, mut right, mut bottom) = (width, height, 0, 0);
    for y in FRAME..height - FRAME {
        for x in FRAME..width - FRAME {
            if picture.bgra[((y * width + x) * 4 + 3) as usize] > 8 {
                (left, right) = (left.min(x), right.max(x + 1));
                (top, bottom) = (top.min(y), bottom.max(y + 1));
            }
        }
    }
    let content = right.saturating_sub(left).max(bottom.saturating_sub(top));
    if content == 0 || content > SMALL {
        return picture;
    }
    let side = [16, 24, 32, 48, 64].into_iter().find(|side| *side >= content).unwrap_or(SMALL);
    let start = |from: u32, to: u32, whole: u32| ((from + to) / 2).saturating_sub(side / 2).min(whole - side);
    let (x, y) = (start(left, right, width), start(top, bottom, height));
    let mut bgra = Vec::with_capacity((side * side * 4) as usize);
    for row in y..y + side {
        let at = ((row * width + x) * 4) as usize;
        bgra.extend_from_slice(&picture.bgra[at..at + (side * 4) as usize]);
    }
    Picture { width: side, height: side, bgra }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canvas(paint: impl Fn(u32, u32) -> bool) -> Picture {
        let bgra =
            (0..256 * 256u32).flat_map(|n| if paint(n % 256, n / 256) { [1, 2, 3, 255] } else { [0; 4] }).collect();
        Picture { width: 256, height: 256, bgra }
    }

    #[test]
    fn a_small_icon_in_a_large_frame_is_cut_out() {
        let edge = |n: u32| !(1..=254).contains(&n);
        let inside = |x: u32, y: u32| (114..142).contains(&x) && (112..144).contains(&y);
        let tight = tighten(canvas(|x, y| edge(x) || edge(y) || inside(x, y)));
        assert_eq!((tight.width, tight.height), (32, 32));
        assert_eq!(tight.bgra.chunks_exact(4).filter(|pixel| pixel[3] == 255).count(), 28 * 32);
    }

    #[test]
    fn real_large_icons_are_left_alone() {
        for picture in
            [canvas(|_, _| true), canvas(|x, y| (80..180).contains(&x) && (80..180).contains(&y)), canvas(|_, _| false)]
        {
            assert!(tighten(picture.clone()) == picture);
        }
        // Next to the edge the cut-out must stay inside the picture.
        assert_eq!(tighten(canvas(|x, y| x > 240 && y > 240)).width, 16);
    }

    #[test]
    fn an_icon_in_one_colour_is_recognised() {
        let painted =
            |paint: fn(u32) -> [u8; 4]| Picture { width: 10, height: 10, bgra: (0..100).flat_map(paint).collect() };
        assert_eq!(tone(&painted(|n| if n < 40 { [255, 255, 255, 255] } else { [0; 4] })), "-white");
        assert_eq!(tone(&painted(|n| if n < 40 { [20, 20, 24, 255] } else { [0; 4] })), "-black");
        assert_eq!(tone(&painted(|n| if n < 40 { [255; 4] } else { [0, 0, 0, 255] })), "", "a white letter on black");
        assert_eq!(tone(&painted(|_| [250, 140, 30, 255])), "", "a colour");
        assert_eq!(tone(&painted(|_| [0; 4])), "", "nothing at all");
    }

    #[test]
    fn a_second_window_is_the_same_source() {
        let window = |id| Window { id, path: Some("C:\\a.exe".into()), ..Window::default() };
        assert!(Source::of_window(&window(1)) == Source::of_window(&window(2)));
        assert!(Source::of_window(&window(1)) != Source::of_pin(&Pin { path: "C:\\a.exe".into(), ..Pin::default() }));
    }
}
