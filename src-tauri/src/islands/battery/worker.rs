//! The battery thread. Windows tells it about radios, connections and levels. Because not every driver reports a new
//! level as an event, connected devices are also read again every ten minutes; with no device there is no timer.

use std::time::{Duration, Instant};

use windows::Devices::Radios::{RadioKind, RadioState};

use super::contract::{BatteryDevice, BatteryPhase, BatteryState};
use super::devices::{Reading, merge};
use super::notices::Notices;
use super::query;
use crate::islands::common::burst::{Burst, earliest};
use crate::islands::common::devices::DeviceWatch;
use crate::islands::common::radios::Radios;
use crate::islands::common::{Inbox, Mailbox, Next, Worker};

const SLOW: Duration = Duration::from_secs(600);
/// Headsets tell their level some seconds after they connected.
const AFTER_CONNECTING: [Duration; 2] = [Duration::from_secs(10), Duration::from_secs(60)];
/// Windows did not answer: ask again after this, then less often.
const AFTER_FAILURE: [Duration; 3] = [Duration::from_secs(30), Duration::from_secs(120), SLOW];

pub enum Message {
    /// A radio, a connection or a level changed.
    Changed,
    Refresh,
    /// Back from sleep: the radio and its devices need a moment.
    Resumed,
    NoticeSeen(String),
    Threshold(u8),
    Suspend(bool),
}

pub fn start(threshold: u8, publish: impl Fn(&BatteryState) + Send + 'static) -> Worker<Message> {
    Worker::start("battery", move |inbox, mailbox| run(inbox, mailbox, threshold, &publish))
}

fn run(inbox: &Inbox<Message>, mailbox: &Mailbox<Message>, threshold: u8, publish: &dyn Fn(&BatteryState)) {
    publish(&BatteryState::default());
    let changed = {
        let mailbox = mailbox.clone();
        move || mailbox.send(Message::Changed)
    };
    let connections = query::watch_connections(changed.clone())
        .map_err(|e| log::warn!("new bluetooth connections will be noticed late: {}", e.code()))
        .ok();
    let mut desk = Desk {
        mailbox: mailbox.clone(),
        radios: Radios::start(changed),
        _connections: connections,
        levels: None,
        phase: BatteryPhase::Loading,
        readings: Vec::new(),
        notices: Notices::default(),
        threshold,
        events: Burst::new(400, 2000),
        next_read: Some(Instant::now()),
        follow_ups: AFTER_CONNECTING.len(),
        failures: 0,
        suspended: false,
    };
    while !inbox.stopping() {
        match inbox.next(desk.due()) {
            Next::Message(message) => desk.handle(message),
            Next::Due => desk.read(),
            Next::Stop => break,
        }
        if !inbox.stopping() {
            publish(&desk.state());
        }
    }
}

struct Desk {
    mailbox: Mailbox<Message>,
    radios: Radios,
    _connections: Option<DeviceWatch>,
    /// Watches the levels of exactly these containers.
    levels: Option<(Vec<String>, DeviceWatch)>,
    phase: BatteryPhase,
    readings: Vec<Reading>,
    notices: Notices,
    threshold: u8,
    events: Burst,
    next_read: Option<Instant>,
    /// How many of `AFTER_CONNECTING` were used since the last connection.
    follow_ups: usize,
    failures: usize,
    suspended: bool,
}

impl Desk {
    fn due(&self) -> Option<Instant> {
        if self.suspended { None } else { earliest([self.events.due(), self.next_read]) }
    }

    fn handle(&mut self, message: Message) {
        let now = Instant::now();
        match message {
            Message::Changed => self.events.hit(now),
            Message::Refresh => self.next_read = Some(now),
            Message::Resumed => {
                self.next_read = Some(now);
                self.follow_ups = 0;
            }
            Message::NoticeSeen(device) => self.notices.seen(&device),
            Message::Threshold(threshold) => self.threshold = threshold,
            Message::Suspend(suspended) => {
                self.suspended = suspended;
                if !suspended {
                    self.next_read = Some(now);
                }
            }
        }
    }

    fn read(&mut self) {
        self.events.take(Instant::now());
        let wait = match self.try_read() {
            Ok(phase) => {
                self.phase = phase;
                self.failures = 0;
                if phase != BatteryPhase::Ready {
                    self.readings.clear();
                }
                self.watch_levels();
                if self.readings.is_empty() {
                    None
                } else {
                    let wait = AFTER_CONNECTING.get(self.follow_ups).copied().unwrap_or(SLOW);
                    self.follow_ups += 1;
                    Some(wait)
                }
            }
            Err(e) => {
                let wait = AFTER_FAILURE[self.failures.min(AFTER_FAILURE.len() - 1)];
                log::warn!("bluetooth devices cannot be read ({}); trying again in {} s", e.code(), wait.as_secs());
                // One miss is no reason to take away what was right a moment ago.
                if self.failures > 0 || self.phase != BatteryPhase::Ready {
                    self.phase = BatteryPhase::Failed;
                    self.readings.clear();
                }
                self.failures += 1;
                Some(wait)
            }
        };
        self.next_read = wait.map(|wait| Instant::now() + wait);
    }

    fn try_read(&mut self) -> windows::core::Result<BatteryPhase> {
        match self.radios.read() {
            Ok(()) => match self.radios.state(RadioKind::Bluetooth) {
                None => return Ok(BatteryPhase::Unavailable),
                Some(RadioState::Off | RadioState::Disabled) => return Ok(BatteryPhase::BluetoothOff),
                Some(_) => {}
            },
            // The devices may still answer.
            Err(e) => log::info!("the state of the bluetooth radio is unknown: {}", e.code()),
        }
        self.readings = merge(query::connected()?);
        Ok(BatteryPhase::Ready)
    }

    fn watch_levels(&mut self) {
        let mut ids: Vec<String> = self.readings.iter().map(|reading| reading.id.clone()).collect();
        ids.sort_unstable();
        if self.levels.as_ref().map_or(&[][..], |(watched, _)| watched) == ids {
            return;
        }
        // Someone connected or left.
        self.follow_ups = 0;
        self.levels = None;
        if ids.is_empty() {
            return;
        }
        let mailbox = self.mailbox.clone();
        let containers: Vec<&str> = ids.iter().map(String::as_str).collect();
        match query::watch_levels(&containers, move || mailbox.send(Message::Changed)) {
            Ok(watch) => self.levels = Some((ids, watch)),
            Err(e) => log::info!("levels are only read every few minutes: {}", e.code()),
        }
    }

    fn state(&mut self) -> BatteryState {
        let (notices, threshold) = (&mut self.notices, self.threshold);
        let devices = self.readings.iter().map(|reading| {
            let (low, notice) = notices.judge(&reading.id, reading.level, threshold);
            let Reading { id, name, kind, level } = reading.clone();
            BatteryDevice { id, name, kind, level, low, notice }
        });
        BatteryState { phase: self.phase, devices: devices.collect() }
    }
}
