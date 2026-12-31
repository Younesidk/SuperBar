//! Starting apps, showing where they live, and turning a file or a running app into a pin. Everything here talks to
//! the shell and may wait for it (or for the user, at an admin prompt), so it needs a thread from `sta`.

use std::path::Path;

use windows::Win32::Foundation::{
    CloseHandle, ERROR_CANCELLED, ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND, HANDLE, HWND,
};
use windows::Win32::Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation};
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, CLSCTX_LOCAL_SERVER, CoAllowSetForegroundWindow, CoCreateInstance, IDispatch,
    IServiceProvider,
};
use windows::Win32::System::Threading::{GetCurrentProcess, GetCurrentProcessId, OpenProcessToken};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{
    AO_NONE, ApplicationActivationManager, CSIDL_DESKTOP, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
    FOS_NODEREFERENCELINKS, FileOpenDialog, IApplicationActivationManager, IFileOpenDialog, ILCreateFromPathW, ILFree,
    IShellBrowser, IShellDispatch2, IShellFolderViewDual, IShellWindows, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC,
    SHELLEXECUTEINFOW, SHOpenFolderAndSelectItems, SID_STopLevelBrowser, SIGDN_FILESYSPATH, SVGIO_BACKGROUND,
    SWC_DESKTOP, SWFO_NEEDDISPATCH, ShellExecuteExW, ShellWindows,
};
use windows::Win32::UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow, GetForegroundWindow, SW_SHOWNORMAL};
use windows::core::{BSTR, Error, HSTRING, Interface, PCWSTR, Result, w};

use crate::contract::Pin;

use super::desktop;
use super::icons::ShellItem;
use super::identity::{self, Target, apps_folder_path, expand, filled, is_exe, is_packaged_id, split_command};
use super::props;
use super::rules::Window;
use super::sta::taken;
use super::taskband::{new_id, read_shortcut};

/// Tries the targets in order until one starts. False when none did.
pub fn start(targets: &[Target], as_admin: bool) -> bool {
    desktop::earn_foreground();
    // SAFETY: no arguments that could be wrong. The new app may put itself in front.
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
    let (last, earlier) = match targets.split_last() {
        Some(split) => split,
        None => return false,
    };
    for target in earlier {
        match open(target, as_admin, true) {
            Ok(()) => return true,
            // The answer at the admin prompt was no.
            Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => return true,
            Err(e) => log::info!("an app did not start this way, trying the next: {}", e.code()),
        }
    }
    // If the last way fails too, Windows itself tells the user why.
    match open(last, as_admin, false) {
        Err(e) if e.code() != ERROR_CANCELLED.to_hresult() => {
            log::warn!("an app could not be started: {}", e.code());
            false
        }
        _ => true,
    }
}

fn open(target: &Target, as_admin: bool, quiet: bool) -> Result<()> {
    match target {
        Target::Shortcut(path) => {
            if !Path::new(path).exists() {
                return Err(ERROR_FILE_NOT_FOUND.into());
            }
            execute(path, None, None, as_admin, quiet)
        }
        Target::Package { app_id, arguments } if !as_admin => {
            let arguments = HSTRING::from(arguments.as_deref().unwrap_or_default());
            // SAFETY: COM calls; the strings outlive them.
            unsafe {
                let manager: IApplicationActivationManager =
                    CoCreateInstance(&ApplicationActivationManager, None, CLSCTX_LOCAL_SERVER)?;
                // The app starts in another process, which needs our right to come to the front.
                let _ = CoAllowSetForegroundWindow(&manager, None);
                manager.ActivateApplication(&HSTRING::from(app_id), &arguments, AO_NONE).map(|_| ())
            }
        }
        Target::Package { app_id, .. } | Target::Listed(app_id) => {
            execute(&apps_folder_path(app_id), None, None, as_admin, quiet)
        }
        Target::File { path, arguments, directory } => {
            let path = expand(path);
            let own_folder = Path::new(&path).parent().map(|folder| folder.to_string_lossy().into_owned());
            let directory =
                directory.as_deref().map(expand).into_iter().chain(own_folder).find(|d| Path::new(d).is_dir());
            execute(&path, arguments.as_deref(), directory.as_deref(), as_admin, quiet)
        }
    }
}

fn execute(file: &str, arguments: Option<&str>, directory: Option<&str>, as_admin: bool, quiet: bool) -> Result<()> {
    if !as_admin && is_elevated() {
        // Started by an elevated SuperBar the app would be elevated too. Explorer is not, so it does it for us.
        match execute_through_explorer(file, arguments, directory) {
            Ok(()) => return Ok(()),
            Err(e) => log::warn!("explorer did not start the app, so it runs with SuperBar's rights: {}", e.code()),
        }
    }
    let file = HSTRING::from(file);
    let arguments = arguments.map(HSTRING::from);
    let directory = directory.map(HSTRING::from);
    let pointer = |text: &Option<HSTRING>| text.as_ref().map_or(PCWSTR::null(), |text| PCWSTR(text.as_ptr()));
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        // This thread ends right after, so the shell has to finish first.
        fMask: SEE_MASK_NOASYNC | if quiet { SEE_MASK_FLAG_NO_UI } else { 0 },
        lpVerb: if as_admin { w!("runas") } else { PCWSTR::null() },
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: pointer(&arguments),
        lpDirectory: pointer(&directory),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    // SAFETY: a whole structure with its size; every string outlives the call.
    unsafe { ShellExecuteExW(&mut info) }
}

fn is_elevated() -> bool {
    let mut token = HANDLE::default();
    let mut elevation = TOKEN_ELEVATION::default();
    let mut size = 0;
    // SAFETY: the buffer is a whole TOKEN_ELEVATION and the size says so. The token is closed.
    unsafe {
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let read = GetTokenInformation(
            token,
            TokenElevation,
            Some((&raw mut elevation).cast()),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut size,
        );
        let _ = CloseHandle(token);
        read.is_ok() && elevation.TokenIsElevated != 0
    }
}

/// Asks the desktop window's own automation object, which lives in Explorer, to start something.
pub fn execute_through_explorer(file: &str, arguments: Option<&str>, directory: Option<&str>) -> Result<()> {
    let text = |text: Option<&str>| VARIANT::from(BSTR::from(text.unwrap_or_default()));
    // SAFETY: COM calls on objects that live to the end of the block.
    unsafe {
        let windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_LOCAL_SERVER)?;
        let mut handle = 0;
        let desktop = windows.FindWindowSW(
            &VARIANT::from(CSIDL_DESKTOP as i32),
            &VARIANT::default(),
            SWC_DESKTOP,
            &mut handle,
            SWFO_NEEDDISPATCH,
        )?;
        let browser: IShellBrowser = desktop.cast::<IServiceProvider>()?.QueryService(&SID_STopLevelBrowser)?;
        let background: IDispatch = browser.QueryActiveShellView()?.GetItemObject(SVGIO_BACKGROUND)?;
        let shell: IShellDispatch2 = background.cast::<IShellFolderViewDual>()?.Application()?.cast()?;
        shell.ShellExecute(
            &BSTR::from(file),
            &text(arguments),
            &text(directory),
            &VARIANT::default(),
            &VARIANT::from(SW_SHOWNORMAL.0),
        )
    }
}

/// Opens the folder and selects the file.
pub fn open_location(path: &str) {
    let path = expand(path);
    desktop::earn_foreground();
    // SAFETY: the item list is checked, used once and freed.
    let result = unsafe {
        let item = ILCreateFromPathW(&HSTRING::from(path.as_str()));
        if item.is_null() {
            Err(Error::from(ERROR_PATH_NOT_FOUND))
        } else {
            let result = SHOpenFolderAndSelectItems(item, None, 0);
            ILFree(Some(item));
            result
        }
    };
    if let Err(e) = result {
        log::info!("a file could not be shown in its folder: {}", e.code());
        // The file is gone, but its folder may still be there.
        if let Some(folder) = Path::new(&path).parent().filter(|folder| folder.is_dir()) {
            let _ = execute(&folder.to_string_lossy(), None, None, false, true);
        }
    }
}

/// Lets the user pick a file to pin. `None` when they changed their mind.
pub fn pick_file() -> Option<String> {
    // SAFETY: a COM call without preconditions. Some file managers put their own dialog behind this class.
    let dialog = unsafe { CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER) };
    dialog.and_then(|dialog| ask_for_app(&dialog)).unwrap_or_else(|e| {
        log::error!("the file dialog failed: {}", e.code());
        None
    })
}

pub fn ask_for_app(dialog: &IFileOpenDialog) -> Result<Option<String>> {
    let types = [
        COMDLG_FILTERSPEC { pszName: w!("Apps"), pszSpec: w!("*.exe;*.lnk") },
        COMDLG_FILTERSPEC { pszName: w!("All files"), pszSpec: w!("*.*") },
    ];
    // SAFETY: COM calls on a live object; the filters are static strings.
    unsafe {
        let options = dialog.GetOptions()?;
        // Keep a shortcut a shortcut: it knows the arguments.
        dialog.SetOptions(options | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST | FOS_NODEREFERENCELINKS)?;
        dialog.SetTitle(w!("Pin an app"))?;
        dialog.SetOkButtonLabel(w!("Pin"))?;
        dialog.SetFileTypes(&types)?;
        desktop::earn_foreground();
        match dialog.Show(own_front_window()) {
            Ok(()) => Ok(taken(dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?)),
            Err(e) if e.code() == ERROR_CANCELLED.to_hresult() => Ok(None),
            Err(e) => Err(e),
        }
    }
}

/// The Control Center, if the dialog was asked for from there.
fn own_front_window() -> Option<HWND> {
    // SAFETY: no arguments that could be wrong.
    let (front, own) = unsafe { (GetForegroundWindow(), GetCurrentProcessId()) };
    (!front.is_invalid() && desktop::process_of(front) == own).then_some(front)
}

/// "Visual Studio Code" for `Code.exe`.
pub fn file_name_for_people(path: &str) -> Option<String> {
    let item = ShellItem::open(&expand(path)).ok()?;
    let description = if is_exe(path) { item.text(&props::FILE_DESCRIPTION) } else { None };
    description.or_else(|| Some(identity::file_stem(path).to_owned())).map(|name| name.trim().to_owned())
}

/// A pin for a file the user picked.
pub fn pin_for_file(path: &str) -> Option<Pin> {
    if path.to_lowercase().ends_with(".lnk") {
        match read_shortcut(path, None) {
            Ok(pin) => return pin,
            Err(e) => log::warn!("a shortcut could not be read: {}", e.code()),
        }
    }
    Some(Pin { id: new_id(), name: file_name_for_people(path)?, path: path.to_owned(), ..Pin::default() })
}

/// A pin that brings a running app back, with the key its button has now. `None` when nothing is known that could
/// start it.
pub fn pin_for_window(window: &Window, name: &str) -> Option<Pin> {
    let app_id = window.app_id().map(str::to_owned);
    let pin = Pin { id: new_id(), name: name.to_owned(), app_id: app_id.clone(), ..Pin::default() };
    if let Some(id) = &app_id {
        let listed = ShellItem::open(&apps_folder_path(id)).ok();
        if is_packaged_id(id) {
            return Some(Pin { path: apps_folder_path(id), ..pin });
        }
        if let Some(item) = listed {
            let name = item.name().unwrap_or(pin.name.clone());
            // The list knows the starter of a self-updating app; the running exe is gone after its next update.
            let target = item.text(&props::LINK_TARGET).filter(|path| is_exe(path) && Path::new(path).is_file());
            return Some(Pin {
                name,
                arguments: target.is_some().then(|| item.text(&props::LINK_ARGUMENTS)).flatten(),
                path: target.unwrap_or_else(|| apps_folder_path(id)),
                ..pin
            });
        }
    }
    if let Some((path, arguments)) = filled(window.relaunch.command.as_ref()).and_then(split_command)
        && Path::new(&path).is_file()
    {
        return Some(Pin { path, arguments, ..pin });
    }
    if let Some(path) = window.exe() {
        return Some(Pin { path: path.to_owned(), ..pin });
    }
    let package = filled(window.package.as_ref())?;
    Some(Pin { path: apps_folder_path(package), ..pin })
}
