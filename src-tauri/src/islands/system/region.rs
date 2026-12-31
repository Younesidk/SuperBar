//! How this user writes dates and times: the regional format in Windows' settings, not the display language.

use windows::Win32::Globalization::{GetLocaleInfoEx, GetUserDefaultLocaleName, LOCALE_SSHORTTIME};
use windows::core::PCWSTR;

use super::contract::Region;

/// Reads the user's own pattern when there is one: many people change only the clock to 24 hours.
pub fn read() -> Region {
    let mut name = [0u16; 85];
    let mut pattern = [0u16; 80];
    // SAFETY: both calls fill at most the buffer they are given. No name means "the current user".
    let (name_length, pattern_length) = unsafe {
        (GetUserDefaultLocaleName(&mut name), GetLocaleInfoEx(PCWSTR::null(), LOCALE_SSHORTTIME, Some(&mut pattern)))
    };
    let text = |buffer: &[u16], length: i32| {
        // The length counts the final zero.
        let length = usize::try_from(length).unwrap_or(0).saturating_sub(1).min(buffer.len());
        String::from_utf16_lossy(&buffer[..length])
    };
    let fallback = Region::default();
    let pattern = text(&pattern, pattern_length);
    Region {
        locale: language_tag(&text(&name, name_length)).unwrap_or(fallback.locale),
        hour12: if pattern.is_empty() { fallback.hour12 } else { is_12_hour(&pattern) },
    }
}

/// Windows adds a sort order that no browser understands, as in `de-DE_phoneb`.
fn language_tag(name: &str) -> Option<String> {
    let tag = name.split('_').next().unwrap_or_default();
    (!tag.is_empty() && tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).then(|| tag.to_owned())
}

/// `h` counts to 12, `H` to 24. Text in quotes is only text.
fn is_12_hour(pattern: &str) -> bool {
    pattern.split('\'').step_by(2).any(|part| part.contains('h'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pattern_decides_about_the_clock() {
        assert!(is_12_hour("h:mm tt"));
        assert!(is_12_hour("hh:mm tt"));
        assert!(!is_12_hour("HH:mm"));
        assert!(!is_12_hour("H 'h' mm"));
        assert!(!is_12_hour("HH.mm 'Uhr'"));
    }

    #[test]
    fn only_a_clean_language_tag_gets_through() {
        assert_eq!(language_tag("en-GB").as_deref(), Some("en-GB"));
        assert_eq!(language_tag("de-DE_phoneb").as_deref(), Some("de-DE"));
        assert_eq!(language_tag(""), None);
        assert_eq!(language_tag("x y"), None);
    }
}
