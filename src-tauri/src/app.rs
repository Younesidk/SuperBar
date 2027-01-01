//! Puts the parts together and routes the UI's intents.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry};
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
use windows::Win32::UI::WindowsAndMessaging::{
    ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_SHARED, LoadImageW, PostMessageW, SM_CXICON, SM_CXSMICON, WM_SETICON,
};
use windows::core::PCWSTR;

use crate::contract::{DockIntent, Settings, SettingsIntent, StateMessage, UpdateIntent};
use crate::hub::Hub;
use crate::images::{self, Images};
use crate::islands::{Context, Islands};
use crate::settings::{self, Origin, Store};
use crate::shell::{Shell, ShellEvent, flyouts};
use crate::updates::Updates;
use crate::{autostart, dock, islands, legacy, paths, taskbar, theme, updates, watchdog, webview};

pub const CONTROL_CENTER: &str = "control-center";
/// The number tauri-build gives the icon inside of the exe.
const EXE_ICON: PCWSTR = PCWSTR(32512 as *const u16);

/// Opens the Control Center at start. Used after an update that was asked for from there.
pub const CONTROL_CENTER_ARG: &str = "--control-center";

pub struct App {
    pub handle: AppHandle<Wry>,
    pub hub: Hub,
    pub shell: Shell,
    pub settings: Arc<Store>,
    pub islands: Islands,
    pub updates: Updates,
    /// An installed app. Copies in build folders and test packages leave the user's autostart alone.
    /// The id of the installation, see `updates::installed_as`.
    installed_as: Option<String>,
    quitting: AtomicBool,
    restarting: AtomicBool,
}

/// Windows + number means the apps on the dock, so there have to be some.
fn wants_number_keys(settings: &Settings) -> bool {
    settings.dock.number_keys && settings.islands.iter().any(|island| island.id == "apps" && island.enabled)
}

/// What a change of the settings means for the taskbar: `None` leaves it as it is. After `--restore-taskbar` it stays
/// visible, whatever else is changed.
fn taskbar_wish(before: Option<&Settings>, now: &Settings) -> Option<bool> {
    let wish = now.dock.hide_taskbar;
    (before.map(|before| before.dock.hide_taskbar) != Some(wish)).then_some(wish)
}

impl App {
    /// The only way to change settings: applies, saves, and tells everyone.
    pub fn change_settings(&self, change: impl FnOnce(&mut Settings)) {
        self.settings.change(change, |before, now| self.apply_settings(Some(before), now));
    }

    /// `before` is `None` at the start.
    fn apply_settings(&self, before: Option<&Settings>, settings: &Settings) {
        self.hub.publish(StateMessage::Settings(settings.clone()));
        let (shortcut, taskbar) = (settings.dock.keyboard_shortcut, taskbar_wish(before, settings));
        let number_keys = wants_number_keys(settings);
        let zoom = settings.appearance.effective_zoom();
        if let Some(window) = self.handle.get_webview_window(dock::LABEL)
            && let Err(e) = window.set_zoom(zoom)
        {
            log::warn!("the size of the dock could not be changed: {e}");
        }
        self.shell.run(move |state| {
            state.set_zoom(zoom);
            state.set_focus_shortcut(shortcut);
            state.set_number_keys(number_keys);
            if let Some(hide) = taskbar {
                state.set_taskbar_hidden(hide);
            }
        });
        if let Some(id) = &self.installed_as {
            autostart::sync(id, settings.dock.start_with_windows);
        }
        self.islands.apply(settings);
    }

    pub fn quit(&self) {
        self.quitting.store(true, Ordering::Release);
        self.handle.exit(0);
    }

    /// Ends the app and starts it once more. For a browser that died: its windows cannot be brought back. Does nothing
    /// when the app is ending anyway, for an update perhaps, or when the other window asked first.
    pub fn restart(&self) {
        if !self.quitting.swap(true, Ordering::AcqRel) {
            self.restarting.store(true, Ordering::Release);
            self.handle.exit(0);
        }
    }

    /// The dock keeps crashing. Better no dock than one that comes and goes.
    pub fn give_up(&self) {
        let handle = self.handle.clone();
        // The message waits for the user, and the UI thread must not.
        std::thread::spawn(move || {
            crate::tell_user(
                "SuperBar had to stop because its window kept crashing. The Windows taskbar is back. The log file \
                 says more: %LocalAppData%\\SuperBarIslands\\logs.",
            );
            handle.state::<App>().quit();
        });
    }

    /// Runs on the way out, however it was started. Every step is safe to repeat. The taskbar comes first: whatever
    /// hangs after that, the user has it back.
    fn clean_up(&self) {
        self.shell.stop();
        taskbar::restore();
        self.settings.flush();
        self.islands.stop_all();
        log::info!("stopped");
        if self.restarting.swap(false, Ordering::AcqRel) {
            crate::start_again();
        }
    }
}

/// Creates the Control Center, or brings the open one to the front. Must not run on the UI thread: creating a
/// window there from inside a command deadlocks on Windows.
fn open_control_center(app: &AppHandle<Wry>, section: Option<&str>) {
    let app = app.clone();
    let hash =
        section.filter(|s| s.chars().all(|c| c.is_ascii_lowercase())).map_or_else(String::new, |s| format!("#{s}"));
    std::thread::spawn(move || {
        if let Some(window) = app.get_webview_window(CONTROL_CENTER) {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            if !hash.is_empty() {
                let _ = window.eval(format!("location.hash = '{hash}'"));
            }
            return;
        }
        let result =
            WebviewWindowBuilder::new(&app, CONTROL_CENTER, WebviewUrl::App(format!("control.html{hash}").into()))
                .title("SuperBar Control Center")
                .inner_size(920.0, 660.0)
                .min_inner_size(720.0, 520.0)
                .center()
                .data_directory(paths::webview_dir())
                .additional_browser_args(webview::BROWSER_ARGS)
                .visible(false)
                .on_navigation(webview::only_own_pages(&app))
                .build();
        match result {
            Ok(window) => {
                wear_icon(&window);
                webview::watch(&window);
            }
            Err(e) => log::error!("the control center could not be opened: {e}"),
        }
    });
}

/// Tauri gives a window one small icon, which Windows then enlarges for the taskbar and Alt + Tab. This hands over
/// both sizes, each drawn for this screen, from the icon of the exe.
fn wear_icon(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    // SAFETY: plain calls with a live window. The icons are shared, so Windows keeps and frees them.
    unsafe {
        let dpi = GetDpiForWindow(hwnd);
        let Ok(exe) = GetModuleHandleW(None) else { return };
        for (kind, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            match LoadImageW(Some(exe.into()), EXE_ICON, IMAGE_ICON, size, size, LR_SHARED) {
                Ok(icon) => {
                    let _ = PostMessageW(Some(hwnd), WM_SETICON, WPARAM(kind as usize), LPARAM(icon.0 as isize));
                }
                Err(e) => log::warn!("no icon of {size} px for the control center: {e}"),
            }
        }
    }
}

#[tauri::command]
fn snapshot(app: State<'_, App>) -> Vec<Value> {
    app.hub.snapshot()
}

/// The Control Center has painted its first frame.
#[tauri::command]
fn window_ready(window: tauri::WebviewWindow) {
    if window.label() == CONTROL_CENTER {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
#[allow(clippy::needless_pass_by_value)] // Tauri hands commands owned values.
fn island_intent(app: State<'_, App>, id: String, intent: Value) -> Result<(), String> {
    app.islands.intent(&id, intent)
}

#[tauri::command]
fn update_intent(app: State<'_, App>, intent: UpdateIntent) {
    app.updates.intent(intent);
}

#[tauri::command]
fn settings_intent(app: State<'_, App>, intent: SettingsIntent) -> Result<(), String> {
    match intent {
        SettingsIntent::OpenDataFolder => flyouts::open(&paths::data_dir().to_string_lossy()),
        SettingsIntent::OpenLogFolder => flyouts::open(&paths::logs_dir().to_string_lossy()),
        SettingsIntent::ImportLegacy => match legacy::import(app.settings.get()) {
            Ok(Some(imported)) => app.change_settings(|current| *current = imported),
            Ok(None) => return Err("There are no settings from SuperBar 0.1 on this PC.".into()),
            Err(e) => {
                log::error!("the 0.1 settings could not be imported: {e}");
                return Err("The old settings could not be read. Nothing was changed.".into());
            }
        },
        intent => app.change_settings(|current| settings::apply(current, intent)),
    }
    Ok(())
}

#[tauri::command]
fn dock_intent(app: State<'_, App>, window: tauri::WebviewWindow, intent: DockIntent) {
    match intent {
        DockIntent::Ready => app.shell.run(|state| state.show_dock()),
        DockIntent::SetRegion { rects } => {
            if let (Some(hwnd), Ok(scale)) = (dock::handle(&app), window.scale_factor()) {
                dock::set_region(hwnd, &rects, scale * app.settings.get().appearance.effective_zoom());
            }
        }
        DockIntent::Reserve { height } => app.shell.run(move |state| state.set_reserve(height)),
        DockIntent::SetOpen { open } => app.shell.run(move |state| state.set_open(open)),
        DockIntent::SetTyping { typing } => {
            if let Some(hwnd) = dock::handle(&app) {
                if typing { dock::take_focus(hwnd) } else { dock::return_focus(hwnd) }
            }
        }
        DockIntent::OpenStart => flyouts::start(),
        DockIntent::OpenQuickSettings => flyouts::quick_settings(),
        DockIntent::OpenNotifications => flyouts::notifications(),
        DockIntent::OpenTaskManager => flyouts::task_manager(),
        DockIntent::OpenTray { x } => app.shell.run(move |state| state.open_tray(x)),
        DockIntent::PeekTaskbar => app.shell.run(|state| state.peek_taskbar()),
        DockIntent::OpenControlCenter { section } => open_control_center(&app.handle, section.as_deref()),
        DockIntent::OpenWindowsSettings { page } => flyouts::windows_settings(&page),
        DockIntent::Quit => app.quit(),
    }
}

/// Restores the taskbar when a thread dies that the dock cannot live without, then ends the process. Island threads
/// and island calls on the UI thread are guarded elsewhere and only get a line in the log.
fn install_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let thread = std::thread::current();
        let name = thread.name().unwrap_or("unnamed").to_owned();
        let place = info.location().map_or_else(String::new, |l| format!("{}:{}", l.file(), l.line()));
        log::error!("panic on thread '{name}' at {place}");
        if (name == "main" || name == "shell") && !islands::is_guarded() {
            taskbar::restore();
            std::process::exit(101);
        }
    }));
}

fn setup(app: &mut tauri::App<Wry>, images: Images) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    let (mut settings, origin) = settings::load(&paths::data_dir());
    log::info!("SuperBar {} started ({origin:?})", env!("CARGO_PKG_VERSION"));
    let installed_as = updates::installed_as();
    if origin == Origin::FirstRun {
        match legacy::import(settings.clone()) {
            Ok(Some(imported)) => {
                log::info!("took over the settings of the 0.1 app");
                settings = imported;
            }
            Ok(None) => {}
            Err(e) => log::error!("the 0.1 settings could not be imported: {e}"),
        }
    }
    if origin != Origin::File {
        // Without a file to ask, the entry Windows has is the best answer. Do not remove it behind the user's back.
        settings.dock.start_with_windows |= installed_as.as_deref().is_some_and(autostart::is_on);
    }

    let hub = Hub::new(handle.clone());
    let shell = Shell::start(hub.clone())?;
    let store = Arc::new(Store::new(paths::data_dir(), settings.clone(), origin.may_save()));
    if origin.needs_a_file()
        && let Err(e) = settings::save(&paths::data_dir(), &settings)
    {
        log::error!("the settings could not be saved: {e}");
    }

    theme::start(&hub, &shell);
    let (asked, leaving) = (store.clone(), handle.clone());
    let updates =
        Updates::start(&hub, move || asked.get().updates.check_automatically, move || leaving.state::<App>().quit());
    let islands = {
        let (shell, store, handle) = (shell.clone(), store.clone(), handle.clone());
        Islands::new(hub.clone(), move |publisher| Context {
            publisher,
            shell: shell.clone(),
            images: images.clone(),
            settings: store.clone(),
            app: handle.clone(),
        })
    };
    app.manage(App {
        handle: handle.clone(),
        hub: hub.clone(),
        shell: shell.clone(),
        settings: store,
        islands,
        updates,
        installed_as,
        quitting: AtomicBool::new(false),
        restarting: AtomicBool::new(false),
    });

    dock::report_focus_to(hub);
    dock::create(&handle, &shell)?;

    let events = handle.clone();
    shell.subscribe(move |event| match event {
        ShellEvent::Suspended(suspended) => events.state::<App>().islands.suspend(*suspended),
        ShellEvent::Resumed => {
            let app = events.clone();
            let _ = events.run_on_main_thread(move || dock::revive(&app));
        }
        ShellEvent::AtRest(rest) => {
            let (app, rest) = (events.clone(), *rest);
            let _ = events.run_on_main_thread(move || webview::save_memory(&app, dock::LABEL, rest));
        }
        ShellEvent::Foreground { .. } if dock::front_changed() => {
            let app = events.clone();
            let _ = events.run_on_main_thread(move || dock::follow_front(&app));
        }
        _ => {}
    });
    let (second, end) = (handle.clone(), handle.clone());
    shell.run(move |state| {
        state.on_second_start(move || open_control_center(&second, None));
        state.on_session_end(move || end.state::<App>().settings.flush());
    });

    handle.state::<App>().apply_settings(None, &settings);
    if std::env::args().any(|a| a == CONTROL_CENTER_ARG) {
        open_control_center(&handle, None);
    }
    Ok(())
}

/// Tauri itself would turn an error in `setup` into a panic without a word to the user.
fn could_not_start(error: &dyn std::fmt::Display) -> ! {
    log::error!("SuperBar could not start: {error}");
    taskbar::restore();
    crate::tell_user("SuperBar could not start. The log file says why: %LocalAppData%\\SuperBarIslands\\logs.");
    std::process::exit(1)
}

pub fn run() {
    install_panic_hook();
    taskbar::honour_legacy_record();
    // Whatever a previous session left behind is repaired before anything else, even if this one keeps the taskbar.
    taskbar::restore();
    watchdog::spawn();

    let images = Images::default();
    let served = images.clone();
    let built = tauri::Builder::<Wry>::new()
        .register_uri_scheme_protocol(images::SCHEME, move |_, request| served.respond(request.uri().path()))
        .invoke_handler(tauri::generate_handler![
            snapshot,
            window_ready,
            dock_intent,
            island_intent,
            settings_intent,
            update_intent
        ])
        .setup(move |app| setup(app, images).or_else(|e| could_not_start(&e)))
        .build(tauri::generate_context!());
    let app = built.unwrap_or_else(|e| could_not_start(&e));
    app.run(|handle, event| match event {
        // Alt+F4 must not close the dock.
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } if label == dock::LABEL => {
            api.prevent_close();
        }
        RunEvent::ExitRequested { api, .. } if !handle.state::<App>().quitting.load(Ordering::Acquire) => {
            api.prevent_exit()
        }
        RunEvent::Exit => handle.state::<App>().clean_up(),
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_and_a_number_need_the_switch_and_the_apps() {
        let mut settings = Settings::default();
        assert!(wants_number_keys(&settings), "on from the start");
        settings.dock.number_keys = false;
        assert!(!wants_number_keys(&settings));
        settings.dock.number_keys = true;
        settings.islands.iter_mut().filter(|island| island.id == "apps").for_each(|island| island.enabled = false);
        assert!(!wants_number_keys(&settings));
    }

    #[test]
    fn only_its_own_setting_moves_the_taskbar() {
        let before = Settings::default();
        assert_eq!(taskbar_wish(None, &before), Some(true), "at the start");
        let mut now = before.clone();
        now.dock.auto_hide = true;
        now.dock.keyboard_shortcut = false;
        now.islands[0].enabled = false;
        assert_eq!(taskbar_wish(Some(&before), &now), None);
        now.dock.hide_taskbar = false;
        assert_eq!(taskbar_wish(Some(&before), &now), Some(false));
        assert_eq!(taskbar_wish(Some(&now), &before), Some(true));
    }
}
