//! How busy the PC is: processor and memory, and on request the apps that weigh the most.
//!
//! Windows has no event for this, so this is the one island that asks regularly: every two seconds, a few
//! microseconds each time, and not at all behind a fullscreen app.

pub mod contract;
mod heavy;
mod meter;

use std::time::{Duration, Instant};

use serde_json::Value;

use self::contract::{LoadIntent, LoadState};
use self::heavy::Heavy;
use self::meter::Processor;
use super::common::{Inbox, Next, Worker};
use super::{Context, Provider};

const AT_REST: Duration = Duration::from_secs(2);
const WATCHED: Duration = Duration::from_secs(1);
/// What SuperBar itself needs to start would be the first, far too high, reading.
const SETTLE: Duration = Duration::from_secs(1);
/// How many readings the UI draws.
const HISTORY: usize = 40;

enum Message {
    Watch(bool),
    Suspend(bool),
}

pub struct Load {
    context: Context,
    worker: Option<Worker<Message>>,
}

impl Load {
    pub fn new(context: Context) -> Self {
        Self { context, worker: None }
    }

    fn send(&self, message: Message) {
        if let Some(worker) = &self.worker {
            worker.send(message);
        }
    }
}

impl Provider for Load {
    fn start(&mut self) {
        let publisher = self.context.publisher.clone();
        self.worker = Some(Worker::start("load", move |inbox, _| run(inbox, |state| publisher.publish(state))));
    }

    fn stop(&mut self) {
        self.worker = None;
    }

    fn suspend(&mut self, suspended: bool) {
        self.send(Message::Suspend(suspended));
    }

    fn dock_lost(&mut self) {
        self.send(Message::Watch(false));
    }

    fn intent(&mut self, intent: Value) -> Result<(), String> {
        let LoadIntent::Watch { on } =
            serde_json::from_value(intent).map_err(|e| format!("not a load command: {e}"))?;
        self.send(Message::Watch(on));
        Ok(())
    }
}

fn run(inbox: &Inbox<Message>, publish: impl Fn(&LoadState)) {
    let mut processor = Processor::new();
    let mut heavy: Option<Heavy> = None;
    let mut suspended = false;
    let mut state = LoadState::default();
    let mut due = Instant::now() + SETTLE;
    let mut settling = true;

    // The row takes its place together with the others. The processor needs two readings, so it follows.
    read(&mut state, &mut processor, None);
    if !inbox.stopping() {
        publish(&state);
    }
    loop {
        match inbox.next((!suspended).then_some(due)) {
            Next::Stop => return,
            Next::Message(Message::Suspend(now)) => {
                suspended = now;
                // The time in between would count as one long reading, so the next one counts from here.
                processor.read();
                due = Instant::now() + WATCHED;
                continue;
            }
            Next::Message(Message::Watch(on)) => {
                if on == heavy.is_some() {
                    continue;
                }
                heavy = on.then(Heavy::new);
                if !on {
                    state.heaviest.clear();
                }
            }
            Next::Due if settling => {
                settling = false;
                processor.read();
                due = Instant::now() + WATCHED;
                continue;
            }
            Next::Due => {}
        }
        read(&mut state, &mut processor, heavy.as_mut());
        if inbox.stopping() {
            return;
        }
        publish(&state);
        due = Instant::now() + if heavy.is_some() { WATCHED } else { AT_REST };
    }
}

fn read(state: &mut LoadState, processor: &mut Processor, heavy: Option<&mut Heavy>) {
    if let Some(busy) = processor.read() {
        state.processor = Some(busy);
        state.history.push(busy);
        let old = state.history.len().saturating_sub(HISTORY);
        state.history.drain(..old);
    }
    if let Some(memory) = meter::memory() {
        state.memory = memory.percent;
        state.memory_used = memory.used;
        state.memory_total = memory.total;
    }
    if let Some(heavy) = heavy {
        state.heaviest = heavy.read();
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use super::*;

    #[test]
    fn it_reads_this_pc_and_names_the_heaviest_apps_only_while_watched() {
        let (out, states) = channel();
        let worker = Worker::start("load-test", move |inbox, _| {
            run(inbox, |state| {
                let _ = out.send(state.clone());
            });
        });
        let next = || states.recv_timeout(Duration::from_secs(4)).expect("a state");

        let start = Instant::now();
        let first = next();
        assert!(start.elapsed() < SETTLE, "the row does not wait for the processor");
        assert!(first.processor.is_none() && first.history.is_empty() && first.heaviest.is_empty());
        assert!(first.memory_total > 1000 && first.memory_used < first.memory_total);
        let second = next();
        assert!(second.processor.is_some_and(|percent| percent <= 100));
        assert_eq!(second.history.len(), 1);

        worker.send(Message::Watch(true));
        let watched = next();
        assert_eq!(watched.heaviest.len(), 5);
        assert!(watched.heaviest.windows(2).all(|pair| pair[0].memory >= pair[1].memory));
        assert!(watched.heaviest.iter().all(|app| !app.name.is_empty() && app.memory > 0));

        worker.send(Message::Watch(false));
        let unwatched = next();
        assert!(unwatched.heaviest.is_empty());
        let readings = unwatched.history.len();
        worker.send(Message::Suspend(true));
        assert!(states.recv_timeout(Duration::from_millis(2500)).is_err(), "nothing is read behind a fullscreen app");
        worker.send(Message::Suspend(false));
        assert_eq!(next().history.len(), readings + 1, "the first state afterwards has a new number");
    }
}
