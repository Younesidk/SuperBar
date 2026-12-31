//! Badges: the small pictures apps put on their taskbar button with `ITaskbarList3::SetOverlayIcon`.
//!
//! Undocumented. That call runs inside the app and sends a message to the window named by the property `TaskbandHWND`
//! of Explorer's taskbar. While SuperBar replaces that taskbar, the property points at our window; every way out
//! points it back. It must never be ours while the Windows taskbar is in use, or that one stops showing badges.

use std::sync::OnceLock;
use std::sync::atomic::{AtomicIsize, Ordering};

use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, WPARAM};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::UI::WindowsAndMessaging::{
    ChangeWindowMessageFilterEx, GetPropW, IsWindow, MSGFLT_ALLOW, RegisterWindowMessageW, SendNotifyMessageW,
    SetPropW, WM_USER,
};
use windows::core::{PCWSTR, s, w};

const PROPERTY: PCWSTR = w!("TaskbandHWND");

/// wParam: the app's window. lParam: an icon that is only valid during the message, or 0 to take the badge away.
pub const SET_OVERLAY: u32 = WM_USER + 79;

/// Who gets the messages now, and who has to get them back.
static OURS: AtomicIsize = AtomicIsize::new(0);
static EXPLORERS: AtomicIsize = AtomicIsize::new(0);

fn is_alive(window: isize) -> bool {
    // SAFETY: made for handles that may be dead.
    unsafe { IsWindow(Some(HWND(window as *mut _))).as_bool() }
}

fn current(taskbar: HWND) -> isize {
    // SAFETY: a dead window has no property.
    unsafe { GetPropW(taskbar, PROPERTY) }.0 as isize
}

fn point_at(taskbar: HWND, window: isize) -> bool {
    // SAFETY: the property holds a plain window handle, which Explorer never frees.
    unsafe { SetPropW(taskbar, PROPERTY, Some(HANDLE(window as *mut _))) }
        .map_err(|e| log::warn!("the taskbar's badge property could not be set: {}", e.code()))
        .is_ok()
}

/// Explorer's own receiver, for when the property was left pointing at a dead window.
fn task_window() -> isize {
    static FUNCTION: OnceLock<Option<unsafe extern "system" fn() -> isize>> = OnceLock::new();
    let function = FUNCTION.get_or_init(|| {
        // SAFETY: undocumented, but unchanged since Windows 2000: no arguments, returns a window.
        unsafe { GetProcAddress(GetModuleHandleW(w!("user32.dll")).ok()?, s!("GetTaskmanWindow")) }
    });
    // SAFETY: as above.
    function.map_or(0, |function| unsafe { function() })
}

/// Sends the badge messages of all apps to `window`. Only while the Windows taskbar is hidden by us.
pub fn claim(taskbar: HWND, window: HWND) -> bool {
    let (now, ours) = (current(taskbar), window.0 as isize);
    if now == ours {
        return true;
    }
    let explorers = if is_alive(now) { now } else { task_window() };
    if explorers == 0 {
        log::warn!("explorer's badge window was not found; badges stay off");
        return false;
    }
    // Written first: from the moment the property is ours, everybody must be able to give it back.
    EXPLORERS.store(explorers, Ordering::Release);
    OURS.store(ours, Ordering::Release);
    // SAFETY: our own window. Lets apps reach it even if SuperBar runs elevated.
    let _ = unsafe { ChangeWindowMessageFilterEx(window, SET_OVERLAY, MSGFLT_ALLOW, None) };
    point_at(taskbar, ours)
}

/// Gives the messages back to Explorer if they are ours, or if a SuperBar that died left them to nobody. Safe from
/// any thread and any process, any number of times.
pub fn release(taskbar: HWND) {
    let now = current(taskbar);
    let ours = OURS.load(Ordering::Acquire);
    // 0: this taskbar never had the property, so there is nothing to repair.
    if now == 0 || (now != ours && is_alive(now)) {
        return;
    }
    let remembered = EXPLORERS.load(Ordering::Acquire);
    let explorers = if is_alive(remembered) { remembered } else { task_window() };
    if explorers != 0 && explorers != now && point_at(taskbar, explorers) {
        log::info!("badges are explorer's again");
    }
}

/// Makes apps set their badges again: the message Explorer sends when it has made a new button.
pub fn ask_again(windows: impl Iterator<Item = isize>) {
    // SAFETY: a registered message without pointers, sent without waiting for an answer.
    unsafe {
        let message = RegisterWindowMessageW(w!("TaskbarButtonCreated"));
        for window in windows {
            let _ = SendNotifyMessageW(HWND(window as *mut _), message, WPARAM(0), LPARAM(0));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE,
    };

    fn window() -> HWND {
        // SAFETY: a hidden window of a class every process has.
        unsafe {
            let (style, extended) = (WINDOW_STYLE::default(), WINDOW_EX_STYLE::default());
            CreateWindowExW(extended, w!("STATIC"), None, style, 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None)
        }
        .unwrap()
    }

    /// One test, because who owns the messages is remembered for the whole process.
    #[test]
    fn explorer_always_gets_its_messages_back() {
        let (taskbar, explorer, ours, stranger) = (window(), window(), window(), window());
        let id = |window: HWND| window.0 as isize;

        // A taskbar without the property is left alone.
        release(taskbar);
        assert_eq!(current(taskbar), 0);

        assert!(point_at(taskbar, id(explorer)));
        release(taskbar);
        assert_eq!(current(taskbar), id(explorer));

        for _ in 0..2 {
            assert!(claim(taskbar, ours) && claim(taskbar, ours));
            assert_eq!(current(taskbar), id(ours));
            release(taskbar);
            release(taskbar);
            assert_eq!(current(taskbar), id(explorer));
        }

        // Somebody else has them, and is alive.
        assert!(point_at(taskbar, id(stranger)));
        release(taskbar);
        assert_eq!(current(taskbar), id(stranger));

        // A SuperBar that died left them to nobody.
        // SAFETY: made above, on this thread.
        unsafe { DestroyWindow(stranger) }.unwrap();
        release(taskbar);
        assert_eq!(current(taskbar), id(explorer));

        // SAFETY: as above.
        unsafe { [taskbar, explorer, ours].into_iter().for_each(|window| DestroyWindow(window).unwrap()) };
    }

    #[test]
    #[ignore = "reads the real taskbar"]
    fn explorers_window_is_where_we_think() {
        let taskbar = crate::taskbar::find().unwrap();
        println!("property {:#x}, GetTaskmanWindow {:#x}", current(taskbar), task_window());
        assert_ne!(current(taskbar), 0);
        assert_eq!(current(taskbar), task_window());
    }
}
