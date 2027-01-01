//! Hiding the Windows taskbar, and always getting it back.
//!
//! The record on disk is written before anything changes. Whoever finds it later can undo the change: the normal
//! exit, the panic hook, the session-end handler, the watchdog process, `--restore-taskbar`, or the next start.

use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows::Win32::UI::Shell::{
    ABE_BOTTOM, ABE_TOP, ABM_GETSTATE, ABM_GETTASKBARPOS, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA, SHAppBarMessage,
};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible, SHOW_WINDOW_CMD, SMTO_ABORTIFHUNG, SW_HIDE,
    SW_SHOWNOACTIVATE, SendMessageTimeoutW, ShowWindowAsync, WM_NULL,
};
use windows::core::w;

use crate::islands::apps::badges;

/// Leaves the Windows taskbar alone, whatever the settings say.
pub const KEEP_ENV: &str = "SUPERBAR_KEEP_TASKBAR";

pub fn must_keep() -> bool {
    std::env::var_os(KEEP_ENV).is_some_and(|v| v == "1")
}

/// What to undo. `original_state` is the answer of `ABM_GETSTATE` before the first change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryRecord {
    pub original_state: u32,
    pub auto_hide_changed: bool,
    pub process_id: u32,
}

/// Whether this process may hide the taskbar. Explorer shows its taskbar again and again, and we hide it each time.
/// That has to end before the record goes, or the taskbar would be hidden with nothing left that says so.
struct Grip(Mutex<bool>);

impl Grip {
    /// Waits for whoever is hiding or restoring right now. `None` when that takes too long: they are stuck in a call
    /// to Explorer.
    fn lock(&self, patience: Duration) -> Option<MutexGuard<'_, bool>> {
        let end = Instant::now() + patience;
        loop {
            match self.0.try_lock() {
                Ok(guard) => return Some(guard),
                Err(TryLockError::Poisoned(poisoned)) => return Some(poisoned.into_inner()),
                Err(TryLockError::WouldBlock) if Instant::now() >= end => return None,
                Err(TryLockError::WouldBlock) => std::thread::sleep(Duration::from_millis(5)),
            }
        }
    }

    /// Runs `hide` only while the taskbar is ours, and never while somebody is giving it back.
    fn while_ours(&self, hide: impl FnOnce()) {
        let Some(ours) = self.lock(Duration::ZERO) else { return };
        if *ours {
            hide();
        }
    }
}

static GRIP: Grip = Grip(Mutex::new(false));

/// The record the 0.1 app leaves behind when it dies. Same meaning, .NET spelling.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase", default)]
#[derive(Default)]
struct LegacyRecord {
    auto_hide_changed_by_super_bar: bool,
    original_app_bar_state: u32,
    process_id: u32,
    changed_at_utc: String,
}

fn record_path() -> PathBuf {
    crate::paths::data_dir().join("taskbar-recovery.json")
}

fn save_record(record: &RecoveryRecord) -> std::io::Result<()> {
    crate::paths::replace_file(&record_path(), &serde_json::to_vec_pretty(record)?)
}

/// A damaged record still says that the taskbar was hidden; it only cannot say whether auto-hide was ours.
fn load_record() -> Option<RecoveryRecord> {
    let bytes = fs::read(record_path()).ok()?;
    Some(serde_json::from_slice(&bytes).unwrap_or(RecoveryRecord {
        original_state: 0,
        auto_hide_changed: false,
        process_id: 0,
    }))
}

fn clear_record() {
    let _ = fs::remove_file(record_path());
}

/// The taskbar window on the primary monitor. `None` while Explorer is not running.
pub fn find() -> Option<HWND> {
    // SAFETY: plain lookup by class name with static strings.
    unsafe { FindWindowW(w!("Shell_TrayWnd"), None) }.ok().filter(|h| !h.is_invalid())
}

/// Fallback native taskbar height in CSS pixels when Windows reports nothing usable.
const FALLBACK_HEIGHT_CSS: f64 = 48.0;
/// Smaller than this is the thin auto-hide reveal strip (usually 2 px), not the taskbar itself.
const MIN_HEIGHT_CSS: f64 = 24.0;
/// Larger than this is a side-docked vertical taskbar or a transient shell glitch.
const MAX_HEIGHT_CSS: f64 = 144.0;

/// Real physical height of the native Windows taskbar on the primary monitor.
/// Ignores thin auto-hide strips and side-docked taskbars, falling back to 48 scaled pixels.
pub fn height(display_scale: f64, monitor_height: i32) -> i32 {
    let scale = if display_scale.is_finite() && display_scale > 0.0 { display_scale } else { 1.0 };
    let Some(taskbar) = find() else {
        return (FALLBACK_HEIGHT_CSS * scale).round() as i32;
    };
    let mut data = app_bar_data(taskbar);
    // SAFETY: `data` is a valid, sized APPBARDATA for the whole call.
    let appbar = (unsafe { SHAppBarMessage(ABM_GETTASKBARPOS, &mut data) } != 0).then_some((data.uEdge, data.rc));
    let mut rect = RECT::default();
    // SAFETY: `rect` outlives the call; a stale handle makes it return Err.
    let window = unsafe { GetWindowRect(taskbar, &mut rect) }.ok().map(|()| rect);
    resolve_height(appbar, window, scale, monitor_height)
}

fn resolve_height(
    appbar: Option<(u32, RECT)>,
    window: Option<RECT>,
    display_scale: f64,
    monitor_height: i32,
) -> i32 {
    let min_px = (MIN_HEIGHT_CSS * display_scale).round() as i32;
    let max_px = ((MAX_HEIGHT_CSS * display_scale).round() as i32).min(monitor_height / 3);
    let valid = |h: i32| h >= min_px && h <= max_px;

    if let Some((edge, rc)) = appbar
        && (edge == ABE_BOTTOM || edge == ABE_TOP)
    {
        let h = rc.bottom - rc.top;
        if valid(h) {
            return h;
        }
    }
    if let Some(rc) = window {
        let w = rc.right - rc.left;
        let h = rc.bottom - rc.top;
        if w > h && valid(h) {
            return h;
        }
    }
    (FALLBACK_HEIGHT_CSS * display_scale).round() as i32
}

fn app_bar_data(taskbar: HWND) -> APPBARDATA {
    APPBARDATA { cbSize: size_of::<APPBARDATA>() as u32, hWnd: taskbar, ..Default::default() }
}

pub fn state(taskbar: HWND) -> u32 {
    let mut data = app_bar_data(taskbar);
    // SAFETY: `data` is a valid, sized APPBARDATA for the whole call.
    unsafe { SHAppBarMessage(ABM_GETSTATE, &mut data) as u32 }
}

fn set_state(taskbar: HWND, state: u32) {
    let mut data = app_bar_data(taskbar);
    data.lParam = LPARAM(state as isize);
    // SAFETY: as in `state`.
    unsafe { SHAppBarMessage(ABM_SETSTATE, &mut data) };
}

pub fn is_visible(taskbar: HWND) -> bool {
    // SAFETY: a stale handle only makes the call return false.
    unsafe { IsWindowVisible(taskbar).as_bool() }
}

/// Asks Explorer to show or hide it. Never waits: a call that does would hang together with Explorer. Requests are
/// carried out in the order they were made, whichever process or thread they came from.
fn request(taskbar: HWND, command: SHOW_WINDOW_CMD) {
    // SAFETY: a stale handle makes the call fail harmlessly.
    let _ = unsafe { ShowWindowAsync(taskbar, command) };
}

/// Hides the window again without touching the record. Used when Explorer shows it while we are in charge. Does
/// nothing once the taskbar has been given back.
pub fn hide_window(taskbar: HWND) {
    GRIP.while_ours(|| request(taskbar, SW_HIDE));
}

/// Shows the window for a moment without changing the record.
pub fn show_window(taskbar: HWND) {
    request(taskbar, SW_SHOWNOACTIVATE);
}

/// False when Explorer hangs or is on its way out.
fn answers(taskbar: HWND) -> bool {
    // SAFETY: a message without content; it cannot outlast its time limit.
    unsafe { SendMessageTimeoutW(taskbar, WM_NULL, WPARAM(0), LPARAM(0), SMTO_ABORTIFHUNG, 1000, None) }.0 != 0
}

pub fn thread_of(taskbar: HWND) -> (u32, u32) {
    let mut process = 0;
    // SAFETY: `process` outlives the call.
    let thread = unsafe { GetWindowThreadProcessId(taskbar, Some(&mut process)) };
    (thread, process)
}

/// What to write down before hiding. A record that is still there knows the user's own state better than Explorer
/// does now: auto-hide may be on only because we, or a SuperBar that died, switched it on.
fn record_for(found: Option<RecoveryRecord>, state: u32, process_id: u32) -> RecoveryRecord {
    match found {
        Some(record) if record.auto_hide_changed || record.process_id == process_id => {
            RecoveryRecord { process_id, ..record }
        }
        _ => RecoveryRecord { original_state: state, auto_hide_changed: state & ABS_AUTOHIDE == 0, process_id },
    }
}

/// Hides the taskbar. Auto-hide has to be on as well: a taskbar that is only hidden keeps its strip of the screen.
/// Explorer stores that switch for good, which is why the record comes first. Also right after Explorer restarted:
/// a record we wrote ourselves stays as it is.
pub fn hide() -> Result<HWND, String> {
    let mut ours = GRIP.0.lock().unwrap_or_else(PoisonError::into_inner);
    let taskbar = find().ok_or("the Windows taskbar was not found")?;
    let state = state(taskbar);
    if find() != Some(taskbar) {
        return Err("explorer went away".into());
    }
    let found = load_record();
    if let Some(record) = found.as_ref().filter(|record| record.process_id != std::process::id()) {
        log::warn!("taking over the recovery record of process {}", record.process_id);
    }
    let record = record_for(found, state, std::process::id());
    save_record(&record).map_err(|e| format!("the recovery record could not be written, so the taskbar stays: {e}"))?;
    *ours = true;
    if record.auto_hide_changed {
        set_state(taskbar, record.original_state | ABS_AUTOHIDE);
    }
    request(taskbar, SW_HIDE);
    log::info!(
        "windows taskbar hidden (original state {}, auto-hide changed: {})",
        record.original_state,
        record.auto_hide_changed
    );
    Ok(taskbar)
}

/// Whether the record has done its job. Calls to an Explorer that hangs or is just ending succeed and do nothing.
fn is_undone(record: &RecoveryRecord, same_window: bool, visible: bool, state: u32) -> bool {
    same_window
        && visible
        && (!record.auto_hide_changed || state & ABS_AUTOHIDE == record.original_state & ABS_AUTOHIDE)
}

/// Undoes the change and clears the record, but only once Explorer really has the taskbar back.
fn restore_from(record: &RecoveryRecord, taskbar: HWND) -> bool {
    if !answers(taskbar) {
        return false;
    }
    if record.auto_hide_changed {
        set_state(taskbar, record.original_state & !ABS_AUTOHIDE);
    }
    if !show_and_wait(taskbar) || !is_undone(record, find() == Some(taskbar), is_visible(taskbar), state(taskbar)) {
        return false;
    }
    clear_record();
    // Without this, a crash would leave Explorer without badges. It only reads and sets a window property, so it
    // cannot hang.
    badges::release(taskbar);
    true
}

fn show_and_wait(taskbar: HWND) -> bool {
    show_window(taskbar);
    for _ in 0..100 {
        if is_visible(taskbar) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    false
}

/// Puts the taskbar back if a record says it is hidden. Safe to call from any thread, any number of times. False when
/// there is still something to undo: the record stays, for the watchdog or the next start.
pub fn restore() -> bool {
    let Some(mut ours) = GRIP.lock(Duration::from_secs(2)) else {
        log::warn!("the taskbar is stuck between hidden and shown; the watchdog has to finish this");
        return false;
    };
    // First of all, so that nobody hides it again behind our back.
    *ours = false;
    let Some(record) = load_record() else { return true };
    let Some(taskbar) = find() else {
        // Explorer shows its taskbar when it starts, but auto-hide would stay on: keep the record for later.
        log::warn!("the windows taskbar was not found during restore");
        if !record.auto_hide_changed {
            clear_record();
        }
        return !record.auto_hide_changed;
    };
    let restored = restore_from(&record, taskbar);
    if restored {
        log::info!("windows taskbar restored");
    } else {
        log::warn!("explorer did not give the taskbar back yet; keeping the record");
    }
    restored
}

/// `--restore-taskbar`: works without a record too, for whatever went wrong. True when the taskbar can be seen.
pub fn restore_by_hand() -> bool {
    restore();
    let Some(taskbar) = find() else { return false };
    badges::release(taskbar);
    show_and_wait(taskbar)
}

/// The watchdog's version: Explorer may be restarting at the same time, so give it a minute to come back.
pub fn restore_patiently(dead_process: u32) {
    for _ in 0..120 {
        match load_record() {
            Some(record) if record.process_id == dead_process || record.process_id == 0 => {
                if restore() {
                    return;
                }
            }
            // No record: a clean exit. Someone else's record: a newer SuperBar is in charge.
            _ => return,
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Repairs what a dead 0.1 process left behind, once per record, without changing its files.
pub fn honour_legacy_record() {
    let handled_path = crate::paths::data_dir().join("legacy-taskbar-record");
    for dir in crate::paths::legacy_data_dirs() {
        let Ok(bytes) = fs::read(dir.join("taskbar-recovery.json")) else { continue };
        let record: LegacyRecord = serde_json::from_slice(&bytes).unwrap_or_default();
        let stamp = format!("{} {}", record.process_id, record.changed_at_utc);
        if fs::read_to_string(&handled_path).is_ok_and(|seen| seen == stamp) {
            continue;
        }
        let Some(taskbar) = find().filter(|taskbar| answers(*taskbar)) else { continue };
        log::warn!("the 0.1 app left the taskbar hidden; restoring it");
        if record.auto_hide_changed_by_super_bar {
            set_state(taskbar, record.original_app_bar_state & !ABS_AUTOHIDE);
        }
        show_window(taskbar);
        let _ = fs::write(&handled_path, stamp);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_record_still_means_hidden() {
        let parsed: Result<RecoveryRecord, _> = serde_json::from_slice(b"{ not json");
        assert!(parsed.is_err());
        let record = RecoveryRecord { original_state: 1, auto_hide_changed: false, process_id: 7 };
        let round_trip: RecoveryRecord = serde_json::from_slice(&serde_json::to_vec(&record).unwrap()).unwrap();
        assert_eq!(round_trip, record);
    }

    #[test]
    fn nobody_hides_the_taskbar_once_it_was_let_go() {
        let grip = Grip(Mutex::new(false));
        let hides = std::cell::Cell::new(0);
        let hide = || grip.while_ours(|| hides.set(hides.get() + 1));
        hide();
        assert_eq!(hides.get(), 0, "never ours");
        *grip.0.lock().unwrap() = true;
        hide();
        assert_eq!(hides.get(), 1);
        {
            // Being given back right now: whoever sees the taskbar appear must not wait, and not hide it.
            let _restoring = grip.0.lock().unwrap();
            hide();
            assert!(grip.lock(Duration::from_millis(10)).is_none());
        }
        *grip.0.lock().unwrap() = false;
        hide();
        assert_eq!(hides.get(), 1);
    }

    const AUTO_HIDE: u32 = ABS_AUTOHIDE;

    fn record(original_state: u32, auto_hide_changed: bool, process_id: u32) -> RecoveryRecord {
        RecoveryRecord { original_state, auto_hide_changed, process_id }
    }

    #[test]
    fn a_record_that_is_still_there_keeps_the_users_own_state() {
        // The normal case, with and without auto-hide.
        assert_eq!(record_for(None, 0, 7), record(0, true, 7));
        assert_eq!(record_for(None, AUTO_HIDE, 7), record(AUTO_HIDE, false, 7));
        // Auto-hide is on now because a SuperBar that died switched it on. The watchdog has to know the new process.
        assert_eq!(record_for(Some(record(0, true, 3)), AUTO_HIDE, 7), record(0, true, 7));
        // Explorer restarted under us and has not read its own settings yet.
        assert_eq!(record_for(Some(record(AUTO_HIDE, false, 7)), 0, 7), record(AUTO_HIDE, false, 7));
        // An old record that changed nothing says nothing about today.
        assert_eq!(record_for(Some(record(AUTO_HIDE, false, 3)), 0, 7), record(0, true, 7));
    }

    #[test]
    fn a_record_is_only_cleared_when_the_taskbar_is_really_back() {
        let changed = record(0, true, 7);
        assert!(is_undone(&changed, true, true, 0));
        assert!(!is_undone(&changed, true, true, AUTO_HIDE), "auto-hide is still on");
        assert!(!is_undone(&changed, true, false, 0), "still hidden");
        assert!(!is_undone(&changed, false, true, 0), "a new explorer has not been asked yet");
        assert!(is_undone(&record(AUTO_HIDE, false, 7), true, true, AUTO_HIDE));
    }

    #[test]
    fn reads_the_record_of_the_old_app() {
        let json = br#"{"TaskbarHidden":true,"AutoHideChangedBySuperBar":true,"OriginalAppBarState":0,"ProcessId":4242,"ChangedAtUtc":"2026-01-31T10:30:33+00:00"}"#;
        let record: LegacyRecord = serde_json::from_slice(json).unwrap();
        assert!(record.auto_hide_changed_by_super_bar);
        assert_eq!(record.process_id, 4242);
    }

    #[test]
    fn measures_real_taskbar_height_and_ignores_auto_hide_strips() {
        let rect = |l, t, r, b| RECT { left: l, top: t, right: r, bottom: b };
        // Normal bottom taskbar at 100%, 125%, 150%, 175%.
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 1032, 1920, 1080))), None, 1.0, 1080), 48);
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 1020, 1920, 1080))), None, 1.25, 1080), 60);
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 1008, 1920, 1080))), None, 1.5, 1080), 72);
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 996, 1920, 1080))), None, 1.75, 1080), 84);
        // Custom small or tall taskbar height is respected.
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 1040, 1920, 1080))), None, 1.0, 1080), 40);
        assert_eq!(resolve_height(Some((ABE_BOTTOM, rect(0, 1024, 1920, 1080))), None, 1.0, 1080), 56);
        // Auto-hidden thin strip (2 px) in ABM_GETTASKBARPOS is ignored in favour of GetWindowRect.
        assert_eq!(
            resolve_height(
                Some((ABE_BOTTOM, rect(0, 1078, 1920, 1080))),
                Some(rect(0, 1078, 1920, 1150)),
                1.5,
                1080,
            ),
            72
        );
        // Thin strip everywhere falls back to 48 scaled px.
        assert_eq!(
            resolve_height(
                Some((ABE_BOTTOM, rect(0, 1078, 1920, 1080))),
                Some(rect(0, 1078, 1920, 1080)),
                1.5,
                1080,
            ),
            72
        );
        // Side-docked vertical taskbar falls back to 48 scaled px.
        assert_eq!(
            resolve_height(
                Some((0, rect(0, 0, 62, 1080))),
                Some(rect(0, 0, 62, 1080)),
                1.0,
                1080,
            ),
            48
        );
        // Explorer absent falls back to 48 scaled px.
        assert_eq!(resolve_height(None, None, 1.25, 1080), 60);
    }
}
