//! The state of the island, put together by several threads.

use std::sync::{Arc, Mutex, PoisonError};

use super::contract::SystemState;

struct Inner {
    state: SystemState,
    /// Nothing is sent before the first complete reading, so the UI never shows "offline" for a blink.
    open: bool,
    publish: Box<dyn Fn(&SystemState) + Send>,
}

#[derive(Clone)]
pub struct Board(Arc<Mutex<Inner>>);

impl Board {
    pub fn new(publish: impl Fn(&SystemState) + Send + 'static) -> Self {
        Self(Arc::new(Mutex::new(Inner { state: SystemState::default(), open: false, publish: Box::new(publish) })))
    }

    fn with<T>(&self, f: impl FnOnce(&mut Inner) -> T) -> T {
        f(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }

    /// Sends the new state when `change` really changed something. Sent under the lock, so the order is right.
    pub fn change(&self, change: impl FnOnce(&mut SystemState)) {
        self.with(|inner| {
            let before = inner.state.clone();
            change(&mut inner.state);
            if inner.open && inner.state != before {
                (inner.publish)(&inner.state);
            }
        });
    }

    pub fn open(&self) {
        self.with(|inner| {
            if !inner.open {
                inner.open = true;
                (inner.publish)(&inner.state);
            }
        });
    }

    /// Nothing is sent after this, whatever a slow thread still finds out.
    pub fn close(&self) {
        self.with(|inner| {
            inner.open = false;
            inner.publish = Box::new(|_| {});
        });
    }

    pub fn read<T>(&self, f: impl FnOnce(&SystemState) -> T) -> T {
        self.with(|inner| f(&inner.state))
    }
}

/// What a slider shows after the device settled. Drivers round to their own steps; a slider that then moves by one
/// under the finger looks broken.
#[derive(Debug, Default)]
pub struct Settled(Option<(u8, u8)>);

impl Settled {
    /// The device was asked for `wanted` and now says `actual`.
    pub fn after(&mut self, wanted: u8, actual: u8) -> u8 {
        self.0 = (wanted.abs_diff(actual) == 1).then_some((wanted, actual));
        self.shown(actual)
    }

    pub fn shown(&self, actual: u8) -> u8 {
        self.0.filter(|(_, was)| *was == actual).map_or(actual, |(wanted, _)| wanted)
    }
}

/// 0 to 1 as Windows counts it, in percent.
pub fn percent(share: f32) -> u8 {
    if share.is_finite() { (share * 100.0).round().clamp(0.0, 100.0) as u8 } else { 0 }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use super::*;

    #[test]
    fn only_real_changes_are_sent_and_only_while_open() {
        let (out, seen) = channel();
        let board = Board::new(move |state| out.send(state.brightness).unwrap());
        board.change(|state| state.brightness = Some(10));
        board.open();
        board.open();
        board.change(|state| state.brightness = Some(10));
        board.change(|state| state.brightness = Some(20));
        board.close();
        board.change(|state| state.brightness = Some(30));
        assert_eq!(seen.try_iter().collect::<Vec<_>>(), [Some(10), Some(20)]);
        assert_eq!(board.read(|state| state.brightness), Some(30));
    }

    #[test]
    fn volumes_round_to_whole_percent() {
        assert_eq!(
            [0.0, 0.004, 0.005, 0.37, 0.499_9, 1.0, 1.2, -0.1, f32::NAN].map(percent),
            [0, 0, 1, 37, 50, 100, 100, 0, 0]
        );
        // Every step the slider can ask for survives the way through a 32-bit float.
        assert!((0..=100u8).all(|level| percent(f32::from(level) / 100.0) == level));
    }

    #[test]
    fn a_rounding_driver_does_not_move_the_slider() {
        let mut settled = Settled::default();
        assert_eq!(settled.after(37, 36), 37);
        assert_eq!(settled.shown(36), 37);
        // Somebody else changed it: the truth again.
        assert_eq!(settled.shown(40), 40);
        assert_eq!(settled.after(37, 40), 40);
        assert_eq!(settled.shown(36), 36);
    }
}
