//! The app behind a session: what it is called, and its window.

use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_MOUSE, SendInput};
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{IShellItem2, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GW_OWNER, GWL_EXSTYLE, GetWindow, GetWindowLongPtrW, GetWindowTextW, GetWindowThreadProcessId,
    IsIconic, IsWindowVisible, SW_RESTORE, SetForegroundWindow, ShowWindowAsync, WS_EX_TOOLWINDOW,
};
use windows::core::{BOOL, HSTRING, PWSTR, Result};

use super::super::common::names::file_description;
use crate::shell::flyouts;

/// The name Windows shows for this app, or the best we can do. Never empty.
pub fn display_name(app_id: &str) -> String {
    name_in_start_menu(app_id)
        .or_else(|| {
            let window = windows_of(app_id).into_iter().next()?;
            file_description(&process_of(window)?.path)
        })
        .unwrap_or_else(|| readable(app_id))
}

fn shell_item(path: &str) -> Result<IShellItem2> {
    // SAFETY: a COM call with a string that outlives it; the caller's thread has COM.
    unsafe { SHCreateItemFromParsingName(&HSTRING::from(path), None) }
}

/// Copies a string the shell allocated, and frees it.
fn take_string(text: PWSTR) -> Option<String> {
    // SAFETY: `text` came from the shell's allocator just now and is not used after this.
    unsafe {
        let copy = text.to_string().ok();
        windows::Win32::System::Com::CoTaskMemFree(Some(text.0.cast()));
        copy.map(|name| name.trim().to_owned()).filter(|name| !name.is_empty())
    }
}

fn name_in_start_menu(app_id: &str) -> Option<String> {
    let item = shell_item(&format!("shell:AppsFolder\\{app_id}")).ok()?;
    // SAFETY: a COM call on a live object.
    take_string(unsafe { item.GetDisplayName(SIGDN_NORMALDISPLAY) }.ok()?)
}

/// Makes a name out of an app id such as `Spotify.exe` or `SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify`.
fn readable(app_id: &str) -> String {
    let file = app_id.rsplit(['\\', '/']).next().unwrap_or_default();
    let (package, entry) = file.split_once('!').unwrap_or((file, ""));
    let name = if entry.is_empty() || entry.eq_ignore_ascii_case("app") {
        package.split('_').next().unwrap_or_default()
    } else {
        entry
    };
    let name = if name.to_ascii_lowercase().ends_with(".exe") {
        &name[..name.len() - 4]
    } else if let Some((app, _)) = name.split_once(".UserData.") {
        app
    } else {
        name.rsplit('.').next().unwrap_or_default()
    };
    // Firefox and others use a bare number as their id.
    let is_number = name.len() >= 8 && name.chars().all(|c| c.is_ascii_hexdigit());
    if name.is_empty() || is_number { "Media player".to_owned() } else { name.to_owned() }
}

struct Process {
    path: String,
    app_id: Option<String>,
}

fn process_of(window: HWND) -> Option<Process> {
    // SAFETY: the process handle is closed before returning, and every buffer is as long as the call is told.
    unsafe {
        let mut id = 0;
        GetWindowThreadProcessId(window, Some(&mut id));
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let mut buffer = [0u16; 1024];
        let mut length = buffer.len() as u32;
        let path = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut length)
            .is_ok()
            .then(|| String::from_utf16_lossy(&buffer[..length as usize]));
        let mut length = buffer.len() as u32;
        let packaged = GetApplicationUserModelId(process, &mut length, Some(PWSTR(buffer.as_mut_ptr()))).is_ok();
        let app_id = packaged.then(|| String::from_utf16_lossy(&buffer[..(length as usize).saturating_sub(1)]));
        let _ = CloseHandle(process);
        Some(Process { path: path?, app_id })
    }
}

/// The id a window was given by its app. Browsers do this for every profile.
fn id_of(window: HWND) -> Option<String> {
    // SAFETY: COM calls on an object that lives to the end of the block; a dead window only gives an error.
    let id = unsafe {
        let store: IPropertyStore = SHGetPropertyStoreForWindow(window).ok()?;
        store.GetValue(&PKEY_AppUserModel_ID).ok()?.to_string()
    };
    (!id.is_empty()).then_some(id)
}

/// Whether a window with these ids belongs to the player `wanted`.
fn belongs(wanted: &str, window_id: Option<&str>, process_id: Option<&str>, path: &str) -> bool {
    let is_wanted = |id: &str| {
        let id = id.to_lowercase();
        let wanted = wanted.to_lowercase();
        // A browser window of one profile is `Chrome.UserData.Profile1`, its session just `Chrome`.
        id == wanted || id.strip_prefix(&wanted).is_some_and(|rest| rest.starts_with('.'))
    };
    if window_id.is_some_and(is_wanted) || process_id.is_some_and(is_wanted) {
        return true;
    }
    // Apps without an id are known by the name of their exe.
    let (path, wanted) = (path.to_lowercase(), wanted.to_lowercase());
    wanted.ends_with(".exe") && (path == wanted || path.rsplit('\\').next() == Some(wanted.as_str()))
}

/// The app's normal windows, front to back.
fn windows_of(app_id: &str) -> Vec<HWND> {
    unsafe extern "system" fn collect(window: HWND, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the vector passed below, alive for the whole enumeration.
        unsafe { (*(list.0 as *mut Vec<HWND>)).push(window) };
        BOOL(1)
    }
    let mut windows: Vec<HWND> = Vec::new();
    // SAFETY: as above.
    let _ = unsafe { EnumWindows(Some(collect), LPARAM(&raw mut windows as isize)) };
    windows.retain(|window| {
        is_normal(*window)
            && process_of(*window).is_some_and(|process| {
                belongs(app_id, id_of(*window).as_deref(), process.app_id.as_deref(), &process.path)
            })
    });
    windows
}

fn is_normal(window: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: plain questions about a window. `cloaked` is as large as the call is told.
    unsafe {
        let hidden = DwmGetWindowAttribute(window, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4).is_ok() && cloaked != 0;
        IsWindowVisible(window).as_bool()
            && !hidden
            && GetWindow(window, GW_OWNER).is_ok_and(|owner| owner.is_invalid()) | GetWindow(window, GW_OWNER).is_err()
            && GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW.0 as isize == 0
            && !title_of(window).is_empty()
    }
}

fn title_of(window: HWND) -> String {
    let mut title = [0u16; 512];
    // SAFETY: the buffer lives until the call returns.
    let length = unsafe { GetWindowTextW(window, &mut title) } as usize;
    String::from_utf16_lossy(&title[..length])
}

/// Shows the player: its window with the song in the title, else its frontmost one, else it is started, which brings
/// an app back that only sits in the tray. False when none of that works.
pub fn open(app_id: &str, song: &str) -> bool {
    let windows = windows_of(app_id);
    let window =
        windows.iter().find(|window| !song.is_empty() && title_of(**window).contains(song)).or(windows.first());
    if let Some(window) = window {
        return bring_to_front(*window);
    }
    let path = format!("shell:AppsFolder\\{app_id}");
    if shell_item(&path).is_err() {
        return false;
    }
    flyouts::open(&path);
    true
}

fn bring_to_front(window: HWND) -> bool {
    // SAFETY: window calls that fail harmlessly when the window is gone, and one initialised INPUT value.
    unsafe {
        if IsIconic(window).as_bool() {
            let _ = ShowWindowAsync(window, SW_RESTORE);
        }
        if SetForegroundWindow(window).as_bool() {
            return true;
        }
        // Only the process with the last input may change the front window. The click went to the webview's process,
        // so send an input that does nothing: a mouse move by zero.
        SendInput(&[INPUT { r#type: INPUT_MOUSE, ..Default::default() }], size_of::<INPUT>() as i32);
        SetForegroundWindow(window).as_bool()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_become_readable_names() {
        for (id, name) in [
            ("Spotify.exe", "Spotify"),
            ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"),
            ("Microsoft.ZuneMusic_8wekyb3d8bbwe!App", "ZuneMusic"),
            ("C:\\Program Files\\Foo\\foobar2000.EXE", "foobar2000"),
            ("com.squirrel.Discord.Discord", "Discord"),
            ("Chrome.UserData.Profile1", "Chrome"),
            ("MSEdge", "MSEdge"),
            ("308046B0AF4A39CB", "Media player"),
            ("", "Media player"),
        ] {
            assert_eq!(readable(id), name, "{id}");
        }
    }

    #[test]
    fn windows_are_matched_by_id_or_by_exe() {
        let chrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
        assert!(belongs("Chrome", Some("chrome"), None, chrome));
        assert!(belongs("Chrome", Some("Chrome.UserData.Profile1"), None, chrome));
        assert!(!belongs("Chrome", Some("ChromeRemote"), None, chrome));
        assert!(belongs("chrome.exe", None, None, chrome));
        assert!(belongs(&chrome.to_uppercase(), None, None, chrome));
        assert!(!belongs("e.exe", None, None, chrome));
        assert!(belongs("A.B_c!App", None, Some("A.B_c!App"), "C:\\x\\y.exe"));
        assert!(!belongs("MSEdge", None, None, chrome));
    }
}
