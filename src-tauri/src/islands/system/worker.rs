//! The thread for everything that is not a slider: network, power, do not disturb, radios and region.

use std::time::Instant;

use windows::Devices::Radios::{RadioKind, RadioState};

use super::board::Board;
use super::contract::Switch;
use super::quiet::Quiet;
use super::{network, power, region};
use crate::islands::common::burst::{Burst, earliest};
use crate::islands::common::radios::Radios;
use crate::islands::common::{Inbox, Mailbox, Next, Worker};

pub enum Message {
    Network,
    Power,
    Quiet,
    Region,
    Radios,
    SwitchRadio(RadioKind, bool),
    Suspend(bool),
    /// Read everything again.
    Refresh,
}

pub fn start(board: Board) -> Worker<Message> {
    Worker::start("system", move |inbox, mailbox| run(inbox, mailbox, board))
}

fn run(inbox: &Inbox<Message>, mailbox: &Mailbox<Message>, board: Board) {
    fn post(mailbox: &Mailbox<Message>, message: fn() -> Message) -> impl Fn() + Clone + Send + Sync + 'static {
        let mailbox = mailbox.clone();
        move || mailbox.send(message())
    }
    let _network = network::Watch::start(post(mailbox, || Message::Network));
    let _power = power::Watch::start(post(mailbox, || Message::Power));
    let quiet = Quiet::watch(post(mailbox, || Message::Quiet))
        .map_err(|e| log::info!("do not disturb cannot be read: {}", e.code()))
        .ok();
    let mut desk = Desk {
        board,
        quiet,
        radios: None,
        may_switch: false,
        network_events: Burst::new(300, 1500),
        power_events: Burst::new(100, 500),
        radio_events: Burst::new(250, 1500),
        // Windows' own rule for full-screen apps can switch it back and forth every second. A bell that blinks helps
        // nobody, so it is shown once it stays, or every few seconds.
        quiet_events: Burst::new(1200, 6000),
        suspended: false,
    };
    desk.read_quick();
    desk.board.open();
    // The radios answer slowly, and everything else can be shown without them.
    desk.radios = Some(Radios::start(post(mailbox, || Message::Radios)));
    desk.may_switch = Radios::may_switch();
    desk.read_radios();
    while !inbox.stopping() {
        match inbox.next(desk.due()) {
            Next::Message(message) => desk.handle(message),
            Next::Due => desk.catch_up(),
            Next::Stop => break,
        }
    }
}

struct Desk {
    board: Board,
    quiet: Option<Quiet>,
    radios: Option<Radios>,
    may_switch: bool,
    network_events: Burst,
    power_events: Burst,
    radio_events: Burst,
    quiet_events: Burst,
    suspended: bool,
}

impl Desk {
    fn due(&self) -> Option<Instant> {
        if self.suspended {
            return None;
        }
        earliest([self.network_events.due(), self.power_events.due(), self.radio_events.due(), self.quiet_events.due()])
    }

    fn handle(&mut self, message: Message) {
        let now = Instant::now();
        match message {
            Message::Network => self.network_events.hit(now),
            Message::Power => self.power_events.hit(now),
            Message::Radios => self.radio_events.hit(now),
            Message::Quiet => self.quiet_events.hit(now),
            Message::Region => self.read_region(),
            Message::SwitchRadio(kind, on) => self.switch_radio(kind, on),
            Message::Refresh => self.read_everything(),
            Message::Suspend(suspended) => {
                self.suspended = suspended;
                if !suspended {
                    self.read_everything();
                }
            }
        }
    }

    fn catch_up(&mut self) {
        let now = Instant::now();
        if self.network_events.take(now) {
            self.read_network();
        }
        if self.power_events.take(now) {
            self.read_power();
        }
        if self.radio_events.take(now) {
            self.read_radios();
        }
        if self.quiet_events.take(now) {
            self.read_quiet();
        }
    }

    fn read_everything(&mut self) {
        self.read_quick();
        self.read_radios();
    }

    fn read_quick(&self) {
        self.read_region();
        self.read_power();
        self.read_quiet();
        self.read_network();
    }

    fn read_network(&self) {
        match network::read() {
            Ok(network) => self.board.change(|state| state.network = network),
            Err(e) => log::info!("the network cannot be read: {}", e.code()),
        }
    }

    fn read_power(&self) {
        match power::read() {
            Ok(power) => self.board.change(|state| state.power = power),
            Err(e) => log::info!("the battery cannot be read: {}", e.code()),
        }
    }

    fn read_quiet(&self) {
        let on = self.quiet.as_ref().and_then(Quiet::is_on);
        self.board.change(|state| state.do_not_disturb = on);
    }

    fn read_region(&self) {
        let region = region::read();
        self.board.change(|state| state.region = region);
    }

    fn read_radios(&mut self) {
        let Some(radios) = &mut self.radios else { return };
        if let Err(e) = radios.read() {
            return log::info!("the radios cannot be read: {}", e.code());
        }
        let switch = |kind| radios.state(kind).and_then(|state| switch_of(state, self.may_switch));
        let (wifi, bluetooth) = (switch(RadioKind::WiFi), switch(RadioKind::Bluetooth));
        self.board.change(|state| (state.wifi, state.bluetooth) = (wifi, bluetooth));
    }

    fn switch_radio(&mut self, kind: RadioKind, on: bool) {
        let Some(radios) = &self.radios else { return };
        // Switching takes a second or two. Show the wish at once; the truth is read right after.
        self.board.change(|state| {
            let switch = if kind == RadioKind::WiFi { &mut state.wifi } else { &mut state.bluetooth };
            if let Some(switch) = switch {
                switch.on = on;
            }
        });
        match radios.switch(kind, on) {
            Ok(true) => {}
            Ok(false) => {
                log::info!("windows does not let apps switch radios");
                self.may_switch = false;
            }
            Err(e) => log::info!("a radio could not be switched: {}", e.code()),
        }
        self.read_radios();
    }
}

/// `None` when Windows does not know the state. A radio that is disabled as a device cannot be switched on here.
fn switch_of(state: RadioState, may_switch: bool) -> Option<Switch> {
    match state {
        RadioState::On => Some(Switch { on: true, can_change: may_switch }),
        RadioState::Off => Some(Switch { on: false, can_change: may_switch }),
        RadioState::Disabled => Some(Switch { on: false, can_change: false }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_switch_is_only_offered_when_it_works() {
        assert_eq!(switch_of(RadioState::On, true), Some(Switch { on: true, can_change: true }));
        assert_eq!(switch_of(RadioState::Off, false), Some(Switch { on: false, can_change: false }));
        assert_eq!(switch_of(RadioState::Disabled, true), Some(Switch { on: false, can_change: false }));
        assert_eq!(switch_of(RadioState::Unknown, true), None);
    }
}
