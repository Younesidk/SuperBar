//! "Start with Windows" through the user's own Run key, exactly like the 0.1 app, so its entry keeps working.
//!
//! Only an installation ever touches the registry, and only the entry with its own id: see `updates::installed_as`.
//! For the app people install that id is "SuperBar".

use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::System::Registry::{
    HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW,
};
use windows::core::{HSTRING, PCWSTR, w};

const KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");

#[derive(Debug, PartialEq, Eq)]
enum Change {
    None,
    Write,
    Delete,
}

/// An entry that points somewhere else is replaced when we want one, and left alone when we do not.
fn change(current: Option<&str>, ours: &str, wanted: bool) -> Change {
    let is_ours = current.is_some_and(|c| c.eq_ignore_ascii_case(ours));
    match (wanted, is_ours) {
        (true, false) => Change::Write,
        (false, true) => Change::Delete,
        _ => Change::None,
    }
}

/// The path stays the same across updates: Velopack replaces what is inside `current`, never its name.
fn command() -> Option<String> {
    Some(format!("\"{}\"", std::env::current_exe().ok()?.to_str()?))
}

fn read(id: &HSTRING) -> Option<String> {
    let mut buffer = [0u16; 1024];
    let mut bytes = size_of_val(&buffer) as u32;
    // SAFETY: the buffer and its size in bytes belong together; the flag makes sure it is a terminated string.
    let result = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            KEY,
            id,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut bytes),
        )
    };
    let length = (bytes as usize / 2).saturating_sub(1).min(buffer.len());
    (result == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buffer[..length]))
}

/// Whether Windows starts this very exe at sign-in.
pub fn is_on(id: &str) -> bool {
    command().is_some_and(|ours| read(&HSTRING::from(id)).is_some_and(|c| c.eq_ignore_ascii_case(&ours)))
}

/// The registry follows the setting, not the other way round.
pub fn sync(id: &str, wanted: bool) {
    let Some(ours) = command() else { return };
    let id = HSTRING::from(id);
    let result = match change(read(&id).as_deref(), &ours, wanted) {
        Change::None => return,
        Change::Write => {
            let value = HSTRING::from(&ours);
            // SAFETY: a NUL-terminated string and its size in bytes including the NUL.
            unsafe {
                RegSetKeyValueW(
                    HKEY_CURRENT_USER,
                    KEY,
                    &id,
                    REG_SZ.0,
                    Some(value.as_ptr().cast()),
                    (value.len() as u32 + 1) * 2,
                )
            }
        }
        // SAFETY: names below the current user's own key that live until the call returns.
        Change::Delete => unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, KEY, &id) },
    };
    if result == ERROR_SUCCESS {
        log::info!("start with windows: {wanted}");
    } else {
        log::error!("'start with windows' could not be changed ({})", result.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_entry_is_ever_removed() {
        let ours = r#""C:\Users\a\AppData\Local\SuperBar\current\SuperBar.exe""#;
        let other = r#""D:\old\SuperBar.exe""#;
        assert_eq!(change(None, ours, true), Change::Write);
        assert_eq!(change(Some(&ours.to_uppercase()), ours, true), Change::None);
        assert_eq!(change(Some(other), ours, true), Change::Write);
        assert_eq!(change(Some(ours), ours, false), Change::Delete);
        assert_eq!(change(Some(other), ours, false), Change::None);
        assert_eq!(change(None, ours, false), Change::None);
    }
}
