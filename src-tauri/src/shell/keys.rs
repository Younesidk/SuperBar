//! Pressing shortcuts on the user's behalf. Windows has no other public way to open Start and its flyouts.

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Security::{
    GetSidSubAuthority, GetSidSubAuthorityCount, GetTokenInformation, TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
    TokenIntegrityLevel,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY, VK_LWIN,
};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

/// Marks the keys we press ourselves, for our own keyboard hook.
pub const OURS: usize = 0x5342_4B59;
/// No key has this code and no app listens to it.
const NO_KEY: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);

fn key(code: VIRTUAL_KEY, up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: code,
                dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                dwExtraInfo: OURS,
                ..Default::default()
            },
        },
    }
}

/// The integrity level of a process: how much it may do. `None` when we may not even ask.
fn level_of(process: HANDLE) -> Option<u32> {
    // Room for the label and the longest possible SID behind it, aligned for both.
    let mut buffer = [0u64; 16];
    let mut length = 0;
    let mut token = HANDLE::default();
    // SAFETY: the buffer is as long as the call is told and outlives every pointer into it; the token is closed once.
    unsafe {
        OpenProcessToken(process, TOKEN_QUERY, &mut token).ok()?;
        let read = GetTokenInformation(
            token,
            TokenIntegrityLevel,
            Some(buffer.as_mut_ptr().cast()),
            size_of_val(&buffer) as u32,
            &mut length,
        );
        let _ = CloseHandle(token);
        read.ok()?;
        let sid = (*buffer.as_ptr().cast::<TOKEN_MANDATORY_LABEL>()).Label.Sid;
        let last = u32::from(*GetSidSubAuthorityCount(sid)).checked_sub(1)?;
        Some(*GetSidSubAuthority(sid, last))
    }
}

/// False while an app with more rights than ours is in front. Windows then drops key presses, and `SendInput` does
/// not say so.
pub fn reach_the_front() -> bool {
    let mut id = 0;
    // SAFETY: `id` outlives the call, and the process handle is closed once.
    let front = unsafe {
        let window = GetForegroundWindow();
        if window.is_invalid() {
            return true;
        }
        GetWindowThreadProcessId(window, Some(&mut id));
        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok().and_then(|process| {
            let level = level_of(process);
            let _ = CloseHandle(process);
            level
        })
    };
    // SAFETY: a constant that stands for this process.
    may_send_keys(level_of(unsafe { GetCurrentProcess() }), front)
}

fn may_send_keys(own: Option<u32>, front: Option<u32>) -> bool {
    front.is_some_and(|front| own.is_none_or(|own| front <= own))
}

/// Presses the keys in order and releases them in reverse. False when Windows refused. True does not mean that they
/// arrived: see `reach_the_front`.
pub fn chord(codes: &[VIRTUAL_KEY]) -> bool {
    let inputs: Vec<INPUT> =
        codes.iter().map(|c| key(*c, false)).chain(codes.iter().rev().map(|c| key(*c, true))).collect();
    // SAFETY: a slice of initialised INPUT values and their size.
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) } as usize == inputs.len();
    if !sent {
        log::warn!("windows refused a key press");
    }
    sent
}

/// Win comes up after a key that Windows never saw, and would open Start. This is a key it does see.
pub fn keep_start_closed() {
    chord(&[NO_KEY]);
}

/// Win + a letter, given as an upper-case ASCII letter.
pub fn press_win(letter: u8) -> bool {
    chord(&[VK_LWIN, VIRTUAL_KEY(u16::from(letter))])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_do_not_reach_an_app_with_more_rights() {
        const MEDIUM: Option<u32> = Some(0x2000);
        const HIGH: Option<u32> = Some(0x3000);
        assert!(may_send_keys(MEDIUM, MEDIUM));
        assert!(may_send_keys(HIGH, MEDIUM));
        assert!(!may_send_keys(MEDIUM, HIGH));
        assert!(!may_send_keys(MEDIUM, None), "an app we may not ask about has more rights");
    }

    #[test]
    fn our_own_level_can_be_read() {
        // SAFETY: a constant that stands for this process.
        assert!(level_of(unsafe { GetCurrentProcess() }).is_some_and(|level| level >= 0x1000));
    }
}
