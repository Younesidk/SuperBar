//! The island's own thread. It owns the list of windows, so nothing here needs a lock, and it does all the reading
//! that would be too slow for the shell thread. Everybody else sends it an `Event`.
//!
//! Events only mark what has changed. A moment later one `flush` reads it, so a burst becomes one update.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::INFINITE;
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows::Win32::UI::WindowsAndMessaging::{
    CHILDID_SELF, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, EVENT_OBJECT_CLOAKED,
    EVENT_OBJECT_UNCLOAKED, EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZESTART, HICON, HWND_MESSAGE, MSG,
    MWMO_INPUTAVAILABLE, MsgWaitForMultipleObjectsEx, OBJID_WINDOW, PM_REMOVE, PeekMessageW, PostMessageW, QS_ALLINPUT,
    RegisterClassW, WINDOW_EX_STYLE, WINDOW_STYLE, WINEVENT_OUTOFCONTEXT, WM_APP, WNDCLASSW,
};
use windows::core::{PCWSTR, w};

use crate::contract::{AppsSettings, Pin};
use crate::images::Images;
use crate::picture::{Picture, to_png};
use crate::taskbar;

use super::contract::{AppsIntent, AppsState};
use super::identity::{Target, filled, find_pin, pin_key, pin_targets, window_key, window_targets};
use super::looks::{Found, Job, Loader, Source, cache_file, forget_others, hash_name, tone_of};
use super::pin_watch::PinWatch;
use super::pins::{Change, follow_pin_order, is_shown};
use super::rules::{
    Click, Front, Group, Look, Window, active_window, click, gets_button, group, hidden_pins, numbered, state,
};
use super::sta;
use super::taskband::{self, Reading};
use super::{badges, desktop, icons, launch};

const CLASS_NAME: PCWSTR = w!("SuperBar.Apps");
/// Only wakes the loop. What is new is in the channel.
const WM_WAKE: u32 = WM_APP + 1;
const SETTLE: Duration = Duration::from_millis(40);
/// Some apps give a window its id or its icon only after it is there, and no event tells us.
const SECOND_LOOK: Duration = Duration::from_secs(1);
/// An app that draws into its window icon must not keep us busy.
const WINDOW_ICON_PAUSE: Duration = Duration::from_secs(2);
/// All our pictures are below this name.
const IMAGES: &str = "apps/";

const HSHELL_WINDOWCREATED: u32 = 1;
const HSHELL_WINDOWDESTROYED: u32 = 2;
const HSHELL_WINDOWACTIVATED: u32 = 4;
const HSHELL_REDRAW: u32 = 6;
/// A window hangs and gets a stand-in, or answers again: 13 names the one that goes, 14 the one that comes.
const HSHELL_WINDOWREPLACED: u32 = 13;
const HSHELL_WINDOWREPLACING: u32 = 14;
const HSHELL_RUDEAPPACTIVATED: u32 = 0x8004;
const HSHELL_FLASH: u32 = 0x8006;

/// What the island needs from the rest of the app. Functions, so the tests can run it without one.
pub struct Links {
    pub publish: Box<dyn Fn(&AppsState) + Send>,
    pub images: Images,
    pub settings: Box<dyn Fn() -> AppsSettings + Send>,
    /// Applies the change to the settings, soon and on another thread.
    pub save: Box<dyn Fn(Change) + Send>,
    pub data: PathBuf,
}

pub enum Event {
    /// A `RegisterShellHookWindow` code.
    Hook {
        code: u32,
        window: isize,
    },
    /// Another window came to the front.
    Front,
    /// A window was minimised or restored, or is on another virtual desktop now.
    Window(isize),
    Found(Box<(Job, Found)>),
    /// `None` takes the badge away.
    Badge(isize, Option<Picture>),
    SettingsChanged,
    WindowsPins(Reading),
    /// A pin is ready to be added, for the button with this key.
    Pin(String, Box<Pin>),
    /// Whether SuperBar hides the Windows taskbar right now.
    ReplacesTaskbar(bool),
    ExplorerRestarted,
    /// Windows changed between light and dark; Store apps have an icon for each.
    ThemeChanged,
    /// The app with this key did not start.
    LaunchFailed(String),
    Suspend(bool),
    Intent(AppsIntent),
    /// Windows + number: the app at this position, counted from 0.
    Number {
        index: usize,
        new_window: bool,
    },
    Stop,
}

/// The way to the worker, for every thread.
#[derive(Clone)]
pub struct Remote {
    events: Sender<Event>,
    window: Arc<AtomicIsize>,
}

impl Remote {
    /// The window that gets the badges.
    #[cfg(test)]
    pub fn window(&self) -> isize {
        self.window.load(Ordering::SeqCst)
    }

    pub fn send(&self, event: Event) {
        // The channel first: whoever wakes up must find something. Both fail harmlessly once the worker is gone.
        if self.events.send(event).is_ok() {
            let window = self.window.load(Ordering::SeqCst);
            if window != 0 {
                // SAFETY: a dead window only makes the call fail.
                let _ = unsafe { PostMessageW(Some(desktop::handle(window)), WM_WAKE, WPARAM(0), LPARAM(0)) };
            }
        }
    }
}

thread_local! {
    /// For the callbacks Windows makes on the worker thread.
    static REMOTE: RefCell<Option<Remote>> = const { RefCell::new(None) };
}

fn send_from_callback(event: Event) {
    REMOTE.with(|cell| {
        if let Some(remote) = cell.borrow().as_ref() {
            remote.send(event);
        }
    });
}

pub fn start(links: Links) -> std::io::Result<(Remote, JoinHandle<()>)> {
    let (events, receiver) = channel();
    let remote = Remote { events, window: Arc::default() };
    let own = remote.clone();
    let thread = sta::spawn("apps", move || run(links, &receiver, own))?;
    Ok((remote, thread))
}

unsafe extern "system" fn window_proc(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if message == badges::SET_OVERLAY {
        // The app may destroy the icon as soon as this returns, so it is copied here and now.
        let picture = if l.0 == 0 { None } else { icons::from_icon(HICON(l.0 as *mut _)) };
        if picture.is_some() || l.0 == 0 {
            send_from_callback(Event::Badge(w.0 as isize, picture));
        }
        return LRESULT(0);
    }
    // SAFETY: the window procedure of our own window, with the arguments Windows gave it.
    unsafe { DefWindowProcW(window, message, w, l) }
}

unsafe extern "system" fn on_window_event(
    _: HWINEVENTHOOK,
    _: u32,
    window: HWND,
    object: i32,
    child: i32,
    _: u32,
    _: u32,
) {
    if object == OBJID_WINDOW.0 && child == CHILDID_SELF as i32 && !window.is_invalid() {
        send_from_callback(Event::Window(window.0 as isize));
    }
}

fn create_window() -> windows::core::Result<HWND> {
    // SAFETY: a plain hidden window of this thread; the class and its procedure are static.
    unsafe {
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: GetModuleHandleW(None)?.into(),
            lpszClassName: CLASS_NAME,
            ..Default::default()
        };
        RegisterClassW(&class);
        let (style, extended) = (WINDOW_STYLE::default(), WINDOW_EX_STYLE::default());
        CreateWindowExW(
            extended,
            CLASS_NAME,
            None,
            style,
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            Some(class.hInstance),
            None,
        )
    }
}

fn run(links: Links, events: &Receiver<Event>, remote: Remote) {
    let window = match create_window() {
        Ok(window) => window,
        Err(e) => return log::error!("the apps island cannot start: {}", e.code()),
    };
    REMOTE.with(|cell| *cell.borrow_mut() = Some(remote.clone()));
    remote.window.store(window.0 as isize, Ordering::SeqCst);
    let hooks =
        [(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND), (EVENT_OBJECT_CLOAKED, EVENT_OBJECT_UNCLOAKED)]
            // SAFETY: a static callback that runs on this thread; the hooks are removed below.
            .map(|(from, to)| unsafe {
                SetWinEventHook(from, to, None, Some(on_window_event), 0, 0, WINEVENT_OUTOFCONTEXT)
            });
    if hooks.iter().any(HWINEVENTHOOK::is_invalid) {
        log::warn!("minimised windows cannot be watched; their state may be late");
    }

    let mut worker = Worker::new(links, remote.clone(), window);
    worker.begin();
    'live: loop {
        let mut message = MSG::default();
        // SAFETY: a message loop on this thread. This is also where the callbacks above run.
        while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
            // SAFETY: as above.
            unsafe { DispatchMessageW(&message) };
        }
        for event in events.try_iter() {
            if matches!(event, Event::Stop) {
                break 'live;
            }
            worker.handle(event);
        }
        let wait = worker.flush_if_due();
        // SAFETY: no handles, only this thread's own message queue.
        unsafe { MsgWaitForMultipleObjectsEx(None, wait, QS_ALLINPUT, MWMO_INPUTAVAILABLE) };
    }

    drop(worker);
    remote.window.store(0, Ordering::SeqCst);
    REMOTE.with(|cell| *cell.borrow_mut() = None);
    for hook in hooks {
        // SAFETY: made on this thread, removed once.
        let _ = unsafe { UnhookWinEvent(hook) };
    }
    // SAFETY: ours, and nobody has its handle any more.
    let _ = unsafe { DestroyWindow(window) };
}

struct Known {
    source: Source,
    look: Look,
    /// When the last answer came. `None` while waiting for the first.
    answered: Option<Instant>,
}

struct Badge {
    process: u32,
    image: String,
    png: Vec<u8>,
}

/// Apps do not always send their badge again when SuperBar restarts, so it is kept.
#[derive(Serialize, Deserialize)]
struct SavedBadge {
    window: isize,
    process: u32,
    png: Vec<u8>,
}

/// Also when the thread panics: nothing may keep pointing at a window that is gone.
impl Drop for Worker {
    fn drop(&mut self) {
        self.release_badges();
        self.links.images.retain(IMAGES, |_| false);
    }
}

struct Worker {
    links: Links,
    window: HWND,
    loader: Loader,
    pin_watch: Option<PinWatch>,
    pins_were_read: bool,
    remote: Remote,

    settings: AppsSettings,
    windows: Vec<Window>,
    processes: HashMap<u32, desktop::Process>,
    active: Option<isize>,
    /// The order the user dragged the buttons into. Running apps are only in here, so theirs ends with the session.
    order: Vec<String>,
    /// The order on the screen, as the page told it last.
    seen: Vec<String>,
    looks: HashMap<String, Known>,
    badges: HashMap<isize, Badge>,
    /// `None` until we are told.
    replaces_taskbar: Option<bool>,

    /// Windows to read again at the next flush.
    changed: Vec<isize>,
    /// Windows that were read since the last flush. Their icons may be new.
    read: Vec<isize>,
    /// New windows, and when to read them once more.
    young: Vec<isize>,
    second_look: Option<Instant>,
    flashing: Vec<isize>,
    due: Option<Instant>,
    suspended: bool,
    published: Option<AppsState>,
}

impl Worker {
    fn new(links: Links, remote: Remote, window: HWND) -> Self {
        let settings = (links.settings)();
        let answers = remote.clone();
        Self {
            links,
            window,
            loader: Loader::new(move |job, found| answers.send(Event::Found(Box::new((job, found))))),
            pin_watch: None,
            remote,
            settings,
            windows: Vec::new(),
            processes: HashMap::new(),
            active: None,
            order: Vec::new(),
            seen: Vec::new(),
            looks: HashMap::new(),
            badges: HashMap::new(),
            replaces_taskbar: None,
            pins_were_read: false,
            changed: Vec::new(),
            read: Vec::new(),
            young: Vec::new(),
            second_look: None,
            flashing: Vec::new(),
            due: None,
            suspended: false,
            published: None,
        }
    }

    fn begin(&mut self) {
        for window in desktop::all_windows() {
            self.read(window);
        }
        // The oldest app first, as if we had been here all along.
        self.windows.sort_by_key(|window| self.processes.get(&window.process).map_or(0, |process| process.started));
        self.follow_windows_pins();
        self.forget_old_icons();
        self.now();
        log::info!("{} windows open", self.windows.len());
    }

    fn soon(&mut self) {
        self.due.get_or_insert_with(|| Instant::now() + SETTLE);
    }

    fn now(&mut self) {
        self.due = Some(Instant::now());
    }

    /// Returns how long to sleep, in milliseconds.
    fn flush_if_due(&mut self) -> u32 {
        if self.suspended {
            return INFINITE;
        }
        let now = Instant::now();
        if self.second_look.is_some_and(|at| at <= now) {
            self.second_look = None;
            self.changed.append(&mut self.young);
            self.due = Some(now);
        }
        if self.due.is_some_and(|at| at <= now) {
            self.due = None;
            self.flush();
        }
        let next = [self.due, self.second_look].into_iter().flatten().min();
        // One more, because the part of a millisecond is cut off.
        next.map_or(INFINITE, |at| at.saturating_duration_since(Instant::now()).as_millis() as u32 + 1)
    }

    fn handle(&mut self, event: Event) {
        match event {
            Event::Hook { code, window } => self.hook(code, window),
            Event::Front => self.soon(),
            Event::Window(window) => self.touch(window),
            Event::Found(answer) => self.found(answer.0, answer.1),
            Event::Badge(window, picture) => self.set_badge(window, picture),
            Event::SettingsChanged => self.settings_changed(),
            Event::WindowsPins(Reading { pins, complete }) => {
                if self.settings.follow_windows_pins {
                    self.change_pins(Change::Merge { windows: pins, complete });
                    // Something changed there, and it may be an icon. The first time nothing did.
                    if std::mem::replace(&mut self.pins_were_read, true) {
                        self.reload_looks(|_, source| source.is_pin());
                    }
                }
            }
            Event::Pin(key, pin) => self.add_pin(&key, pin),
            Event::ReplacesTaskbar(yes) => {
                if self.replaces_taskbar.replace(yes) != Some(yes) {
                    if yes { self.claim_badges() } else { self.release_badges() }
                }
            }
            Event::ExplorerRestarted => {
                if self.replaces_taskbar == Some(true) {
                    self.claim_badges();
                }
                if let Some(watch) = &self.pin_watch {
                    watch.look_again();
                }
            }
            Event::ThemeChanged => self.reload_looks(|_, source| source.has_app_id()),
            // Probably uninstalled: look again, so its button says so.
            Event::LaunchFailed(failed) => self.reload_looks(|key, _| *key == failed),
            Event::Suspend(suspended) => {
                self.suspended = suspended;
                self.loader.pause(suspended);
                if !suspended {
                    self.now();
                }
            }
            // Nothing the user did, and nothing to publish.
            Event::Intent(AppsIntent::Seen { keys }) => self.seen = keys,
            Event::Intent(intent) => self.intent(intent),
            Event::Number { index, new_window } => self.number(index, new_window),
            Event::Stop => {}
        }
    }

    // ----- Windows ---------------------------------------------------------------------------------------------

    fn hook(&mut self, code: u32, window: isize) {
        match code {
            HSHELL_WINDOWCREATED | HSHELL_WINDOWREPLACING | HSHELL_REDRAW => self.touch(window),
            HSHELL_FLASH => {
                self.touch(window);
                if !self.flashing.contains(&window) {
                    self.flashing.push(window);
                }
            }
            HSHELL_WINDOWACTIVATED | HSHELL_RUDEAPPACTIVATED => {
                // Store apps are invisible when they are created. This is the first time they pass the filter.
                self.touch(window);
                self.flashing.retain(|flashing| *flashing != window);
                if let Some(window) = self.find(window) {
                    window.attention = false;
                }
            }
            HSHELL_WINDOWDESTROYED | HSHELL_WINDOWREPLACED => {
                self.changed.retain(|changed| *changed != window);
                self.flashing.retain(|flashing| *flashing != window);
                self.windows.retain(|known| known.id != window);
                self.soon();
            }
            _ => {}
        }
    }

    fn touch(&mut self, window: isize) {
        if window != 0 && !self.changed.contains(&window) {
            self.changed.push(window);
        }
        self.soon();
    }

    fn find(&mut self, window: isize) -> Option<&mut Window> {
        self.windows.iter_mut().find(|known| known.id == window)
    }

    /// Adds, updates or removes one window.
    fn read(&mut self, id: isize) {
        let (title, traits) = desktop::look_at(id);
        if !gets_button(&traits) {
            self.windows.retain(|known| known.id != id);
            return;
        }
        let (owner, process) = desktop::owner(id, &traits.class);
        let facts = self.processes.entry(process).or_insert_with(|| desktop::process(process));
        // The id is read every time: some apps set it, or change it, after the window is there.
        let (own_id, package, relaunch) = desktop::identify(owner, facts);
        let path = facts.path.clone();
        // Windows uses handles again, so a different process means a different window.
        self.windows.retain(|known| known.id != id || known.process == process);
        let known = match self.windows.iter().position(|known| known.id == id) {
            Some(index) => &mut self.windows[index],
            None => {
                self.young.push(id);
                self.second_look = Some(Instant::now() + SECOND_LOOK);
                self.windows.push(Window { id, process, path, ..Window::default() });
                let last = self.windows.len() - 1;
                &mut self.windows[last]
            }
        };
        known.title = title;
        known.relaunch = relaunch;
        // A minimised Store app has no inner window, so the package cannot be found again. What was known stays true.
        known.own_id = own_id.or(known.own_id.take());
        known.package = package.or(known.package.take());
    }

    /// Reads everything that was marked, without publishing.
    fn catch_up(&mut self) {
        for window in std::mem::take(&mut self.changed) {
            self.read(window);
            self.read.push(window);
        }
        self.windows.retain(|window| desktop::exists(window.id));
        let processes: Vec<u32> = self.windows.iter().map(|window| window.process).collect();
        self.processes.retain(|process, _| processes.contains(process));
        for window in &mut self.windows {
            window.minimised = desktop::is_minimised(window.id);
        }
        let front = desktop::front(&self.windows);
        self.active = active_window(self.active, front, &self.windows);
        let flashing = std::mem::take(&mut self.flashing);
        for window in &mut self.windows {
            // Asks until it is looked at, even if the app stops flashing. The one in front has been looked at.
            window.attention = (window.attention || flashing.contains(&window.id)) && front != Front::Listed(window.id);
            window.badge = self.badges.get(&window.id).map(|badge| badge.image.clone());
        }
    }

    fn groups(&self) -> Vec<Group<'_>> {
        group(&self.settings.pins, self.settings.follow_windows_pins, &self.windows, &self.order)
    }

    fn flush(&mut self) {
        self.catch_up();
        let read = std::mem::take(&mut self.read);
        let follow = self.settings.follow_windows_pins;
        let mut wanted: Vec<(String, Source, bool)> = Vec::new();
        for group in self.groups() {
            let source = match (group.pin, group.windows.first()) {
                (Some(pin), _) => Source::of_pin(pin),
                (None, Some(window)) => Source::of_window(window),
                (None, None) => continue,
            };
            let touched = group.pin.is_none() && group.windows.iter().any(|window| read.contains(&window.id));
            wanted.push((group.key, source, touched));
        }
        for pin in hidden_pins(&self.settings.pins, follow) {
            let key = pin_key(pin);
            // Its app may be running, and then has a button and a look already.
            if !wanted.iter().any(|(known, ..)| *known == key) {
                wanted.push((key, Source::of_pin(pin), false));
            }
        }
        self.looks.retain(|key, _| wanted.iter().any(|(wanted, ..)| wanted == key));
        for (key, source, touched) in wanted {
            self.want_look(key, source, touched);
        }

        let looks = &self.looks;
        let look = |key: &str| looks.get(key).map(|known| known.look.clone()).unwrap_or_default();
        let state = state(&self.settings.pins, follow, &self.groups(), self.active, look);
        if self.published.as_ref() != Some(&state) {
            (self.links.publish)(&state);
            self.published = Some(state);
        }
        self.forget_images();
    }

    // ----- Names and icons -------------------------------------------------------------------------------------

    fn icon_folder(&self) -> PathBuf {
        self.links.data.join("icons")
    }

    fn want_look(&mut self, key: String, source: Source, touched: bool) {
        let mut look = Look::default();
        if let Some(known) = self.looks.get(&key) {
            // An icon that comes from the window can change with it.
            let may_have_changed = touched
                && known.answered.is_some_and(|at| {
                    known.look.icon.is_none() || (known.look.from_window && at.elapsed() > WINDOW_ICON_PAUSE)
                });
            if known.source == source && !may_have_changed {
                return;
            }
            // The old one stays until the new one is there.
            look = known.look.clone();
        }
        let cache = source.is_pin().then(|| cache_file(&self.icon_folder(), &key));
        if look.icon.is_none()
            && let Some(png) = cache.as_ref().and_then(|file| std::fs::read(file).ok())
        {
            look.icon = Some(self.keep_image(png));
        }
        self.looks.insert(key.clone(), Known { source: source.clone(), look, answered: None });
        self.loader.push(Job { key, source, cache });
    }

    fn found(&mut self, job: Job, found: Found) {
        let icon = found.icon.map(|png| self.keep_image(png));
        let Some(known) = self.looks.get_mut(&job.key).filter(|known| known.source == job.source) else { return };
        known.look = Look {
            name: found.name,
            icon: icon.or(known.look.icon.take().filter(|_| !found.missing && !found.from_window)),
            missing: found.missing,
            from_window: found.from_window,
        };
        known.answered = Some(Instant::now());
        self.soon();
    }

    fn reload_looks(&self, which: impl Fn(&String, &Source) -> bool) {
        // Without an answer yet, one is on its way.
        for (key, known) in
            self.looks.iter().filter(|(key, known)| known.answered.is_some() && which(key, &known.source))
        {
            let cache = known.source.is_pin().then(|| cache_file(&self.icon_folder(), key));
            self.loader.push(Job { key: key.clone(), source: known.source.clone(), cache });
        }
    }

    fn keep_image(&self, png: Vec<u8>) -> String {
        let name = format!("{IMAGES}{}{}", hash_name(&png), tone_of(&png));
        if !self.links.images.contains(&name) {
            self.links.images.put(&name, png);
        }
        name
    }

    fn forget_images(&self) {
        let used = |name: &str| {
            self.looks.values().any(|known| known.look.icon.as_deref() == Some(name))
                || self.badges.values().any(|badge| badge.image == name)
        };
        self.links.images.retain(IMAGES, used);
    }

    fn forget_old_icons(&self) {
        let folder = self.icon_folder();
        let keep: Vec<_> = self.settings.pins.iter().map(|pin| cache_file(&folder, &pin_key(pin))).collect();
        forget_others(&folder, &keep);
    }

    // ----- Pins ------------------------------------------------------------------------------------------------

    fn follow_windows_pins(&mut self) {
        if !self.settings.follow_windows_pins {
            self.pin_watch = None;
            self.pins_were_read = false;
        } else if self.pin_watch.is_none() {
            let remote = self.remote.clone();
            self.pin_watch =
                PinWatch::start(taskband::folder(), move |reading| remote.send(Event::WindowsPins(reading)));
        }
    }

    fn settings_changed(&mut self) {
        let settings = (self.links.settings)();
        if settings != self.settings {
            self.settings = settings;
            self.follow_windows_pins();
            self.pins_changed();
        }
    }

    fn pins_changed(&mut self) {
        let follow = self.settings.follow_windows_pins;
        let keys: Vec<String> = self.settings.pins.iter().filter(|pin| is_shown(pin, follow)).map(pin_key).collect();
        self.order = follow_pin_order(&self.order, &keys);
        self.forget_old_icons();
        self.soon();
    }

    /// Shows the change at once and saves it. The settings come back as `SettingsChanged`, with nothing new in them.
    fn change_pins(&mut self, change: Change) {
        let before = self.settings.pins.clone();
        change.apply(&mut self.settings.pins);
        if self.settings.pins != before {
            (self.links.save)(change);
            self.pins_changed();
        }
    }

    /// No button may jump when a pin comes or goes, so the order on screen becomes the order to keep.
    fn freeze_order(&mut self) {
        self.order = self.groups().into_iter().map(|group| group.key).collect();
    }

    fn add_pin(&mut self, key: &str, pin: Box<Pin>) {
        self.freeze_order();
        let groups = self.groups();
        // Behind the pins on its left. Not on the dock: at the end, or where it was hidden.
        let position = groups
            .iter()
            .position(|group| group.key == key)
            .map(|index| groups[..index].iter().filter(|group| group.pin.is_some()).count());
        self.change_pins(Change::Add { pin, position, follow: self.settings.follow_windows_pins });
    }

    // ----- Badges ----------------------------------------------------------------------------------------------

    fn badge_file(&self) -> PathBuf {
        self.links.data.join("badges.json")
    }

    fn claim_badges(&mut self) {
        // With the Windows taskbar in use, Explorer needs these messages itself.
        if taskbar::must_keep() {
            return;
        }
        let Some(taskbar) = taskbar::find() else { return };
        if !badges::claim(taskbar, self.window) {
            return;
        }
        log::info!("badges are ours");
        let saved: Vec<SavedBadge> = std::fs::read(self.badge_file())
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        for SavedBadge { window, process, png } in saved {
            // The handle may belong to somebody else by now.
            if desktop::process_of(desktop::handle(window)) == process && !self.badges.contains_key(&window) {
                let image = self.keep_image(png.clone());
                self.badges.insert(window, Badge { process, image, png });
            }
        }
        badges::ask_again(self.windows.iter().map(|window| window.id));
        self.soon();
    }

    fn release_badges(&mut self) {
        if !taskbar::must_keep()
            && let Some(taskbar) = taskbar::find()
        {
            badges::release(taskbar);
        }
        if !self.badges.is_empty() {
            // The other taskbar starts without them.
            badges::ask_again(self.badges.keys().copied());
            self.badges.clear();
            self.soon();
        }
    }

    fn set_badge(&mut self, window: isize, picture: Option<Picture>) {
        // Windows without a button count too: the badge has to be there when they come back from the tray.
        match picture.map(|picture| to_png(&picture)) {
            Some(Ok(png)) => {
                let image = self.keep_image(png.clone());
                let process = desktop::process_of(desktop::handle(window));
                self.badges.insert(window, Badge { process, image, png });
            }
            Some(Err(e)) => log::warn!("a badge could not be read: {}", e.code()),
            None => {
                self.badges.remove(&window);
            }
        }
        self.badges.retain(|window, _| desktop::exists(*window));
        let saved: Vec<SavedBadge> = self
            .badges
            .iter()
            .map(|(window, badge)| SavedBadge { window: *window, process: badge.process, png: badge.png.clone() })
            .collect();
        let written = serde_json::to_vec(&saved)
            .map_err(std::io::Error::from)
            .and_then(|json| std::fs::write(self.badge_file(), json));
        if let Err(e) = written {
            log::warn!("the badges could not be kept: {}", e.kind());
        }
        self.soon();
    }

    // ----- What the user does ----------------------------------------------------------------------------------

    fn intent(&mut self, intent: AppsIntent) {
        self.catch_up();
        self.now();
        match intent {
            AppsIntent::Click { key } => {
                let Some((windows, targets)) = self.with_group(&key, |g| (click(&g.windows, self.active), targets(g)))
                else {
                    return;
                };
                match windows {
                    Click::Launch => self.launch(key, targets, false),
                    Click::Focus(window) => desktop::focus(window),
                    Click::Minimise(window) => desktop::minimise(window),
                }
            }
            AppsIntent::NewWindow { key } => {
                if let Some(targets) = self.with_group(&key, targets) {
                    self.launch(key, targets, false);
                }
            }
            AppsIntent::RunAsAdmin { key } => {
                if let Some(targets) = self.with_group(&key, targets) {
                    self.launch(key, targets, true);
                }
            }
            AppsIntent::OpenLocation { key } => {
                let file = self.with_group(&key, |group| match group.pin {
                    Some(pin) => Some(pin.path.clone()),
                    None => group.windows.first().and_then(|window| window.exe()).map(str::to_owned),
                });
                if let Some(file) = file.flatten() {
                    sta::run("apps-location", move || launch::open_location(&file));
                }
            }
            AppsIntent::FocusWindow { window } => {
                if let Some(window) = self.find(desktop::from_u32(window)) {
                    desktop::focus(window.id);
                }
            }
            AppsIntent::CloseWindow { window } => {
                if let Some(window) = self.find(desktop::from_u32(window)) {
                    desktop::close(window.id);
                }
            }
            AppsIntent::CloseAll { key } => {
                let windows = self.with_group(&key, |group| group.windows.iter().map(|w| w.id).collect::<Vec<_>>());
                windows.into_iter().flatten().for_each(desktop::close);
            }
            AppsIntent::Pin { key } => self.pin(key),
            AppsIntent::Unpin { key } => {
                self.freeze_order();
                // Without its pin a running app has the key of its window.
                let running = self.with_group(&key, |group| group.windows.first().map(|window| window_key(window)));
                if let (Some(own), Some(place)) = (running.flatten(), self.order.iter_mut().find(|k| **k == key)) {
                    *place = own;
                }
                self.change_pins(Change::Remove { key });
            }
            AppsIntent::Reorder { keys } => {
                self.order.clone_from(&keys);
                self.change_pins(Change::Reorder { keys });
            }
            // Handled before they get here.
            AppsIntent::ShowPreviews { .. } | AppsIntent::Seen { .. } => {}
            AppsIntent::PinFile => {
                let remote = self.remote.clone();
                sta::run("apps-pin-file", move || {
                    if let Some(pin) = launch::pick_file().and_then(|file| launch::pin_for_file(&file)) {
                        remote.send(Event::Pin(pin_key(&pin), Box::new(pin)));
                    }
                });
            }
        }
    }

    fn number(&mut self, index: usize, new_window: bool) {
        let key = numbered(&self.seen, &self.groups(), index).map(str::to_owned);
        if let Some(key) = key {
            self.intent(if new_window { AppsIntent::NewWindow { key } } else { AppsIntent::Click { key } });
        }
    }

    fn with_group<T>(&self, key: &str, read: impl FnOnce(&Group) -> T) -> Option<T> {
        let groups = self.groups();
        let group = groups.iter().find(|group| group.key == key);
        if group.is_none() {
            // The app closed between the click and now.
            log::debug!("the app of an intent is not there any more");
        }
        group.map(read)
    }

    fn launch(&self, key: String, targets: Vec<Target>, as_admin: bool) {
        let remote = self.remote.clone();
        sta::run("apps-launch", move || {
            if !launch::start(&targets, as_admin) {
                remote.send(Event::LaunchFailed(key));
            }
        });
    }

    fn pin(&mut self, key: String) {
        let known = self.settings.pins.iter().find(|pin| pin_key(pin) == key).cloned();
        if let Some(pin) = known {
            return self.add_pin(&key, Box::new(pin));
        }
        let look = self.looks.get(&key).and_then(|known| known.look.name.clone());
        let window = self.with_group(&key, |group| group.windows.first().map(|window| (*window).clone())).flatten();
        let Some(window) = window else { return };
        // A hidden pin can have arguments in its key, which no window knows about.
        let pins: Vec<&Pin> = self.settings.pins.iter().collect();
        if let Some(index) = find_pin(&pins, window.app_id(), filled(window.path.as_ref())) {
            let pin = pins[index].clone();
            return self.add_pin(&key, Box::new(pin));
        }
        let remote = self.remote.clone();
        sta::run("apps-pin", move || {
            let name = look
                .or_else(|| window.exe().and_then(launch::file_name_for_people))
                .unwrap_or_else(|| window.title.clone());
            match launch::pin_for_window(&window, &name) {
                Some(pin) => remote.send(Event::Pin(key, Box::new(pin))),
                None => log::info!("an app cannot be pinned: nothing is known that would start it"),
            }
        });
    }
}

fn targets(group: &Group) -> Vec<Target> {
    match (group.pin, group.windows.first()) {
        (Some(pin), _) => pin_targets(pin),
        (None, Some(window)) => window_targets(window),
        (None, None) => Vec::new(),
    }
}
