//! Threads for shell objects. Shortcuts, icon handlers and file dialogs belong in a single-threaded COM apartment,
//! and other people's shell extensions run in them, so each such thread does one job and ends.

use std::io;
use std::thread::{Builder, JoinHandle};
use std::time::{Duration, Instant};

use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::System::Ole::{OleInitialize, OleUninitialize};
use windows::core::PWSTR;

pub struct Sta {
    owned: bool,
}

impl Sta {
    pub fn new() -> Self {
        // SAFETY: balanced by the drop below, on the same thread because the type is not `Send`-able through our use.
        Self { owned: unsafe { OleInitialize(None) }.is_ok() }
    }
}

impl Drop for Sta {
    fn drop(&mut self) {
        if self.owned {
            // SAFETY: balances the successful call in `new`.
            unsafe { OleUninitialize() };
        }
    }
}

pub fn spawn<T: Send + 'static>(name: &str, work: impl FnOnce() -> T + Send + 'static) -> io::Result<JoinHandle<T>> {
    Builder::new().name(name.into()).spawn(move || {
        let _sta = Sta::new();
        work()
    })
}

/// The same, for work nobody waits for.
pub fn run(name: &str, work: impl FnOnce() + Send + 'static) {
    if let Err(e) = spawn(name, work) {
        log::error!("the '{name}' thread could not be started: {e}");
    }
}

/// Waits for a thread, but not for ever: it may be stuck in someone else's shell extension.
pub fn join_soon<T>(thread: JoinHandle<T>, patience: Duration) -> Option<T> {
    let end = Instant::now() + patience;
    while !thread.is_finished() {
        if Instant::now() >= end {
            log::warn!("the '{}' thread did not end in time", thread.thread().name().unwrap_or("unnamed"));
            return None;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    thread.join().ok()
}

/// Copies a string the shell allocated, and frees it.
pub fn taken(text: PWSTR) -> Option<String> {
    if text.is_null() {
        return None;
    }
    // SAFETY: the shell returned a valid, null-terminated string that now belongs to us.
    let copy = unsafe {
        let copy = text.to_string();
        CoTaskMemFree(Some(text.0.cast()));
        copy
    };
    copy.ok().filter(|text| !text.trim().is_empty())
}
