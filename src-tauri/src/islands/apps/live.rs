//! Tests on the real desktop. They need a person's session with nobody at the keyboard, so they only run when asked:
//!
//! `SUPERBAR_KEEP_TASKBAR=1 cargo test apps::live -- --ignored --nocapture --test-threads=1`
//!
//! They start Character Map and Calculator to have something to click on, open Start and its neighbours, close only
//! that, and put the window that was in front back. No window title is printed.

use std::collections::BTreeMap;
use std::ffi::c_void;
use std::os::windows::io::AsRawHandle;
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HWND, LPARAM, WPARAM};
use windows::Win32::System::Com::IClassFactory;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows::Win32::System::Threading::{
    GR_GDIOBJECTS, GR_USEROBJECTS, GetCurrentProcess, GetGuiResources, GetProcessHandleCount, GetThreadTimes,
    OpenProcess, PROCESS_TERMINATE, TerminateProcess,
};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{ASSOCF_NONE, ASSOCSTR_EXECUTABLE, AssocQueryStringW, FileOpenDialog, IFileOpenDialog};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, FLASHW_CAPTION, FLASHW_STOP, FLASHW_TRAY, FLASHWINFO,
    FlashWindowEx, GetForegroundWindow, IDCANCEL, IDI_WARNING, IDOK, IsHungAppWindow, LoadIconW, MSG, PM_REMOVE,
    PeekMessageW, PostMessageW, RegisterShellHookWindow, RegisterWindowMessageW, SW_SHOWNOACTIVATE, SendMessageW,
    SetForegroundWindow, ShowWindow, WINDOW_EX_STYLE, WM_COMMAND, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    WS_OVERLAPPEDWINDOW, WS_POPUP,
};
use windows::core::{GUID, HRESULT, HSTRING, Interface, PWSTR, s, w};

use crate::contract::{AppsSettings, Pin};
use crate::images::Images;
use crate::shell::flyouts;

use super::contract::{AppItem, AppsIntent, AppsState};
use super::pin_watch::PinWatch;
use super::worker::{Event, Links, Remote};
use super::{badges, desktop, launch, props, sta, taskband, worker};

const CHARMAP: &str = r"C:\Windows\System32\charmap.exe";
const CHARMAP_KEY: &str = r"c:\windows\system32\charmap.exe";

const ONLY_OURS: AppsSettings = AppsSettings { pins: Vec::new(), follow_windows_pins: false };

fn folder(name: &str) -> PathBuf {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/apps-live").join(name);
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    folder
}

/// The worker with everything around it that the app would give it.
struct Dock {
    remote: Remote,
    worker: JoinHandle<()>,
    shell: JoinHandle<()>,
    end_shell: std::sync::mpsc::Sender<()>,
    images: Images,
    states: Arc<Mutex<Vec<(Instant, AppsState)>>>,
    settings: Arc<Mutex<AppsSettings>>,
}

impl Dock {
    fn start(settings: AppsSettings, data: &Path) -> Self {
        assert!(crate::taskbar::must_keep(), "set SUPERBAR_KEEP_TASKBAR=1");
        let images = Images::default();
        let (states, settings) = (Arc::new(Mutex::new(Vec::new())), Arc::new(Mutex::new(settings)));
        let (published, read, write) = (states.clone(), settings.clone(), settings.clone());
        let (saved, saves) = channel();
        let links = Links {
            publish: Box::new(move |state: &AppsState| published.lock().unwrap().push((Instant::now(), state.clone()))),
            images: images.clone(),
            settings: Box::new(move || read.lock().unwrap().clone()),
            save: Box::new(move |change| saved.send(change).unwrap()),
            data: data.to_owned(),
        };
        let (remote, worker) = worker::start(links).unwrap();
        let tell = remote.clone();
        std::thread::spawn(move || {
            for change in saves {
                change.apply(&mut write.lock().unwrap().pins);
                tell.send(Event::SettingsChanged);
            }
        });
        let (end_shell, end) = channel::<()>();
        let tell = remote.clone();
        let shell = std::thread::spawn(move || {
            // SAFETY: a hidden window and a message loop on this thread, both gone at its end.
            unsafe {
                let message = RegisterWindowMessageW(w!("SHELLHOOK"));
                let style = WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                let window =
                    CreateWindowExW(style, w!("STATIC"), None, WS_POPUP, 0, 0, 0, 0, None, None, None, None).unwrap();
                RegisterShellHookWindow(window).unwrap();
                let mut front = GetForegroundWindow();
                while end.try_recv().is_err() {
                    let mut got = MSG::default();
                    while PeekMessageW(&mut got, None, 0, 0, PM_REMOVE).as_bool() {
                        if got.message == message {
                            tell.send(Event::Hook { code: got.wParam.0 as u32, window: got.lParam.0 });
                        }
                        DispatchMessageW(&got);
                    }
                    // The app gets an event for this. For a test, looking is enough.
                    if front != GetForegroundWindow() {
                        front = GetForegroundWindow();
                        tell.send(Event::Front);
                    }
                    std::thread::sleep(Duration::from_millis(5));
                }
                DestroyWindow(window).unwrap();
            }
        });
        Self { remote, worker, shell, end_shell, images, states, settings }
    }

    fn state(&self) -> AppsState {
        self.states.lock().unwrap().last().map(|(_, state)| state.clone()).unwrap_or_default()
    }

    fn published(&self) -> usize {
        self.states.lock().unwrap().len()
    }

    /// Waits until the state looks right, and says how long that took.
    fn wait(&self, what: &str, right: impl Fn(&AppsState) -> bool) -> AppsState {
        let start = Instant::now();
        loop {
            let state = self.state();
            if right(&state) {
                println!("  {what}: {} ms", start.elapsed().as_millis());
                return state;
            }
            assert!(start.elapsed() < Duration::from_secs(8), "never happened: {what}");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn intent(&self, intent: AppsIntent) {
        self.remote.send(Event::Intent(intent));
    }

    fn png(&self, key: &str) -> Vec<u8> {
        self.images.respond(key).into_body()
    }

    fn stop(self) {
        let (start, last) = (Instant::now(), self.state());
        self.remote.send(Event::Stop);
        sta::join_soon(self.worker, Duration::from_secs(3)).expect("the worker ends");
        println!("  stopped in {} ms", start.elapsed().as_millis());
        let mut used = last.items.into_iter().filter_map(|item| item.icon);
        assert!(used.all(|icon| !self.images.contains(&icon)), "the pictures are gone");
        let _ = self.end_shell.send(());
        self.shell.join().unwrap();
    }
}

fn size_of_png(png: &[u8]) -> (u32, u32) {
    let number = |at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
    (number(16), number(20))
}

fn cpu_time(thread: &JoinHandle<()>) -> Duration {
    let mut times = [FILETIME::default(); 4];
    let [created, exited, kernel, user] = &mut times;
    // SAFETY: a thread nobody has joined yet, and four places for the answer.
    unsafe { GetThreadTimes(HANDLE(thread.as_raw_handle()), created, exited, kernel, user) }.unwrap();
    let ticks = |time: &FILETIME| u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime);
    Duration::from_nanos((ticks(kernel) + ticks(user)) * 100)
}

#[test]
#[ignore = "looks at the real desktop"]
fn the_real_desktop() {
    let (data, icons) = (folder("data"), folder("icons"));
    for round in ["first start", "second start, icons are on disk"] {
        println!("{round}");
        let dock = Dock::start(AppsSettings { follow_windows_pins: true, ..ONLY_OURS }, &data);
        dock.wait("first state", |state| !state.items.is_empty());
        dock.wait("the pins of windows", |state| state.items.iter().any(|item| item.pinned));
        let state = dock.wait("every icon", |state| state.items.iter().all(|item| item.icon.is_some() || item.missing));
        std::thread::sleep(Duration::from_millis(1500));

        let windows: usize = state.items.iter().map(|item| item.windows.len()).sum();
        let pins = dock.settings.lock().unwrap().pins.len();
        println!("  {} buttons, {pins} pins, {windows} windows, {} states", state.items.len(), dock.published());
        let mut processes = BTreeMap::<String, usize>::new();
        for (number, item) in dock.state().items.iter().enumerate() {
            let png = item.icon.as_deref().map(|key| dock.png(key)).unwrap_or_default();
            let size = if png.is_empty() { (0, 0) } else { size_of_png(&png) };
            println!(
                "  {number:02} {} windows={} {size:?} named={} missing={} file={} {}",
                if item.pinned { "pin" } else { "   " },
                item.windows.len(),
                !item.name.is_empty(),
                item.missing,
                item.has_file,
                item.key
            );
            std::fs::write(icons.join(format!("{number:02}.png")), png).unwrap();
            for window in &item.windows {
                let process = desktop::process_of(desktop::handle(desktop::from_u32(window.id)));
                let path = desktop::process(process).path.unwrap_or_default();
                *processes.entry(path.rsplit('\\').next().unwrap_or_default().to_lowercase()).or_default() += 1;
            }
        }
        println!("  windows per process: {processes:?}");

        let (before, states) = (cpu_time(&dock.worker), dock.published());
        std::thread::sleep(Duration::from_secs(3));
        println!(
            "  at rest for 3 s: {:?} of CPU, {} states",
            cpu_time(&dock.worker) - before,
            dock.published() - states
        );
        dock.stop();
    }
}

/// Ends the Character Maps of a test, whatever happens to the test.
struct Guests {
    front: HWND,
    before: Vec<u32>,
}

fn charmaps() -> Vec<u32> {
    let windows = desktop::all_windows();
    let mut processes: Vec<u32> =
        windows.into_iter().map(|window| desktop::process_of(desktop::handle(window))).collect();
    processes.sort_unstable();
    processes.dedup();
    processes.retain(|id| desktop::process(*id).path.is_some_and(|path| path.eq_ignore_ascii_case(CHARMAP)));
    processes
}

impl Guests {
    fn new() -> Self {
        // SAFETY: no arguments.
        Self { front: unsafe { GetForegroundWindow() }, before: charmaps() }
    }
}

impl Drop for Guests {
    fn drop(&mut self) {
        for id in charmaps().into_iter().filter(|id| !self.before.contains(id)) {
            // SAFETY: a Character Map that was not there before this test; the handle is closed.
            unsafe {
                if let Ok(process) = OpenProcess(PROCESS_TERMINATE, false, id) {
                    let _ = TerminateProcess(process, 0);
                    let _ = CloseHandle(process);
                }
            }
        }
        desktop::earn_foreground();
        if !desktop::is_flyout(self.front) {
            // SAFETY: fails harmlessly when the window is gone.
            let _ = unsafe { SetForegroundWindow(self.front) };
        }
    }
}

fn charmap(state: &AppsState) -> AppItem {
    state.items.iter().find(|item| item.key == CHARMAP_KEY).cloned().unwrap_or_else(|| panic!("no such button"))
}

fn active(item: &AppItem) -> Option<u32> {
    item.windows.iter().find(|window| window.active).map(|window| window.id)
}

fn flash(window: u32, on: bool) {
    let info = FLASHWINFO {
        cbSize: size_of::<FLASHWINFO>() as u32,
        hwnd: desktop::handle(desktop::from_u32(window)),
        dwFlags: if on { FLASHW_TRAY | FLASHW_CAPTION } else { FLASHW_STOP },
        uCount: 3,
        dwTimeout: 0,
    };
    // SAFETY: a whole structure with its size.
    let _ = unsafe { FlashWindowEx(&info) };
}

#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn every_action_on_a_real_app() {
    let guests = Guests::new();
    assert!(guests.before.is_empty(), "close Character Map first");
    let key = || CHARMAP_KEY.to_owned();
    let pin = |id: &str, name: &str, path: &str| Pin {
        id: id.into(),
        name: name.into(),
        path: path.into(),
        pinned_here: true,
        ..Pin::default()
    };
    let pins = vec![pin("1", "Character Map", CHARMAP), pin("2", "Gone", r"C:\Windows\not-there.exe")];
    let dock = Dock::start(AppsSettings { pins, ..ONLY_OURS }, &folder("data-actions"));
    let state = dock.wait("pins", |state| state.items.iter().filter(|item| item.pinned).count() == 2);
    assert!(charmap(&state).windows.is_empty());
    dock.wait("a pin without a file is missing", |state| state.items.iter().any(|item| item.missing));

    dock.intent(AppsIntent::Click { key: key() });
    let state = dock.wait("a click launches", |state| active(&charmap(state)).is_some());
    let first = active(&charmap(&state)).unwrap();

    dock.intent(AppsIntent::NewWindow { key: key() });
    let state = dock.wait("a new window", |state| {
        charmap(state).windows.len() == 2 && active(&charmap(state)).is_some_and(|window| window != first)
    });
    let second = active(&charmap(&state)).unwrap();

    for expected in [first, second, first] {
        dock.intent(AppsIntent::Click { key: key() });
        dock.wait("a click shows the next window", |state| active(&charmap(state)) == Some(expected));
    }
    dock.intent(AppsIntent::FocusWindow { window: second });
    dock.wait("a chosen window comes to the front", |state| active(&charmap(state)) == Some(second));

    flash(first, true);
    let asks = |state: &AppsState, window| charmap(state).windows.iter().any(|w| w.id == window && w.attention);
    dock.wait("a flashing window asks for attention", |state| asks(state, first));
    flash(first, false);
    std::thread::sleep(Duration::from_millis(200));
    assert!(asks(&dock.state(), first), "until somebody looks");
    dock.intent(AppsIntent::FocusWindow { window: first });
    dock.wait("looking at it is enough", |state| !asks(state, first) && active(&charmap(state)) == Some(first));

    dock.intent(AppsIntent::CloseWindow { window: second });
    dock.wait("one window closes", |state| charmap(state).windows.len() == 1);

    dock.intent(AppsIntent::FocusWindow { window: first });
    dock.wait("the other is active", |state| active(&charmap(state)) == Some(first));
    dock.intent(AppsIntent::Click { key: key() });
    dock.wait("a click on the only, active window minimises", |state| {
        charmap(state).windows[0].minimised && !charmap(state).windows[0].active
    });
    dock.intent(AppsIntent::Click { key: key() });
    dock.wait("and brings it back", |state| {
        !charmap(state).windows[0].minimised && active(&charmap(state)) == Some(first)
    });

    // The message an app's SetOverlayIcon sends, straight to our window: Explorer keeps its own while this test runs.
    // SAFETY: a system icon, and a window of this process.
    unsafe {
        let icon = LoadIconW(None, IDI_WARNING).unwrap();
        let badge = |icon: isize| {
            let (window, message) = (desktop::handle(dock.remote.window()), badges::SET_OVERLAY);
            SendMessageW(window, message, Some(WPARAM(desktop::from_u32(first) as usize)), Some(LPARAM(icon)));
        };
        badge(icon.0 as isize);
        let state = dock.wait("a badge", |state| charmap(state).badge.is_some());
        println!("  badge size {:?}", size_of_png(&dock.png(&charmap(&state).badge.unwrap())));
        badge(0);
        dock.wait("no badge", |state| charmap(state).badge.is_none());
    }

    let at = |state: &AppsState| state.items.iter().position(|item| item.key == CHARMAP_KEY).unwrap();
    dock.intent(AppsIntent::Unpin { key: key() });
    let state = dock.wait("unpinned, it stays while it runs", |state| !charmap(state).pinned);
    assert_eq!((at(&state), charmap(&state).windows.len()), (0, 1), "in its place");
    dock.intent(AppsIntent::Pin { key: key() });
    let state = dock.wait("pinned again", |state| charmap(state).pinned);
    assert_eq!((at(&state), state.items.iter().filter(|item| item.pinned).count()), (0, 2));
    let pins = dock.settings.lock().unwrap().pins.clone();
    assert!(pins[0].path.eq_ignore_ascii_case(CHARMAP), "saved in front of the other pin");

    let mut keys: Vec<String> = state.items.iter().map(|item| item.key.clone()).collect();
    keys.reverse();
    dock.intent(AppsIntent::Reorder { keys: keys.clone() });
    dock.wait("dragged into another order", |state| state.items.iter().map(|item| &item.key).eq(keys.iter()));
    std::thread::sleep(Duration::from_millis(200));
    assert!(dock.settings.lock().unwrap().pins[1].path.eq_ignore_ascii_case(CHARMAP), "and saved");

    dock.remote.send(Event::Suspend(true));
    let states = dock.published();
    dock.intent(AppsIntent::NewWindow { key: key() });
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(dock.published(), states, "nothing happens behind a fullscreen app");
    dock.remote.send(Event::Suspend(false));
    dock.wait("afterwards it catches up", |state| charmap(state).windows.len() == 2);

    dock.intent(AppsIntent::CloseAll { key: key() });
    dock.wait("all windows close", |state| charmap(state).windows.is_empty());
    dock.stop();
    let start = Instant::now();
    while !charmaps().is_empty() {
        assert!(start.elapsed() < Duration::from_secs(3), "closed windows end the program");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The dock does not take the focus, so whatever is open stays open when it is clicked.
#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn an_open_flyout_is_in_nobodys_way() {
    let guests = Guests::new();
    assert!(guests.before.is_empty(), "close Character Map first");
    let pin = Pin { id: "1".into(), path: CHARMAP.into(), pinned_here: true, ..Pin::default() };
    let dock = Dock::start(AppsSettings { pins: vec![pin], ..ONLY_OURS }, &folder("data-flyout"));
    dock.wait("pins", |state| !state.items.is_empty());
    // SAFETY: no arguments.
    let front = || unsafe { GetForegroundWindow() };
    for open in [flyouts::start, flyouts::notifications, flyouts::quick_settings] {
        desktop::earn_foreground();
        assert!(!desktop::is_flyout(front()));
        open();
        let start = Instant::now();
        while !desktop::is_flyout(front()) {
            assert!(
                start.elapsed() < Duration::from_secs(4),
                "no flyout, but {}",
                desktop::look_at(front().0 as isize).1.class
            );
            std::thread::sleep(Duration::from_millis(20));
        }
        std::thread::sleep(Duration::from_millis(400));
        dock.intent(AppsIntent::Click { key: CHARMAP_KEY.into() });
        dock.wait("the app is in front", |state| active(&charmap(state)).is_some());
        assert!(!desktop::is_flyout(front()));
    }
    dock.intent(AppsIntent::CloseAll { key: CHARMAP_KEY.into() });
    dock.wait("closed", |state| charmap(state).windows.is_empty());
    dock.stop();
}

/// What a browser does for an installed web app: the window opens first, and says which app it is afterwards.
#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn a_web_app_says_late_who_it_is() {
    let _guests = Guests::new();
    let dock = Dock::start(ONLY_OURS, &folder("data-web-app"));
    let (end, ended) = channel::<()>();
    let (tell, named) = channel::<()>();
    let window = sta::spawn("test-web-app", move || {
        // SAFETY: a window of this thread, far away from every monitor, gone at the end.
        unsafe {
            let (style, title) = (WS_OVERLAPPEDWINDOW, w!("SuperBar test"));
            let extended = WINDOW_EX_STYLE::default();
            let window =
                CreateWindowExW(extended, w!("STATIC"), title, style, -9000, 0, 300, 200, None, None, None, None)
                    .unwrap();
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            let mut step = 0;
            while ended.try_recv().is_err() {
                let mut got = MSG::default();
                while PeekMessageW(&mut got, None, 0, 0, PM_REMOVE).as_bool() {
                    DispatchMessageW(&got);
                }
                step += 1;
                if step == 60 {
                    let store: IPropertyStore = SHGetPropertyStoreForWindow(window).unwrap();
                    for (key, value) in [
                        (props::RELAUNCH_COMMAND, format!("\"{CHARMAP}\" --app-id=abc")),
                        (props::RELAUNCH_NAME, "Test web app".to_owned()),
                        (props::RELAUNCH_ICON, format!("{CHARMAP},0")),
                        (props::APP_ID, "SuperBarTest._crx_abc".to_owned()),
                    ] {
                        store.SetValue(&key, &PROPVARIANT::from(value.as_str())).unwrap();
                    }
                    tell.send(()).unwrap();
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            DestroyWindow(window).unwrap();
        }
    })
    .unwrap();
    let own = std::env::current_exe().unwrap().to_string_lossy().to_lowercase();
    dock.wait("it starts as its browser", |state| state.items.iter().any(|item| item.key == own));
    named.recv().unwrap();
    let state = dock.wait("it becomes itself", |state| {
        let app = state.items.iter().find(|item| item.key == "aumid:superbartest._crx_abc");
        app.is_some_and(|app| app.name == "Test web app" && app.icon.is_some())
    });
    assert!(state.items.iter().all(|item| item.key != own));

    dock.intent(AppsIntent::Pin { key: "aumid:superbartest._crx_abc".into() });
    dock.wait("pinned", |state| state.items.iter().any(|item| item.pinned));
    let pin = dock.settings.lock().unwrap().pins[0].clone();
    assert_eq!((pin.path.as_str(), pin.arguments.as_deref()), (CHARMAP, Some("--app-id=abc")), "starts as the web app");
    end.send(()).unwrap();
    window.join().unwrap();
    dock.wait("closed, the pin stays", |state| state.items.iter().any(|item| item.pinned && item.windows.is_empty()));
    dock.stop();
}

/// Calculator lives in a frame of `ApplicationFrameHost.exe`, like every Store app of the old kind.
#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn a_store_app_keeps_its_identity() {
    const ID: &str = "Microsoft.WindowsCalculator_8wekyb3d8bbwe!App";
    let guests = Guests::new();
    let running =
        |dock: &Dock| dock.state().items.iter().any(|item| item.key == key_of(ID) && !item.windows.is_empty());
    let pin = Pin { id: "1".into(), path: format!("shell:AppsFolder\\{ID}"), pinned_here: true, ..Pin::default() };
    let dock = Dock::start(AppsSettings { pins: vec![pin], ..ONLY_OURS }, &folder("data-store"));
    dock.wait("pins", |state| state.items.iter().any(|item| item.pinned && (item.icon.is_some() || item.missing)));
    if running(&dock) || dock.state().items.iter().any(|item| item.missing) {
        println!("  skipped: Calculator is running or not installed");
        return dock.stop();
    }
    let calculator = |state: &AppsState| state.items.iter().find(|item| item.key == key_of(ID)).cloned().unwrap();
    dock.intent(AppsIntent::Click { key: key_of(ID) });
    dock.wait("a click launches", |state| active(&calculator(state)).is_some());
    let window = active(&calculator(&dock.state())).unwrap();
    let frame = desktop::process(desktop::process_of(desktop::handle(desktop::from_u32(window)))).path.unwrap();
    println!("  its window belongs to {}", frame.rsplit('\\').next().unwrap());

    dock.intent(AppsIntent::Unpin { key: key_of(ID) });
    dock.wait("recognised without its pin", |state| {
        let app = calculator(state);
        !app.pinned && app.windows.len() == 1 && !app.name.is_empty() && app.icon.is_some()
    });
    dock.intent(AppsIntent::Click { key: key_of(ID) });
    dock.wait("minimised it is still itself", |state| calculator(state).windows[0].minimised);
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(calculator(&dock.state()).windows.len(), 1);
    dock.intent(AppsIntent::Click { key: key_of(ID) });
    dock.wait("and back", |state| active(&calculator(state)) == Some(window));
    let png = dock.png(&calculator(&dock.state()).icon.unwrap());
    println!("  icon {:?}", size_of_png(&png));
    dock.intent(AppsIntent::CloseAll { key: key_of(ID) });
    dock.wait("closed", |state| state.items.iter().all(|item| item.key != key_of(ID)));
    dock.stop();
    drop(guests);
}

fn key_of(app_id: &str) -> String {
    format!("aumid:{}", app_id.to_lowercase())
}

/// A window that does not answer must not hold up anything else.
#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn a_hung_window_blocks_nothing() {
    let _guests = Guests::new();
    let dock = Dock::start(ONLY_OURS, &folder("data-hung"));
    let (wake, sleeping) = channel::<()>();
    let window = std::thread::spawn(move || {
        // SAFETY: a window of this thread, far away from every monitor, gone at the end.
        unsafe {
            let (style, extended) = (WS_OVERLAPPEDWINDOW, WINDOW_EX_STYLE::default());
            let title = w!("SuperBar test");
            let window =
                CreateWindowExW(extended, w!("STATIC"), title, style, -9000, 0, 300, 200, None, None, None, None)
                    .unwrap();
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            // Windows only calls a window hung when a message has been waiting for five seconds.
            PostMessageW(Some(window), WM_COMMAND, WPARAM(0), LPARAM(0)).unwrap();
            let _ = sleeping.recv();
            DestroyWindow(window).unwrap();
        }
    });
    let own = std::env::current_exe().unwrap().to_string_lossy().to_lowercase();
    let mine = |state: &AppsState| state.items.iter().find(|item| item.key == own).cloned();
    let state = dock.wait("listed", |state| mine(state).is_some());
    let id = mine(&state).unwrap().windows[0].id;
    // SAFETY: a lookup.
    while !unsafe { IsHungAppWindow(desktop::handle(desktop::from_u32(id))) }.as_bool() {
        std::thread::sleep(Duration::from_millis(50));
    }
    std::thread::sleep(Duration::from_millis(500));
    for intent in [
        AppsIntent::FocusWindow { window: id },
        AppsIntent::Click { key: own.clone() },
        AppsIntent::CloseWindow { window: id },
    ] {
        dock.intent(intent);
        let (states, start) = (dock.published(), Instant::now());
        let pinned = mine(&dock.state()).is_some_and(|item| item.pinned);
        dock.intent(if pinned { AppsIntent::Unpin { key: own.clone() } } else { AppsIntent::Pin { key: own.clone() } });
        while dock.published() == states {
            assert!(start.elapsed() < Duration::from_secs(1), "the worker is stuck");
            std::thread::sleep(Duration::from_millis(1));
        }
        println!("  the next action took {} ms", start.elapsed().as_millis());
    }
    let item = mine(&dock.state()).expect("it keeps its button while it hangs");
    println!("  {} window(s) while it hangs", item.windows.len());
    wake.send(()).unwrap();
    window.join().unwrap();
    dock.stop();
}

#[test]
#[ignore = "looks at the real desktop"]
fn starting_and_stopping_leaves_nothing_behind() {
    let data = folder("data-leaks");
    let round = || {
        let dock = Dock::start(AppsSettings { follow_windows_pins: true, ..ONLY_OURS }, &data);
        dock.wait("icons", |state| state.items.len() > 1 && state.items.iter().all(|i| i.icon.is_some() || i.missing));
        dock.stop();
        let mut handles = 0;
        // SAFETY: our own process, and a place for the answer.
        unsafe {
            GetProcessHandleCount(GetCurrentProcess(), &mut handles).unwrap();
            (
                handles,
                GetGuiResources(GetCurrentProcess(), GR_GDIOBJECTS),
                GetGuiResources(GetCurrentProcess(), GR_USEROBJECTS),
            )
        }
    };
    // The shell loads its libraries during the first rounds.
    let mut before = round();
    for _ in 0..5 {
        before = round();
    }
    let mut after = before;
    for _ in 0..15 {
        after = round();
    }
    println!("  handles, GDI and USER objects: {before:?}, 15 rounds later {after:?}");
    assert!(after.0 <= before.0 + 15 && after.1 <= before.1 + 5 && after.2 <= before.2 + 5);
}

/// Past any file manager that replaces it for this user: only the original has a button we can press from here.
fn windows_own_dialog() -> IFileOpenDialog {
    type GetClassObject = unsafe extern "system" fn(*const GUID, *const GUID, *mut *mut c_void) -> HRESULT;
    // SAFETY: the documented entry point of every COM library, with its documented signature.
    unsafe {
        let library = LoadLibraryW(w!("comdlg32.dll")).unwrap();
        let entry = GetProcAddress(library, s!("DllGetClassObject")).unwrap();
        let entry = std::mem::transmute::<unsafe extern "system" fn() -> isize, GetClassObject>(entry);
        let mut factory = std::ptr::null_mut();
        entry(&FileOpenDialog, &IClassFactory::IID, &mut factory).ok().unwrap();
        IClassFactory::from_raw(factory).CreateInstance(None).unwrap()
    }
}

#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn a_file_is_picked_in_the_dialog() {
    let _guests = Guests::new();
    for (button, expected) in [(IDOK, Some(CHARMAP)), (IDCANCEL, None)] {
        let before = desktop::all_windows();
        let picker = sta::spawn("test-pick", || {
            let dialog = windows_own_dialog();
            // SAFETY: a COM call on a live object.
            unsafe { dialog.SetFileName(&HSTRING::from(CHARMAP)) }.unwrap();
            launch::ask_for_app(&dialog).unwrap()
        })
        .unwrap();
        // The dialog of our own process that was not there before.
        let end = Instant::now() + Duration::from_secs(8);
        let dialog = loop {
            let new = desktop::all_windows().into_iter().find(|window| {
                let (_, traits) = desktop::look_at(*window);
                !before.contains(window)
                    && traits.class == "#32770"
                    && traits.visible
                    && desktop::process_of(desktop::handle(*window)) == std::process::id()
            });
            if let Some(window) = new {
                break window;
            }
            assert!(Instant::now() < end, "no dialog");
            std::thread::sleep(Duration::from_millis(20));
        };
        std::thread::sleep(Duration::from_millis(700));
        // SAFETY: a dialog of this process.
        unsafe { PostMessageW(Some(desktop::handle(dialog)), WM_COMMAND, WPARAM(button.0 as usize), LPARAM(0)) }
            .unwrap();
        let picked = sta::join_soon(picker, Duration::from_secs(8)).expect("the dialog closes");
        assert_eq!(picked.as_deref().map(str::to_lowercase), expected.map(str::to_lowercase));
    }
    let pin = sta::spawn("test-pin", || launch::pin_for_file(CHARMAP)).unwrap().join().unwrap().unwrap();
    println!("  name {:?}", pin.name);
    assert!(pin.path == CHARMAP && !pin.name.is_empty());
}

#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn explorer_starts_an_app_for_us() {
    let guests = Guests::new();
    assert!(guests.before.is_empty(), "close Character Map first");
    sta::spawn("test-explorer", || launch::execute_through_explorer(CHARMAP, None, None))
        .unwrap()
        .join()
        .unwrap()
        .unwrap();
    let start = Instant::now();
    while charmaps().is_empty() {
        assert!(start.elapsed() < Duration::from_secs(8), "it did not start");
        std::thread::sleep(Duration::from_millis(20));
    }
    println!("  its window came after {} ms", start.elapsed().as_millis());
}

fn explorer_opens_folders() -> bool {
    let mut program = [0u16; 260];
    let mut length = program.len() as u32;
    let answer = PWSTR(program.as_mut_ptr());
    // SAFETY: the call is told how long the buffer is.
    let found = unsafe {
        AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, w!("Folder"), w!("open"), Some(answer), &mut length)
    };
    let program = String::from_utf16_lossy(&program[..(length as usize).saturating_sub(1).min(260)]);
    found.is_ok() && program.to_lowercase().ends_with(r"\explorer.exe")
}

/// Opens a File Explorer window, and closes exactly that one.
#[test]
#[ignore = "opens and closes windows on the real desktop"]
fn a_file_is_shown_in_its_folder() {
    let _guests = Guests::new();
    let folders = || {
        let windows = desktop::all_windows().into_iter().map(|window| (window, desktop::look_at(window).1));
        windows
            .filter(|(_, traits)| traits.visible && traits.class == "CabinetWClass")
            .map(|(window, _)| window)
            .collect::<Vec<_>>()
    };
    // Both would put a tab into a window of the user, which this test could not close again.
    if !folders().is_empty() || !explorer_opens_folders() {
        return println!("  skipped: a File Explorer window is open, or another program opens folders");
    }
    sta::run("test-location", || launch::open_location(CHARMAP));
    let end = Instant::now() + Duration::from_secs(10);
    while folders().is_empty() {
        assert!(Instant::now() < end, "no window");
        std::thread::sleep(Duration::from_millis(50));
    }
    std::thread::sleep(Duration::from_millis(1000));
    let opened = folders();
    assert_eq!(opened.len(), 1);
    desktop::close(opened[0]);
    while !folders().is_empty() {
        assert!(Instant::now() < end + Duration::from_secs(5), "the window did not close");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Only the folder is a pretend one: nobody's taskbar is touched for this.
#[test]
#[ignore = "reads the real pins"]
fn a_change_of_the_pins_is_noticed() {
    let place = folder("pretend-pins");
    let (tell, told) = channel();
    let watch = PinWatch::start(place.clone(), move |reading| tell.send(reading.pins.len()).unwrap()).unwrap();
    let patience = Duration::from_secs(8);
    let pins = told.recv_timeout(patience).expect("the first reading");
    assert!(told.recv_timeout(Duration::from_secs(1)).is_err(), "nothing changed");
    let start = Instant::now();
    for number in 0..5 {
        std::fs::write(place.join(format!("{number}.lnk")), "x").unwrap();
    }
    assert_eq!(told.recv_timeout(patience), Ok(pins));
    println!("  read again {} ms after the change", start.elapsed().as_millis());
    assert!(told.recv_timeout(Duration::from_secs(1)).is_err(), "five files, one reading");
    let start = Instant::now();
    drop(watch);
    println!("  stopped in {} ms", start.elapsed().as_millis());
}

#[test]
#[ignore = "reads the real pins"]
fn the_real_pins() {
    let reading = sta::spawn("test-pins", taskband::read).unwrap().join().unwrap().expect("there are pins");
    let files = std::fs::read_dir(taskband::folder()).unwrap().flatten();
    let shortcuts = files.filter(|file| file.path().extension().is_some_and(|end| end == "lnk")).count();
    let from_files = reading.pins.iter().filter(|pin| pin.shortcut.is_some()).count();
    println!("  {} pins, complete: {}", reading.pins.len(), reading.complete);
    println!("  {from_files} of them shortcuts, {shortcuts} shortcuts in the folder");
    for pin in &reading.pins {
        println!(
            "  id={} shortcut={} arguments={}",
            pin.app_id.is_some(),
            pin.shortcut.is_some(),
            pin.arguments.is_some()
        );
    }
    assert!(reading.complete);
}
