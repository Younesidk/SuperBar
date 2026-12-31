//! What is pinned to the Windows taskbar. Read only: nothing here ever writes to Explorer's data.
//!
//! The registry value `Taskband\Favorites` has the real order, and is the only place that knows pinned Store apps.
//! Its format is undocumented, so it is read with suspicion. Desktop apps are shortcuts in a folder next to it.

use std::fs;
use std::path::{Path, PathBuf};

use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, CLSIDFromString, CoCreateInstance, CoTaskMemFree, IPersistFile, STGM_READ,
};
use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_BINARY, RegGetValueW};
use windows::Win32::UI::Shell::Common::ITEMIDLIST;
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{
    IShellItem2, IShellLinkW, KF_FLAG_DEFAULT, SHCreateItemFromIDList, SHGetKnownFolderPath, SIGDN,
    SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_FILESYSPATH, SIGDN_PARENTRELATIVEPARSING, ShellLink,
};
use windows::core::{GUID, HSTRING, Interface, PCWSTR, Result, w};

use crate::contract::Pin;

use super::icons::ShellItem;
use super::identity::{self, apps_folder_path, expand, is_exe, is_full_path, is_packaged_id};
use super::props;
use super::sta::taken;

pub const KEY: PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Taskband");
const VALUE: PCWSTR = w!("Favorites");

pub struct Reading {
    /// In taskbar order. `windows_order` counts the entries that could not be read as well.
    pub pins: Vec<Pin>,
    /// False when an entry could not be read, for example because its app is still being registered after sign-in, or
    /// is being updated. What is missing may still be pinned.
    pub complete: bool,
}

pub fn folder() -> PathBuf {
    let roaming = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_default();
    roaming.join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
}

pub fn new_id() -> String {
    GUID::new().map(|id| format!("{id:?}").to_lowercase()).unwrap_or_default()
}

pub fn favorites() -> Option<Vec<u8>> {
    let mut size = 0;
    // SAFETY: first asks for the size, then reads that many bytes into a buffer of that size.
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, KEY, VALUE, RRF_RT_REG_BINARY, None, None, Some(&mut size)).ok().ok()?;
        let mut bytes = vec![0u8; size as usize];
        let read = Some(bytes.as_mut_ptr().cast());
        RegGetValueW(HKEY_CURRENT_USER, KEY, VALUE, RRF_RT_REG_BINARY, None, read, Some(&mut size)).ok().ok()?;
        bytes.truncate(size as usize);
        Some(bytes)
    }
}

/// Per pin a zero byte, a size (4 bytes) and an item list of that size. After the last one 0xFF instead of the zero.
/// Returns what comes before any damage, and whether there was none.
fn split(value: &[u8]) -> (Vec<&[u8]>, bool) {
    let mut entries = Vec::new();
    let mut rest = value;
    while let Some((flag, after)) = rest.split_first() {
        match flag {
            0 => {}
            0xFF => return (entries, true),
            _ => break,
        }
        let Some((size, after)) = after.split_first_chunk::<4>() else { break };
        let size = u32::from_le_bytes(*size) as usize;
        let Some((entry, after)) = after.split_at_checked(size) else { break };
        if !is_item_list(entry) {
            break;
        }
        entries.push(entry);
        rest = after;
    }
    (entries, false)
}

/// A chain of items, each starting with its own length (2 bytes), closed by a zero length.
fn is_item_list(bytes: &[u8]) -> bool {
    let mut rest = bytes;
    while let Some((length, _)) = rest.split_first_chunk::<2>() {
        match u16::from_le_bytes(*length) as usize {
            0 => return rest.len() < bytes.len(),
            length if length >= 2 && length <= rest.len() => rest = &rest[length..],
            _ => return false,
        }
    }
    false
}

enum Entry {
    Pin(Box<Pin>),
    /// The app was removed; Windows does not show this pin either.
    Gone,
    Unreadable,
}

/// `None` when there is nothing to read yet. Needs a thread from `sta`.
pub fn read() -> Option<Reading> {
    let value = favorites();
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(folder())
        .into_iter()
        .flatten()
        .flatten()
        .filter(|file| file.path().extension().is_some_and(|end| end.eq_ignore_ascii_case("lnk")))
        .map(|file| (file.metadata().and_then(|m| m.created()).unwrap_or(std::time::UNIX_EPOCH), file.path()))
        .collect();
    if value.is_none() && files.is_empty() {
        return None;
    }
    let (entries, intact) = value.as_deref().map_or((Vec::new(), false), split);
    let mut pins: Vec<Pin> = Vec::new();
    let (mut gone, mut unreadable) = (0, 0);
    for (entry, place) in entries.iter().zip(0..) {
        match read_entry(entry) {
            Entry::Pin(pin) => {
                if pin.shortcut.is_none() || !pins.iter().any(|known| known.shortcut == pin.shortcut) {
                    pins.push(Pin { windows_order: Some(place), ..*pin });
                }
            }
            Entry::Gone => gone += 1,
            Entry::Unreadable => unreadable += 1,
        }
    }
    // Only when the list itself is missing or damaged: Windows leaves the shortcuts of old pins behind in the folder.
    if !intact {
        files.sort();
        for (_, file) in files {
            let path = file.to_string_lossy();
            let known = |pin: &Pin| pin.shortcut.as_deref().is_some_and(|own| own.eq_ignore_ascii_case(&path));
            if !pins.iter().any(known)
                && let Ok(Some(pin)) = read_shortcut(&path, None)
            {
                pins.push(pin);
            }
        }
    }
    log::info!("{} pins on the windows taskbar ({gone} gone, {unreadable} not readable)", pins.len());
    Some(Reading { pins, complete: intact && unreadable == 0 })
}

fn read_entry(list: &[u8]) -> Entry {
    // SAFETY: `split` checked that the bytes are a closed item list. The shell copies it.
    let Ok(item) = (unsafe { SHCreateItemFromIDList::<IShellItem2>(list.as_ptr().cast::<ITEMIDLIST>()) }) else {
        return Entry::Unreadable;
    };
    // Without a name the shell does not know the item: not registered yet, or just being removed.
    let Some(name) = display_name(&item) else { return Entry::Unreadable };
    match name_as(&item, SIGDN_FILESYSPATH) {
        Some(path) if path.to_lowercase().ends_with(".lnk") => match read_shortcut(&path, Some(&name)) {
            Ok(Some(pin)) => Entry::Pin(Box::new(pin)),
            Ok(None) => Entry::Gone,
            Err(_) if !Path::new(&path).exists() => Entry::Gone,
            Err(e) => {
                log::warn!("a pinned shortcut could not be read: {}", e.code());
                Entry::Unreadable
            }
        },
        _ => read_listed(&item, name).map_or(Entry::Gone, |pin| Entry::Pin(Box::new(pin))),
    }
}

fn display_name(item: &IShellItem2) -> Option<String> {
    ShellItem::from(item.clone()).name()
}

fn name_as(item: &IShellItem2, kind: SIGDN) -> Option<String> {
    // SAFETY: a COM call; the string is freed by `taken`.
    unsafe { item.GetDisplayName(kind) }.ok().and_then(taken)
}

/// An entry of the Start menu's list: a Store app, or a desktop app known by its id.
fn read_listed(item: &IShellItem2, name: String) -> Option<Pin> {
    let shell = ShellItem::from(item.clone());
    let id = shell.text(&props::APP_ID).or_else(|| name_as(item, SIGDN_PARENTRELATIVEPARSING))?;
    let pin = Pin { id: new_id(), name, ..Pin::default() };
    if is_packaged_id(&id) {
        return Some(Pin { path: apps_folder_path(&id), app_id: Some(id), ..pin });
    }
    let target = shell.text(&props::LINK_TARGET).filter(|path| is_exe(path) && Path::new(path).is_file());
    match path_in_id(&id) {
        // Not a real id but a path: its windows have no id at all, and must be found by their exe.
        Some(path) => Some(Pin { path: Some(path).filter(|p| Path::new(p).is_file()).or(target)?, ..pin }),
        None => Some(Pin {
            path: target.unwrap_or_else(|| apps_folder_path(&id)),
            arguments: shell.text(&props::LINK_ARGUMENTS),
            app_id: Some(id),
            ..pin
        }),
    }
}

/// `C:\...\app.exe`, or `{known folder}\...\app.exe`.
fn path_in_id(id: &str) -> Option<String> {
    if !is_exe(id) {
        return None;
    }
    if is_full_path(id) {
        return Some(id.to_owned());
    }
    let (folder, rest) = id.split_once('\\').filter(|(folder, _)| folder.len() == 38 && folder.starts_with('{'))?;
    // SAFETY: the string outlives the call; the returned path is freed by `taken`.
    let folder = unsafe {
        let folder = CLSIDFromString(&HSTRING::from(folder)).ok()?;
        SHGetKnownFolderPath(&folder, KF_FLAG_DEFAULT, None).ok().and_then(taken)?
    };
    Some(format!(r"{folder}\{rest}"))
}

#[derive(Default)]
struct Link {
    target: Option<String>,
    arguments: Option<String>,
    directory: Option<String>,
    app_id: Option<String>,
    /// The target is another shortcut.
    inner: Option<String>,
    /// The target is a folder or a place like "This PC". This is what Explorer needs to hear to open it.
    place: Option<String>,
}

fn read_link(path: &str) -> Result<Link> {
    let text = |buffer: &[u16]| {
        let length = buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len());
        let text = expand(String::from_utf16_lossy(&buffer[..length]).trim());
        (!text.is_empty()).then_some(text)
    };
    // SAFETY: COM calls on an object that lives to the end of the block. The buffers are as long as the calls are
    // told, and the item list is freed.
    unsafe {
        let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
        shell.cast::<IPersistFile>()?.Load(&HSTRING::from(path), STGM_READ)?;
        let mut buffer = [0u16; 2048];
        let mut link = Link::default();
        if shell.GetPath(&mut buffer, std::ptr::null_mut(), 0).is_ok() {
            link.target = text(&buffer);
        }
        buffer.fill(0);
        if shell.GetArguments(&mut buffer).is_ok() {
            link.arguments = text(&buffer);
        }
        buffer.fill(0);
        if shell.GetWorkingDirectory(&mut buffer).is_ok() {
            link.directory = text(&buffer);
        }
        link.app_id = props::text(&shell.cast::<IPropertyStore>()?, &props::APP_ID);
        if link.target.is_none()
            && let Ok(list) = shell.GetIDList()
            && !list.is_null()
        {
            if let Ok(item) = SHCreateItemFromIDList::<IShellItem2>(list) {
                // For a shortcut to a shortcut this is the final target already, or the inner shortcut.
                let parsing = name_as(&item, SIGDN_DESKTOPABSOLUTEPARSING).unwrap_or_default();
                let file = Path::new(&parsing);
                link.place = if parsing.starts_with("::{") {
                    Some(format!("shell:{parsing}"))
                } else {
                    file.is_dir().then(|| format!("\"{parsing}\""))
                };
                if parsing.to_lowercase().ends_with(".lnk") {
                    link.inner = Some(parsing);
                } else if file.is_file() {
                    link.target = Some(parsing);
                } else {
                    link.inner = name_as(&item, SIGDN_FILESYSPATH).filter(|p| p.to_lowercase().ends_with(".lnk"));
                }
            }
            CoTaskMemFree(Some(list.cast()));
        }
        Ok(link)
    }
}

/// `Ok(None)`: the app behind the shortcut is gone.
pub fn read_shortcut(path: &str, name: Option<&str>) -> Result<Option<Pin>> {
    let mut link = read_link(path)?;
    // JetBrains Toolbox pins a shortcut to its shortcut. What the outer one says wins.
    if link.target.is_none()
        && let Some(inner) = link.inner.take()
    {
        let inner = read_link(&inner)?;
        link = Link {
            arguments: link.arguments.or(inner.arguments),
            directory: link.directory.or(inner.directory),
            app_id: link.app_id.or(inner.app_id),
            ..inner
        };
    }
    let target = match link.target {
        Some(target) if is_missing(&target) => return Ok(None),
        Some(target) => target,
        None if link.place.is_some() => {
            // With an id it is File Explorer itself, whatever it opens first.
            if link.app_id.is_none() {
                link.arguments = link.arguments.or(link.place);
            }
            format!(r"{}\explorer.exe", std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()))
        }
        None => path.to_owned(),
    };
    Ok(Some(Pin {
        id: new_id(),
        name: name.unwrap_or_else(|| identity::file_stem(path)).to_owned(),
        path: target,
        arguments: link.arguments,
        working_directory: link.directory,
        app_id: link.app_id,
        shortcut: Some(path.to_owned()),
        ..Pin::default()
    }))
}

/// Gone from a drive that is there. A file on an unplugged drive or a server may come back.
pub fn is_missing(path: &str) -> bool {
    let path = expand(path);
    is_full_path(&path)
        && !path.starts_with(r"\\")
        && Path::new(&path[..3]).is_dir()
        && fs::symlink_metadata(&path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(payload: u8) -> Vec<u8> {
        let mut bytes = vec![payload + 2, 0];
        bytes.extend(1..=payload);
        bytes.extend([0, 0]);
        bytes
    }

    fn value(lists: &[Vec<u8>]) -> Vec<u8> {
        let mut bytes = Vec::new();
        for list in lists {
            bytes.push(0);
            bytes.extend((list.len() as u32).to_le_bytes());
            bytes.extend(list);
        }
        bytes.push(0xFF);
        bytes
    }

    #[test]
    fn every_entry_is_found_in_order() {
        let lists = [list(18), list(40), list(3)];
        let bytes = value(&lists);
        assert_eq!(split(&bytes), (lists.iter().map(Vec::as_slice).collect(), true));
        assert_eq!(split(&[0xFF]), (vec![], true), "nothing is pinned");
    }

    #[test]
    fn a_size_with_the_byte_of_the_end_is_not_the_end() {
        for size in [255u16, 511, 767, 0xFF00] {
            // One item that fills the entry up to the closing zero length.
            let mut long = vec![1; usize::from(size)];
            long[..2].copy_from_slice(&(size - 2).to_le_bytes());
            long[usize::from(size) - 2..].fill(0);
            let lists = [list(18), long, list(3)];
            assert_eq!(split(&value(&lists)), (lists.iter().map(Vec::as_slice).collect(), true), "{size}");
        }
    }

    #[test]
    fn damage_keeps_what_came_before_it() {
        let bytes = value(&[list(10), list(10)]);
        let (entries, intact) = split(&bytes[..bytes.len() - 8]);
        assert_eq!((entries.len(), intact), (1, false));
        let mut broken = list(10);
        broken[0] = 0xF0;
        assert_eq!(split(&value(&[broken])), (vec![], false));
        // A size far beyond the end must not overflow anything.
        assert_eq!(split(&[0, 0xFE, 0xFF, 0xFF, 0xFF, 1]), (vec![], false));
        assert_eq!(split(&[]), (vec![], false));
        assert_eq!(split(&[1, 0xFF]), (vec![], false));
    }

    #[test]
    fn places_that_open_in_explorer_are_told_apart() {
        use windows::Win32::UI::Shell::SHParseDisplayName;
        let folder = std::env::temp_dir().join(format!("superbar-places-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("place.lnk").to_string_lossy().into_owned();
        let read = move |place: &'static str| {
            let file = file.clone();
            let thread = super::super::sta::spawn("test-place", move || {
                // SAFETY: COM calls on an object that lives to the end of the block; the item list is freed.
                unsafe {
                    let shell: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                    let mut list = std::ptr::null_mut();
                    SHParseDisplayName(&HSTRING::from(place), None, &mut list, 0, None)?;
                    shell.SetIDList(list)?;
                    CoTaskMemFree(Some(list.cast()));
                    shell.cast::<IPersistFile>()?.Save(&HSTRING::from(file.as_str()), true)?;
                }
                read_shortcut(&file, None)
            });
            thread.unwrap().join().unwrap().unwrap().unwrap()
        };
        const THIS_PC: &str = "::{20D04FE0-3AEA-1069-A2D8-08002B30309D}";
        const BIN: &str = "::{645FF040-5081-101B-9F08-00AA002F954E}";
        let (pc, bin) = (read(THIS_PC), read(BIN));
        fs::remove_dir_all(folder).unwrap();
        for (pin, place) in [(&pc, THIS_PC), (&bin, BIN)] {
            assert!(pin.path.to_lowercase().ends_with(r"\explorer.exe"));
            assert_eq!(pin.arguments, Some(format!("shell:{place}")));
        }
        assert_ne!(identity::pin_key(&pc), identity::pin_key(&bin));
    }

    #[test]
    fn an_id_that_is_a_path_is_seen_through() {
        assert_eq!(path_in_id(r"C:\Apps\a.exe").as_deref(), Some(r"C:\Apps\a.exe"));
        // The system folder.
        let system = path_in_id(r"{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\notepad.exe").unwrap();
        assert!(Path::new(&system).is_file());
        assert_eq!(path_in_id("Microsoft.VisualStudioCode"), None);
        assert_eq!(path_in_id("{not a guid}\\a.exe"), None);
    }

    #[test]
    fn only_a_file_on_a_present_drive_counts_as_missing() {
        assert!(is_missing(r"C:\surely\not\there.exe"));
        assert!(!is_missing(r"%SystemRoot%\explorer.exe"));
        assert!(!is_missing(r"\\server\share\a.exe"));
        assert!(!is_missing("shell:AppsFolder\\A!B"));
    }
}
