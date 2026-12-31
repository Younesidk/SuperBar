//! App icons and artwork for the UI, served as `http://image.localhost/<key>`. Events only carry the key, so a
//! picture crosses to the webview once and is cached there.

use std::collections::HashMap;
use std::sync::{Arc, PoisonError, RwLock};

use tauri::http::{Response, StatusCode};

pub const SCHEME: &str = "image";

#[derive(Clone, Default)]
pub struct Images {
    entries: Arc<RwLock<HashMap<String, Arc<Vec<u8>>>>>,
}

impl Images {
    /// `key` must change with the content (use a hash): the webview caches it for ever. Letters, digits, `-`, `_`,
    /// `.` and `/` only.
    pub fn put(&self, key: &str, bytes: Vec<u8>) {
        self.entries.write().unwrap_or_else(PoisonError::into_inner).insert(key.to_owned(), Arc::new(bytes));
    }

    pub fn contains(&self, key: &str) -> bool {
        self.entries.read().unwrap_or_else(PoisonError::into_inner).contains_key(key)
    }

    /// Keeps the entries below `prefix` that `keep` accepts. Everything outside the prefix stays.
    pub fn retain(&self, prefix: &str, mut keep: impl FnMut(&str) -> bool) {
        self.entries
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .retain(|key, _| !key.starts_with(prefix) || keep(key));
    }

    pub fn respond(&self, path: &str) -> Response<Vec<u8>> {
        let found =
            self.entries.read().unwrap_or_else(PoisonError::into_inner).get(path.trim_start_matches('/')).cloned();
        let (status, mime, body) = match found {
            Some(bytes) => (StatusCode::OK, mime_of(&bytes), bytes.to_vec()),
            None => (StatusCode::NOT_FOUND, "text/plain", Vec::new()),
        };
        Response::builder()
            .status(status)
            .header("Content-Type", mime)
            .header("X-Content-Type-Options", "nosniff")
            // The palette reads pixels of the artwork, which needs CORS.
            .header("Access-Control-Allow-Origin", "http://tauri.localhost")
            .header("Cache-Control", if status == StatusCode::OK { "max-age=31536000, immutable" } else { "no-store" })
            .body(body)
            .unwrap_or_default()
    }
}

/// Only picture types are ever served; anything unknown goes out as something a browser will not run.
fn mime_of(bytes: &[u8]) -> &'static str {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [0xFF, 0xD8, 0xFF, ..] => "image/jpeg",
        [b'G', b'I', b'F', b'8', ..] => "image/gif",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => "image/webp",
        [b'B', b'M', ..] => "image/bmp",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_what_was_put_and_nothing_else() {
        let images = Images::default();
        images.put("apps/a", vec![0x89, b'P', b'N', b'G', 1]);
        images.put("music/b", vec![0xFF, 0xD8, 0xFF, 1]);
        assert_eq!(images.respond("/apps/a").headers()["Content-Type"], "image/png");
        assert_eq!(images.respond("/apps/none").status(), StatusCode::NOT_FOUND);
        images.retain("music/", |_| false);
        assert!(!images.contains("music/b"));
        assert!(images.contains("apps/a"));
    }

    #[test]
    fn unknown_bytes_are_not_served_as_a_page() {
        assert_eq!(mime_of(b"<html>"), "application/octet-stream");
    }
}
