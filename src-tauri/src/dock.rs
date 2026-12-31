//! The dock's window: one transparent webview over the whole width of the monitor. A window region decides which
//! parts of it exist, so the desktop between the islands stays clickable.

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_EXCLUDED_FROM_PEEK, DWMWA_TRANSITIONS_FORCEDISABLED, DwmSetWindowAttribute};
use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, DeleteObject, RGN_OR, SetWindowRgn};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetForegroundWindow, GetWindowLongPtrW, IsWindow, MA_NOACTIVATE, SetForegroundWindow,
    SetWindowLongPtrW, WA_INACTIVE, WM_ACTIVATE, WM_MOUSEACTIVATE, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};
use windows::core::BOOL;

use crate::app::App;
use crate::contract::{Rect, Signal};
use crate::hub::Hub;
use crate::shell::{Shell, WindowId, keys};

pub const LABEL: &str = "dock";

/// Who had the focus before the dock took it, so it can be given back.
static PREVIOUS: AtomicIsize = AtomicIsize::new(0);
static HAS_FOCUS: AtomicBool = AtomicBool::new(false);
static DOCK: AtomicIsize = AtomicIsize::new(0);
/// An app with more rights than ours is in front. Windows then lets us bring another window forward only if the click
/// gave the focus to the dock itself first.
static OUTRANKED: AtomicBool = AtomicBool::new(false);

pub fn create(app: &AppHandle<Wry>, shell: &Shell) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("SuperBar")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .data_directory(crate::paths::webview_dir())
        .additional_browser_args(crate::webview::BROWSER_ARGS)
        .on_navigation(crate::webview::only_own_pages(app))
        .build()?;
    crate::webview::watch(&window);
    let hwnd = window.hwnd()?;
    let yes = BOOL(1);
    // SAFETY: the window is ours and we are on its thread, as subclassing requires. `yes` outlives the calls.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & !(WS_EX_APPWINDOW.0 as isize);
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize);
        let _ = SetWindowSubclass(hwnd, Some(window_proc), 1, 0);
        for attribute in [DWMWA_TRANSITIONS_FORCEDISABLED, DWMWA_EXCLUDED_FROM_PEEK] {
            let _ = DwmSetWindowAttribute(hwnd, attribute, (&raw const yes).cast(), size_of::<BOOL>() as u32);
        }
    }
    DOCK.store(hwnd.0 as isize, Ordering::Release);
    front_changed();
    follow_front(app);
    // Nothing is live until the page says where its islands are.
    set_region(hwnd, &[], 1.0);
    let id = WindowId::from(hwnd);
    shell.run(move |state| state.attach_dock(id));
    Ok(window)
}

fn accepts_focus(window: HWND) -> bool {
    // SAFETY: a dead handle only makes the call return 0.
    unsafe { GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_NOACTIVATE.0 as isize == 0 }
}

fn set_accepts_focus(window: HWND, accept: bool) {
    let flag = WS_EX_NOACTIVATE.0 as isize;
    // SAFETY: as above; the extended style is a plain bit set.
    unsafe {
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE);
        SetWindowLongPtrW(window, GWL_EXSTYLE, if accept { style & !flag } else { style | flag });
    }
}

unsafe extern "system" fn window_proc(window: HWND, message: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    // SAFETY: the subclass procedure of our own window, forwarding the arguments it was given.
    unsafe {
        match message {
            // Clicking the dock leaves the user's app in front, unless a text field asked for the keyboard.
            WM_MOUSEACTIVATE if !accepts_focus(window) => return LRESULT(MA_NOACTIVATE as isize),
            WM_ACTIVATE if (w.0 & 0xFFFF) as u32 == WA_INACTIVE => {
                set_accepts_focus(window, OUTRANKED.load(Ordering::Acquire));
                if HAS_FOCUS.swap(false, Ordering::AcqRel)
                    && let Some(hub) = HUB.get()
                {
                    hub.signal(Signal::FocusLost);
                }
            }
            _ => {}
        }
        DefSubclassProc(window, message, w, l)
    }
}

static HUB: std::sync::OnceLock<Hub> = std::sync::OnceLock::new();

pub fn report_focus_to(hub: Hub) {
    let _ = HUB.set(hub);
}

/// Another window came to the front. True when that changes what a click on the dock has to do.
pub fn front_changed() -> bool {
    // SAFETY: no arguments, no ownership.
    let front = unsafe { GetForegroundWindow() };
    // The dock in front says nothing about the app that was there before the click.
    if front.0 as isize == DOCK.load(Ordering::Acquire) {
        return false;
    }
    let outranked = !keys::reach_the_front();
    OUTRANKED.swap(outranked, Ordering::AcqRel) != outranked
}

/// Follows `front_changed`, on the window's own thread.
pub fn follow_front(app: &AppHandle<Wry>) {
    if let Some(window) = app.get_webview_window(LABEL).and_then(|window| window.hwnd().ok()) {
        set_accepts_focus(window, OUTRANKED.load(Ordering::Acquire) || HAS_FOCUS.load(Ordering::Acquire));
    }
}

/// Brings the keyboard to the dock and remembers where it was.
pub fn take_focus(window: HWND) {
    // SAFETY: plain window calls that fail harmlessly.
    unsafe {
        let front = GetForegroundWindow();
        if front != window {
            PREVIOUS.store(front.0 as isize, Ordering::Release);
        }
        set_accepts_focus(window, true);
        HAS_FOCUS.store(true, Ordering::Release);
        if !SetForegroundWindow(window).as_bool() {
            log::info!("windows refused to give the dock the focus");
        }
    }
}

/// Gives the keyboard back to the window that had it.
pub fn return_focus(window: HWND) {
    HAS_FOCUS.store(false, Ordering::Release);
    set_accepts_focus(window, OUTRANKED.load(Ordering::Acquire));
    let previous = WindowId(PREVIOUS.swap(0, Ordering::AcqRel)).get();
    // SAFETY: the handle is checked first; a window that dies in between only makes the call fail.
    unsafe {
        if GetForegroundWindow() == window && IsWindow(Some(previous)).as_bool() {
            let _ = SetForegroundWindow(previous);
        }
    }
}

/// Makes only `rects` (CSS pixels) part of the window. Everything else is desktop, for the eye and for the mouse.
pub fn set_region(window: HWND, rects: &[Rect], scale: f64) {
    // SAFETY: every region made here is either deleted again or handed to the window, which then owns it.
    unsafe {
        let all = CreateRectRgn(0, 0, 0, 0);
        for rect in rects {
            let one = CreateRectRgn(
                (rect.x * scale).floor() as i32,
                (rect.y * scale).floor() as i32,
                ((rect.x + rect.width) * scale).ceil() as i32,
                ((rect.y + rect.height) * scale).ceil() as i32,
            );
            CombineRgn(Some(all), Some(all), Some(one), RGN_OR);
            let _ = DeleteObject(one.into());
        }
        if SetWindowRgn(window, Some(all), true) == 0 {
            let _ = DeleteObject(all.into());
        }
    }
}

/// WebView2 sometimes stops painting after sleep. Hiding and showing its controller makes it start over.
pub fn revive(app: &AppHandle<Wry>) {
    for (label, window) in app.webview_windows() {
        let _ = window.with_webview(move |webview| {
            // SAFETY: called by Tauri on the UI thread, where the controller lives.
            unsafe {
                let controller = webview.controller();
                let _ = controller.SetIsVisible(false);
                let _ = controller.SetIsVisible(true);
                let _ = controller.NotifyParentWindowPositionChanged();
            }
            log::info!("{label}: told to draw itself anew");
        });
    }
}

/// The dock's window handle, for commands that arrive from the page.
pub fn handle(app: &App) -> Option<HWND> {
    app.handle.get_webview_window(LABEL)?.hwnd().ok()
}
