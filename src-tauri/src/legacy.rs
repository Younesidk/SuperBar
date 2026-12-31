//! Takes over the settings of the 0.1 app. Its files are only ever copied and read, never changed.

use std::ffi::{CString, c_char, c_int, c_void};
use std::fs;
use std::path::{Path, PathBuf};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{Map, Value, json};

use crate::colour;
use crate::contract::{Colour, DEFAULT_ISLANDS, DockSize, IslandSettings, Mode, Pin, Settings};
use crate::logging::place_of;

/// The accent every 0.1 installation started with. It says nothing about the user's taste.
const OLD_DEFAULT_ACCENT: &str = "#5b8cff";

/// Applies what the 0.1 app stored on top of `base`. `Ok(None)` when there is nothing to import.
pub fn import(base: Settings) -> Result<Option<Settings>, String> {
    import_from(&crate::paths::legacy_data_dirs(), base)
}

fn import_from(dirs: &[PathBuf], base: Settings) -> Result<Option<Settings>, String> {
    let Some(database) = dirs.iter().map(|dir| dir.join("settings.db")).find(|file| file.is_file()) else {
        return Ok(None);
    };
    let rows = read_copy(&database)?;
    if rows.is_empty() {
        return Ok(None);
    }
    Ok(Some(convert(&rows, base)))
}

/// Works on a copy: opening a database can create or remove files next to it, and that folder is not ours.
fn read_copy(database: &Path) -> Result<Map<String, Value>, String> {
    // Two at the same time must not take each other's copy away.
    static COPIES: AtomicU32 = AtomicU32::new(0);
    let copy = COPIES.fetch_add(1, Ordering::Relaxed);
    let folder = std::env::temp_dir().join(format!("superbar-import-{}-{copy}", std::process::id()));
    let result = (|| {
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        for suffix in ["", "-wal", "-shm", "-journal"] {
            let mut name = database.as_os_str().to_owned();
            name.push(suffix);
            let source = PathBuf::from(name);
            if source.is_file() {
                fs::copy(&source, folder.join(format!("settings.db{suffix}"))).map_err(|e| e.to_string())?;
            }
        }
        read_rows(&folder.join("settings.db"))
    })();
    let _ = fs::remove_dir_all(&folder);
    result
}

// ----- From the old model to the new one ---------------------------------------------------------------------------

/// Every area is read on its own: a broken one keeps the defaults and does not spoil the others.
fn convert(rows: &Map<String, Value>, mut settings: Settings) -> Settings {
    if let Some(appearance) = rows.get("appearance") {
        match text(appearance, "theme").as_deref() {
            Some("light") => settings.appearance.mode = Mode::Light,
            Some("dark") => settings.appearance.mode = Mode::Dark,
            _ => {}
        }
        if let Some(height) = appearance.get("height").and_then(Value::as_f64) {
            settings.appearance.size = match height {
                h if h < 46.0 => DockSize::Small,
                h if h > 60.0 => DockSize::Large,
                _ => DockSize::Medium,
            };
        }
        if let Some(seed) = text(appearance, "accentColor")
            .filter(|hex| hex != OLD_DEFAULT_ACCENT)
            .and_then(|hex| parse_hex(&hex))
            .and_then(|[r, g, b]| colour::seed_of_rgb(r, g, b))
        {
            settings.appearance.colour = Colour::Manual(seed);
        }
    }
    if let Some(behavior) = rows.get("behavior") {
        let flag = |name| behavior.get(name).and_then(Value::as_bool);
        settings.dock.hide_taskbar = flag("hideNativeTaskbar").unwrap_or(settings.dock.hide_taskbar);
        settings.dock.start_with_windows = flag("startWithWindows").unwrap_or(settings.dock.start_with_windows);
        settings.apps.follow_windows_pins = flag("syncWindowsPins").unwrap_or(settings.apps.follow_windows_pins);
    }
    let widgets = rows.get("widgets").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
    if let Some(layout) = rows.get("layout").and_then(Value::as_array) {
        arrange(&mut settings.islands, layout, widgets);
    }
    for widget in widgets {
        carry_options(&mut settings.islands, widget);
    }
    if let Some(pins) = rows.get("pinnedApps").and_then(Value::as_array) {
        settings.apps.pins = pins.iter().filter_map(pin).collect();
    }
    crate::settings::normalise(settings)
}

fn text(value: &Value, name: &str) -> Option<String> {
    value.get(name)?.as_str().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty())
}

/// `#RGB`, `#RRGGBB` or `#AARRGGBB`.
fn parse_hex(hex: &str) -> Option<[u8; 3]> {
    let digits = hex.strip_prefix('#')?;
    if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let full = match digits.len() {
        3 => digits.chars().flat_map(|c| [c, c]).collect(),
        6 => digits.to_owned(),
        8 => digits[2..].to_owned(),
        _ => return None,
    };
    let part = |at: usize| u8::from_str_radix(&full[at..at + 2], 16).ok();
    Some([part(0)?, part(2)?, part(4)?])
}

fn island_of_widget(widget: &Value) -> Option<&'static str> {
    match text(widget, "typeId")?.as_str() {
        "superbar.media" => Some("music"),
        "superbar.bluetooth-battery" => Some("battery"),
        "superbar.system-resources" => Some("load"),
        "superbar.clock" => Some("system"),
        _ => None,
    }
}

/// The old bar's order from left to right. Islands it did not have go behind their neighbour in the default order.
fn arrange(islands: &mut [IslandSettings], layout: &[Value], widgets: &[Value]) {
    let instance = |id: &str| widgets.iter().find(|w| w.get("instanceId").and_then(Value::as_str) == Some(id));
    let mut placed: Vec<&str> = Vec::new();
    for zone in ["left", "center", "right"] {
        for entry in layout.iter().filter(|e| text(e, "zone").as_deref().unwrap_or("left") == zone) {
            let widget = entry.get("widgetInstanceId").and_then(Value::as_str).and_then(instance);
            let id = match text(entry, "kind").as_deref() {
                Some("applications") => Some("apps"),
                Some("systemtray" | "clock") => Some("system"),
                Some("widget") => widget.and_then(island_of_widget),
                _ => None,
            };
            let Some(id) = id else { continue };
            // On or off as it was in the old app. The system island is more than its clock.
            if id != "system"
                && let Some(widget) = widget
                && let Some(island) = islands.iter_mut().find(|i| i.id == id)
            {
                island.enabled = widget.get("enabled").and_then(Value::as_bool).unwrap_or(true);
            }
            if !placed.contains(&id) {
                placed.push(id);
            }
        }
    }
    for (index, id) in DEFAULT_ISLANDS.iter().enumerate() {
        if !placed.contains(id) {
            let before = DEFAULT_ISLANDS[..index].iter().rev().find_map(|b| placed.iter().position(|p| p == b));
            placed.insert(before.map_or(0, |at| at + 1), id);
        }
    }
    islands.sort_by_key(|island| placed.iter().position(|id| *id == island.id).unwrap_or(usize::MAX));
}

/// Old rows spell option names in PascalCase and hold every value as text.
fn option<'a>(options: &'a Value, name: &str) -> Option<&'a Value> {
    options.as_object()?.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value)
}

fn as_flag(value: &Value) -> Option<bool> {
    match value {
        Value::Bool(flag) => Some(*flag),
        Value::String(s) => match s.trim().to_lowercase().as_str() {
            "true" | "1" | "yes" | "on" => Some(true),
            "false" | "0" | "no" | "off" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

fn as_number(value: &Value) -> Option<f64> {
    value.as_f64().or_else(|| value.as_str()?.trim().parse().ok())
}

fn carry_options(islands: &mut [IslandSettings], widget: &Value) {
    let (Some(id), Some(options)) = (island_of_widget(widget), widget.get("options")) else { return };
    let Some(island) = islands.iter_mut().find(|i| i.id == id) else { return };
    let mut carry = |name: &str, value: Option<Value>| {
        if let Some(value) = value {
            island.options.insert(name.to_owned(), value);
        }
    };
    match id {
        "battery" => {
            let percent = option(options, "lowBatteryThreshold").and_then(as_number);
            carry("lowThreshold", percent.map(|p| json!(p.clamp(5.0, 40.0).round() as u8)));
        }
        "system" => {
            carry("showSeconds", option(options, "showSeconds").and_then(as_flag).map(Value::Bool));
            carry("showDate", option(options, "showDate").and_then(as_flag).map(Value::Bool));
            let format = option(options, "timeFormat").and_then(Value::as_str).map(str::to_lowercase);
            carry(
                "clock",
                match format.as_deref() {
                    Some("twelvehour") => Some(json!("12h")),
                    Some("twentyfourhour") => Some(json!("24h")),
                    _ => None,
                },
            );
        }
        _ => {}
    }
}

fn pin(old: &Value) -> Option<Pin> {
    let field = |name: &str| old.get(name).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_owned);
    let flag = |name: &str| old.get(name).and_then(Value::as_bool);
    let path = field("path")?;
    Some(Pin {
        id: field("id").unwrap_or_else(|| path.to_lowercase()),
        name: field("displayName").unwrap_or_default(),
        path,
        arguments: field("arguments"),
        working_directory: field("workingDirectory"),
        app_id: field("appUserModelId"),
        shortcut: field("shortcutPath"),
        pinned_in_windows: flag("pinnedInWindows").unwrap_or(false),
        // Rows older than the Windows sync do not have the field, and all of them were pinned by hand.
        pinned_here: flag("pinnedInSuperBar").unwrap_or(true),
        hidden: flag("hiddenFromBar").unwrap_or(false),
        windows_order: old.get("windowsOrder").and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok()),
    })
}

// ----- SQLite ------------------------------------------------------------------------------------------------------

// Windows ships SQLite. Six functions are not worth compiling a second copy into the app.
#[link(name = "winsqlite3", kind = "raw-dylib")]
unsafe extern "system" {
    fn sqlite3_open_v2(file: *const c_char, db: *mut *mut c_void, flags: c_int, vfs: *const c_char) -> c_int;
    fn sqlite3_prepare_v2(
        db: *mut c_void,
        sql: *const c_char,
        length: c_int,
        statement: *mut *mut c_void,
        rest: *mut *const c_char,
    ) -> c_int;
    fn sqlite3_step(statement: *mut c_void) -> c_int;
    fn sqlite3_column_text(statement: *mut c_void, column: c_int) -> *const u8;
    fn sqlite3_column_bytes(statement: *mut c_void, column: c_int) -> c_int;
    fn sqlite3_finalize(statement: *mut c_void) -> c_int;
    fn sqlite3_close(db: *mut c_void) -> c_int;
}

const SQLITE_OK: c_int = 0;
const SQLITE_ROW: c_int = 100;
const SQLITE_DONE: c_int = 101;
const SQLITE_OPEN_READWRITE: c_int = 2;

struct Database(*mut c_void);

impl Drop for Database {
    fn drop(&mut self) {
        // SAFETY: opened by `open`, closed once. Null is allowed.
        unsafe { sqlite3_close(self.0) };
    }
}

struct Statement(*mut c_void);

impl Drop for Statement {
    fn drop(&mut self) {
        // SAFETY: made by `sqlite3_prepare_v2`, finalised once. Null is allowed.
        unsafe { sqlite3_finalize(self.0) };
    }
}

fn open(file: &Path, flags: c_int) -> Result<Database, String> {
    let name = CString::new(file.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    let mut db = null_mut();
    // SAFETY: the name is NUL-terminated and outlives the call; `db` is a valid place for the handle.
    let code = unsafe { sqlite3_open_v2(name.as_ptr(), &mut db, flags, null()) };
    let database = Database(db); // SQLite wants it closed after a failure as well.
    if code == SQLITE_OK { Ok(database) } else { Err(format!("the database cannot be opened (SQLite {code})")) }
}

fn column(statement: &Statement, index: c_int) -> String {
    // SAFETY: called on a row. The text stays valid until the next step and is copied here; text first, then its
    // length, as SQLite asks for.
    unsafe {
        let text = sqlite3_column_text(statement.0, index);
        let length = usize::try_from(sqlite3_column_bytes(statement.0, index)).unwrap_or(0);
        if text.is_null() {
            return String::new();
        }
        String::from_utf8_lossy(std::slice::from_raw_parts(text, length)).into_owned()
    }
}

/// The `settings` table as `key -> parsed value`. A row that is not JSON is left out.
fn read_rows(file: &Path) -> Result<Map<String, Value>, String> {
    let database = open(file, SQLITE_OPEN_READWRITE)?;
    let mut raw = null_mut();
    // SAFETY: a static NUL-terminated query on an open database.
    let code = unsafe {
        sqlite3_prepare_v2(database.0, c"SELECT key, value FROM settings".as_ptr(), -1, &mut raw, null_mut())
    };
    let statement = Statement(raw);
    if code != SQLITE_OK {
        return Err(format!("the settings table cannot be read (SQLite {code})"));
    }
    let mut rows = Map::new();
    loop {
        // SAFETY: a live statement, used on this thread only.
        match unsafe { sqlite3_step(statement.0) } {
            SQLITE_ROW => {
                let key = column(&statement, 0);
                match serde_json::from_str(&column(&statement, 1)) {
                    Ok(value) => drop(rows.insert(key, value)),
                    Err(e) => {
                        log::warn!("old settings: '{key}' is damaged at {} and keeps its defaults", place_of(&e));
                    }
                }
            }
            SQLITE_DONE => return Ok(rows),
            code => return Err(format!("the settings table cannot be read (SQLite {code})")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("superbar-legacy-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Writes a database the way the 0.1 app does.
    fn write_db(dir: &Path, rows: &[(&str, &str)]) {
        const CREATE: c_int = 4;
        let db = open(&dir.join("settings.db"), SQLITE_OPEN_READWRITE | CREATE).unwrap();
        let run = |sql: &str| {
            let sql = CString::new(sql).unwrap();
            let mut raw = null_mut();
            // SAFETY: test code on a database it owns.
            unsafe {
                assert_eq!(sqlite3_prepare_v2(db.0, sql.as_ptr(), -1, &mut raw, null_mut()), SQLITE_OK);
                let statement = Statement(raw);
                while sqlite3_step(statement.0) == SQLITE_ROW {}
            }
        };
        run("PRAGMA journal_mode = WAL");
        run(
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_utc TEXT NOT NULL)",
        );
        for (key, value) in rows {
            run(&format!("INSERT INTO settings VALUES ('{key}', '{}', '')", value.replace('\'', "''")));
        }
    }

    fn rows(pairs: &[(&str, Value)]) -> Map<String, Value> {
        pairs.iter().map(|(k, v)| ((*k).to_owned(), v.clone())).collect()
    }

    fn order(settings: &Settings) -> Vec<(&str, bool)> {
        settings.islands.iter().map(|i| (i.id.as_str(), i.enabled)).collect()
    }

    #[test]
    fn nothing_to_import_is_not_an_error() {
        assert_eq!(import_from(&[temp_dir("none")], Settings::default()), Ok(None));
    }

    #[test]
    fn reads_a_database_and_leaves_its_folder_alone() {
        let dir = temp_dir("full");
        write_db(
            &dir,
            &[
                ("meta", r#"{"schemaVersion":2}"#),
                ("appearance", r##"{"height":72,"theme":"Light","accentColor":"#D9480F"}"##),
                ("behavior", r#"{"hideNativeTaskbar":false,"startWithWindows":true,"syncWindowsPins":false}"#),
                (
                    "pinnedApps",
                    r#"[{"id":"a","displayName":"Caf\u00e9 & Co","path":"C:\\a.exe","arguments":"--x","pinnedInWindows":true,"pinnedInSuperBar":false,"hiddenFromBar":true,"windowsOrder":3}]"#,
                ),
            ],
        );
        let before = listing(&dir);
        let settings = import_from(std::slice::from_ref(&dir), Settings::default()).unwrap().unwrap();
        assert_eq!(listing(&dir), before);
        assert_eq!(settings.appearance.mode, Mode::Light);
        assert_eq!(settings.appearance.size, DockSize::Large);
        let Colour::Manual(seed) = settings.appearance.colour else { panic!("the chosen accent was lost") };
        assert!((30.0..55.0).contains(&seed.hue), "orange, not {}", seed.hue);
        assert!(!settings.dock.hide_taskbar && settings.dock.start_with_windows && !settings.apps.follow_windows_pins);
        let pin = &settings.apps.pins[0];
        assert_eq!((pin.name.as_str(), pin.hidden, pin.windows_order), ("Café & Co", true, Some(3)));
    }

    fn listing(dir: &Path) -> Vec<(String, Vec<u8>)> {
        let mut files: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|f| f.unwrap().path())
            .map(|p| (p.file_name().unwrap().to_string_lossy().into_owned(), fs::read(p).unwrap()))
            .collect();
        files.sort();
        files
    }

    #[test]
    fn a_file_that_is_no_database_is_an_error() {
        let dir = temp_dir("garbage");
        fs::write(dir.join("settings.db"), b"this is not a database, it only has the name of one").unwrap();
        assert!(import_from(&[dir], Settings::default()).is_err());
    }

    #[test]
    fn the_default_accent_means_follow_the_wallpaper() {
        let rows = rows(&[("appearance", json!({"height": 52, "theme": "Dark", "accentColor": "#5B8CFF"}))]);
        let settings = convert(&rows, Settings::default());
        assert_eq!(settings.appearance.colour, Colour::Wallpaper);
        assert_eq!((settings.appearance.mode, settings.appearance.size), (Mode::Dark, DockSize::Medium));
    }

    #[test]
    fn the_old_order_is_kept_and_new_islands_find_a_place() {
        let widget =
            |id: &str, kind: &str, on: bool| json!({"instanceId": id, "typeId": kind, "enabled": on, "options": {}});
        let entry = |kind: &str, zone: &str, widget: Option<&str>| json!({"kind": kind, "zone": zone, "widgetInstanceId": widget});
        let rows = rows(&[
            (
                "layout",
                json!([
                    entry("Widget", "Right", Some("b")),
                    entry("SystemTray", "Right", None),
                    entry("Start", "Left", None),
                    entry("Applications", "Center", None),
                    entry("Widget", "Right", Some("r")),
                    entry("Widget", "Right", Some("c")),
                ]),
            ),
            (
                "widgets",
                json!([
                    widget("b", "superbar.bluetooth-battery", false),
                    widget("r", "superbar.system-resources", true),
                    widget("c", "superbar.clock", false)
                ]),
            ),
        ]);
        let settings = convert(&rows, Settings::default());
        assert_eq!(
            order(&settings),
            [("apps", true), ("music", true), ("battery", false), ("system", true), ("load", true)]
        );
    }

    #[test]
    fn options_survive_old_spellings() {
        let rows = rows(&[(
            "widgets",
            json!([
                {"instanceId": "c", "typeId": "superbar.clock", "options": {"ShowSeconds": "true", "TimeFormat": "TwelveHour"}},
                {"instanceId": "b", "typeId": "superbar.bluetooth-battery", "options": {"lowBatteryThreshold": "90"}},
            ]),
        )]);
        let settings = convert(&rows, Settings::default());
        let options = |id: &str| settings.islands.iter().find(|i| i.id == id).unwrap().options.clone();
        assert_eq!(Value::Object(options("system")), json!({"showSeconds": true, "clock": "12h"}));
        assert_eq!(Value::Object(options("battery")), json!({"lowThreshold": 40}));
    }

    #[test]
    fn a_broken_area_does_not_spoil_the_others() {
        let rows = rows(&[
            ("appearance", json!("nonsense")),
            ("layout", json!({"not": "a list"})),
            ("behavior", json!({"hideNativeTaskbar": false})),
            ("pinnedApps", json!([null, {"displayName": "no path"}, {"path": "C:\\b.exe"}])),
        ]);
        let settings = convert(&rows, Settings::default());
        assert!(!settings.dock.hide_taskbar);
        assert_eq!(settings.apps.pins.len(), 1);
        assert!(settings.apps.pins[0].pinned_here);
        assert_eq!(settings.appearance, Settings::default().appearance);
    }

    #[test]
    fn hex_colours_in_every_old_form() {
        assert_eq!(parse_hex("#f80"), Some([255, 136, 0]));
        assert_eq!(parse_hex("#80ff8800"), Some([255, 136, 0]));
        assert_eq!(parse_hex("#ff88"), None);
        assert_eq!(parse_hex("#é123"), None);
    }
}
