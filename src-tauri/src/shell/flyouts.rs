//! Opening the parts of the Windows shell that SuperBar does not replace.

use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::UI::Input::KeyboardAndMouse::{VIRTUAL_KEY, VK_CONTROL, VK_ESCAPE, VK_LWIN, VK_RETURN, VK_SHIFT};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, GetClassNameW, GetForegroundWindow, GetWindowRect, IsWindowVisible, PostMessageW, SC_TASKLIST,
    SW_SHOWNORMAL, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER, SetWindowPos, WM_SYSCOMMAND,
};
use windows::core::{HSTRING, w};

use super::keys;
use super::monitor::Monitor;
use crate::taskbar;

const TRAY_FLYOUT: windows::core::PCWSTR = w!("TopLevelWindowForOverflowXamlIsland");

/// The dock never takes the focus, so an open Start menu stays open while the dock is clicked, and the same key
/// closes it again. That makes every button here a toggle for free.
pub fn start() {
    if !(keys::reach_the_front() && keys::chord(&[VK_LWIN]))
        && let Some(taskbar) = taskbar::find()
    {
        // An elevated window is in front and would swallow the key press. Explorer still takes this message.
        // SAFETY: posting to a window that may be gone only fails.
        let _ = unsafe { PostMessageW(Some(taskbar), WM_SYSCOMMAND, WPARAM(SC_TASKLIST as usize), LPARAM(0)) };
    }
}

pub fn quick_settings() {
    keys::press_win(b'A');
}

pub fn notifications() {
    keys::press_win(b'N');
}

pub fn task_manager() {
    keys::chord(&[VK_CONTROL, VK_SHIFT, VK_ESCAPE]);
}

/// Opens a file, folder or URI the way Explorer would.
pub fn open(target: &str) {
    // SAFETY: both strings live until the call returns.
    let result = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(target), None, None, SW_SHOWNORMAL) };
    if result.0 as isize <= 32 {
        log::warn!("windows could not open something (code {})", result.0 as isize);
    }
}

/// Only plain page names get through; the UI is not trusted with whole URIs.
pub fn windows_settings(page: &str) {
    if page.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        open(&format!("ms-settings:{page}"));
    }
}

fn class_of(window: HWND) -> String {
    let mut class = [0u16; 64];
    // SAFETY: the buffer lives until the call returns.
    let length = unsafe { GetClassNameW(window, &mut class) } as usize;
    String::from_utf16_lossy(&class[..length])
}

pub fn belongs_to_taskbar(window: HWND) -> bool {
    matches!(
        class_of(window).as_str(),
        "Shell_TrayWnd"
            | "TopLevelWindowForOverflowXamlIsland"
            | "XamlExplorerHostIslandWindow"
            | "NotifyIconOverflowWindow"
    )
}

fn wait_until(limit_ms: u64, mut done: impl FnMut() -> bool) -> bool {
    let start = Instant::now();
    while !done() {
        if start.elapsed() > Duration::from_millis(limit_ms) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    true
}

/// Windows' own flyout with the hidden tray icons, moved above the dock. Blocks for up to 1.5 s, so it gets its own
/// thread. `x` and `bottom` are physical pixels: the centre and the lower edge the flyout should have.
pub fn tray(monitor: &Monitor, x: i32, bottom: i32) {
    // SAFETY: lookups and moves of a window that belongs to Explorer; everything fails harmlessly if it is gone.
    unsafe {
        let flyout = || FindWindowW(TRAY_FLYOUT, None).ok().filter(|f| IsWindowVisible(*f).as_bool());
        if flyout().is_some() {
            keys::chord(&[VK_ESCAPE]);
            return;
        }
        keys::press_win(b'B');
        // Enter must only be pressed once the tray has the focus. Otherwise it would go to the user's app.
        if !wait_until(600, || class_of(GetForegroundWindow()) == "Shell_TrayWnd") {
            log::info!("the tray did not take the focus");
            return;
        }
        std::thread::sleep(Duration::from_millis(40));
        keys::chord(&[VIRTUAL_KEY(VK_RETURN.0)]);
        if !wait_until(800, || flyout().is_some()) {
            log::info!("there are no hidden tray icons, or their flyout did not open");
            return;
        }
        let Some(window) = flyout() else { return };
        let mut rect = RECT::default();
        if GetWindowRect(window, &mut rect).is_ok() {
            let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
            let left =
                (x - width / 2).clamp(monitor.bounds.left, (monitor.bounds.right - width).max(monitor.bounds.left));
            let _ = SetWindowPos(window, None, left, bottom - height, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }
    }
}
