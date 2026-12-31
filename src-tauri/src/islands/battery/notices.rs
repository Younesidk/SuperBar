//! Who is low, and who has been told about it.

use std::collections::HashMap;

/// A device stays low until it is this much above the threshold, so a level that wavers does not flicker.
const NO_LONGER_LOW: u8 = 5;
/// This much above the threshold it has been charged. Only then the next low battery is news again. Headsets report
/// in steps of 10, so it must be more than one step.
const CHARGED: u8 = 15;

#[derive(Debug, Default)]
struct Memory {
    low: bool,
    seen: bool,
}

/// Remembers devices while they are away, so reconnecting does not repeat a notice.
#[derive(Debug, Default)]
pub struct Notices(HashMap<String, Memory>);

impl Notices {
    /// Whether the device is low, and whether the user should be told.
    pub fn judge(&mut self, id: &str, level: Option<u8>, threshold: u8) -> (bool, bool) {
        let Some(level) = level else { return (false, false) };
        let memory = self.0.entry(id.to_owned()).or_default();
        memory.low = level <= threshold || (memory.low && level < threshold.saturating_add(NO_LONGER_LOW));
        memory.seen &= level < threshold.saturating_add(CHARGED);
        (memory.low, memory.low && !memory.seen)
    }

    pub fn seen(&mut self, id: &str) {
        if let Some(memory) = self.0.get_mut(id) {
            memory.seen = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_notice_per_discharge() {
        let mut notices = Notices::default();
        let mut at = |level: u8| notices.judge("a", Some(level), 20);
        assert_eq!(at(21), (false, false));
        assert_eq!(at(20), (true, true));
        assert_eq!(at(19), (true, true));
        notices.seen("a");
        let mut at = |level: u8| notices.judge("a", Some(level), 20);
        assert_eq!(at(18), (true, false));
        // Wavering around the threshold is still the same discharge, also in steps of 10.
        assert_eq!(at(22), (true, false));
        assert_eq!(at(30), (false, false));
        assert_eq!(at(20), (true, false));
        // Charged, and low again.
        assert_eq!(at(80), (false, false));
        assert_eq!(at(20), (true, true));
    }

    #[test]
    fn a_missing_level_is_neither_low_nor_a_new_start() {
        let mut notices = Notices::default();
        assert_eq!(notices.judge("a", None, 20), (false, false));
        assert_eq!(notices.judge("a", Some(10), 20), (true, true));
        notices.seen("a");
        assert_eq!(notices.judge("a", None, 20), (false, false));
        assert_eq!(notices.judge("a", Some(10), 20), (true, false));
        // Another device has its own story.
        assert_eq!(notices.judge("b", Some(10), 20), (true, true));
    }

    #[test]
    fn a_new_threshold_counts_at_once() {
        let mut notices = Notices::default();
        assert_eq!(notices.judge("a", Some(30), 20), (false, false));
        assert_eq!(notices.judge("a", Some(30), 40), (true, true));
        assert_eq!(notices.judge("a", Some(30), 5), (false, false));
    }
}
