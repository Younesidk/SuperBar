//! Where SuperBar keeps its files.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

/// Overrides the data folder. Used by development runs and tests so they never share state with the real app.
pub const DATA_DIR_ENV: &str = "SUPERBAR_DATA_DIR";

fn local_app_data() -> PathBuf {
    std::env::var_os("LOCALAPPDATA").map_or_else(std::env::temp_dir, PathBuf::from)
}

/// Not `%LocalAppData%\SuperBar`: that is the install folder, and the installer empties it.
/// Not `%LocalAppData%\SuperBarData` either: it belongs to the 0.1 app, which must stay usable.
pub fn data_dir() -> PathBuf {
    std::env::var_os(DATA_DIR_ENV)
        .filter(|dir| !dir.is_empty())
        .map_or_else(|| local_app_data().join("SuperBarIslands"), PathBuf::from)
}

pub fn logs_dir() -> PathBuf {
    data_dir().join("logs")
}

pub fn webview_dir() -> PathBuf {
    data_dir().join("webview")
}

/// Writes a whole file so that there is always a complete one, even if the power goes in the middle. Makes the folder
/// if there is none.
pub fn replace_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension("tmp");
    let mut file = File::create(&temp)?;
    file.write_all(bytes)?;
    // Otherwise the new name can reach the disk before the content does.
    file.sync_all()?;
    drop(file);
    fs::rename(temp, path)
}

/// Data folders the 0.1 app used, newest first. Read only.
pub fn legacy_data_dirs() -> [PathBuf; 2] {
    [local_app_data().join("SuperBarData"), local_app_data().join("SuperBar")]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_replaced_as_a_whole_and_nothing_is_left_next_to_it() {
        let dir = std::env::temp_dir().join(format!("superbar-replace-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("new").join("a.json");
        replace_file(&file, b"a long first version").unwrap();
        replace_file(&file, b"short").unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"short");
        assert_eq!(fs::read_dir(file.parent().unwrap()).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
