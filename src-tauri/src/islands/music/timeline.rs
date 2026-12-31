//! Where a song is, from what the player reports now and then.

use super::contract::Timeline;

/// Windows counts from 1601, everyone else from 1970.
const EPOCH_DIFFERENCE_MS: i64 = 11_644_473_600_000;
const TICKS_PER_SECOND: f64 = 10_000_000.0;
/// Longer "songs" are live streams with an invented end.
const LONGEST: f64 = 48.0 * 3600.0;
/// A new report this close to what is on screen is the song simply going on.
const SAME: f64 = 1.0;
/// A report this old when a new song starts was about the song before.
const OLD_REPORT_MS: u64 = 4000;
/// How far past the end a song may seem to be before the report counts as stale.
const OVERRUN: f64 = 5.0;

/// The player's report as Windows hands it over: ticks of 100 ns, `updated` since 1601.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Report {
    pub start: i64,
    pub end: i64,
    pub position: i64,
    pub updated: i64,
}

/// `None` when the report says nothing useful: no length (live), or never filled in.
fn read(report: Report, rate: f64, now: u64) -> Option<Timeline> {
    let duration = report.end.checked_sub(report.start)? as f64 / TICKS_PER_SECOND;
    let updated = u64::try_from(report.updated / 10_000 - EPOCH_DIFFERENCE_MS).ok().filter(|ms| *ms > 0)?;
    if !(0.5..LONGEST).contains(&duration) {
        return None;
    }
    let position = (report.position.checked_sub(report.start)? as f64 / TICKS_PER_SECOND).clamp(0.0, duration);
    Some(Timeline { position, duration, measured_at: updated.min(now), rate })
}

fn position_at(timeline: &Timeline, now: u64) -> f64 {
    timeline.position + now.saturating_sub(timeline.measured_at) as f64 / 1000.0 * timeline.rate
}

#[derive(Debug, Default)]
pub struct Clock {
    report: Report,
    rate: f64,
    anchor: Option<Timeline>,
}

impl Clock {
    /// Takes the current report. `rate` is 0 while paused.
    pub fn update(&mut self, report: Report, rate: f64, now: u64) {
        if report != self.report {
            self.report = report;
            let fresh = read(report, rate, now);
            let goes_on = self.anchor.zip(fresh).is_some_and(|(old, new)| {
                (old.duration - new.duration).abs() < 0.5
                    && old.rate == new.rate
                    && (position_at(&old, now) - position_at(&new, now)).abs() < SAME
            });
            if !goes_on {
                self.anchor = fresh;
            }
        } else if rate != self.rate
            && let Some(anchor) = &mut self.anchor
        {
            // Paused or resumed without a new report: go on from what is on screen, not from the old report.
            anchor.position = position_at(anchor, now).clamp(0.0, anchor.duration);
            anchor.measured_at = now;
            anchor.rate = rate;
        }
        self.rate = rate;
    }

    /// Another song began. A report from before that is about the wrong one.
    pub fn new_song(&mut self, now: u64) {
        if self.anchor.is_some_and(|anchor| now.saturating_sub(anchor.measured_at) > OLD_REPORT_MS) {
            self.anchor = None;
        }
    }

    /// The player accepted a jump. Its own report usually follows and wins.
    pub fn jumped(&mut self, position: f64, now: u64) {
        if let Some(anchor) = &mut self.anchor {
            anchor.position = position.clamp(0.0, anchor.duration);
            anchor.measured_at = now;
        }
    }

    pub fn timeline(&self, now: u64) -> Option<Timeline> {
        self.anchor.filter(|anchor| position_at(anchor, now) <= anchor.duration + OVERRUN)
    }

    /// A position in seconds as the ticks this player expects.
    pub fn to_ticks(&self, position: f64) -> i64 {
        let longest = self.anchor.map_or(LONGEST, |anchor| anchor.duration);
        self.report.start.saturating_add((position.clamp(0.0, longest) * TICKS_PER_SECOND) as i64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u64 = 1_800_000_000_000;

    fn ticks(seconds: i64) -> i64 {
        seconds * 10_000_000
    }

    fn at(ms: u64) -> i64 {
        (ms as i64 + EPOCH_DIFFERENCE_MS) * 10_000
    }

    fn report(position: i64, end: i64, updated: u64) -> Report {
        Report { start: 0, end: ticks(end), position: ticks(position), updated: at(updated) }
    }

    #[test]
    fn a_normal_report_is_taken_as_it_is() {
        let mut clock = Clock::default();
        clock.update(report(30, 200, NOW - 2000), 1.0, NOW);
        let expected = Timeline { position: 30.0, duration: 200.0, measured_at: NOW - 2000, rate: 1.0 };
        assert_eq!(clock.timeline(NOW), Some(expected));
    }

    #[test]
    fn the_start_is_not_always_zero() {
        let mut clock = Clock::default();
        let report = Report { start: ticks(100), end: ticks(160), position: ticks(110), updated: at(NOW) };
        clock.update(report, 1.0, NOW);
        let timeline = clock.timeline(NOW).unwrap();
        assert_eq!((timeline.position, timeline.duration), (10.0, 60.0));
        assert_eq!(clock.to_ticks(20.0), ticks(120));
        assert_eq!(clock.to_ticks(900.0), ticks(160));
        assert_eq!(clock.to_ticks(-5.0), ticks(100));
    }

    #[test]
    fn nonsense_gives_no_timeline() {
        let endless = Report { start: 0, end: i64::MAX, position: 0, updated: at(NOW) };
        let impossible = Report { start: i64::MIN, end: i64::MAX, position: 0, updated: at(NOW) };
        let backwards = Report { start: ticks(9), end: ticks(3), position: 0, updated: at(NOW) };
        let never_updated = Report { start: 0, end: ticks(200), position: ticks(3), updated: 0 };
        for report in [Report::default(), endless, impossible, backwards, never_updated] {
            let mut clock = Clock::default();
            clock.update(report, 1.0, NOW);
            assert_eq!(clock.timeline(NOW), None, "{report:?}");
        }
    }

    #[test]
    fn a_stale_report_gives_no_timeline_while_playing_but_is_fine_when_paused() {
        let mut playing = Clock::default();
        playing.update(report(10, 60, NOW - 300_000), 1.0, NOW);
        assert_eq!(playing.timeline(NOW), None);
        let mut paused = Clock::default();
        paused.update(report(10, 60, NOW - 300_000), 0.0, NOW);
        assert_eq!(paused.timeline(NOW).map(|t| t.position), Some(10.0));
    }

    #[test]
    fn nothing_changes_while_a_song_goes_on() {
        let mut clock = Clock::default();
        clock.update(report(30, 200, NOW), 1.0, NOW);
        let before = clock.timeline(NOW);
        clock.update(report(35, 200, NOW + 5200), 1.0, NOW + 5200);
        assert_eq!(clock.timeline(NOW + 5200), before);
        // A jump is not "going on".
        clock.update(report(90, 200, NOW + 6000), 1.0, NOW + 6000);
        assert_eq!(clock.timeline(NOW + 6000).map(|t| t.position), Some(90.0));
    }

    #[test]
    fn a_pause_without_a_report_stops_where_the_screen_is() {
        let mut clock = Clock::default();
        clock.update(report(30, 200, NOW), 1.0, NOW);
        clock.update(report(30, 200, NOW), 0.0, NOW + 10_000);
        let paused = clock.timeline(NOW + 60_000).unwrap();
        assert_eq!((paused.position, paused.rate), (40.0, 0.0));
        clock.update(report(30, 200, NOW), 1.0, NOW + 60_000);
        let resumed = clock.timeline(NOW + 60_000).unwrap();
        assert_eq!((resumed.position, resumed.measured_at), (40.0, NOW + 60_000));
    }

    #[test]
    fn a_new_song_does_not_inherit_the_old_time() {
        let mut clock = Clock::default();
        clock.update(report(30, 200, NOW), 1.0, NOW);
        clock.new_song(NOW + 20_000);
        assert_eq!(clock.timeline(NOW + 20_000), None);
        clock.update(report(0, 180, NOW + 21_000), 1.0, NOW + 21_000);
        assert_eq!(clock.timeline(NOW + 21_000).map(|t| t.duration), Some(180.0));
        // The report came just before the title: it is about the new song.
        clock.new_song(NOW + 21_500);
        assert!(clock.timeline(NOW + 21_500).is_some());
    }

    #[test]
    fn a_clock_ahead_of_ours_does_not_count_backwards() {
        let mut clock = Clock::default();
        clock.update(report(30, 200, NOW + 9000), 1.0, NOW);
        assert_eq!(clock.timeline(NOW).map(|t| t.measured_at), Some(NOW));
    }
}
