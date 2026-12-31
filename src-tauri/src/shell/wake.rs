//! Tells when the PC woke up, once per wake-up.
//!
//! Windows is asked twice, because neither answer is certain. On PCs with Modern Standby the old broadcast about
//! sleep does not reach a window that did not register for it. And a PC can wake up long before somebody looks at
//! it, so the screen coming back on counts as well. One wake-up usually brings several of these within a second.

use std::ffi::c_void;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, WPARAM};
use windows::Win32::System::Power::{
    DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, HPOWERNOTIFY, POWERBROADCAST_SETTING, PowerSettingRegisterNotification,
    PowerSettingUnregisterNotification, RegisterSuspendResumeNotification, UnregisterSuspendResumeNotification,
};
use windows::Win32::System::SystemServices::GUID_SESSION_DISPLAY_STATUS;
use windows::Win32::UI::WindowsAndMessaging::{
    DEVICE_NOTIFY_CALLBACK, DEVICE_NOTIFY_WINDOW_HANDLE, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, PBT_APMSUSPEND,
    PBT_POWERSETTINGCHANGE, PostMessageW,
};

/// Signs of waking up that come this soon after the last one was dealt with belong to the same wake-up, unless the
/// PC slept or the screen was off in between.
const SAME_WAKE_UP: Duration = Duration::from_secs(10);
/// One wake-up brings several signs, and displays may come back in a different mode a moment later.
const QUIET: Duration = Duration::from_millis(300);
/// Nobody sees what is drawn while the screen is off, so that waits for the screen, but not forever.
const WAIT_FOR_SCREEN: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Power {
    Sleeps,
    Woke,
    ScreenOff,
    ScreenOn,
}

impl Power {
    /// From the first number of `WM_POWERBROADCAST`.
    pub fn from_broadcast(event: u32) -> Option<Self> {
        match event {
            PBT_APMSUSPEND => Some(Self::Sleeps),
            PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND => Some(Self::Woke),
            _ => None,
        }
    }

    /// From `GUID_SESSION_DISPLAY_STATUS`. A dimmed screen (2) is neither.
    pub fn from_screen(state: u32) -> Option<Self> {
        match state {
            0 => Some(Self::ScreenOff),
            1 => Some(Self::ScreenOn),
            _ => None,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Answer {
    /// Nothing to do.
    Nothing,
    /// The PC woke up. Do what has to be done when no other sign comes for this long.
    WokeUp(Duration),
    /// The same wake-up as this long ago.
    Known(Duration),
}

#[derive(Default)]
pub struct Wake {
    /// The PC slept or the screen was off since the last wake-up was dealt with.
    away: bool,
    screen_off: bool,
    handled: Option<Instant>,
}

impl Wake {
    pub fn hear(&mut self, power: Power, now: Instant) -> Answer {
        match power {
            Power::Sleeps => {
                self.away = true;
                return Answer::Nothing;
            }
            Power::ScreenOff => {
                self.away = true;
                self.screen_off = true;
                return Answer::Nothing;
            }
            // Windows also says "on" when somebody starts to listen.
            Power::ScreenOn if !std::mem::take(&mut self.screen_off) => return Answer::Nothing,
            Power::ScreenOn | Power::Woke => {}
        }
        match self.handled.map(|handled| now.saturating_duration_since(handled)) {
            Some(ago) if !self.away && ago < SAME_WAKE_UP => Answer::Known(ago),
            _ => Answer::WokeUp(if self.screen_off { WAIT_FOR_SCREEN } else { QUIET }),
        }
    }

    pub fn handled(&mut self, now: Instant) {
        // Done in the dark: the screen coming on later still counts.
        self.away = self.screen_off;
        self.handled = Some(now);
    }
}

/// What has to be given back when the shell window goes.
#[derive(Default)]
pub struct Registrations {
    sleep: Option<HPOWERNOTIFY>,
    screen: Option<HPOWERNOTIFY>,
}

/// Has `WM_POWERBROADCAST` sent to `window` when the PC sleeps and wakes, and `message` with the state of the screen
/// as its first number. Windows gives the present state of the screen right away.
pub fn register(window: HWND, message: u32) -> Registrations {
    // SAFETY: the window lives until after `unregister`.
    let sleep = unsafe { RegisterSuspendResumeNotification(HANDLE(window.0), DEVICE_NOTIFY_WINDOW_HANDLE) };
    if let Err(e) = &sleep {
        log::warn!("windows will not say when the PC wakes up: {e}");
    }
    // By callback and not by message: that would bring a pointer, and any program can send us a message.
    let packed = (window.0 as usize & 0xFFFF_FFFF) | ((message as usize) << 32);
    let wanted = DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback: Some(on_screen), Context: packed as *mut c_void };
    let mut handle = std::ptr::null_mut();
    // SAFETY: Windows copies `wanted` during the call and writes the handle. The context is two numbers, no pointer.
    let result = unsafe {
        PowerSettingRegisterNotification(
            &GUID_SESSION_DISPLAY_STATUS,
            DEVICE_NOTIFY_CALLBACK,
            HANDLE((&raw const wanted).cast_mut().cast()),
            &mut handle,
        )
    };
    if result.is_err() {
        log::warn!("windows will not say when the screen comes back on: {}", result.0);
    }
    Registrations { sleep: sleep.ok(), screen: result.is_ok().then_some(HPOWERNOTIFY(handle as isize)) }
}

impl Registrations {
    pub fn unregister(&mut self) {
        // SAFETY: both handles come from `register` and are given back once.
        unsafe {
            if let Some(sleep) = self.sleep.take() {
                let _ = UnregisterSuspendResumeNotification(sleep);
            }
            if let Some(screen) = self.screen.take() {
                let _ = PowerSettingUnregisterNotification(screen);
            }
        }
    }
}

/// Runs on a thread of Windows.
unsafe extern "system" fn on_screen(context: *const c_void, event: u32, setting: *const c_void) -> u32 {
    if event == PBT_POWERSETTINGCHANGE && !setting.is_null() {
        // SAFETY: Windows calls this with a setting that is valid during the call.
        let state = unsafe {
            let setting = &*setting.cast::<POWERBROADCAST_SETTING>();
            if setting.PowerSetting != GUID_SESSION_DISPLAY_STATUS || setting.DataLength != 4 {
                return 0;
            }
            setting.Data.as_ptr().cast::<u32>().read_unaligned()
        };
        let packed = context as usize;
        // Window handles have 32 significant bits, also in 64-bit programs.
        let window = HWND((packed & 0xFFFF_FFFF) as *mut c_void);
        // SAFETY: a dead window only makes the call fail.
        let _ = unsafe { PostMessageW(Some(window), (packed >> 32) as u32, WPARAM(state as usize), LPARAM(0)) };
    }
    0
}

#[cfg(test)]
mod tests {
    use super::Power::*;
    use super::*;

    /// Plays messages at these milliseconds the way the shell does. Returns when the steps ran.
    fn play(messages: &[(u64, Power)]) -> Vec<u64> {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let (mut wake, mut due, mut ran) = (Wake::default(), None, Vec::new());
        for &(ms, power) in messages {
            if let Some(then) = due.filter(|&then| then <= ms) {
                wake.handled(at(then));
                ran.push(then);
                due = None;
            }
            if let Answer::WokeUp(wait) = wake.hear(power, at(ms)) {
                due = Some(ms + wait.as_millis() as u64);
            }
        }
        ran.extend(due);
        ran
    }

    #[test]
    fn one_wake_up_counts_once_in_whatever_order_windows_tells() {
        assert_eq!(play(&[(0, ScreenOff), (50, Sleeps), (9000, Woke), (9100, ScreenOn), (9150, Woke)]), [9450]);
        assert_eq!(play(&[(0, ScreenOff), (50, Sleeps), (9000, ScreenOn), (9400, Woke), (12_000, Woke)]), [9300]);
        // The screen needs a while.
        assert_eq!(play(&[(0, Sleeps), (10, ScreenOff), (9000, Woke), (9010, Woke), (14_000, ScreenOn)]), [14_300]);
        // Messages from before the sleep that only arrive after it.
        assert_eq!(play(&[(9000, ScreenOff), (9001, ScreenOn), (9002, Sleeps), (9003, Woke)]), [9303]);
    }

    #[test]
    fn either_sign_is_enough() {
        assert_eq!(play(&[(0, Sleeps), (9000, Woke)]), [9300]);
        assert_eq!(play(&[(0, ScreenOff), (9000, ScreenOn)]), [9300]);
        // Nothing about the screen comes.
        assert_eq!(play(&[(0, ScreenOff), (1, Sleeps), (9000, Woke)]), [19_000]);
        assert_eq!(play(&[(9000, Woke)]), [9300], "even when the sleep itself was missed");
    }

    #[test]
    fn every_wake_up_counts() {
        // Twice within a few seconds, but it slept in between.
        assert_eq!(play(&[(0, Sleeps), (1000, Woke), (3000, Sleeps), (5000, Woke)]), [1300, 5300]);
        assert_eq!(play(&[(0, ScreenOff), (1000, ScreenOn), (3000, ScreenOff), (5000, ScreenOn)]), [1300, 5300]);
        // Awake at night in the dark, looked at in the morning: the dock has to be drawn anew for that.
        assert_eq!(play(&[(0, ScreenOff), (1, Sleeps), (9000, Woke), (999_000, ScreenOn)]), [19_000, 999_300]);
    }

    #[test]
    fn a_screen_that_was_never_off_is_no_wake_up() {
        assert_eq!(play(&[(0, ScreenOn), (50, ScreenOn)]), [0; 0]);
        assert_eq!((Power::from_screen(2), Power::from_screen(77)), (None, None));
        assert_eq!(Power::from_broadcast(PBT_POWERSETTINGCHANGE), None);
    }
}
