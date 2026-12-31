//! The batteries of connected Bluetooth devices.

pub mod contract;
mod devices;
mod notices;
mod query;
#[cfg(test)]
mod tests;
mod worker;

use serde_json::{Map, Value};

use self::contract::BatteryIntent;
use self::worker::Message;
use super::common::Worker;
use super::{Context, Provider};
use crate::shell::ShellEvent;

const DEFAULT_THRESHOLD: u8 = 20;

pub struct Battery {
    context: Context,
    threshold: u8,
    worker: Option<Worker<Message>>,
}

impl Battery {
    pub fn new(context: Context) -> Self {
        Self { context, threshold: DEFAULT_THRESHOLD, worker: None }
    }

    fn send(&self, message: Message) {
        if let Some(worker) = &self.worker {
            worker.send(message);
        }
    }
}

fn threshold_in(options: &Map<String, Value>) -> u8 {
    let wanted = options.get("lowThreshold").and_then(Value::as_f64).filter(|percent| percent.is_finite());
    wanted.map_or(DEFAULT_THRESHOLD, |percent| percent.round().clamp(5.0, 40.0) as u8)
}

impl Provider for Battery {
    fn start(&mut self) {
        let publisher = self.context.publisher.clone();
        let worker = worker::start(self.threshold, move |state| publisher.publish(state));
        // The shell keeps listeners for good. After `stop` this one talks to nobody.
        let mailbox = worker.mailbox();
        self.context.shell.subscribe(move |event| {
            if *event == ShellEvent::Resumed {
                mailbox.send(Message::Resumed);
            }
        });
        self.worker = Some(worker);
    }

    fn stop(&mut self) {
        self.worker = None;
    }

    fn suspend(&mut self, suspended: bool) {
        self.send(Message::Suspend(suspended));
    }

    fn intent(&mut self, intent: Value) -> Result<(), String> {
        let intent = serde_json::from_value(intent).map_err(|e| format!("not a battery command: {e}"))?;
        self.send(match intent {
            BatteryIntent::Refresh => Message::Refresh,
            BatteryIntent::NoticeSeen { device } => Message::NoticeSeen(device),
        });
        Ok(())
    }

    fn options_changed(&mut self, options: &Map<String, Value>) {
        self.threshold = threshold_in(options);
        self.send(Message::Threshold(self.threshold));
    }
}
