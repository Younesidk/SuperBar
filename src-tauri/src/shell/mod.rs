//! The shell thread: one hidden window and one message loop for everything Windows tells a taskbar.
//!
//! All shell state lives on this thread and is only touched there, so it needs no locks. Other threads send
//! closures with `Shell::run`. The main (UI) thread must never wait for this one.

mod appbar;
pub mod flyouts;
pub mod keys;
pub mod monitor;
mod number_keys;
mod wake;

use std::cell::RefCell;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::RemoteDesktop::{
    NOTIFY_FOR_THIS_SESSION, WTSRegisterSessionNotification, WTSUnRegisterSessionNotification,
};
use windows::Win32::System::Threading::SetProcessShutdownParameters;
use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook, UnhookWinEvent};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, RegisterHotKey, UnregisterHotKey, VK_D, VK_ESCAPE,
};
use windows::Win32::UI::Input::{
    GetRawInputData, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK, RIDEV_REMOVE,
    RIM_TYPEMOUSE, RegisterRawInputDevices,
};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{PCWSTR, w};

use crate::contract::{DockState, Signal, StateMessage};
use crate::hub::Hub;
use crate::taskbar;
use appbar::AppBar;
use monitor::Monitor;
use number_keys::{NumberKeys, Press};
use wake::{Answer, Power, Wake};

pub const CLASS_NAME: PCWSTR = w!("SuperBar.Shell");

/// Height of the dock window in CSS pixels: room for the tallest open island and its shadow.
pub const DOCK_WINDOW_HEIGHT: f64 = 680.0;

const WM_RUN: u32 = WM_APP + 1;
const WM_APPBAR: u32 = WM_APP + 2;
/// Sent by a second `SuperBar.exe`: open the Control Center.
const WM_SECOND_START: u32 = WM_APP + 3;
/// Sent by `SuperBar.exe --restore-taskbar`: let go of the taskbar for good.
const WM_RELEASE_TASKBAR: u32 = WM_APP + 4;
/// The screen went off (0), on (1) or dim (2).
const WM_SCREEN: u32 = WM_APP + 5;

const TIMER_DISPLAY: usize = 1;
const TIMER_PEEK: usize = 2;
const TIMER_GUARD: usize = 3;
const TIMER_GIVE_BACK: usize = 4;
const TIMER_REST: usize = 5;
const TIMER_WAKE: usize = 6;
/// Nobody opened an island for this long: the pages can let go of what they kept ready.
const REST_AFTER_MS: u32 = 30_000;
const GUARD_STEP_MS: u32 = 100;
/// The guard stops after the taskbar stayed hidden for this many checks in a row.
const GUARD_QUIET_CHECKS: u32 = 10;
const DISPLAY_QUIET_MS: u32 = 300;

const HOTKEY_ESCAPE: i32 = 1;
const HOTKEY_FOCUS: i32 = 2;

type Task = Box<dyn FnOnce(&mut ShellState) + Send>;

/// Work for the shell thread. `WM_RUN` only says that there is some: every program of this user can post messages to
/// our window, so nothing that comes with one may be trusted.
static TASKS: Mutex<VecDeque<Task>> = Mutex::new(VecDeque::new());

/// Things other parts of the app want to know. Handlers run on the shell thread and must be quick.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShellEvent {
    /// `RegisterShellHookWindow` codes: created, destroyed, activated, redrawn, flashing, replaced.
    Hook {
        code: u32,
        window: isize,
    },
    /// A different window came to the front. Not sent for the dock itself.
    Foreground {
        window: isize,
    },
    ExplorerRestarted,
    /// Monitors, resolution or scaling changed, and things have been quiet for a moment.
    DisplayChanged,
    /// Windows changed a setting. The name is the section, for example `ImmersiveColorSet`.
    SettingChanged {
        section: String,
    },
    /// Back from sleep, or the screen is back on. Once per wake-up.
    Resumed,
    /// A fullscreen app or the lock screen covers everything (true), or no longer does (false).
    Suspended(bool),
    /// No island has been open for a while (true), or one opens now (false).
    AtRest(bool),
    /// Windows + number: the app at this position, counted from 0.
    Number {
        index: usize,
        new_window: bool,
    },
}

type Listener = Box<dyn FnMut(&ShellEvent) + Send>;

/// A handle for the other threads.
#[derive(Clone)]
pub struct Shell {
    window: Arc<AtomicIsize>,
    thread: Arc<Mutex<Option<std::thread::JoinHandle<()>>>>,
}

pub struct ShellState {
    window: HWND,
    hub: Hub,
    listeners: Vec<Listener>,
    shell_hook_message: u32,
    taskbar_created_message: u32,

    monitor: Monitor,
    /// The monitor's own DPI scaling, without the dock's Small/Large zoom.
    display_scale: f64,
    /// Real height of the native Windows taskbar on the primary monitor, in physical pixels.
    taskbar_height_px: i32,
    /// How large the user wants the dock.
    zoom: f64,
    dock: Option<HWND>,
    /// The page has painted and can stand in for the taskbar.
    dock_shown: bool,
    app_bar: AppBar,
    /// CSS pixels to keep free at the bottom edge.
    reserve: f64,

    wants_taskbar_hidden: bool,
    hidden_taskbar: Option<HWND>,
    show_hook: Option<HWINEVENTHOOK>,
    guard_quiet: u32,
    peeking: bool,
    foreground_hook: Option<HWINEVENTHOOK>,
    wants_number_keys: bool,
    number_keys: Option<NumberKeys>,

    shell_says_fullscreen: bool,
    fullscreen: bool,
    locked: bool,
    wake: Wake,
    power: wake::Registrations,
    island_open: bool,
    on_second_start: Option<Box<dyn Fn() + Send>>,
    on_session_end: Option<Box<dyn Fn() + Send>>,
}

thread_local! {
    static STATE: RefCell<Option<ShellState>> = const { RefCell::new(None) };
}

/// The dock's window handle, readable from the hook callbacks and from any thread.
static DOCK_WINDOW: AtomicIsize = AtomicIsize::new(0);
static HIDDEN_TASKBAR: AtomicIsize = AtomicIsize::new(0);
/// Our own hidden window, for the hook callbacks.
static SHELL_WINDOW: AtomicIsize = AtomicIsize::new(0);

fn hwnd(raw: isize) -> HWND {
    HWND(raw as *mut core::ffi::c_void)
}

/// A window handle that may cross threads. Windows handles are plain numbers, valid in the whole session.
#[derive(Clone, Copy)]
pub struct WindowId(pub isize);

impl WindowId {
    pub fn get(self) -> HWND {
        hwnd(self.0)
    }
}

impl From<HWND> for WindowId {
    fn from(window: HWND) -> Self {
        Self(window.0 as isize)
    }
}

impl Shell {
    /// Starts the thread and waits until its window exists.
    pub fn start(hub: Hub) -> Result<Self, String> {
        let window = Arc::new(AtomicIsize::new(0));
        let (ready, started) = channel();
        let slot = window.clone();
        let thread = std::thread::Builder::new()
            .name("shell".into())
            .spawn(move || run_thread(hub, &slot, &ready))
            .map_err(|e| e.to_string())?;
        started.recv().map_err(|_| "the shell thread ended early".to_owned())??;
        Ok(Self { window, thread: Arc::new(Mutex::new(Some(thread))) })
    }

    /// Runs `task` on the shell thread, soon. Returns at once.
    pub fn run(&self, task: impl FnOnce(&mut ShellState) + Send + 'static) {
        post_task(hwnd(self.window.load(Ordering::Acquire)), Box::new(task));
    }

    pub fn subscribe(&self, listener: impl FnMut(&ShellEvent) + Send + 'static) {
        self.run(move |state| state.listeners.push(Box::new(listener)));
    }

    /// Ends the thread and waits a little for it. Only for the way out.
    pub fn stop(&self) {
        let window = hwnd(self.window.swap(0, Ordering::AcqRel));
        if window.is_invalid() {
            return;
        }
        // SAFETY: a dead window only makes the call fail.
        let _ = unsafe { PostMessageW(Some(window), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        if let Some(thread) = self.thread.lock().unwrap_or_else(PoisonError::into_inner).take() {
            for _ in 0..100 {
                if thread.is_finished() {
                    let _ = thread.join();
                    return;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            log::warn!("the shell thread did not end in time");
        }
    }
}

fn post_task(window: HWND, task: Task) {
    if window.is_invalid() {
        return;
    }
    TASKS.lock().unwrap_or_else(PoisonError::into_inner).push_back(task);
    wake(window);
}

fn wake(window: HWND) {
    // SAFETY: a message without content; a dead window only makes the call fail.
    let _ = unsafe { PostMessageW(Some(window), WM_RUN, WPARAM(0), LPARAM(0)) };
}

fn next_task() -> Option<Task> {
    TASKS.lock().unwrap_or_else(PoisonError::into_inner).pop_front()
}

/// Asks a running SuperBar to do something. False when there is none.
pub fn tell_running_instance(release_taskbar: bool) -> bool {
    // SAFETY: lookup and post; both fail harmlessly.
    unsafe {
        let title = instance_title();
        let Ok(window) = FindWindowW(CLASS_NAME, PCWSTR(title.as_ptr())) else { return false };
        let message = if release_taskbar { WM_RELEASE_TASKBAR } else { WM_SECOND_START };
        // The second process was started by the user and may take the foreground; pass that right on.
        let mut process = 0;
        GetWindowThreadProcessId(window, Some(&mut process));
        let _ = AllowSetForegroundWindow(process);
        PostMessageW(Some(window), message, WPARAM(0), LPARAM(0)).is_ok()
    }
}

/// Tells instances with different data folders apart, so a test build never talks to the real one.
pub fn instance_key() -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    crate::paths::data_dir().to_string_lossy().to_lowercase().hash(&mut hasher);
    format!("SuperBar.Islands.{:016x}", hasher.finish())
}

fn instance_title() -> Vec<u16> {
    instance_key().encode_utf16().chain([0]).collect()
}

fn run_thread(hub: Hub, slot: &AtomicIsize, ready: &std::sync::mpsc::Sender<Result<(), String>>) {
    // SAFETY: plain window creation and a message loop on this thread. The window procedure is a static function and
    // everything passed by pointer outlives its call.
    unsafe {
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: GetModuleHandleW(None).map(Into::into).unwrap_or_default(),
            lpszClassName: CLASS_NAME,
            ..Default::default()
        };
        RegisterClassW(&class);
        let title = instance_title();
        // A real top-level window, never shown. A message-only window gets no broadcasts such as TaskbarCreated.
        let window = match CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            CLASS_NAME,
            PCWSTR(title.as_ptr()),
            WS_POPUP,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(class.hInstance),
            None,
        ) {
            Ok(window) => window,
            Err(e) => {
                let _ = ready.send(Err(format!("the shell window could not be created: {e}")));
                return;
            }
        };

        // Be told about the end of the session before Explorer goes away.
        let _ = SetProcessShutdownParameters(0x3F0, 0);
        let _ = RegisterShellHookWindow(window);
        let _ = WTSRegisterSessionNotification(window, NOTIFY_FOR_THIS_SESSION);

        let primary = Monitor::primary();
        let taskbar_height_px = taskbar::height(primary.scale, primary.height());
        let state = ShellState {
            window,
            hub,
            listeners: Vec::new(),
            shell_hook_message: RegisterWindowMessageW(w!("SHELLHOOK")),
            taskbar_created_message: RegisterWindowMessageW(w!("TaskbarCreated")),
            monitor: primary,
            display_scale: primary.scale,
            taskbar_height_px,
            zoom: 1.0,
            dock: None,
            dock_shown: false,
            app_bar: AppBar::new(window, WM_APPBAR),
            reserve: 0.0,
            wants_taskbar_hidden: false,
            hidden_taskbar: None,
            show_hook: None,
            guard_quiet: 0,
            peeking: false,
            foreground_hook: Some(SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                None,
                Some(on_foreground),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )),
            wants_number_keys: false,
            number_keys: None,
            shell_says_fullscreen: false,
            fullscreen: false,
            locked: false,
            wake: Wake::default(),
            power: wake::register(window, WM_SCREEN),
            island_open: false,
            on_second_start: None,
            on_session_end: None,
        };
        STATE.with(|cell| *cell.borrow_mut() = Some(state));
        slot.store(window.0 as isize, Ordering::Release);
        SHELL_WINDOW.store(window.0 as isize, Ordering::Release);
        let _ = ready.send(Ok(()));

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
    STATE.with(|cell| *cell.borrow_mut() = None);
}

/// Runs `f` with the shell state. `None` when the state is busy: some shell calls send messages back to us before
/// they return. What must not get lost then goes through `post_task`, so nothing nests.
fn with_state<T>(f: impl FnOnce(&mut ShellState) -> T) -> Option<T> {
    STATE.with(|cell| cell.try_borrow_mut().ok()?.as_mut().map(f))
}

/// Messages that are dealt with later when the state is busy. For all of these `handle` needs only the two numbers.
/// Not in here: timers, which come again by themselves, and raw input, which cannot be read later.
fn can_wait(message: u32) -> bool {
    const REGISTERED: u32 = 0xC000;
    matches!(
        message,
        WM_DISPLAYCHANGE | WM_DPICHANGED | WM_POWERBROADCAST | WM_WTSSESSION_CHANGE | WM_HOTKEY | WM_APP..REGISTERED
    ) || message >= REGISTERED
}

unsafe extern "system" fn window_proc(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    // SAFETY: this is the window procedure of our own window, and the arguments come from Windows.
    unsafe {
        match message {
            WM_RUN => {
                let run = |state: &mut ShellState| {
                    while let Some(task) = next_task() {
                        task(state);
                    }
                };
                if with_state(run).is_none() {
                    wake(window);
                }
                return LRESULT(0);
            }
            WM_SETTINGCHANGE => {
                let is_work_area = w.0 as u32 == SPI_SETWORKAREA.0;
                // Null or a string that is valid during the message, so it is read before anything can be put off.
                let section = if l.0 == 0 { None } else { PCWSTR(l.0 as *const u16).to_string().ok() };
                let change = move |state: &mut ShellState| {
                    state.setting_changed(is_work_area, section.unwrap_or_default());
                };
                let mut change = Some(change);
                with_state(|state| change.take().map(|change| change(state)));
                if let Some(change) = change {
                    post_task(window, Box::new(change));
                }
                return DefWindowProcW(window, message, w, l);
            }
            WM_ENDSESSION if w.0 != 0 => {
                // The last chance before the process is ended. The record on disk makes this independent of `STATE`.
                taskbar::restore();
                with_state(|state| {
                    // Another app can still stop the sign-out. Until this process ends the taskbar stays visible.
                    state.unguard_taskbar();
                    state.publish();
                    if let Some(end) = &state.on_session_end {
                        end();
                    }
                });
                return LRESULT(0);
            }
            WM_CLOSE => {
                with_state(ShellState::tear_down);
                let _ = DestroyWindow(window);
                return LRESULT(0);
            }
            WM_DESTROY => {
                PostQuitMessage(0);
                return LRESULT(0);
            }
            _ => {}
        }
        match with_state(|state| state.handle(message, w, l)) {
            Some(true) => LRESULT(0),
            Some(false) => DefWindowProcW(window, message, w, l),
            None => {
                if can_wait(message) {
                    post_task(
                        window,
                        Box::new(move |state| {
                            state.handle(message, w, l);
                        }),
                    );
                }
                DefWindowProcW(window, message, w, l)
            }
        }
    }
}

/// Explorer showed its taskbar although we hid it (Win key, auto-hide reveal, restart of a flyout): hide it again.
unsafe extern "system" fn on_taskbar_shown(
    _: HWINEVENTHOOK,
    _: u32,
    window: HWND,
    object: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    if object == OBJID_WINDOW.0 && window.0 as isize == HIDDEN_TASKBAR.load(Ordering::Acquire) {
        taskbar::hide_window(window);
        // Explorer often shows it several times in a row, and one of those events can get lost.
        post_task(hwnd(SHELL_WINDOW.load(Ordering::Acquire)), Box::new(ShellState::start_guard));
    }
}

unsafe extern "system" fn on_foreground(_: HWINEVENTHOOK, _: u32, window: HWND, _: i32, _: i32, _: u32, _: u32) {
    let id = window.0 as isize;
    if id == DOCK_WINDOW.load(Ordering::Acquire) {
        return;
    }
    // Queued rather than handled here, so it can never meet a busy state.
    STATE.with(|cell| {
        let own = cell.try_borrow().ok().and_then(|state| state.as_ref().map(|s| s.window));
        if let Some(own) = own {
            post_task(own, Box::new(move |state| state.foreground_changed(hwnd(id))));
        }
    });
}

/// Called by the keyboard hook, so it only leaves a note.
fn number_pressed(press: Press) {
    post_task(hwnd(SHELL_WINDOW.load(Ordering::Acquire)), Box::new(move |state| state.number_pressed(press)));
}

impl ShellState {
    fn emit(&mut self, event: &ShellEvent) {
        for listener in &mut self.listeners {
            listener(event);
        }
    }

    /// Returns true when the message is dealt with.
    fn handle(&mut self, message: u32, w: WPARAM, l: LPARAM) -> bool {
        if message == self.shell_hook_message {
            self.keep_taskbar_hidden();
            self.emit(&ShellEvent::Hook { code: w.0 as u32, window: l.0 });
            return true;
        }
        if message == self.taskbar_created_message {
            log::info!("explorer restarted");
            self.explorer_restarted();
            return true;
        }
        match message {
            WM_APPBAR => {
                self.app_bar_message(w.0 as u32, l.0);
                true
            }
            WM_SECOND_START => {
                if let Some(open) = &self.on_second_start {
                    open();
                }
                true
            }
            WM_RELEASE_TASKBAR => {
                log::info!("asked to give the taskbar back");
                self.set_taskbar_hidden(false);
                true
            }
            WM_HOTKEY => {
                match w.0 as i32 {
                    HOTKEY_ESCAPE => self.hub.signal(Signal::Escape),
                    HOTKEY_FOCUS => self.focus_dock(),
                    _ => {}
                }
                true
            }
            WM_INPUT => {
                self.raw_input(HRAWINPUT(l.0 as *mut core::ffi::c_void));
                // Windows wants to see it as well, to free it.
                false
            }
            WM_DISPLAYCHANGE | WM_DPICHANGED => {
                self.start_timer(TIMER_DISPLAY, DISPLAY_QUIET_MS);
                false
            }
            WM_POWERBROADCAST => {
                if let Some(power) = Power::from_broadcast(w.0 as u32) {
                    self.power_changed(power);
                }
                false
            }
            WM_SCREEN => {
                if let Some(power) = Power::from_screen(w.0 as u32) {
                    self.power_changed(power);
                }
                true
            }
            WM_WTSSESSION_CHANGE => {
                match w.0 as u32 {
                    WTS_SESSION_LOCK => self.set_locked(true),
                    WTS_SESSION_UNLOCK => self.set_locked(false),
                    _ => {}
                }
                true
            }
            WM_TIMER => {
                self.stop_timer(w.0);
                match w.0 {
                    TIMER_DISPLAY => self.display_changed(),
                    TIMER_WAKE => self.woke_up(),
                    TIMER_PEEK => self.end_peek(),
                    TIMER_GUARD => self.guard_tick(),
                    TIMER_REST => self.emit(&ShellEvent::AtRest(true)),
                    TIMER_GIVE_BACK if self.hidden_taskbar.is_none() => self.give_taskbar_back(),
                    _ => {}
                }
                true
            }
            _ => false,
        }
    }

    fn start_timer(&self, id: usize, ms: u32) {
        // SAFETY: a timer on our own window. Setting it again restarts it, which is the debounce.
        unsafe { SetTimer(Some(self.window), id, ms, None) };
    }

    fn stop_timer(&self, id: usize) {
        // SAFETY: our own window and timer id.
        let _ = unsafe { KillTimer(Some(self.window), id) };
    }

    // ----- The dock window -------------------------------------------------------------------------------------

    pub fn attach_dock(&mut self, dock: WindowId) {
        DOCK_WINDOW.store(dock.0, Ordering::Release);
        self.dock = Some(dock.get());
        self.place(false);
    }

    /// The page has painted: the dock may appear, and the taskbar may go. In this order, so that nobody has to wait
    /// for Explorer to see the dock.
    pub fn show_dock(&mut self) {
        self.dock_shown = true;
        self.apply_dock_visibility();
        log::info!("dock on screen");
        self.start_timer(TIMER_REST, REST_AFTER_MS);
        self.update_taskbar();
    }

    /// The page died. Until it has painted again there is no dock, so nothing may be missing because of it.
    pub fn dock_lost(&mut self) {
        self.dock_shown = false;
        self.set_open(false);
        self.update_taskbar();
        self.apply_dock_visibility();
    }

    fn apply_dock_visibility(&self) {
        let Some(dock) = self.dock else { return };
        let visible = self.dock_shown && !self.suspended() && !self.peeking;
        // SAFETY: async calls on a window of our own process; a dead handle makes them fail.
        unsafe {
            let _ = ShowWindowAsync(dock, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE });
            if visible {
                let _ = SetWindowPos(
                    dock,
                    Some(HWND_TOPMOST),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
                );
            }
        }
    }

    pub fn set_zoom(&mut self, zoom: f64) {
        if (zoom - self.zoom).abs() > f64::EPSILON {
            self.zoom = zoom;
            let primary = Monitor::primary();
            self.display_scale = primary.scale;
            self.monitor = primary.zoomed(zoom);
            self.place(false);
            // The size in CSS pixels changes even if the window stays where it is.
            self.publish();
        }
    }

    fn measure_taskbar(&mut self) -> bool {
        let measured = taskbar::height(self.display_scale, self.monitor.height());
        if measured != self.taskbar_height_px {
            log::info!(
                "native taskbar height: {} px ({:.2} CSS px at scale {})",
                measured,
                f64::from(measured) / self.display_scale,
                self.display_scale
            );
            self.taskbar_height_px = measured;
            return true;
        }
        false
    }

    pub fn set_reserve(&mut self, height: f64) {
        let height = if height.is_finite() { height.clamp(0.0, 200.0) } else { 0.0 };
        if height != self.reserve {
            self.reserve = height;
            self.place(false);
        }
    }

    /// Reserves the strip and puts the dock window on the bottom edge. With `verify`, only if something is off: our
    /// own reservation causes the broadcast that leads here, and it must not loop.
    fn place(&mut self, verify: bool) {
        let thickness = self.monitor.to_pixels(self.reserve);
        // While the page still loads, the dock already goes where it will be, and does not jump when it appears.
        let owns_edge = self.hidden_taskbar.is_some() || (self.wants_taskbar_hidden && !self.dock_shown);
        let bottom = self.app_bar.place(&self.monitor, thickness, owns_edge, verify);
        let Some(dock) = self.dock else { return };
        let height = self.monitor.to_pixels(DOCK_WINDOW_HEIGHT).min(self.monitor.height());
        let mut actual = Default::default();
        // SAFETY: `actual` outlives the call; the handles are ours.
        unsafe {
            if GetWindowRect(dock, &mut actual).is_ok()
                && actual.left == self.monitor.bounds.left
                && actual.right == self.monitor.bounds.right
                && actual.bottom == bottom
                && actual.top == bottom - height
            {
                return;
            }
            let _ = SetWindowPos(
                dock,
                Some(HWND_TOPMOST),
                self.monitor.bounds.left,
                bottom - height,
                self.monitor.width(),
                height,
                SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
            );
        }
        log::info!(
            "dock placed: {} x {height} px, bottom at {bottom}, scale {}",
            self.monitor.width(),
            self.monitor.scale
        );
        self.publish();
    }

    fn publish(&self) {
        self.hub.publish(StateMessage::Dock(DockState {
            width: f64::from(self.monitor.width()) / self.monitor.scale,
            height: f64::from(self.monitor.to_pixels(DOCK_WINDOW_HEIGHT).min(self.monitor.height()))
                / self.monitor.scale,
            scale: self.monitor.scale,
            taskbar_height: f64::from(self.taskbar_height_px) / self.display_scale,
            suspended: self.suspended(),
            replaces_taskbar: self.hidden_taskbar.is_some(),
        }));
    }

    fn setting_changed(&mut self, is_work_area: bool, section: String) {
        let taskbar_changed = self.measure_taskbar();
        if is_work_area {
            self.place(true);
        }
        if taskbar_changed {
            self.publish();
        }
        self.emit(&ShellEvent::SettingChanged { section });
    }

    fn display_changed(&mut self) {
        let primary = Monitor::primary();
        self.display_scale = primary.scale;
        self.monitor = primary.zoomed(self.zoom);
        self.measure_taskbar();
        log::info!("display changed: {:?}, taskbar {} px", self.monitor, self.taskbar_height_px);
        self.place(false);
        self.publish();
        self.emit(&ShellEvent::DisplayChanged);
    }

    fn power_changed(&mut self, power: Power) {
        let said = match power {
            Power::Sleeps => "the PC goes to sleep",
            Power::Woke => "the PC woke up",
            Power::ScreenOff => "the screen is off",
            Power::ScreenOn => "the screen is on",
        };
        match self.wake.hear(power, Instant::now()) {
            Answer::Nothing => log::info!("power: {said}"),
            Answer::WokeUp(wait) => {
                log::info!("power: {said}, wake-up steps follow");
                self.start_timer(TIMER_WAKE, wait.as_millis() as u32);
            }
            Answer::Known(ago) => log::info!("power: {said}, wake-up steps already ran {} ms ago", ago.as_millis()),
        }
    }

    fn woke_up(&mut self) {
        self.wake.handled(Instant::now());
        log::info!("resumed: running the wake-up steps");
        self.display_changed();
        self.renew_number_keys();
        self.emit(&ShellEvent::Resumed);
    }

    fn app_bar_message(&mut self, notification: u32, l: isize) {
        match notification {
            appbar::POSITION_CHANGED => self.place(true),
            appbar::FULLSCREEN => {
                self.shell_says_fullscreen = l != 0;
                self.evaluate_fullscreen();
            }
            _ => {}
        }
    }

    // ----- Stepping aside --------------------------------------------------------------------------------------

    fn suspended(&self) -> bool {
        self.fullscreen || self.locked
    }

    fn foreground_changed(&mut self, window: HWND) {
        if self.peeking && !flyouts::belongs_to_taskbar(window) {
            // Give a tray menu the moment it needs to appear next to its icon.
            self.start_timer(TIMER_PEEK, 250);
        }
        self.keep_taskbar_hidden();
        self.evaluate_fullscreen();
        self.emit(&ShellEvent::Foreground { window: window.0 as isize });
    }

    /// The shell's word alone is not enough: it also reports the desktop as fullscreen (Win+D) and then never takes
    /// it back. So the front window must really cover the monitor.
    fn evaluate_fullscreen(&mut self) {
        // SAFETY: no arguments, no ownership.
        let front = unsafe { GetForegroundWindow() };
        let fullscreen = self.shell_says_fullscreen && self.monitor.is_covered_by(front);
        if fullscreen != self.fullscreen {
            self.change_suspension(|state| state.fullscreen = fullscreen);
        }
    }

    fn set_locked(&mut self, locked: bool) {
        if locked != self.locked {
            self.change_suspension(|state| state.locked = locked);
            if !locked {
                self.renew_number_keys();
            }
        }
    }

    fn change_suspension(&mut self, change: impl FnOnce(&mut Self)) {
        let before = self.suspended();
        change(self);
        let now = self.suspended();
        if before != now {
            log::info!(
                "{} (fullscreen: {}, locked: {})",
                if now { "suspended" } else { "back" },
                self.fullscreen,
                self.locked
            );
            self.apply_dock_visibility();
            self.publish();
            self.emit(&ShellEvent::Suspended(now));
        }
    }

    // ----- The Windows taskbar ---------------------------------------------------------------------------------

    /// What the user wants. It happens now, or when the dock is there.
    pub fn set_taskbar_hidden(&mut self, hide: bool) {
        self.wants_taskbar_hidden = hide && !taskbar::must_keep();
        self.update_taskbar();
    }

    /// The taskbar is only ever hidden while there is a dock in its place.
    fn update_taskbar(&mut self) {
        let hide = self.wants_taskbar_hidden && self.dock_shown;
        let changes = hide != self.hidden_taskbar.is_some();
        if changes && hide {
            match taskbar::hide() {
                Ok(window) => self.guard_taskbar(window),
                Err(e) => log::error!("the taskbar stays visible: {e}"),
            }
        } else if changes {
            if let Some(window) = self.hidden_taskbar {
                // `--restore-taskbar` may have used up the record already.
                taskbar::show_window(window);
            }
            self.unguard_taskbar();
            self.give_taskbar_back();
        }
        self.place(!changes);
        self.publish();
    }

    /// Explorer may be too busy to take it. Then again in a moment, for as long as that lasts. If there is no Explorer,
    /// `explorer_restarted` comes back to this.
    fn give_taskbar_back(&self) {
        if !taskbar::restore() && taskbar::find().is_some() {
            self.start_timer(TIMER_GIVE_BACK, 1000);
        }
    }

    fn guard_taskbar(&mut self, window: HWND) {
        self.hidden_taskbar = Some(window);
        HIDDEN_TASKBAR.store(window.0 as isize, Ordering::Release);
        let (thread, process) = taskbar::thread_of(window);
        // SAFETY: a static callback; the hook is removed in `unguard_taskbar` on this same thread.
        let hook = unsafe {
            SetWinEventHook(
                EVENT_OBJECT_SHOW,
                EVENT_OBJECT_SHOW,
                None,
                Some(on_taskbar_shown),
                process,
                thread,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        if hook.is_invalid() {
            log::warn!("the taskbar cannot be watched; it may reappear for a moment");
        } else {
            self.show_hook = Some(hook);
        }
        // It may have been shown between hiding it and hooking it.
        taskbar::hide_window(window);
        self.start_guard();
        self.update_number_keys();
    }

    /// Checks for a moment that the taskbar really stays hidden. One hide is not enough: Explorer shows its taskbar
    /// several times in a row when the work area changes. The timer ends by itself, so nothing polls at rest.
    fn start_guard(&mut self) {
        self.guard_quiet = 0;
        self.start_timer(TIMER_GUARD, GUARD_STEP_MS);
    }

    fn guard_tick(&mut self) {
        let Some(window) = self.hidden_taskbar else { return };
        if self.peeking {
            return;
        }
        if taskbar::is_visible(window) {
            taskbar::hide_window(window);
            self.guard_quiet = 0;
        } else {
            self.guard_quiet += 1;
        }
        if self.guard_quiet < GUARD_QUIET_CHECKS {
            self.start_timer(TIMER_GUARD, GUARD_STEP_MS);
        }
    }

    fn unguard_taskbar(&mut self) {
        HIDDEN_TASKBAR.store(0, Ordering::Release);
        self.hidden_taskbar = None;
        if let Some(hook) = self.show_hook.take() {
            // SAFETY: created on this thread, removed once.
            let _ = unsafe { UnhookWinEvent(hook) };
        }
        if std::mem::take(&mut self.peeking) {
            // Nothing is left to peek at.
            self.apply_dock_visibility();
        }
        self.update_number_keys();
    }

    /// Second line of defence. Explorer has been seen to bring its taskbar back without the hook noticing.
    fn keep_taskbar_hidden(&mut self) {
        if let Some(window) = self.hidden_taskbar
            && !self.peeking
            && taskbar::is_visible(window)
        {
            taskbar::hide_window(window);
            self.start_guard();
        }
    }

    fn explorer_restarted(&mut self) {
        // The hidden window went with the old Explorer, and the new one shows its own. Hiding that starts over with
        // the record: it may be missing, or be left from a SuperBar that died.
        self.unguard_taskbar();
        self.app_bar.forget();
        let primary = Monitor::primary();
        self.display_scale = primary.scale;
        self.monitor = primary.zoomed(self.zoom);
        self.measure_taskbar();
        self.update_taskbar();
        if self.hidden_taskbar.is_none() {
            // Something that could not be undone while there was no Explorer.
            self.give_taskbar_back();
        }
        // SAFETY: our own window.
        let _ = unsafe { RegisterShellHookWindow(self.window) };
        self.emit(&ShellEvent::ExplorerRestarted);
    }

    /// Shows the Windows taskbar until the focus goes elsewhere: the way to tray icons that have no other door.
    pub fn peek_taskbar(&mut self) {
        let Some(window) = self.hidden_taskbar else { return };
        self.peeking = true;
        HIDDEN_TASKBAR.store(0, Ordering::Release);
        self.update_number_keys();
        self.apply_dock_visibility();
        taskbar::show_window(window);
        // Focus on the tray keeps an auto-hidden taskbar up.
        keys::press_win(b'B');
        // Nothing may ever take the focus; do not stay like this for ever.
        self.start_timer(TIMER_PEEK, 20_000);
    }

    /// `x` is the centre of the button in CSS pixels.
    pub fn open_tray(&self, x: f64) {
        let monitor = self.monitor;
        let x = monitor.bounds.left + monitor.to_pixels(x);
        let bottom = monitor.bounds.bottom - monitor.to_pixels(self.reserve);
        // Waits for Explorer several times, so not on this thread.
        std::thread::spawn(move || flyouts::tray(&monitor, x, bottom));
    }

    fn end_peek(&mut self) {
        if !self.peeking {
            return;
        }
        self.peeking = false;
        if let Some(window) = self.hidden_taskbar {
            HIDDEN_TASKBAR.store(window.0 as isize, Ordering::Release);
            taskbar::hide_window(window);
            self.start_guard();
        }
        self.update_number_keys();
        self.apply_dock_visibility();
    }

    // ----- Input -----------------------------------------------------------------------------------------------

    /// While an island is open: Esc closes it although the dock has no focus, and so does a click elsewhere.
    pub fn set_open(&mut self, open: bool) {
        if open == self.island_open {
            return;
        }
        self.island_open = open;
        if open {
            self.stop_timer(TIMER_REST);
            self.emit(&ShellEvent::AtRest(false));
        } else {
            self.start_timer(TIMER_REST, REST_AFTER_MS);
        }
        // SAFETY: hotkey and raw input registrations for our own window, undone in the other branch.
        unsafe {
            if open {
                if let Err(e) = RegisterHotKey(Some(self.window), HOTKEY_ESCAPE, MOD_NOREPEAT, u32::from(VK_ESCAPE.0)) {
                    log::debug!("Esc is taken by another app: {e}");
                }
            } else {
                let _ = UnregisterHotKey(Some(self.window), HOTKEY_ESCAPE);
            }
            let device = RAWINPUTDEVICE {
                usUsagePage: 1,
                usUsage: 2,
                dwFlags: if open { RIDEV_INPUTSINK } else { RIDEV_REMOVE },
                hwndTarget: if open { self.window } else { HWND::default() },
            };
            if let Err(e) = RegisterRawInputDevices(&[device], size_of::<RAWINPUTDEVICE>() as u32) {
                log::warn!("outside clicks cannot be watched: {e}");
            }
        }
    }

    fn raw_input(&self, handle: HRAWINPUT) {
        const BUTTON_DOWN: u16 = 0x0001 | 0x0004 | 0x0010;
        let mut input = RAWINPUT::default();
        let mut size = size_of::<RAWINPUT>() as u32;
        // SAFETY: the buffer is a whole RAWINPUT and `size` says so. The union is read as a mouse only for mice.
        let pressed = unsafe {
            let read = GetRawInputData(
                handle,
                RID_INPUT,
                Some((&raw mut input).cast()),
                &mut size,
                size_of::<RAWINPUTHEADER>() as u32,
            );
            read != u32::MAX
                && input.header.dwType == RIM_TYPEMOUSE.0
                && input.data.mouse.Anonymous.Anonymous.usButtonFlags & BUTTON_DOWN != 0
        };
        if !pressed {
            return;
        }
        let mut at = POINT::default();
        // SAFETY: `at` outlives the call. WindowFromPoint respects the window region, which is exactly the point.
        let under = unsafe {
            let _ = GetCursorPos(&mut at);
            GetAncestor(WindowFromPoint(at), GA_ROOT)
        };
        if self.dock != Some(under) {
            self.hub.signal(Signal::ClickOutside);
        }
    }

    pub fn set_focus_shortcut(&mut self, on: bool) {
        // SAFETY: hotkey registration for our own window. Unregistering first makes repeated calls harmless.
        unsafe {
            let _ = UnregisterHotKey(Some(self.window), HOTKEY_FOCUS);
            if on
                && let Err(e) = RegisterHotKey(
                    Some(self.window),
                    HOTKEY_FOCUS,
                    MOD_CONTROL | MOD_ALT | MOD_NOREPEAT,
                    u32::from(VK_D.0),
                )
            {
                log::warn!("Ctrl+Alt+D is taken by another app: {e}");
            }
        }
    }

    /// Windows + number opens what is on the dock. `on`: the user wants it, and there are apps on the dock.
    pub fn set_number_keys(&mut self, on: bool) {
        self.wants_number_keys = on;
        self.update_number_keys();
    }

    /// The keys are only ours while the dock stands in for the taskbar. On the Windows taskbar they mean its own apps.
    fn update_number_keys(&mut self) {
        let wanted = self.wants_number_keys && self.hidden_taskbar.is_some() && !self.peeking;
        if wanted != self.number_keys.is_some() {
            self.number_keys = if wanted { NumberKeys::start() } else { None };
            log::info!(
                "Windows + number belongs to {}",
                if self.number_keys.is_some() { "the dock" } else { "Windows" }
            );
        }
    }

    fn renew_number_keys(&self) {
        if let Some(keys) = &self.number_keys {
            keys.install_again();
        }
    }

    fn number_pressed(&mut self, Press { index, new_window }: Press) {
        if self.island_open {
            // An open card closes, as after a click on an app.
            self.hub.signal(Signal::ClickOutside);
        }
        self.emit(&ShellEvent::Number { index, new_window });
    }

    fn focus_dock(&self) {
        if let Some(dock) = self.dock
            && !self.suspended()
        {
            crate::dock::take_focus(dock);
            self.hub.signal(Signal::KeyboardFocus);
        }
    }

    pub fn on_second_start(&mut self, open: impl Fn() + Send + 'static) {
        self.on_second_start = Some(Box::new(open));
    }

    pub fn on_session_end(&mut self, end: impl Fn() + Send + 'static) {
        self.on_session_end = Some(Box::new(end));
    }

    fn tear_down(&mut self) {
        self.set_open(false);
        self.set_focus_shortcut(false);
        self.unguard_taskbar();
        self.app_bar.remove();
        self.listeners.clear();
        // SAFETY: everything here was registered on this thread for this window.
        unsafe {
            if let Some(hook) = self.foreground_hook.take() {
                let _ = UnhookWinEvent(hook);
            }
            let _ = WTSUnRegisterSessionNotification(self.window);
            self.power.unregister();
            let _ = DeregisterShellHookWindow(self.window);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_that_matters_is_lost_while_the_state_is_busy() {
        for message in [WM_DISPLAYCHANGE, WM_DPICHANGED, WM_POWERBROADCAST, WM_WTSSESSION_CHANGE, WM_HOTKEY] {
            assert!(can_wait(message));
        }
        for message in [WM_APPBAR, WM_SECOND_START, WM_RELEASE_TASKBAR, WM_SCREEN, 0xC123] {
            assert!(can_wait(message));
        }
        // What these point to is gone later, or they come again.
        assert!(![WM_INPUT, WM_SETTINGCHANGE, WM_TIMER, WM_GETTEXT, WM_NCCREATE].into_iter().any(can_wait));
    }

    #[test]
    fn a_message_from_somebody_else_brings_no_task() {
        // What `WM_RUN` does, whatever came with it.
        assert!(next_task().is_none());
        TASKS.lock().unwrap().push_back(Box::new(|_| {}));
        assert!(next_task().is_some());
        assert!(next_task().is_none());
    }
}
