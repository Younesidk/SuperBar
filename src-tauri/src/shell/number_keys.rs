//! Windows + number opens an app on the dock, as it does on the Windows taskbar.
//!
//! Explorer owns these hotkeys, also while its taskbar is hidden, and `RegisterHotKey` refuses them. So a keyboard hook
//! takes them away before Explorer sees them. It exists only while it is needed, and on a thread of its own: Windows
//! waits for the hook at every key press and drops one that is slow.
//!
//! The hook sees every key. It looks at the number row and lets everything else go. Nothing is stored or logged.

use std::cell::RefCell;
use std::sync::mpsc::{Sender, channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
    GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VIRTUAL_KEY, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT, MSG, PM_NOREMOVE, PeekMessageW, PostThreadMessageW,
    SetWindowsHookExW, UnhookWindowsHookEx, WH_KEYBOARD_LL, WM_APP, WM_KEYDOWN, WM_QUIT, WM_SYSKEYDOWN,
};

use super::keys;

const WM_INSTALL_AGAIN: u32 = WM_APP + 1;
/// A key that is held repeats at least this often: after 1 s at the latest, with Filter Keys after 2 s. Later than that
/// it was released where we could not see it, for example on the lock screen.
const LONGEST_PAUSE: Duration = Duration::from_millis(2200);

/// What was asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Press {
    /// Counted from 0. The key 0 is the tenth.
    pub index: usize,
    pub new_window: bool,
}

#[derive(Debug, PartialEq, Eq)]
enum Verdict {
    /// Not ours.
    Pass,
    /// Nobody else gets it, and nothing happens: a key that is held, or comes up again.
    Swallow,
    Act(Press),
}

#[derive(Debug, Clone, Copy, Default)]
struct Modifiers {
    win: bool,
    shift: bool,
    control: bool,
    alt: bool,
}

impl Modifiers {
    /// Asked at the moment it matters instead of counted along: a key that comes up on the lock screen or in an app with
    /// more rights is never seen here, and Win would seem to be held for ever.
    fn now() -> Self {
        // SAFETY: no arguments that could be wrong.
        let down = |key: VIRTUAL_KEY| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0;
        Self {
            win: down(VK_LWIN) || down(VK_RWIN),
            shift: down(VK_SHIFT),
            control: down(VK_CONTROL),
            alt: down(VK_MENU),
        }
    }
}

/// The position a key stands for. The codes belong to the keys of the number row, whatever is printed on them: on a
/// French keyboard the key with `&` is 1. The numpad has codes of its own.
fn index_of(key: u32) -> Option<usize> {
    match key {
        0x30 => Some(9),
        0x31..=0x39 => Some(key as usize - 0x31),
        _ => None,
    }
}

/// The number keys we took, and when each last said that it is down.
#[derive(Default)]
struct Held([Option<Instant>; 10]);

impl Held {
    fn decide(&mut self, key: u32, down: bool, now: Instant, modifiers: impl FnOnce() -> Modifiers) -> Verdict {
        let Some(index) = index_of(key) else { return Verdict::Pass };
        let held = self.0[index].take();
        if !down {
            return if held.is_some() { Verdict::Swallow } else { Verdict::Pass };
        }
        // Whatever became of Win: the new app must not get a row of ones because the finger was slow.
        if held.is_some_and(|last| now.saturating_duration_since(last) < LONGEST_PAUSE) {
            self.0[index] = Some(now);
            return Verdict::Swallow;
        }
        let modifiers = modifiers();
        if !modifiers.win || modifiers.control || modifiers.alt {
            return Verdict::Pass;
        }
        self.0[index] = Some(now);
        Verdict::Act(Press { index, new_window: modifiers.shift })
    }
}

thread_local! {
    static HELD: RefCell<Held> = RefCell::default();
}

unsafe extern "system" fn on_key(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for this code Windows passes a structure that is valid during the call.
        let event = unsafe { &*(l.0 as *const KBDLLHOOKSTRUCT) };
        // Only what we send ourselves. Keys from remapping tools are as good as any.
        if event.dwExtraInfo != keys::OURS {
            let down = matches!(w.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
            let verdict = HELD.with_borrow_mut(|held| held.decide(event.vkCode, down, Instant::now(), Modifiers::now));
            match verdict {
                Verdict::Pass => {}
                Verdict::Swallow => return LRESULT(1),
                Verdict::Act(press) => {
                    // Here and not later: Win may come up right after this returns.
                    keys::keep_start_closed();
                    super::number_pressed(press);
                    return LRESULT(1);
                }
            }
        }
    }
    // SAFETY: passes on exactly what came.
    unsafe { CallNextHookEx(None, code, w, l) }
}

fn install() -> Option<HHOOK> {
    HELD.take();
    // SAFETY: a static callback that runs on this thread, which has a message loop.
    let hook = unsafe {
        GetModuleHandleW(None)
            .and_then(|module| SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), Some(module.into()), 0))
    };
    hook.inspect_err(|e| log::warn!("Windows + number stays with Windows: {e}")).ok()
}

fn remove(hook: Option<HHOOK>) {
    if let Some(hook) = hook {
        // SAFETY: made on this thread, removed once. Windows may have dropped it already, then this fails.
        let _ = unsafe { UnhookWindowsHookEx(hook) };
    }
}

fn run(ready: &Sender<u32>) {
    let mut message = MSG::default();
    // SAFETY: a message loop on this thread. Peeking first gives the thread its queue, so no message can be lost.
    unsafe {
        let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
        // Every key press in Windows waits for this thread, also while the processor is busy.
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        let mut hook = install();
        let _ = ready.send(GetCurrentThreadId());
        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
            if message.message == WM_INSTALL_AGAIN {
                remove(hook);
                hook = install();
            }
        }
        remove(hook);
    }
}

/// The hook, for as long as this lives.
pub struct NumberKeys {
    id: u32,
    thread: Option<JoinHandle<()>>,
}

impl NumberKeys {
    pub fn start() -> Option<Self> {
        let (ready, started) = channel();
        let thread = std::thread::Builder::new()
            .name("number-keys".into())
            .spawn(move || run(&ready))
            .inspect_err(|e| log::error!("Windows + number cannot be watched: {e}"))
            .ok()?;
        Some(Self { id: started.recv().ok()?, thread: Some(thread) })
    }

    /// Windows drops a hook without a word when it was too slow once too often, and waking up is when that happens.
    pub fn install_again(&self) {
        self.post(WM_INSTALL_AGAIN);
    }

    fn post(&self, message: u32) {
        // SAFETY: a message without content; a thread that is gone only makes the call fail.
        let _ = unsafe { PostThreadMessageW(self.id, message, WPARAM(0), LPARAM(0)) };
    }
}

impl Drop for NumberKeys {
    fn drop(&mut self) {
        self.post(WM_QUIT);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WIN: Modifiers = Modifiers { win: true, shift: false, control: false, alt: false };
    const NONE: Modifiers = Modifiers { win: false, ..WIN };
    const ONE: u32 = 0x31;

    fn act(index: usize, new_window: bool) -> Verdict {
        Verdict::Act(Press { index, new_window })
    }

    /// Presses a key for the first time.
    fn press(key: u32, modifiers: Modifiers) -> Verdict {
        Held::default().decide(key, true, Instant::now(), || modifiers)
    }

    #[test]
    fn the_number_row_counts_from_one_and_zero_is_the_tenth() {
        for (index, key) in (0x31..=0x39).chain([0x30]).enumerate() {
            assert_eq!(press(key, WIN), act(index, false));
        }
    }

    #[test]
    fn other_keys_are_not_even_looked_at() {
        // Letters, the numpad with and without Num Lock, the keys around the number row, Win itself.
        for key in (0x00..0x30).chain(0x3A..=0xFF) {
            let mut held = Held::default();
            for down in [true, false] {
                let verdict = held.decide(key, down, Instant::now(), || panic!("asked about the other keys"));
                assert_eq!(verdict, Verdict::Pass, "{key:#x}");
            }
        }
    }

    #[test]
    fn shift_asks_for_a_new_window_and_ctrl_and_alt_stay_with_windows() {
        assert_eq!(press(ONE, Modifiers { shift: true, ..WIN }), act(0, true));
        for other in [Modifiers { control: true, ..WIN }, Modifiers { alt: true, ..WIN }] {
            assert_eq!(press(ONE, other), Verdict::Pass);
            assert_eq!(press(ONE, Modifiers { shift: true, ..other }), Verdict::Pass);
        }
        assert_eq!(press(ONE, NONE), Verdict::Pass);
        assert_eq!(press(ONE, Modifiers { shift: true, ..NONE }), Verdict::Pass);
    }

    #[test]
    fn a_key_that_is_held_acts_once_and_every_new_press_again() {
        let (mut held, start) = (Held::default(), Instant::now());
        let mut at = |ms, down, modifiers| held.decide(ONE, down, start + Duration::from_millis(ms), || modifiers);
        assert_eq!(at(0, true, WIN), act(0, false));
        assert_eq!(at(1000, true, WIN), Verdict::Swallow, "the slowest keyboard setting");
        assert_eq!(at(1030, true, WIN), Verdict::Swallow);
        assert_eq!(at(1040, false, WIN), Verdict::Swallow);
        assert_eq!(at(1100, true, WIN), act(0, false));
        assert_eq!(at(1120, false, WIN), Verdict::Swallow);
        assert_eq!(at(1130, true, NONE), Verdict::Pass, "typed");
        assert_eq!(at(1140, false, NONE), Verdict::Pass);
    }

    #[test]
    fn letting_go_of_win_first_types_nothing() {
        let (mut held, now) = (Held::default(), Instant::now());
        assert_eq!(held.decide(ONE, true, now, || WIN), act(0, false));
        assert_eq!(held.decide(ONE, true, now, || NONE), Verdict::Swallow);
        assert_eq!(held.decide(ONE, false, now, || NONE), Verdict::Swallow);
    }

    #[test]
    fn a_number_that_was_down_before_win_stays_with_the_app() {
        let (mut held, now) = (Held::default(), Instant::now());
        assert_eq!(held.decide(ONE, true, now, || NONE), Verdict::Pass);
        assert_eq!(held.decide(ONE, false, now, || WIN), Verdict::Pass);
    }

    #[test]
    fn a_release_that_was_never_seen_costs_nothing_later() {
        let (mut held, now) = (Held::default(), Instant::now());
        assert_eq!(held.decide(ONE, true, now, || WIN), act(0, false));
        assert_eq!(held.decide(ONE, true, now + Duration::from_secs(60), || NONE), Verdict::Pass);
        assert_eq!(held.decide(ONE, true, now + Duration::from_secs(61), || WIN), act(0, false));
    }

    #[test]
    fn two_numbers_at_once_do_not_disturb_each_other() {
        let (mut held, now) = (Held::default(), Instant::now());
        assert_eq!(held.decide(ONE, true, now, || WIN), act(0, false));
        assert_eq!(held.decide(0x32, true, now, || WIN), act(1, false));
        assert_eq!(held.decide(ONE, true, now, || WIN), Verdict::Swallow);
        assert_eq!(held.decide(0x32, false, now, || WIN), Verdict::Swallow);
        assert_eq!(held.decide(ONE, false, now, || WIN), Verdict::Swallow);
    }
}
