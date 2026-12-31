//! What plays, from which app, and the buttons for it.

mod artwork;
mod choice;
pub mod contract;
mod player;
mod song;
#[cfg(test)]
mod tests;
mod timeline;
mod worker;

use serde_json::Value;

use self::contract::MusicIntent;
use self::worker::Message;
use super::common::Worker;
use super::{Context, Provider};
use crate::shell::ShellEvent;

pub struct Music {
    context: Context,
    worker: Option<Worker<Message>>,
}

impl Music {
    pub fn new(context: Context) -> Self {
        Self { context, worker: None }
    }
}

impl Provider for Music {
    fn start(&mut self) {
        let publisher = self.context.publisher.clone();
        let worker = worker::start(self.context.images.clone(), move |state| publisher.publish(state));
        // The shell keeps listeners for good. After `stop` this one talks to nobody.
        let mailbox = worker.mailbox();
        self.context.shell.subscribe(move |event| {
            if *event == ShellEvent::Resumed {
                mailbox.send(Message::Refresh);
            }
        });
        self.worker = Some(worker);
    }

    fn stop(&mut self) {
        self.worker = None;
    }

    fn suspend(&mut self, suspended: bool) {
        if let Some(worker) = &self.worker {
            worker.send(Message::Suspend(suspended));
        }
    }

    fn intent(&mut self, intent: Value) -> Result<(), String> {
        let intent: MusicIntent = serde_json::from_value(intent).map_err(|e| format!("not a music command: {e}"))?;
        self.worker.as_ref().ok_or("the music island is not running")?.send(Message::Intent(intent));
        Ok(())
    }
}
