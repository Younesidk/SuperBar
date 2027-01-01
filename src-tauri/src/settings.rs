//! The settings file: `settings.json`, written atomically a moment after the last change.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use crate::contract::{DEFAULT_ISLANDS, IslandSettings, SCHEMA, Settings, SettingsIntent};
use crate::logging::place_of;

/// Long enough to swallow a slider drag, short enough that nobody loses a change.
const SAVE_DELAY: Duration = Duration::from_millis(400);

/// Another program (a backup, a virus scanner) can hold the file for a moment.
const READ_ATTEMPTS: u32 = 5;
const READ_PAUSE: Duration = Duration::from_millis(100);

pub struct Store {
    current: Mutex<Settings>,
    /// Held while a change is made and carried out, so that two changes are also carried out in their order.
    changing: Mutex<()>,
    saver: Mutex<Option<Sender<Settings>>>,
    thread: Mutex<Option<std::thread::JoinHandle<()>>>,
}

/// How the settings came to be. The first run imports from the 0.1 app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Origin {
    File,
    /// There was no file.
    FirstRun,
    /// The file was damaged. It is kept next to the new one for a look.
    Damaged,
    /// There is a file, but it could not be read. It may be perfectly fine, so nothing is written over it.
    Unreadable,
}

impl Origin {
    pub fn may_save(self) -> bool {
        self != Self::Unreadable
    }

    /// Without a file now, the next start would be a first run again and import once more.
    pub fn needs_a_file(self) -> bool {
        matches!(self, Self::FirstRun | Self::Damaged)
    }
}

fn file(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

pub fn load(dir: &Path) -> (Settings, Origin) {
    let path = file(dir);
    let bytes = match read(&path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return (Settings::default(), Origin::FirstRun),
        Err(e) => {
            log::error!("settings.json cannot be opened ({e}); using defaults, and saving nothing this session");
            return (Settings::default(), Origin::Unreadable);
        }
    };
    match serde_json::from_slice::<Settings>(&bytes) {
        Ok(settings) => (normalise(settings), Origin::File),
        Err(e) => {
            log::error!("settings.json is damaged at {}; starting with defaults and keeping the file", place_of(&e));
            match fs::rename(&path, dir.join("settings.damaged.json")) {
                Ok(()) => (Settings::default(), Origin::Damaged),
                // Saving would destroy the only copy.
                Err(_) => (Settings::default(), Origin::Unreadable),
            }
        }
    }
}

fn read(path: &Path) -> std::io::Result<Vec<u8>> {
    let mut attempt = 1;
    loop {
        match fs::read(path) {
            Err(e) if e.kind() != ErrorKind::NotFound && attempt < READ_ATTEMPTS => {
                attempt += 1;
                std::thread::sleep(READ_PAUSE);
            }
            result => return result,
        }
    }
}

pub fn save(dir: &Path, settings: &Settings) -> std::io::Result<()> {
    crate::paths::replace_file(&file(dir), &serde_json::to_vec_pretty(settings)?)
}

/// Repairs what a hand-edited or older file can get wrong.
pub fn normalise(mut settings: Settings) -> Settings {
    settings.schema = SCHEMA;
    let mut seen = std::collections::HashSet::new();
    settings.islands.retain(|island| !island.id.is_empty() && seen.insert(island.id.clone()));
    for id in DEFAULT_ISLANDS {
        if !seen.contains(id) {
            settings.islands.push(IslandSettings::new(id));
        }
    }
    if let crate::contract::Colour::Manual(seed) = &mut settings.appearance.colour {
        seed.hue = if seed.hue.is_finite() { seed.hue.rem_euclid(360.0) } else { 0.0 };
        seed.chroma = if seed.chroma.is_finite() { seed.chroma.clamp(0.0, 0.3) } else { 0.1 };
    }
    settings.apps.pins.retain(|pin| !pin.path.trim().is_empty() && (pin.pinned_here || pin.pinned_in_windows));
    for pin in &mut settings.apps.pins {
        pin.hidden &= pin.pinned_in_windows && !pin.pinned_here;
    }
    settings
}

/// The changes that are pure data. The rest (import, open folder) is handled by the app.
pub fn apply(settings: &mut Settings, intent: SettingsIntent) {
    match intent {
        SettingsIntent::SetAppearance { appearance } => settings.appearance = appearance,
        SettingsIntent::SetDock { dock } => settings.dock = dock,
        SettingsIntent::SetUpdates { updates } => settings.updates = updates,
        SettingsIntent::SetFollowWindowsPins { follow } => settings.apps.follow_windows_pins = follow,
        SettingsIntent::SetIslandOrder { order } => {
            settings.islands.sort_by_key(|island| order.iter().position(|id| *id == island.id).unwrap_or(usize::MAX));
        }
        SettingsIntent::SetIslandEnabled { id, enabled } => {
            if let Some(island) = settings.islands.iter_mut().find(|island| island.id == id) {
                island.enabled = enabled;
            }
        }
        SettingsIntent::SetIslandOption { id, key, value } => {
            if let Some(island) = settings.islands.iter_mut().find(|island| island.id == id) {
                island.options.insert(key, value);
            }
        }
        SettingsIntent::Reset => {
            // Pins are the user's work, not a preference: a reset keeps them.
            let pins = std::mem::take(&mut settings.apps.pins);
            *settings = Settings::default();
            settings.apps.pins = pins;
        }
        SettingsIntent::ImportLegacy | SettingsIntent::OpenDataFolder | SettingsIntent::OpenLogFolder => {}
    }
}

impl Store {
    pub fn new(dir: PathBuf, settings: Settings, may_save: bool) -> Self {
        if !may_save {
            let (current, changing) = (Mutex::new(settings), Mutex::default());
            return Self { current, changing, saver: Mutex::default(), thread: Mutex::default() };
        }
        let (sender, receiver) = channel();
        let thread = std::thread::Builder::new()
            .name("settings-saver".into())
            .spawn(move || save_when_quiet(&dir, &receiver))
            .map_err(|e| log::error!("settings cannot be saved this session: {e}"))
            .ok();
        Self {
            current: Mutex::new(settings),
            changing: Mutex::default(),
            saver: Mutex::new(Some(sender)),
            thread: Mutex::new(thread),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Settings> {
        self.current.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn get(&self) -> Settings {
        self.lock().clone()
    }

    /// Runs `change`, saves, and hands the settings before and after to `carry_out`, if anything changed. Must not be
    /// called from inside `carry_out`.
    pub fn change(&self, change: impl FnOnce(&mut Settings), carry_out: impl FnOnce(&Settings, &Settings)) {
        let _one_at_a_time = self.changing.lock().unwrap_or_else(PoisonError::into_inner);
        let before = self.get();
        if let Some(now) = self.update(change) {
            carry_out(&before, &now);
        }
    }

    /// Runs `change` and saves. Returns the new settings, or `None` when nothing changed.
    fn update(&self, change: impl FnOnce(&mut Settings)) -> Option<Settings> {
        let mut current = self.lock();
        let mut next = current.clone();
        change(&mut next);
        let next = normalise(next);
        if next == *current {
            return None;
        }
        *current = next.clone();
        if let Some(sender) = self.saver.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            let _ = sender.send(next.clone());
        }
        Some(next)
    }

    /// Writes what is still waiting. Called once, on the way out.
    pub fn flush(&self) {
        drop(self.saver.lock().unwrap_or_else(PoisonError::into_inner).take());
        if let Some(thread) = self.thread.lock().unwrap_or_else(PoisonError::into_inner).take() {
            let _ = thread.join();
        }
    }
}

fn save_when_quiet(dir: &Path, changes: &Receiver<Settings>) {
    while let Ok(mut latest) = changes.recv() {
        let closing = loop {
            match changes.recv_timeout(SAVE_DELAY) {
                Ok(newer) => latest = newer,
                Err(RecvTimeoutError::Timeout) => break false,
                Err(RecvTimeoutError::Disconnected) => break true,
            }
        };
        if let Err(e) = save(dir, &latest) {
            log::error!("settings could not be saved: {e}");
        }
        if closing {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::{Colour, Pin, Seed};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("superbar-settings-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn no_file_means_first_run_with_defaults() {
        let dir = temp_dir("first");
        assert_eq!(load(&dir), (Settings::default(), Origin::FirstRun));
    }

    #[test]
    fn a_damaged_file_falls_back_and_is_kept() {
        let dir = temp_dir("damaged");
        fs::write(dir.join("settings.json"), b"{\"schema\": 1, \"dock\": ").unwrap();
        assert_eq!(load(&dir), (Settings::default(), Origin::Damaged));
        assert!(dir.join("settings.damaged.json").exists());
        assert!(!dir.join("settings.json").exists());
    }

    #[test]
    fn a_file_that_cannot_be_opened_is_not_a_first_run_and_is_never_written_over() {
        let dir = temp_dir("unreadable");
        // A folder with that name: it exists, and reading it fails, like a file somebody else has locked.
        fs::create_dir(dir.join("settings.json")).unwrap();
        let (settings, origin) = load(&dir);
        assert_eq!((settings.clone(), origin), (Settings::default(), Origin::Unreadable));
        assert!(!origin.may_save() && !origin.needs_a_file());

        let store = Store::new(dir.clone(), settings, origin.may_save());
        store.change(|s| s.dock.auto_hide = true, |_, _| {});
        assert!(store.get().dock.auto_hide, "the change still counts for this session");
        store.flush();
        assert!(dir.join("settings.json").is_dir());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    }

    #[test]
    fn a_file_that_is_busy_for_a_moment_is_read_after_all() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = temp_dir("busy");
        let mut settings = Settings::default();
        settings.dock.auto_hide = true;
        save(&dir, &settings).unwrap();
        // No sharing: nobody else can open it meanwhile.
        let lock = fs::OpenOptions::new().read(true).share_mode(0).open(dir.join("settings.json")).unwrap();
        let other = std::thread::spawn(move || {
            std::thread::sleep(READ_PAUSE + READ_PAUSE / 2);
            drop(lock);
        });
        assert_eq!(load(&dir), (settings, Origin::File));
        other.join().unwrap();
    }

    #[test]
    fn only_a_start_without_a_usable_file_writes_one_at_once() {
        assert_eq!(
            [Origin::File, Origin::FirstRun, Origin::Damaged, Origin::Unreadable].map(Origin::needs_a_file),
            [false, true, true, false]
        );
    }

    #[test]
    fn changes_are_carried_out_in_the_order_they_are_made() {
        let store = std::sync::Arc::new(Store::new(temp_dir("order"), Settings::default(), false));
        let shown = std::sync::Arc::new(Mutex::new(Settings::default()));
        let threads: Vec<_> = (0..4)
            .map(|number| {
                let (store, shown) = (store.clone(), shown.clone());
                std::thread::spawn(move || {
                    for step in 0..25 {
                        let hue = f64::from(number * 25 + step);
                        store.change(
                            |s| s.appearance.colour = Colour::Manual(Seed { hue, chroma: 0.1 }),
                            |before, now| {
                                let mut shown = shown.lock().unwrap();
                                assert_eq!(*shown, *before);
                                std::thread::yield_now();
                                *shown = now.clone();
                            },
                        );
                    }
                })
            })
            .collect();
        threads.into_iter().for_each(|thread| thread.join().unwrap());
        assert_eq!(*shown.lock().unwrap(), store.get());
    }

    #[test]
    fn a_theme_is_kept_and_a_damaged_one_costs_nothing_else() {
        let dir = temp_dir("theme");
        let read = |theme: &str| {
            let text = format!(r#"{{"appearance":{{"size":"large"{theme}}}}}"#);
            fs::write(dir.join("settings.json"), text).unwrap();
            let (settings, origin) = load(&dir);
            assert_eq!((settings.appearance.size, origin), (crate::contract::DockSize::Large, Origin::File));
            (settings.appearance.theme, settings.appearance.theme_options)
        };
        assert_eq!(read(""), ("islands".into(), serde_json::Map::new()));
        let (theme, options) = read(r#","theme":"tide","themeOptions":{"tide":{"foam":true}}"#);
        assert_eq!((theme.as_str(), &options["tide"]["foam"]), ("tide", &serde_json::Value::Bool(true)));
        // From a newer version, or gone since: the name stays, and the page shows Islands.
        assert_eq!(read(r#","theme":"not-made-yet""#).0, "not-made-yet");
        for damaged in ["null", "7", "\"\"", "\"../../x\"", "[1]", "{}"] {
            assert_eq!(read(&format!(r#","theme":{damaged},"themeOptions":{damaged}"#)).0, "islands");
        }
    }

    #[test]
    fn missing_fields_get_defaults_and_missing_islands_come_back() {
        let dir = temp_dir("partial");
        fs::write(
            dir.join("settings.json"),
            br#"{"islands":[{"id":"music","enabled":false},{"id":"music","enabled":true}]}"#,
        )
        .unwrap();
        let (settings, origin) = load(&dir);
        assert_eq!(origin, Origin::File);
        let ids: Vec<_> = settings.islands.iter().map(|i| (i.id.as_str(), i.enabled)).collect();
        assert_eq!(ids, [("music", false), ("apps", true), ("battery", true), ("load", false), ("system", true)]);
        assert!(settings.dock.hide_taskbar);
    }

    #[test]
    fn a_switch_that_is_new_is_on_for_everyone() {
        let dir = temp_dir("new-switch");
        let text = br#"{"dock":{"hideTaskbar":true,"autoHide":true,"keyboardShortcut":false}}"#;
        fs::write(dir.join("settings.json"), text).unwrap();
        let dock = load(&dir).0.dock;
        assert!(dock.number_keys && dock.auto_hide && !dock.keyboard_shortcut);
    }

    #[test]
    fn the_last_change_is_on_disk_after_a_flush() {
        let dir = temp_dir("flush");
        let store = Store::new(dir.clone(), Settings::default(), true);
        for hue in 0..50 {
            store.update(|s| s.appearance.colour = Colour::Manual(Seed { hue: f64::from(hue), chroma: 0.1 }));
        }
        assert!(store.update(|_| {}).is_none());
        store.flush();
        assert_eq!(load(&dir).0.appearance.colour, Colour::Manual(Seed { hue: 49.0, chroma: 0.1 }));
    }

    #[test]
    fn island_order_ignores_unknown_ids_and_keeps_the_rest() {
        let mut settings = Settings::default();
        apply(
            &mut settings,
            SettingsIntent::SetIslandOrder { order: vec!["system".into(), "nope".into(), "apps".into()] },
        );
        let ids: Vec<_> = settings.islands.iter().map(|i| i.id.as_str()).collect();
        assert_eq!(ids, ["system", "apps", "music", "battery", "load"]);
    }

    #[test]
    fn a_reset_keeps_the_pins() {
        let mut settings = Settings::default();
        settings.dock.auto_hide = true;
        settings.apps.pins.push(Pin { path: "C:\\a.exe".into(), pinned_here: true, ..Pin::default() });
        apply(&mut settings, SettingsIntent::Reset);
        assert!(!settings.dock.auto_hide);
        assert_eq!(settings.apps.pins.len(), 1);
    }

    #[test]
    fn wild_numbers_are_tamed() {
        let mut settings = Settings::default();
        settings.appearance.colour = Colour::Manual(Seed { hue: -30.0, chroma: 9.0 });
        assert_eq!(normalise(settings).appearance.colour, Colour::Manual(Seed { hue: 330.0, chroma: 0.3 }));
    }
}
