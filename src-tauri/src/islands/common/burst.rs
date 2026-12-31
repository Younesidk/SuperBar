//! Windows sends its events in bursts. This turns one into a single piece of work.

use std::time::{Duration, Instant};

/// Due once nothing has happened for `quiet`, and at the latest `limit` after the first event.
#[derive(Debug)]
pub struct Burst {
    quiet: Duration,
    limit: Duration,
    waiting: Option<(Instant, Instant)>,
}

impl Burst {
    pub fn new(quiet_ms: u64, limit_ms: u64) -> Self {
        Self { quiet: Duration::from_millis(quiet_ms), limit: Duration::from_millis(limit_ms), waiting: None }
    }

    pub fn hit(&mut self, now: Instant) {
        let first = self.waiting.map_or(now, |(first, _)| first);
        self.waiting = Some((first, (now + self.quiet).min(first + self.limit)));
    }

    pub fn due(&self) -> Option<Instant> {
        self.waiting.map(|(_, due)| due)
    }

    /// True once per burst, when it is due.
    pub fn take(&mut self, now: Instant) -> bool {
        let ready = self.due().is_some_and(|due| due <= now);
        if ready {
            self.waiting = None;
        }
        ready
    }
}

/// The earliest of several times.
pub fn earliest<const N: usize>(times: [Option<Instant>; N]) -> Option<Instant> {
    times.into_iter().flatten().min()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_burst_is_one_piece_of_work_and_cannot_be_put_off_for_ever() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut burst = Burst::new(50, 200);
        assert_eq!(burst.due(), None);
        burst.hit(at(0));
        burst.hit(at(30));
        assert!(!burst.take(at(60)));
        assert!(burst.take(at(80)));
        assert!(!burst.take(at(500)));
        for ms in (0..=400).step_by(40) {
            burst.hit(at(1000 + ms));
        }
        assert_eq!(burst.due(), Some(at(1200)));
    }
}
