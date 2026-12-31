//! A small file logger: one file, rotated by size. Window titles and personal data must never be passed to it.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use log::{LevelFilter, Log, Metadata, Record};
use windows::Win32::System::SystemInformation::GetLocalTime;

const MAX_BYTES: u64 = 1024 * 1024;
const KEPT_FILES: usize = 4;

struct FileLogger {
    path: PathBuf,
    /// The user's own folder. Its name is often the person's name.
    profile: String,
    file: Mutex<Option<(File, u64)>>,
}

impl FileLogger {
    fn open(path: &Path) -> Option<(File, u64)> {
        let file = OpenOptions::new().create(true).append(true).open(path).ok()?;
        let size = file.metadata().map_or(0, |m| m.len());
        Some((file, size))
    }

    fn write(&self, line: &str) {
        let Ok(mut slot) = self.file.lock() else { return };
        if slot.as_ref().is_some_and(|(_, size)| *size + line.len() as u64 > MAX_BYTES) {
            *slot = None;
            rotate(&self.path, KEPT_FILES);
        }
        if slot.is_none() {
            *slot = Self::open(&self.path);
        }
        if let Some((file, size)) = slot.as_mut()
            && file.write_all(line.as_bytes()).is_ok()
        {
            *size += line.len() as u64;
        }
    }
}

/// `superbar.log` becomes `superbar.1.log`, `.1` becomes `.2`, and so on. The oldest is dropped.
fn rotate(path: &Path, kept: usize) {
    let numbered = |n: usize| path.with_extension(format!("{n}.log"));
    let _ = fs::remove_file(numbered(kept - 1));
    for n in (1..kept - 1).rev() {
        let _ = fs::rename(numbered(n), numbered(n + 1));
    }
    let _ = fs::rename(path, numbered(1));
}

impl Log for FileLogger {
    fn enabled(&self, metadata: &Metadata) -> bool {
        // Dependencies only get to report problems; their info lines can carry URLs and paths.
        metadata.target().starts_with("superbar") || metadata.level() <= log::Level::Warn
    }

    fn log(&self, record: &Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        // SAFETY: GetLocalTime only fills the returned struct.
        let t = unsafe { GetLocalTime() };
        let line = format!(
            "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03} {:<5} {}: {}\n",
            t.wYear,
            t.wMonth,
            t.wDay,
            t.wHour,
            t.wMinute,
            t.wSecond,
            t.wMilliseconds,
            record.level(),
            record.target(),
            record.args()
        );
        self.write(&without_profile(&line, &self.profile));
    }

    fn flush(&self) {}
}

/// Error messages of others carry whole paths, in several spellings. The part below the user's folder is all that
/// helps, and all that anyone needs to see.
fn without_profile(line: &str, profile: &str) -> String {
    let mut line = line.to_owned();
    // `C:` alone would take the drive out of every path.
    if profile.trim_end_matches(['\\', '/']).len() <= 3 {
        return line;
    }
    for spelling in [profile.to_owned(), profile.replace('\\', "\\\\"), profile.replace('\\', "/")] {
        // ASCII only, so every position is the same in both.
        let small = spelling.to_ascii_lowercase();
        while let Some(at) = line.to_ascii_lowercase().find(&small) {
            line.replace_range(at..at + small.len(), "%USERPROFILE%");
        }
    }
    line
}

/// Where a file is damaged. The error's own text can quote what is in it.
pub fn place_of(error: &serde_json::Error) -> String {
    format!("line {}, column {}", error.line(), error.column())
}

/// `name` separates processes: the watchdog must not rotate the main process's file.
pub fn init(name: &str) {
    let dir = crate::paths::logs_dir();
    let _ = fs::create_dir_all(&dir);
    let level = if std::env::args().any(|a| a == "--verbose") { LevelFilter::Debug } else { LevelFilter::Info };
    let profile = std::env::var("USERPROFILE").unwrap_or_default();
    let logger = FileLogger { path: dir.join(format!("{name}.log")), profile, file: Mutex::new(None) };
    if log::set_boxed_logger(Box::new(logger)).is_ok() {
        log::set_max_level(level);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotates_by_size_and_keeps_a_fixed_number_of_files() {
        let dir = std::env::temp_dir().join(format!("superbar-log-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let logger = FileLogger { path: dir.join("test.log"), profile: String::new(), file: Mutex::new(None) };
        let line = "x".repeat(300 * 1024);
        for _ in 0..40 {
            logger.write(&line);
        }
        let files: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap()).collect();
        assert_eq!(files.len(), KEPT_FILES);
        assert!(files.iter().all(|f| f.metadata().unwrap().len() <= MAX_BYTES));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_name_of_the_user_stays_out_of_the_log() {
        let profile = r"C:\Users\Jérôme Example";
        for (line, expected) in [
            (r"cannot open C:\Users\Jérôme Example\AppData\a.json", r"cannot open %USERPROFILE%\AppData\a.json"),
            (r"c:\users\jérôme example\a and C:\Users\Jérôme Example\b", r"%USERPROFILE%\a and %USERPROFILE%\b"),
            (r#"Os { path: "C:\\Users\\Jérôme Example\\a" }"#, r#"Os { path: "%USERPROFILE%\\a" }"#),
            ("file:///C:/Users/Jérôme Example/a", "file:///%USERPROFILE%/a"),
            (r"D:\elsewhere\a", r"D:\elsewhere\a"),
        ] {
            assert_eq!(without_profile(line, profile), expected);
        }
        for nothing in ["", r"C:\", "C:"] {
            assert_eq!(without_profile(r"C:\a", nothing), r"C:\a");
        }
    }

    #[test]
    fn a_damaged_file_is_described_without_quoting_it() {
        #[derive(Debug, serde::Deserialize)]
        struct Secretive {
            #[serde(rename = "volume")]
            _volume: u8,
        }
        let error = serde_json::from_str::<Secretive>("{\n \"volume\": \"a private name\"}").unwrap_err();
        assert!(error.to_string().contains("private"), "this is why");
        assert_eq!(place_of(&error), "line 2, column 27");
    }
}
