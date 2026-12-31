//! Follows the pins of the Windows taskbar. One thread that sleeps until the registry value or the folder behind it
//! changes, then reads them. No polling.

use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HANDLE, WAIT_EVENT, WAIT_OBJECT_0};
use windows::Win32::Storage::FileSystem::{
    FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, FindCloseChangeNotification,
    FindFirstChangeNotificationW, FindNextChangeNotification,
};
use windows::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET, REG_NOTIFY_CHANGE_NAME, RegCloseKey,
    RegNotifyChangeKeyValue, RegOpenKeyExW,
};
use windows::Win32::System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForMultipleObjects};
use windows::core::{PCWSTR, w};

use super::sta;
use super::taskband::{self, Reading};

/// Explorer writes several times for one change.
const SETTLE: Duration = Duration::from_millis(500);
/// After sign-in Explorer and the Store apps need a while.
const PATIENT: [u64; 5] = [1, 2, 4, 8, 15];
const QUICK: [u64; 1] = [2];
/// Pins that are still unreadable then are looked at again after a minute, and less and less often.
const LONG: Duration = Duration::from_secs(60);
const LONGEST: Duration = Duration::from_secs(3600);
/// A shell extension can hang a reading; the thread moves on after this.
const READ_PATIENCE: Duration = Duration::from_secs(20);

/// An event handle that both sides own.
struct Wake(HANDLE);
// SAFETY: an event handle is a number that is valid in the whole process.
unsafe impl Send for Wake {}
// SAFETY: as above; setting an event is safe from any thread.
unsafe impl Sync for Wake {}

impl Drop for Wake {
    fn drop(&mut self) {
        // SAFETY: ours, closed once, when nobody uses it any more.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

pub struct PinWatch {
    wake: Arc<Wake>,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl PinWatch {
    /// Reads once, then after every change. `folder` holds the shortcuts of the pins. `report` gets what was found,
    /// with `complete` saying whether what is missing was really unpinned.
    pub fn start(folder: PathBuf, report: impl Fn(Reading) + Send + 'static) -> Option<Self> {
        // SAFETY: an unnamed auto-reset event.
        let wake = match unsafe { CreateEventW(None, false, false, None) } {
            Ok(event) => Arc::new(Wake(event)),
            Err(e) => {
                log::error!("the pins of the windows taskbar cannot be followed: {}", e.code());
                return None;
            }
        };
        let stop = Arc::new(AtomicBool::new(false));
        let (thread_wake, thread_stop) = (wake.clone(), stop.clone());
        let thread = std::thread::Builder::new()
            .name("apps-pins".into())
            .spawn(move || watch(&folder, &thread_wake, &thread_stop, &report))
            .map_err(|e| log::error!("the pins of the windows taskbar cannot be followed: {e}"))
            .ok()?;
        Some(Self { wake, stop, thread: Some(thread) })
    }

    /// Explorer started again and may have changed its pins.
    pub fn look_again(&self) {
        // SAFETY: the handle lives as long as `self`.
        let _ = unsafe { SetEvent(self.wake.0) };
    }
}

impl Drop for PinWatch {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.look_again();
        if let Some(thread) = self.thread.take() {
            sta::join_soon(thread, Duration::from_secs(1));
        }
    }
}

/// The registry key. The event is set once per change, so it has to be armed again each time.
struct KeyWatch {
    key: HKEY,
    event: Wake,
}

impl KeyWatch {
    fn new() -> Option<Self> {
        // SAFETY: an unnamed auto-reset event.
        let event = unsafe { CreateEventW(None, false, false, None) }.ok()?;
        let mut watch = Self { key: HKEY::default(), event: Wake(event) };
        watch.arm();
        Some(watch)
    }

    fn arm(&mut self) {
        self.close();
        // A brand-new profile has no Taskband key yet: then its parent tells when it appears.
        for path in [taskband::KEY, w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer")] {
            let mut key = HKEY::default();
            // SAFETY: the path is static, `key` outlives the calls and is closed in `close`.
            unsafe {
                if RegOpenKeyExW(HKEY_CURRENT_USER, path, None, KEY_NOTIFY, &mut key).is_err() {
                    continue;
                }
                self.key = key;
                let changes = REG_NOTIFY_CHANGE_LAST_SET | REG_NOTIFY_CHANGE_NAME;
                let armed = RegNotifyChangeKeyValue(key, false, changes, Some(self.event.0), true);
                if armed.is_err() {
                    log::warn!("the taskband key cannot be watched (error {})", armed.0);
                }
            }
            return;
        }
    }

    fn close(&mut self) {
        if !self.key.is_invalid() {
            // SAFETY: ours, closed once.
            let _ = unsafe { RegCloseKey(self.key) };
            self.key = HKEY::default();
        }
    }
}

impl Drop for KeyWatch {
    fn drop(&mut self) {
        self.close();
    }
}

struct FolderWatch(HANDLE);

impl FolderWatch {
    fn new(folder: &Path) -> Option<Self> {
        let path: Vec<u16> = folder.as_os_str().encode_wide().chain([0]).collect();
        // SAFETY: a null-terminated path that outlives the call. Fails while the folder does not exist.
        unsafe {
            FindFirstChangeNotificationW(
                PCWSTR(path.as_ptr()),
                false,
                FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE,
            )
        }
        .ok()
        .map(Self)
    }
}

impl Drop for FolderWatch {
    fn drop(&mut self) {
        // SAFETY: ours, closed once.
        let _ = unsafe { FindCloseChangeNotification(self.0) };
    }
}

fn watch(place: &Path, wake: &Wake, stop: &AtomicBool, report: &impl Fn(Reading)) {
    let Some(mut key) = KeyWatch::new() else {
        log::error!("the pins of the windows taskbar cannot be followed");
        return;
    };
    let mut folder = FolderWatch::new(place);
    let mut known = taskband::favorites();
    let mut retries = PATIENT.iter();
    let mut next = Some(Instant::now());
    let mut pause = LONG;
    loop {
        let timeout = next.map_or(INFINITE, |at| at.saturating_duration_since(Instant::now()).as_millis() as u32);
        let mut handles = vec![wake.0, key.event.0];
        handles.extend(folder.as_ref().map(|folder| folder.0));
        // SAFETY: every handle lives to the end of the round.
        let WAIT_EVENT(signal) = unsafe { WaitForMultipleObjects(&handles, false, timeout) };
        if stop.load(Ordering::Acquire) {
            return;
        }
        match signal - WAIT_OBJECT_0.0 {
            0 => {
                retries = PATIENT.iter();
                next = Some(Instant::now());
            }
            1 => {
                key.arm();
                folder = folder.or_else(|| FolderWatch::new(place));
                // Explorer rewrites this key for other reasons as well.
                let now = taskband::favorites();
                if now != known {
                    known = now;
                    retries = QUICK.iter();
                    next = Some(Instant::now() + SETTLE);
                }
            }
            2 => {
                // SAFETY: the handle is alive. If the folder is gone, it stays signalled and must go.
                if folder.as_ref().is_some_and(|folder| unsafe { FindNextChangeNotification(folder.0) }.is_err()) {
                    folder = None;
                }
                retries = QUICK.iter();
                next = Some(Instant::now() + SETTLE);
            }
            _ if next.is_some() => {
                next = None;
                let reading = sta::spawn("apps-pin-reader", taskband::read)
                    .ok()
                    .and_then(|thread| sta::join_soon(thread, READ_PATIENCE))
                    .flatten();
                match (reading, retries.next()) {
                    (Some(reading), _) if reading.complete => {
                        pause = LONG;
                        report(reading);
                    }
                    (reading, Some(delay)) => {
                        log::info!("the pins are not all readable yet; trying again in {delay} s");
                        reading.into_iter().for_each(report);
                        next = Some(Instant::now() + Duration::from_secs(*delay));
                    }
                    // It may be an app that is being updated right now, so nothing is taken away because of it.
                    (Some(reading), None) => {
                        log::info!("some pins stay unreadable; no pin is removed until they can be read");
                        report(reading);
                        next = Some(Instant::now() + pause);
                        pause = (pause * 2).min(LONGEST);
                    }
                    (None, None) => {
                        log::warn!("the pins of the windows taskbar are not readable; keeping the last ones");
                        next = Some(Instant::now() + pause);
                        pause = (pause * 2).min(LONGEST);
                    }
                }
            }
            _ => {
                log::error!("waiting for changes of the pins failed");
                return;
            }
        }
    }
}
