//! What the island threads have in common: a mailbox with one thread behind it, waiting for Windows with a limit, and
//! the radios.
//!
//! The rule everywhere: an event callback only posts a message. All state lives on the one thread that reads them.

pub mod burst;
pub mod devices;
pub mod names;
pub mod radios;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel, sync_channel};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::E_ABORT;
use windows::Win32::System::Com::CoIncrementMTAUsage;
use windows::core::{Error, Result, RuntimeType};
use windows_future::{AsyncOperationCompletedHandler, IAsyncOperation};

use crate::picture::ComThread;

/// Longer than any healthy call takes. A thread that is still busy after this ends by itself, later.
const STOP_LIMIT: Duration = Duration::from_secs(2);

enum Envelope<M> {
    Message(M),
    Stop,
}

/// Posts messages to a worker. Cheap to clone; hand clones to event callbacks.
pub struct Mailbox<M>(Sender<Envelope<M>>);

impl<M> Clone for Mailbox<M> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<M> Mailbox<M> {
    /// Does nothing once the worker has ended.
    pub fn send(&self, message: M) {
        let _ = self.0.send(Envelope::Message(message));
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Next<M> {
    Message(M),
    /// The time given to `next` has come.
    Due,
    Stop,
}

pub struct Inbox<M> {
    receiver: Receiver<Envelope<M>>,
    stopping: Arc<AtomicBool>,
}

impl<M> Inbox<M> {
    /// Sleeps until there is a message, or until `due`.
    pub fn next(&self, due: Option<Instant>) -> Next<M> {
        let received = match due {
            None => self.receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(due) => self.receiver.recv_timeout(due.saturating_duration_since(Instant::now())),
        };
        match received {
            Ok(Envelope::Message(message)) => Next::Message(message),
            Err(RecvTimeoutError::Timeout) => Next::Due,
            Ok(Envelope::Stop) | Err(RecvTimeoutError::Disconnected) => Next::Stop,
        }
    }

    /// True as soon as the owner wants the thread to end, even while messages are still waiting. Nothing may be
    /// published any more then.
    pub fn stopping(&self) -> bool {
        self.stopping.load(Ordering::Acquire)
    }
}

/// A named thread with COM that lives from `start` to `stop`.
pub struct Worker<M> {
    mailbox: Mailbox<M>,
    stopping: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl<M> Worker<M> {
    /// `run` gets the inbox and a mailbox for its own callbacks. It must return when it reads `Next::Stop`.
    pub fn start(name: &str, run: impl FnOnce(&Inbox<M>, &Mailbox<M>) + Send + 'static) -> Self
    where
        M: Send + 'static,
    {
        let (sender, receiver) = channel();
        let mailbox = Mailbox(sender);
        let stopping = Arc::new(AtomicBool::new(false));
        let inbox = Inbox { receiver, stopping: stopping.clone() };
        let own = mailbox.clone();
        let thread = std::thread::Builder::new().name(name.to_owned()).spawn(move || {
            keep_com_alive();
            let _com = ComThread::new();
            run(&inbox, &own);
        });
        let thread = thread.map_err(|e| log::error!("the thread '{name}' could not be started: {e}")).ok();
        Self { mailbox, stopping, thread }
    }

    pub fn send(&self, message: M) {
        self.mailbox.send(message);
    }

    pub fn mailbox(&self) -> Mailbox<M> {
        self.mailbox.clone()
    }

    /// Asks the thread to end without waiting, so that several can end side by side.
    pub fn ask_to_stop(&self) {
        self.stopping.store(true, Ordering::Release);
        let _ = self.mailbox.0.send(Envelope::Stop);
    }
}

impl<M> Drop for Worker<M> {
    fn drop(&mut self) {
        self.ask_to_stop();
        let Some(thread) = self.thread.take() else { return };
        let limit = Instant::now() + STOP_LIMIT;
        while !thread.is_finished() {
            if Instant::now() > limit {
                log::warn!("the thread '{}' is still busy; it ends later", thread.thread().name().unwrap_or_default());
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        let _ = thread.join();
    }
}

/// Without this, COM unloads its parts when the last worker ends, while cached factories still point into them.
pub fn keep_com_alive() {
    static ONCE: OnceLock<bool> = OnceLock::new();
    // SAFETY: only counts up. It is never undone: it is meant to last as long as the process.
    ONCE.get_or_init(|| unsafe { CoIncrementMTAUsage() }.is_ok());
}

/// Waits for a Windows operation, but not for ever. A call that takes too long is cancelled and gives an error.
pub fn wait<T: RuntimeType + 'static>(operation: &IAsyncOperation<T>, limit: Duration) -> Result<T> {
    let (done, finished) = sync_channel(1);
    operation.SetCompleted(&AsyncOperationCompletedHandler::new(move |_, _| {
        let _ = done.send(());
        Ok(())
    }))?;
    if finished.recv_timeout(limit).is_err() {
        let _ = operation.Cancel();
        return Err(Error::new(E_ABORT, "windows did not answer in time"));
    }
    operation.GetResults()
}

/// How a name may appear in test output: the first letter and the length.
#[cfg(test)]
pub fn masked(name: &str) -> String {
    name.chars().next().map_or_else(|| "(empty)".to_owned(), |first| format!("{first}*{}", name.chars().count()))
}

/// How many handles this process has open.
#[cfg(test)]
pub fn open_handles() -> u32 {
    use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessHandleCount};
    let mut count = 0;
    // SAFETY: the pseudo handle of this process, and a counter that outlives the call.
    unsafe { GetProcessHandleCount(GetCurrentProcess(), &mut count) }.unwrap();
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_worker_handles_messages_in_order_and_ends_when_dropped() {
        let (out, seen) = channel();
        let worker = Worker::start("test", move |inbox, _| {
            while let Next::Message(number) = inbox.next(None) {
                out.send(number).unwrap();
            }
            out.send(-1).unwrap();
        });
        let callback = worker.mailbox();
        for number in 0..3 {
            worker.send(number);
        }
        drop(worker);
        assert_eq!(seen.iter().collect::<Vec<_>>(), [0, 1, 2, -1]);
        // A callback that comes late has nobody to talk to, and that is fine.
        callback.send(9);
    }

    #[test]
    fn the_due_time_comes_even_without_messages() {
        let (sender, receiver) = channel::<Envelope<u8>>();
        let inbox = Inbox { receiver, stopping: Arc::default() };
        assert_eq!(inbox.next(Some(Instant::now() + Duration::from_millis(5))), Next::Due);
        // A time in the past does not hide a message that is already waiting.
        sender.send(Envelope::Message(7)).unwrap();
        assert_eq!(inbox.next(Some(Instant::now())), Next::Message(7));
        drop(sender);
        assert_eq!(inbox.next(None), Next::Stop);
    }
}
