//! Updates through Velopack: a quiet check now and then, everything else only when the user asks.

use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use velopack::sources::{FileSource, GithubSource, UpdateSource};
use velopack::{UpdateCheck, UpdateInfo, UpdateManager, VelopackAsset};

use crate::contract::{StateMessage, UpdateIntent, UpdatePhase, UpdateState};
use crate::hub::Hub;

/// The id every installation has had since 0.1. Changing it would cut them off from updates.
const RELEASE_ID: &str = "SuperBar";
const REPOSITORY: &str = "https://github.com/Younesidk/SuperBar";
/// A folder to take updates from instead of GitHub. Ignored by the real app; for packages with a test id only.
const TEST_FEED_ENV: &str = "SUPERBAR_UPDATE_FEED";

/// Late enough to stay out of the way of signing in.
const FIRST_CHECK: Duration = Duration::from_secs(60);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, Clone, PartialEq, Eq)]
struct Found {
    version: String,
    notes: Option<String>,
}

/// What the flow needs from Velopack. Errors are for the log; the user gets a plain sentence.
trait Backend {
    fn check(&mut self) -> Result<Option<Found>, String>;
    fn download(&mut self, progress: &mut dyn FnMut(u8)) -> Result<(), String>;
    /// Starts the updater, which waits for this process to end.
    fn install(&mut self) -> Result<(), String>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Command {
    AutomaticCheck,
    User(UpdateIntent),
}

/// Which step may follow which. Runs on one thread, so two steps never overlap.
struct Flow<B, P> {
    backend: B,
    publish: P,
    state: UpdateState,
}

impl<B: Backend, P: FnMut(&UpdateState)> Flow<B, P> {
    fn set(&mut self, phase: UpdatePhase) {
        self.state.phase = phase;
        (self.publish)(&self.state);
    }

    fn fail(&mut self, what: &str, error: &str, message: &str) {
        log::warn!("{what} failed: {error}");
        self.set(UpdatePhase::Failed { message: message.to_owned() });
    }

    /// True when the app has to quit now so that the updater can work.
    fn handle(&mut self, command: Command, now: u64) -> bool {
        match command {
            Command::AutomaticCheck => {
                // An update that is waiting to be installed only makes way for a newer one. Without that, one that
                // cannot be installed would keep every later one away.
                if let UpdatePhase::Ready { version, .. } = &self.state.phase {
                    if let Ok(Some(found)) = self.backend.check()
                        && found.version != *version
                    {
                        self.checked(Some(found), now);
                    }
                    return false;
                }
                // Never disturbs something the user has already been told.
                if matches!(
                    self.state.phase,
                    UpdatePhase::Idle
                        | UpdatePhase::UpToDate
                        | UpdatePhase::Available { .. }
                        | UpdatePhase::Failed { .. }
                ) {
                    match self.backend.check() {
                        Ok(found) => self.checked(found, now),
                        Err(e) => log::info!("the automatic update check got no answer: {e}"),
                    }
                }
            }
            Command::User(UpdateIntent::Check) => {
                if !matches!(
                    self.state.phase,
                    UpdatePhase::NotInstalled | UpdatePhase::Ready { .. } | UpdatePhase::Downloading { .. }
                ) {
                    self.set(UpdatePhase::Checking);
                    match self.backend.check() {
                        Ok(found) => self.checked(found, now),
                        Err(e) => self.fail(
                            "checking for updates",
                            &e,
                            "SuperBar couldn't check for updates. Look at your internet connection and try again.",
                        ),
                    }
                }
            }
            Command::User(UpdateIntent::Download) => {
                if let UpdatePhase::Available { version, notes } = self.state.phase.clone() {
                    self.download(version, notes);
                }
            }
            Command::User(UpdateIntent::RestartAndInstall) => {
                if matches!(self.state.phase, UpdatePhase::Ready { .. }) {
                    match self.backend.install() {
                        Ok(()) => return true,
                        Err(e) => {
                            self.fail(
                                "starting the updater",
                                &e,
                                "The update couldn't be installed. SuperBar stays as it is.",
                            );
                        }
                    }
                }
            }
        }
        false
    }

    fn checked(&mut self, found: Option<Found>, now: u64) {
        self.state.last_checked = Some(now);
        log::info!("update check: {}", found.as_ref().map_or("up to date", |f| f.version.as_str()));
        self.set(match found {
            Some(Found { version, notes }) => UpdatePhase::Available { version, notes },
            None => UpdatePhase::UpToDate,
        });
    }

    fn download(&mut self, version: String, notes: Option<String>) {
        let downloading =
            |percent| UpdatePhase::Downloading { version: version.clone(), notes: notes.clone(), percent };
        self.set(downloading(0));
        let (state, publish) = (&mut self.state, &mut self.publish);
        let result = self.backend.download(&mut |percent| {
            state.phase = downloading(percent.min(100));
            publish(state);
        });
        match result {
            Ok(()) => {
                log::info!("update {version} downloaded");
                self.set(UpdatePhase::Ready { version, notes });
            }
            Err(e) => {
                self.fail("downloading the update", &e, "The update couldn't be downloaded. Check again in a moment.");
            }
        }
    }
}

// ----- Velopack ----------------------------------------------------------------------------------------------------

struct Velopack {
    manager: UpdateManager,
    available: Option<Box<UpdateInfo>>,
    downloaded: Option<VelopackAsset>,
}

fn found(asset: &VelopackAsset) -> Found {
    let notes = asset.NotesMarkdown.trim();
    Found { version: asset.Version.clone(), notes: (!notes.is_empty()).then(|| notes.to_owned()) }
}

impl Backend for Velopack {
    fn check(&mut self) -> Result<Option<Found>, String> {
        self.available = match self.manager.check_for_updates().map_err(|e| e.to_string())? {
            UpdateCheck::UpdateAvailable(update) => Some(update),
            UpdateCheck::NoUpdateAvailable | UpdateCheck::RemoteIsEmpty => None,
        };
        Ok(self.available.as_ref().map(|update| found(&update.TargetFullRelease)))
    }

    fn download(&mut self, progress: &mut dyn FnMut(u8)) -> Result<(), String> {
        let update = self.available.clone().ok_or("there is no update to download")?;
        let (sender, receiver) = channel::<i16>();
        std::thread::scope(|scope| {
            let download = scope.spawn(|| self.manager.download_updates(&update, Some(sender)));
            // Ends when the download drops its sender.
            for percent in receiver {
                progress(u8::try_from(percent.clamp(0, 100)).unwrap_or(0));
            }
            download.join().map_err(|_| "the download stopped unexpectedly".to_owned())?.map_err(|e| e.to_string())
        })?;
        self.downloaded = Some(update.TargetFullRelease);
        Ok(())
    }

    fn install(&mut self) -> Result<(), String> {
        let update = self.downloaded.as_ref().ok_or("there is no downloaded update")?;
        // The Control Center asked for the restart, so the new version opens it again.
        self.manager
            .wait_exit_then_apply_updates(update, false, true, [crate::app::CONTROL_CENTER_ARG])
            .map_err(|e| e.to_string())
    }
}

/// `Err` when this exe was not installed by Velopack: a build folder, for example.
fn manager() -> Result<UpdateManager, velopack::Error> {
    let github = || Box::new(GithubSource::new(REPOSITORY, None, false)) as Box<dyn UpdateSource>;
    let manager = UpdateManager::new_boxed(github(), None, None)?;
    if manager.get_app_id() != RELEASE_ID
        && let Some(folder) = std::env::var_os(TEST_FEED_ENV)
    {
        return UpdateManager::new_boxed(Box::new(FileSource::new(folder)), None, None);
    }
    Ok(manager)
}

/// The id this exe was installed with, `None` for build folders. The autostart entry has the same name, so a package
/// with a test id never touches the one of the real app.
pub fn installed_as() -> Option<String> {
    manager().ok().map(|m| m.get_app_id())
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0))
}

pub struct Updates {
    commands: Mutex<Option<Sender<Command>>>,
}

impl Updates {
    /// `may_check` is asked before every automatic check. `quit` ends the app for the updater.
    pub fn start(hub: &Hub, may_check: impl Fn() -> bool + Send + 'static, quit: impl Fn() + Send + 'static) -> Self {
        let mut state = UpdateState {
            current_version: env!("CARGO_PKG_VERSION").to_owned(),
            phase: UpdatePhase::NotInstalled,
            last_checked: None,
        };
        let manager = match manager() {
            Ok(manager) => manager,
            Err(e) => {
                log::info!("updates are off, this copy was not installed: {e}");
                hub.publish(StateMessage::Update(state));
                return Self { commands: Mutex::new(None) };
            }
        };
        state.current_version = manager.get_current_version_as_string();
        // Downloaded earlier, but not installed yet.
        let downloaded = manager.get_update_pending_restart();
        state.phase = downloaded.as_ref().map_or(UpdatePhase::Idle, |asset| {
            let Found { version, notes } = found(asset);
            UpdatePhase::Ready { version, notes }
        });
        hub.publish(StateMessage::Update(state.clone()));

        let hub = hub.clone();
        let publish = move |state: &UpdateState| hub.publish(StateMessage::Update(state.clone()));
        let mut flow = Flow { backend: Velopack { manager, available: None, downloaded }, publish, state };
        let (sender, commands) = channel();
        let thread = std::thread::Builder::new().name("updates".into()).spawn(move || {
            let mut next = Instant::now() + FIRST_CHECK;
            loop {
                let command = match commands.recv_timeout(next.saturating_duration_since(Instant::now())) {
                    Ok(command) => command,
                    Err(RecvTimeoutError::Timeout) => {
                        next = Instant::now() + CHECK_EVERY;
                        if !may_check() {
                            continue;
                        }
                        Command::AutomaticCheck
                    }
                    Err(RecvTimeoutError::Disconnected) => return,
                };
                if flow.handle(command, now_ms()) {
                    return quit();
                }
            }
        });
        if let Err(e) = thread {
            log::error!("the updater could not be started: {e}");
        }
        Self { commands: Mutex::new(Some(sender)) }
    }

    pub fn intent(&self, intent: UpdateIntent) {
        if let Some(commands) = self.commands.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            let _ = commands.send(Command::User(intent));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::rc::Rc;

    #[derive(Default)]
    struct Fake {
        checks: Vec<Result<Option<Found>, String>>,
        download_fails: bool,
        install_fails: bool,
    }

    impl Backend for Fake {
        fn check(&mut self) -> Result<Option<Found>, String> {
            self.checks.remove(0)
        }
        fn download(&mut self, progress: &mut dyn FnMut(u8)) -> Result<(), String> {
            progress(40);
            if self.download_fails { Err("cut off".into()) } else { Ok(()) }
        }
        fn install(&mut self) -> Result<(), String> {
            if self.install_fails { Err("no updater".into()) } else { Ok(()) }
        }
    }

    type Seen = Rc<RefCell<Vec<&'static str>>>;

    fn name(phase: &UpdatePhase) -> &'static str {
        match phase {
            UpdatePhase::NotInstalled => "notInstalled",
            UpdatePhase::Idle => "idle",
            UpdatePhase::Checking => "checking",
            UpdatePhase::UpToDate => "upToDate",
            UpdatePhase::Available { .. } => "available",
            UpdatePhase::Downloading { .. } => "downloading",
            UpdatePhase::Ready { .. } => "ready",
            UpdatePhase::Failed { .. } => "failed",
        }
    }

    fn flow(backend: Fake) -> (Flow<Fake, impl FnMut(&UpdateState)>, Seen) {
        let seen = Seen::default();
        let log = seen.clone();
        let state = UpdateState { current_version: "1.0.0".into(), phase: UpdatePhase::Idle, last_checked: None };
        (Flow { backend, publish: move |s: &UpdateState| log.borrow_mut().push(name(&s.phase)), state }, seen)
    }

    fn update() -> Result<Option<Found>, String> {
        Ok(Some(Found { version: "1.1.0".into(), notes: Some("New".into()) }))
    }

    const CHECK: Command = Command::User(UpdateIntent::Check);
    const DOWNLOAD: Command = Command::User(UpdateIntent::Download);
    const INSTALL: Command = Command::User(UpdateIntent::RestartAndInstall);

    #[test]
    fn the_whole_way_from_check_to_restart() {
        let (mut flow, seen) = flow(Fake { checks: vec![update()], ..Fake::default() });
        assert!(!flow.handle(CHECK, 7));
        assert!(!flow.handle(DOWNLOAD, 8));
        assert!(flow.handle(INSTALL, 9));
        assert_eq!(*seen.borrow(), ["checking", "available", "downloading", "downloading", "ready"]);
        assert_eq!(flow.state.last_checked, Some(7));
        assert_eq!(flow.state.phase, UpdatePhase::Ready { version: "1.1.0".into(), notes: Some("New".into()) });
    }

    #[test]
    fn nothing_happens_out_of_order() {
        let (mut flow, seen) = flow(Fake::default());
        assert!(!flow.handle(DOWNLOAD, 1));
        assert!(!flow.handle(INSTALL, 1));
        flow.state.phase = UpdatePhase::NotInstalled;
        assert!(!flow.handle(CHECK, 1));
        assert!(!flow.handle(Command::AutomaticCheck, 1));
        assert!(seen.borrow().is_empty());
    }

    #[test]
    fn an_automatic_check_is_quiet_about_failures() {
        let (mut flow, seen) = flow(Fake { checks: vec![Err("offline".into()), Ok(None)], ..Fake::default() });
        flow.handle(Command::AutomaticCheck, 1);
        assert!(seen.borrow().is_empty());
        assert_eq!(flow.state.last_checked, None);
        flow.handle(Command::AutomaticCheck, 2);
        assert_eq!(*seen.borrow(), ["upToDate"]);
    }

    #[test]
    fn a_downloaded_update_only_makes_way_for_a_newer_one() {
        let checks = vec![Ok(None), Err("offline".into()), update(), update()];
        let (mut flow, seen) = flow(Fake { checks, ..Fake::default() });
        flow.state.phase = UpdatePhase::Ready { version: "1.1.0".into(), notes: None };
        flow.handle(CHECK, 1);
        for now in 1..=3 {
            flow.handle(Command::AutomaticCheck, now);
        }
        assert!(seen.borrow().is_empty());
        flow.state.phase = UpdatePhase::Ready { version: "1.0.9".into(), notes: None };
        flow.handle(Command::AutomaticCheck, 4);
        assert_eq!(*seen.borrow(), ["available"]);
    }

    #[test]
    fn failures_can_be_tried_again() {
        let checks = vec![Err("offline".into()), update(), update()];
        let (mut flow, seen) = flow(Fake { checks, download_fails: true, ..Fake::default() });
        flow.handle(CHECK, 1);
        flow.handle(CHECK, 2);
        flow.handle(DOWNLOAD, 3);
        flow.handle(CHECK, 4);
        assert_eq!(
            *seen.borrow(),
            [
                "checking",
                "failed",
                "checking",
                "available",
                "downloading",
                "downloading",
                "failed",
                "checking",
                "available"
            ]
        );
    }

    #[test]
    fn the_app_keeps_running_when_the_updater_does_not_start() {
        let (mut flow, seen) = flow(Fake { checks: vec![update()], install_fails: true, ..Fake::default() });
        flow.handle(CHECK, 1);
        flow.handle(DOWNLOAD, 1);
        assert!(!flow.handle(INSTALL, 1));
        assert_eq!(seen.borrow().last(), Some(&"failed"));
    }
}
