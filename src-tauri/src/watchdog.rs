//! A second, tiny process that waits for the first one to end and puts the taskbar back if it had no chance to.

use std::os::windows::process::CommandExt;
use std::process::Command;

use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{
    CREATE_NO_WINDOW, DETACHED_PROCESS, GetCurrentProcess, INFINITE, OpenProcess, PROCESS_SYNCHRONIZE,
    SetProcessWorkingSetSize, WaitForSingleObject,
};

pub const LAUNCH_ARG: &str = "--launch-watchdog";
pub const RUN_ARG: &str = "--watchdog";

/// Started through a middleman that exits at once. A direct child would die with its parent under
/// `taskkill /T` or "End process tree".
pub fn spawn() {
    let result = std::env::current_exe().and_then(|exe| {
        Command::new(exe).args([LAUNCH_ARG, &std::process::id().to_string()]).creation_flags(CREATE_NO_WINDOW.0).spawn()
    });
    match result {
        // Reap the middleman in the background; it lives for a few milliseconds.
        Ok(mut child) => drop(std::thread::spawn(move || child.wait())),
        Err(e) => log::error!("the watchdog could not be started: {e}"),
    }
}

/// The middleman's whole job.
pub fn launch(pid: &str) {
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new(exe).args([RUN_ARG, pid]).creation_flags(DETACHED_PROCESS.0).spawn();
    }
}

/// The watchdog's whole life: wait, check the record, restore, exit.
pub fn run(pid: &str) {
    let Ok(pid) = pid.parse::<u32>() else { return };
    // SAFETY: the handle is checked, used for one wait and closed.
    unsafe {
        if let Ok(process) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            // Nothing below is needed until the end, so hand the start-up pages back.
            let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
            let ended = WaitForSingleObject(process, INFINITE) == WAIT_OBJECT_0;
            let _ = CloseHandle(process);
            if !ended {
                return;
            }
        }
    }
    crate::logging::init("watchdog");
    crate::taskbar::restore_patiently(pid);
}
