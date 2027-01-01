//! Reading other programs' windows, and what can be done to them. Nothing here waits for another program: titles and
//! properties come from Windows itself, and changes are posted. A hung app must not take the dock with it.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND, LPARAM, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::System::Threading::{
    GetCurrentProcessId, GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    QueryFullProcessImageNameW,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_MOUSE, IsWindowEnabled, SendInput, VK_ESCAPE};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, GA_ROOT, GA_ROOTOWNER, GW_OWNER, GWL_EXSTYLE, GetAncestor, GetClassNameW,
    GetForegroundWindow, GetLastActivePopup, GetWindow, GetWindowLongPtrW, GetWindowThreadProcessId,
    InternalGetWindowText, IsHungAppWindow, IsIconic, IsWindow, IsWindowVisible, PostMessageW, SC_CLOSE, SC_MINIMIZE,
    SC_RESTORE, SHOW_WINDOW_CMD, SW_MINIMIZE, SW_RESTORE, SetForegroundWindow, ShowWindowAsync, WM_SYSCOMMAND,
};
use windows::core::{BOOL, PWSTR, s, w};

use crate::shell::keys;

use super::identity;
use super::props;
use super::rules::{Front, Relaunch, Traits, Window};

pub fn handle(id: isize) -> HWND {
    HWND(id as *mut core::ffi::c_void)
}

/// The UI sends handles back as 32-bit numbers.
pub fn from_u32(id: u32) -> isize {
    id as i32 as isize
}

pub fn all_windows() -> Vec<isize> {
    unsafe extern "system" fn collect(window: HWND, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the vector below, which outlives the enumeration.
        unsafe { (*(list.0 as *mut Vec<isize>)).push(window.0 as isize) };
        true.into()
    }
    let mut list: Vec<isize> = Vec::with_capacity(256);
    // SAFETY: the callback only runs during the call and gets a pointer to `list`.
    if let Err(e) = unsafe { EnumWindows(Some(collect), LPARAM(&raw mut list as isize)) } {
        log::error!("the open windows could not be listed: {e}");
    }
    list
}

pub fn exists(window: isize) -> bool {
    // SAFETY: made for handles that may be dead.
    unsafe { IsWindow(Some(handle(window))).as_bool() }
}

pub fn is_minimised(window: isize) -> bool {
    // SAFETY: a dead handle makes the call return false.
    unsafe { IsIconic(handle(window)).as_bool() }
}

fn class(window: HWND) -> String {
    let mut buffer = [0u16; 256];
    // SAFETY: the call is told the length of the buffer.
    let length = unsafe { GetClassNameW(window, &mut buffer) };
    String::from_utf16_lossy(&buffer[..length.max(0) as usize])
}

/// Unlike `GetWindowText` this never sends a message, not even to windows of our own process.
fn title(window: HWND) -> String {
    let mut buffer = [0u16; 1024];
    // SAFETY: as above.
    let length = unsafe { InternalGetWindowText(window, &mut buffer) };
    String::from_utf16_lossy(&buffer[..length.max(0) as usize])
}

pub fn process_of(window: HWND) -> u32 {
    let mut process = 0;
    // SAFETY: `process` outlives the call; a dead handle leaves it 0.
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    process
}

/// The title, and the facts for `rules::gets_button`.
pub fn look_at(window: isize) -> (String, Traits) {
    let window = handle(window);
    let title = title(window);
    let mut cloaked = 0u32;
    // SAFETY: every call copes with dead handles; `cloaked` is the four bytes the attribute needs.
    let traits = unsafe {
        let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), size_of::<u32>() as u32);
        Traits {
            visible: IsWindowVisible(window).as_bool(),
            cloaked: cloaked != 0,
            child: GetAncestor(window, GA_ROOT) != window,
            owned: GetWindow(window, GW_OWNER).is_ok_and(|owner| !owner.is_invalid()),
            extended_style: GetWindowLongPtrW(window, GWL_EXSTYLE) as u32,
            titled: !title.is_empty(),
            class: class(window),
        }
    };
    (title, traits)
}

/// What does not change while a process lives.
#[derive(Debug, Clone, Default)]
pub struct Process {
    pub path: Option<String>,
    pub package: Option<String>,
    pub started: u64,
}

pub fn process(id: u32) -> Process {
    let mut facts = Process::default();
    // SAFETY: the handle is closed below. The buffers are as long as the calls are told, and both calls report how
    // much they wrote.
    unsafe {
        // Enough for elevated processes too.
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id) else { return facts };
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        if QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length).is_ok() {
            facts.path = Some(String::from_utf16_lossy(&path[..length as usize]));
        }
        let mut package = [0u16; 256];
        let mut length = package.len() as u32;
        if GetApplicationUserModelId(process, &mut length, Some(PWSTR(package.as_mut_ptr()))).is_ok() && length > 1 {
            // The length includes the terminator.
            facts.package = Some(String::from_utf16_lossy(&package[..length as usize - 1]));
        }
        let mut times = [FILETIME::default(); 4];
        let [created, exited, kernel, user] = &mut times;
        if GetProcessTimes(process, created, exited, kernel, user).is_ok() {
            facts.started = u64::from(created.dwHighDateTime) << 32 | u64::from(created.dwLowDateTime);
        }
        let _ = CloseHandle(process);
    }
    facts
}

/// A Store app runs in a frame of `ApplicationFrameHost.exe`; its own process has a window inside. That window is only
/// there once the app has been shown.
fn hosted_package(frame: HWND) -> Option<String> {
    // SAFETY: a lookup; the class name is static.
    let inner = unsafe { FindWindowExW(Some(frame), None, w!("Windows.UI.Core.CoreWindow"), None) }.ok()?;
    process(process_of(inner)).package
}

/// When a window hangs, Windows covers it with a copy of class "Ghost" that belongs to `dwm.exe`. This finds the
/// window behind it.
fn behind_ghost(ghost: HWND) -> Option<HWND> {
    static FUNCTION: OnceLock<Option<unsafe extern "system" fn(HWND) -> HWND>> = OnceLock::new();
    let function = FUNCTION.get_or_init(|| {
        // SAFETY: undocumented, but unchanged since Windows Vista: one window in, one window out.
        unsafe {
            let user32 = GetModuleHandleW(w!("user32.dll")).ok()?;
            let address = GetProcAddress(user32, s!("HungWindowFromGhostWindow"))?;
            Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, unsafe extern "system" fn(HWND) -> HWND>(
                address,
            ))
        }
    });
    // SAFETY: as above.
    function.as_ref().map(|function| unsafe { function(ghost) }).filter(|window| !window.is_invalid())
}

/// The process and window that say which app a window belongs to.
pub fn owner(window: isize, class: &str) -> (HWND, u32) {
    let window = handle(window);
    let window = if class == "Ghost" { behind_ghost(window).unwrap_or(window) } else { window };
    (window, process_of(window))
}

/// The app id and the restart hints a window carries, and the package behind a Store app's frame.
pub fn identify(window: HWND, facts: &Process) -> (Option<String>, Option<String>, Relaunch) {
    // SAFETY: a COM call without preconditions; a dead window is an error.
    let store: Option<IPropertyStore> = unsafe { SHGetPropertyStoreForWindow(window) }.ok();
    let read = |key| store.as_ref().and_then(|store| props::text(store, key));
    let own_id = read(&props::APP_ID);
    let relaunch = Relaunch {
        command: read(&props::RELAUNCH_COMMAND),
        name: read(&props::RELAUNCH_NAME),
        icon: read(&props::RELAUNCH_ICON),
    };
    let framed = facts.path.as_deref().is_some_and(identity::is_frame_host);
    let package = facts.package.clone().or_else(|| if framed { hosted_package(window) } else { None });
    (own_id, package, relaunch)
}

pub fn front(windows: &[Window]) -> Front {
    let listed = |window: HWND| windows.iter().any(|w| w.id == window.0 as isize);
    // SAFETY: no arguments, and lookups that cope with dead handles.
    unsafe {
        let front = GetForegroundWindow();
        if front.is_invalid() {
            return Front::Ours;
        }
        for candidate in [front, GetAncestor(front, GA_ROOTOWNER)] {
            if listed(candidate) {
                return Front::Listed(candidate.0 as isize);
            }
        }
        if process_of(front) == GetCurrentProcessId() { Front::Ours } else { Front::Other }
    }
}

// ----- Doing something to a window -----------------------------------------------------------------------------

/// Start, search, the calendar, the quick settings and the hidden tray icons.
pub fn is_flyout(window: HWND) -> bool {
    match class(window).as_str() {
        "ControlCenterWindow" | "TopLevelWindowForOverflowXamlIsland" => true,
        // Ordinary Store apps have a frame around theirs.
        "Windows.UI.Core.CoreWindow" => {
            process(process_of(window)).path.is_some_and(|path| path.to_lowercase().contains(r"\windows\systemapps\"))
        }
        _ => false,
    }
}

/// While a flyout is open, Windows lets nobody bring a window to the front. A click on the Windows taskbar closes it.
/// A click on the dock does not, because the dock never takes the focus. True when there was one.
fn close_flyout() -> bool {
    // SAFETY: no arguments.
    let is_open = || is_flyout(unsafe { GetForegroundWindow() });
    if !is_open() {
        return false;
    }
    // The first Escape may only empty the search box.
    for _ in 0..3 {
        if !is_open() || !keys::chord(&[VK_ESCAPE]) {
            return true;
        }
        let start = Instant::now();
        while is_open() && start.elapsed() < Duration::from_millis(250) {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    log::info!("a flyout of windows did not close");
    true
}

/// Windows only lets a process change the foreground window if it got the last input. The clicks on the dock go to the
/// webview's process, not to ours, so we send ourselves one: a mouse event that moves nothing and presses nothing.
/// True when a flyout had to close for it.
pub fn earn_foreground() -> bool {
    let closed = close_flyout();
    let nothing = INPUT { r#type: INPUT_MOUSE, ..Default::default() };
    // SAFETY: one whole INPUT, and its size.
    unsafe { SendInput(&[nothing], size_of::<INPUT>() as i32) };
    closed
}

/// A flyout that closes gives the focus back to the app from before, and does so a moment after it is gone. Whoever
/// came to the front in between loses it again, so this looks for a while and takes it back once.
fn keep_forward(window: HWND) {
    // SAFETY: questions about windows; dead handles only make them fail.
    let owner = |window| unsafe { GetAncestor(window, GA_ROOTOWNER) };
    let start = Instant::now();
    while start.elapsed() < Duration::from_millis(250) {
        std::thread::sleep(Duration::from_millis(10));
        // SAFETY: no arguments.
        let front = unsafe { GetForegroundWindow() };
        // Nobody at all: the focus is moving. A dialog of the same app is as good.
        if !front.is_invalid() && owner(front) != owner(window) {
            earn_foreground();
            // SAFETY: a dead handle makes it fail harmlessly.
            let _ = unsafe { SetForegroundWindow(window) };
            return;
        }
    }
}

pub fn focus(window: isize) {
    // SAFETY: made for windows of other processes.
    if unsafe { IsHungAppWindow(handle(window)) }.as_bool() {
        // The calls below can wait for a hung window; the caller must not.
        std::thread::spawn(move || bring_forward(window));
    } else {
        bring_forward(window);
    }
}

/// Windows does not let us show or minimise the windows of an app with more rights than ours. The commands of the title
/// bar's menu get through to those as well.
fn show(window: HWND, how: SHOW_WINDOW_CMD, command: u32) {
    // SAFETY: both only post; a dead window makes them fail harmlessly.
    unsafe {
        if !ShowWindowAsync(window, how).as_bool()
            && let Err(e) = PostMessageW(Some(window), WM_SYSCOMMAND, WPARAM(command as usize), LPARAM(0))
        {
            log::info!("a window could not be restored or minimised: {}", e.code());
        }
    }
}

fn bring_forward(window: isize) {
    let window = handle(window);
    let after_flyout = earn_foreground();
    // SAFETY: a dead handle makes every call fail harmlessly.
    unsafe {
        if IsIconic(window).as_bool() {
            show(window, SW_RESTORE, SC_RESTORE);
        }
        // Behind an open dialog the window itself cannot take the focus.
        let target = if IsWindowEnabled(window).as_bool() { window } else { GetLastActivePopup(window) };
        if !SetForegroundWindow(target).as_bool() {
            // With an app of more rights in front, our mouse event does not count. There is no second way from here:
            // `AttachThreadInput`, `SwitchToThisWindow` and `SC_HOTKEY` are refused as well.
            let outranked = !keys::reach_the_front();
            log::info!(
                "windows refused to bring a window to the front (an app with more rights is there: {outranked})"
            );
        } else if after_flyout {
            keep_forward(target);
        }
    }
}

pub fn minimise(window: isize) {
    show(handle(window), SW_MINIMIZE, SC_MINIMIZE);
}

/// Asks a window to close, exactly like the Windows taskbar does. The app may still ask about unsaved work, and a
/// window behind an open dialog stays.
pub fn close(window: isize) {
    // SAFETY: posted; a dead window makes the call fail harmlessly.
    if let Err(e) = unsafe { PostMessageW(Some(handle(window)), WM_SYSCOMMAND, WPARAM(SC_CLOSE as usize), LPARAM(0)) } {
        log::info!("a window could not be asked to close: {}", e.code());
    }
}

#[cfg(test)]
mod tests {
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, WINDOW_EX_STYLE, WS_CHILD, WS_OVERLAPPEDWINDOW,
    };

    use super::*;

    #[test]
    fn a_window_inside_another_is_told_apart() {
        let create = |style, parent| {
            let (extended, class, title) = (WINDOW_EX_STYLE::default(), w!("STATIC"), w!("SuperBar test"));
            // SAFETY: a window of this thread that is never shown; it is destroyed below.
            unsafe { CreateWindowExW(extended, class, title, style, 0, 0, 9, 9, parent, None, None, None) }.unwrap()
        };
        let frame = create(WS_OVERLAPPEDWINDOW, None);
        let document = create(WS_OVERLAPPEDWINDOW | WS_CHILD, Some(frame));
        let owned = create(WS_OVERLAPPEDWINDOW, Some(frame));
        let child = |window: HWND| look_at(window.0 as isize).1.child;
        assert_eq!([child(frame), child(document), child(owned)], [false, true, false]);
        // SAFETY: ours, with everything inside it.
        unsafe { DestroyWindow(frame) }.unwrap();
        assert!(child(frame), "a dead window gets no button either");
    }
}
