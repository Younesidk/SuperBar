//! The islands' Rust side. Adding one: a folder here with a `Provider`, one line in `ALL`, and a folder in
//! `ui/src/islands/`.

pub mod apps;
pub mod battery;
mod common;
pub mod load;
pub mod music;
pub mod system;

use std::cell::Cell;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde_json::{Map, Value};
use tauri::{AppHandle, Wry};

use crate::contract::Settings;
use crate::hub::{Hub, Publisher};
use crate::images::Images;
use crate::settings::Store;
use crate::shell::Shell;

/// What a provider may use. Cheap to clone; hand clones to your threads and callbacks.
#[derive(Clone)]
pub struct Context {
    /// Publishes this island's state. Unchanged states are dropped, so publish freely.
    pub publisher: Publisher,
    /// Shell events (`subscribe`) and work on the shell thread (`run`).
    pub shell: Shell,
    pub images: Images,
    /// Read any time; write only through `App::change_settings`.
    pub settings: Arc<Store>,
    pub app: AppHandle<Wry>,
}

/// The living half of an island. It exists while the island is switched on.
///
/// None of these calls may block for long: start threads or async work instead. `intent` and `dock_lost` run on the UI
/// thread, the others on one thread for all islands. State goes out through `Context::publisher`.
pub trait Provider: Send {
    /// Take the first reading and subscribe to events.
    fn start(&mut self);
    /// Release every handle, hook, event token and thread.
    fn stop(&mut self);
    /// True while a fullscreen app or the lock screen covers everything: stop timers and expensive work. On false,
    /// catch up at once.
    fn suspend(&mut self, suspended: bool);
    /// The user did something. The JSON is this island's own intent type.
    fn intent(&mut self, intent: Value) -> Result<(), String>;
    /// The dock's page died, and with it the interest in whatever it had asked for. The next page knows nothing of it.
    fn dock_lost(&mut self) {}
    /// This island's options changed. Also called once before `start`.
    fn options_changed(&mut self, _options: &Map<String, Value>) {}
}

struct Definition {
    id: &'static str,
    create: fn(Context) -> Box<dyn Provider>,
}

const ALL: [Definition; 5] = [
    Definition { id: "apps", create: |context| Box::new(apps::Apps::new(context)) },
    Definition { id: "music", create: |context| Box::new(music::Music::new(context)) },
    Definition { id: "battery", create: |context| Box::new(battery::Battery::new(context)) },
    Definition { id: "load", create: |context| Box::new(load::Load::new(context)) },
    Definition { id: "system", create: |context| Box::new(system::System::new(context)) },
];

struct Running {
    provider: Box<dyn Provider>,
    options: Map<String, Value>,
}

type Providers = Mutex<HashMap<&'static str, Running>>;

/// Longer than the slowest provider takes to give up on its own threads.
const STOP_LIMIT: Duration = Duration::from_secs(4);

/// Starts and stops providers as the settings say, and keeps a broken one from taking the dock down.
///
/// Its own thread does that, one job after the other: a provider can take seconds to end, and neither the UI nor the
/// shell may wait for it.
pub struct Islands {
    jobs: Sender<Job>,
    running: Arc<Providers>,
}

enum Job {
    Apply(Settings),
    Suspend(bool),
    /// The end. Answers when everything has stopped.
    Stop(Sender<()>),
}

struct Keeper {
    hub: Hub,
    context: Box<dyn Fn(Publisher) -> Context + Send>,
    running: Arc<Providers>,
    /// For islands that start behind a fullscreen app.
    suspended: bool,
    ended: bool,
}

/// Hands everything that is sent to `handle`, in order, on a thread of its own.
fn in_order<T: Send + 'static>(name: &str, handle: impl FnMut(T) + Send + 'static) -> Sender<T> {
    let (sender, queue) = channel();
    let thread = std::thread::Builder::new().name(name.into()).spawn(move || queue.into_iter().for_each(handle));
    if let Err(e) = thread {
        log::error!("the thread '{name}' could not be started: {e}");
    }
    sender
}

thread_local! {
    static GUARDED: Cell<bool> = const { Cell::new(false) };
}

/// True during a provider call: a panic on this thread is caught, and the panic hook must not end the app.
pub fn is_guarded() -> bool {
    GUARDED.get()
}

/// Runs a provider call; a panic becomes an error.
fn guarded<T>(id: &str, call: impl FnOnce() -> T) -> Result<T, String> {
    let before = GUARDED.replace(true);
    let result = catch_unwind(AssertUnwindSafe(call));
    GUARDED.set(before);
    result.map_err(|_| {
        log::error!("the '{id}' island failed");
        "this island stopped working".to_owned()
    })
}

impl Islands {
    pub fn new(hub: Hub, context: impl Fn(Publisher) -> Context + Send + 'static) -> Self {
        let running = Arc::new(Providers::default());
        let mut keeper =
            Keeper { hub, context: Box::new(context), running: running.clone(), suspended: false, ended: false };
        Self { jobs: in_order("islands", move |job| keeper.handle(job)), running }
    }

    /// Soon, like `suspend`. In the order of the calls.
    pub fn apply(&self, settings: &Settings) {
        let _ = self.jobs.send(Job::Apply(settings.clone()));
    }

    pub fn suspend(&self, suspended: bool) {
        let _ = self.jobs.send(Job::Suspend(suspended));
    }

    pub fn intent(&self, id: &str, intent: Value) -> Result<(), String> {
        let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
        let slot = running.get_mut(id).ok_or("this island is switched off")?;
        guarded(id, || slot.provider.intent(intent))?
    }

    /// At once, so that it cannot come after the first wishes of the next page.
    pub fn dock_lost(&self) {
        for (id, slot) in self.running.lock().unwrap_or_else(PoisonError::into_inner).iter_mut() {
            let _ = guarded(id, || slot.provider.dock_lost());
        }
    }

    /// Waits for the providers to end, but not for ever: one of them may hang. Only for the way out.
    pub fn stop_all(&self) {
        let (done, finished) = channel();
        let _ = self.jobs.send(Job::Stop(done));
        if finished.recv_timeout(STOP_LIMIT).is_err() {
            log::warn!("not every island ended in time");
        }
    }
}

impl Keeper {
    fn handle(&mut self, job: Job) {
        match job {
            _ if self.ended => {}
            Job::Apply(settings) => self.apply(&settings),
            Job::Suspend(suspended) => {
                self.suspended = suspended;
                self.suspend(suspended);
            }
            Job::Stop(done) => {
                self.ended = true;
                let running = std::mem::take(&mut *self.running.lock().unwrap_or_else(PoisonError::into_inner));
                for (id, slot) in running {
                    stop(id, slot);
                }
                let _ = done.send(());
            }
        }
    }

    fn apply(&self, settings: &Settings) {
        let mut unwanted = Vec::new();
        let mut running = self.running.lock().unwrap_or_else(PoisonError::into_inner);
        for definition in &ALL {
            let id = definition.id;
            let wanted = settings.islands.iter().find(|island| island.id == id && island.enabled);
            match (wanted, running.get_mut(id)) {
                (Some(island), None) => {
                    let started = guarded(id, || {
                        let mut provider = (definition.create)((self.context)(self.hub.island(id)));
                        begin(provider.as_mut(), &island.options, self.suspended);
                        provider
                    });
                    match started {
                        Ok(provider) => {
                            log::info!("'{id}' island started");
                            running.insert(id, Running { provider, options: island.options.clone() });
                        }
                        Err(_) => self.hub.island(id).clear(),
                    }
                }
                (Some(island), Some(slot)) if slot.options != island.options => {
                    slot.options.clone_from(&island.options);
                    let _ = guarded(id, || slot.provider.options_changed(&island.options));
                }
                (None, Some(_)) => unwanted.extend(running.remove(id).map(|slot| (id, slot))),
                _ => {}
            }
        }
        // Without the lock: this can take seconds, and the other islands get the user's clicks meanwhile.
        drop(running);
        for (id, slot) in unwanted {
            stop(id, slot);
            self.hub.island(id).clear();
            log::info!("'{id}' island stopped");
        }
    }

    fn suspend(&self, suspended: bool) {
        for (id, slot) in self.running.lock().unwrap_or_else(PoisonError::into_inner).iter_mut() {
            let _ = guarded(id, || slot.provider.suspend(suspended));
        }
    }
}

fn begin(provider: &mut dyn Provider, options: &Map<String, Value>, suspended: bool) {
    provider.options_changed(options);
    provider.start();
    if suspended {
        provider.suspend(true);
    }
}

fn stop(id: &str, mut slot: Running) {
    let _ = guarded(id, move || {
        slot.provider.stop();
        drop(slot);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes down what it is told.
    #[derive(Clone, Default)]
    struct Diary(Arc<Mutex<Vec<String>>>);

    impl Diary {
        fn write(&self, line: impl Into<String>) {
            self.0.lock().unwrap().push(line.into());
        }

        fn take(&self) -> Vec<String> {
            std::mem::take(&mut *self.0.lock().unwrap())
        }
    }

    impl Provider for Diary {
        fn start(&mut self) {
            self.write("start");
        }
        fn stop(&mut self) {
            self.write("stop");
        }
        fn suspend(&mut self, suspended: bool) {
            self.write(format!("suspend {suspended}"));
        }
        fn intent(&mut self, _: Value) -> Result<(), String> {
            Ok(())
        }
        fn dock_lost(&mut self) {
            self.write("dock lost");
        }
        fn options_changed(&mut self, _: &Map<String, Value>) {
            self.write("options");
        }
    }

    #[test]
    fn an_island_that_starts_behind_a_fullscreen_app_is_told() {
        let diary = Diary::default();
        begin(&mut diary.clone(), &Map::new(), false);
        assert_eq!(diary.take(), ["options", "start"]);
        begin(&mut diary.clone(), &Map::new(), true);
        assert_eq!(diary.take(), ["options", "start", "suspend true"]);
    }

    #[test]
    fn a_lost_dock_is_reported_before_the_call_returns() {
        let diary = Diary::default();
        let running = Running { provider: Box::new(diary.clone()), options: Map::new() };
        let islands = Islands { jobs: channel().0, running: Arc::new(Mutex::new(HashMap::from([("test", running)]))) };
        islands.dock_lost();
        assert_eq!(diary.take(), ["dock lost"]);
    }

    #[test]
    fn suspend_and_resume_never_overtake_each_other() {
        let (out, seen) = channel();
        let jobs = in_order("test", move |suspended: bool| {
            if suspended {
                // A slow provider: the next event is there long before this one is done.
                std::thread::sleep(Duration::from_millis(20));
            }
            out.send(suspended).unwrap();
        });
        let sent = [true, false, true, true, false];
        sent.iter().for_each(|suspended| jobs.send(*suspended).unwrap());
        drop(jobs);
        assert_eq!(seen.iter().collect::<Vec<_>>(), sent);
    }

    #[test]
    fn a_panic_in_a_provider_is_marked_as_harmless_for_as_long_as_it_lasts() {
        struct AsksOnTheWay;
        impl Drop for AsksOnTheWay {
            fn drop(&mut self) {
                assert!(is_guarded());
            }
        }
        assert!(!is_guarded());
        let result = guarded("test", || {
            let _asks = AsksOnTheWay;
            assert_eq!(guarded("inner", is_guarded), Ok(true));
            if is_guarded() {
                panic!("a provider fails");
            }
        });
        assert!(result.is_err());
        assert!(!is_guarded());
    }
}
