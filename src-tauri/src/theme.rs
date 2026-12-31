//! What the dock takes from the desktop: the colour of the wallpaper, and whether Windows is light or dark.
//!
//! One thread sleeps until the registry or a shell event says that something may have changed. The wallpaper is only
//! read again when its path, time stamp or size is different.

use std::fs;
use std::time::{Duration, SystemTime};

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::Graphics::Gdi::{COLOR_DESKTOP, GetSysColor};
use windows::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET, RRF_RT_REG_DWORD, RegCloseKey, RegGetValueW,
    RegNotifyChangeKeyValue, RegOpenKeyExW,
};
use windows::Win32::System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForMultipleObjects};
use windows::Win32::UI::WindowsAndMessaging::{
    SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SystemParametersInfoW,
};
use windows::core::w;

use crate::colour::{colourful_share, seed_of};
use crate::contract::{Seed, StateMessage, ThemeState};
use crate::hub::Hub;
use crate::picture::{self, ComThread, Picture};
use crate::shell::{Shell, ShellEvent};

/// Apps that change the wallpaper write the setting first and the file a moment later, or the other way round.
const SETTLE: Duration = Duration::from_millis(350);
const THUMBNAIL_SIDE: u32 = 96;

/// What the last colour was computed from.
#[derive(PartialEq, Clone)]
enum Source {
    File { path: String, modified: Option<SystemTime>, size: u64 },
    Plain(u32),
}

fn wallpaper_path() -> Option<String> {
    let mut buffer = [0u16; 1024];
    // SAFETY: the buffer is as long as the call is told.
    unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buffer.len() as u32,
            Some(buffer.as_mut_ptr().cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
        .ok()?;
    }
    let length = buffer.iter().position(|c| *c == 0)?;
    (length > 0).then(|| String::from_utf16_lossy(&buffer[..length]))
}

fn source() -> Source {
    if let Some(path) = wallpaper_path()
        && let Ok(meta) = fs::metadata(&path)
    {
        return Source::File { path, modified: meta.modified().ok(), size: meta.len() };
    }
    // SAFETY: no arguments that could be wrong.
    Source::Plain(unsafe { GetSysColor(COLOR_DESKTOP) })
}

/// The colour, and how much of the picture is colourful.
fn read(source: &Source) -> (Option<Seed>, f64) {
    let of = |picture: &Picture| (seed_of(picture), colourful_share(picture));
    match source {
        Source::File { path, .. } => match picture::read_file(path, THUMBNAIL_SIDE) {
            Ok(picture) => of(&picture),
            Err(e) => {
                log::warn!("the wallpaper cannot be read ({}); using the fallback colour", e.code());
                (None, 1.0)
            }
        },
        // COLORREF is 0x00BBGGRR.
        Source::Plain(colour) => {
            let [r, g, b, _] = colour.to_le_bytes();
            of(&Picture { width: 1, height: 1, bgra: vec![b, g, r, 255] })
        }
    }
}

fn windows_is_dark() -> bool {
    let (mut light, mut size) = (0u32, 4u32);
    // SAFETY: `light` and `size` describe the same four bytes.
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"),
            w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut light).cast()),
            Some(&mut size),
        )
    };
    read.is_ok() && light == 0
}

/// Publishes the theme once, now, and then whenever it changes, for the life of the process.
pub fn start(hub: &Hub, shell: &Shell) {
    // SAFETY: an unnamed auto-reset event, kept until the process ends because the listener below may use it.
    let Ok(wake) = (unsafe { CreateEventW(None, false, false, None) }) else {
        log::error!("the theme cannot be watched");
        return;
    };
    let wake = wake.0 as isize;
    shell.subscribe(move |event| {
        if matches!(event, ShellEvent::SettingChanged { .. } | ShellEvent::Suspended(false) | ShellEvent::Resumed) {
            // SAFETY: the event is never closed.
            let _ = unsafe { SetEvent(HANDLE(wake as *mut core::ffi::c_void)) };
        }
    });
    let hub = hub.clone();
    let spawned = std::thread::Builder::new().name("theme".into()).spawn(move || watch(&hub, wake));
    if let Err(e) = spawned {
        log::error!("the theme cannot be watched: {e}");
    }
}

fn watch(hub: &Hub, wake: isize) {
    let _com = ComThread::new();
    let mut last: Option<(Source, (Option<Seed>, f64))> = None;
    let mut publish = || {
        let now = source();
        let colour = match &last {
            Some((before, colour)) if *before == now => *colour,
            _ => read(&now),
        };
        last = Some((now, colour));
        let (wallpaper, coloured) = colour;
        hub.publish(StateMessage::Theme(ThemeState { wallpaper, coloured, windows_dark: windows_is_dark() }));
    };
    publish();
    let mut key = HKEY::default();
    // SAFETY: the key and the event are opened here, used by this thread only and closed at the end.
    unsafe {
        let opened = RegOpenKeyExW(HKEY_CURRENT_USER, w!("Control Panel\\Desktop"), None, KEY_NOTIFY, &mut key).is_ok();
        let Ok(changed) = CreateEventW(None, false, false, None) else { return };
        let handles = [HANDLE(wake as *mut core::ffi::c_void), changed];
        loop {
            // One notification per call: ask again before waiting, so no change falls in between.
            if opened {
                let _ = RegNotifyChangeKeyValue(key, false, REG_NOTIFY_CHANGE_LAST_SET, Some(changed), true);
            }
            if WaitForMultipleObjects(&handles, false, INFINITE).0 > 1 {
                break;
            }
            std::thread::sleep(SETTLE);
            publish();
        }
        let _ = CloseHandle(changed);
        let _ = RegCloseKey(key);
    }
}
