//! SuperBar: a dock of islands that replaces the Windows taskbar.
#![windows_subsystem = "windows"]

mod app;
mod autostart;
mod colour;
mod contract;
mod dock;
mod hub;
mod images;
mod islands;
mod legacy;
mod logging;
mod paths;
mod picture;
mod settings;
mod shell;
mod taskbar;
mod theme;
mod updates;
mod watchdog;
mod webview;

use std::sync::atomic::{AtomicIsize, Ordering};

use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
use windows::Win32::System::Threading::{CreateMutexW, OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MB_SETFOREGROUND, MessageBoxW};
use windows::core::{HSTRING, w};

/// For the few moments in which there is no dock to say it.
pub fn tell_user(text: &str) {
    // SAFETY: the strings live until the box is closed.
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("SuperBar"), MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND) };
}

/// The mutex that makes a second start notice the first. Kept for the life of the process.
static INSTANCE: AtomicIsize = AtomicIsize::new(0);

/// Starts SuperBar once more. Only at the very end of this process: from here on it no longer counts as running.
fn start_again() {
    // SAFETY: the handle `main` opened, closed once.
    let _ = unsafe { CloseHandle(HANDLE(INSTANCE.swap(0, Ordering::AcqRel) as *mut _)) };
    let started =
        std::env::current_exe().and_then(|exe| std::process::Command::new(exe).arg(webview::RECOVERED_ARG).spawn());
    if let Err(e) = started {
        log::error!("SuperBar could not be started again: {e}");
    }
}

fn main() {
    // First, before anything else runs: during an install, update or uninstall Velopack starts this exe with its own
    // arguments and may end the process right here.
    velopack::VelopackApp::build()
        .set_auto_apply_on_startup(false)
        .on_before_update_fast_callback(|_| {
            taskbar::restore();
        })
        .on_before_uninstall_fast_callback(|_| {
            taskbar::restore();
            if let Some(id) = updates::installed_as() {
                autostart::sync(&id, false);
            }
        })
        .run();

    // Velopack starts us in the folder an update replaces. Apps opened from the dock inherit the folder and would hold
    // on to it for as long as they run.
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let _ = std::env::set_current_dir(home);
    }

    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        [watchdog::LAUNCH_ARG, pid] => return watchdog::launch(pid),
        [watchdog::RUN_ARG, pid] => return watchdog::run(pid),
        ["--restore-taskbar", ..] => {
            logging::init("restore");
            shell::tell_running_instance(true);
            let visible = taskbar::restore_by_hand();
            std::process::exit(i32::from(!visible));
        }
        _ => {}
    }

    // SAFETY: the name lives until the call returns.
    let already_running = unsafe {
        let mutex = CreateMutexW(None, false, &HSTRING::from(format!("Local\\{}", shell::instance_key())));
        let error = GetLastError();
        // Refused: it belongs to a SuperBar that runs as administrator.
        let existed = error == ERROR_ALREADY_EXISTS || (mutex.is_err() && error == ERROR_ACCESS_DENIED);
        INSTANCE.store(mutex.map_or(0, |mutex| mutex.0 as isize), Ordering::Release);
        existed
    };
    if already_running {
        shell::tell_running_instance(false);
        return;
    }
    logging::init("superbar");
    // SAFETY: opens the 0.1 app's mutex to see whether it exists; the handle closes with the process.
    if unsafe { OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, w!("Local\\SuperBar.SingleInstance")) }.is_ok() {
        log::warn!("the 0.1 app is running; not starting next to it");
        tell_user(
            "An older SuperBar is still running. Exit it first (right-click its bar), then start SuperBar again.",
        );
        return;
    }
    app::run();
}
