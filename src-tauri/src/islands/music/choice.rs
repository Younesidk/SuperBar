//! Which player the island shows.

pub struct Candidate<'a> {
    pub id: &'a str,
    pub playing: bool,
    /// The one Windows sends the media keys to.
    pub windows_choice: bool,
}

/// What the user picked wins. Then: playing beats paused, Windows' own choice beats the others, and what is shown
/// already stays.
pub fn choose<'a>(candidates: &[Candidate<'a>], picked: Option<&str>, shown: Option<&str>) -> Option<&'a str> {
    let rank = |c: &Candidate| (Some(c.id) == picked, c.playing, c.windows_choice, Some(c.id) == shown);
    // The first of equals: `max_by_key` alone would take the last.
    candidates.iter().rev().max_by_key(|c| rank(c)).map(|c| c.id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(id: &str, playing: bool, windows_choice: bool) -> Candidate<'_> {
        Candidate { id, playing, windows_choice }
    }

    #[test]
    fn playing_beats_paused_even_against_windows() {
        let sessions = [session("a", false, true), session("b", true, false)];
        assert_eq!(choose(&sessions, None, Some("a")), Some("b"));
    }

    #[test]
    fn windows_decides_between_equals() {
        let playing = [session("a", true, false), session("b", true, true)];
        assert_eq!(choose(&playing, None, Some("a")), Some("b"));
        let paused = [session("a", false, false), session("b", false, true)];
        assert_eq!(choose(&paused, None, Some("a")), Some("b"));
    }

    #[test]
    fn without_an_opinion_the_shown_one_stays_and_else_the_first_wins() {
        let sessions = [session("a", true, false), session("b", true, false)];
        assert_eq!(choose(&sessions, None, Some("b")), Some("b"));
        assert_eq!(choose(&sessions, None, None), Some("a"));
        assert_eq!(choose(&[], None, Some("a")), None);
    }

    #[test]
    fn the_users_pick_sticks_until_it_is_gone() {
        let sessions = [session("a", true, true), session("b", false, false)];
        assert_eq!(choose(&sessions, Some("b"), Some("b")), Some("b"));
        assert_eq!(choose(&sessions[..1], Some("b"), Some("b")), Some("a"));
    }
}
