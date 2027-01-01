//! Pinned and running apps.
//!
//! `identity`, `pins` and `rules` decide everything and are plain functions over plain data. `desktop`, `taskband`,
//! `icons`, `launch` and `badges` talk to Windows. `worker` is the thread that connects the two, `looks` and
//! `pin_watch` are its helpers.

pub mod badges;
pub mod contract;
mod desktop;
mod icons;
mod identity;
mod launch;
#[cfg(test)]
mod live;
mod looks;
mod pin_watch;
mod pins;
mod previews;
mod props;
mod rules;
mod sta;
mod taskband;
mod worker;

use std::sync::mpsc::channel;
use std::thread::JoinHandle;
use std::time::Duration;

use serde_json::Value;
use tauri::{EventId, Listener, Manager};

use super::{Context, Provider};
use crate::app::App;
use crate::contract::STATE_EVENT;
use crate::shell::ShellEvent;
use contract::AppsIntent;
use previews::Previews;
use worker::{Event, Links, Remote};

pub struct Apps {
    context: Context,
    running: Option<Running>,
}

struct Running {
    remote: Remote,
    thread: JoinHandle<()>,
    state_listener: EventId,
    previews: Previews,
}

impl Apps {
    pub fn new(context: Context) -> Self {
        Self { context, running: None }
    }

    fn links(&self) -> Links {
        // Changing the settings starts and stops islands, which waits for whoever is doing that right now. That may
        // be somebody who waits for our worker, so the worker must never do it itself.
        let (changes, queue) = channel::<pins::Change>();
        let app = self.context.app.clone();
        let saver = std::thread::Builder::new().name("apps-saver".into()).spawn(move || {
            for change in queue {
                app.state::<App>().change_settings(|settings| change.apply(&mut settings.apps.pins));
            }
        });
        if let Err(e) = saver {
            log::error!("changes to the pins cannot be saved: {e}");
        }
        let (publisher, settings) = (self.context.publisher.clone(), self.context.settings.clone());
        Links {
            publish: Box::new(move |state| publisher.publish(state)),
            images: self.context.images.clone(),
            settings: Box::new(move || settings.get().apps),
            save: Box::new(move |change| {
                if changes.send(change).is_err() {
                    log::error!("a change to the pins was not saved");
                }
            }),
            data: crate::paths::data_dir(),
        }
    }
}

const ISLAND_MESSAGE: &str = r#"{"topic":"island""#;

/// The few facts of the shared state this island depends on, taken from the messages every window gets.
fn read_state(message: &Value) -> Option<Event> {
    match message["topic"].as_str()? {
        "settings" => Some(Event::SettingsChanged),
        "theme" => Some(Event::ThemeChanged),
        "dock" => Some(Event::ReplacesTaskbar(message["value"]["replacesTaskbar"].as_bool()?)),
        _ => None,
    }
}

impl Drop for Apps {
    fn drop(&mut self) {
        self.stop();
    }
}

impl Provider for Apps {
    fn start(&mut self) {
        let (remote, thread) = match worker::start(self.links()) {
            Ok(started) => started,
            Err(e) => return log::error!("the apps island cannot start: {e}"),
        };
        let shell = remote.clone();
        self.context.shell.subscribe(move |event| match *event {
            ShellEvent::Hook { code, window } => shell.send(Event::Hook { code, window }),
            ShellEvent::Foreground { .. } => shell.send(Event::Front),
            ShellEvent::ExplorerRestarted => shell.send(Event::ExplorerRestarted),
            ShellEvent::Number { index, new_window } => shell.send(Event::Number { index, new_window }),
            _ => {}
        });
        let state = remote.clone();
        let state_listener = self.context.app.listen_any(STATE_EVENT, move |event| {
            // Most messages are about islands. Reading those would be wasted work.
            if !event.payload().starts_with(ISLAND_MESSAGE)
                && let Some(event) = serde_json::from_str(event.payload()).ok().as_ref().and_then(read_state)
            {
                state.send(event);
            }
        });
        for message in self.context.app.state::<App>().hub.snapshot() {
            if message["topic"] == "dock"
                && let Some(event) = read_state(&message)
            {
                remote.send(event);
            }
        }
        self.running = Some(Running { remote, thread, state_listener, previews: Previews::new() });
    }

    fn stop(&mut self) {
        if let Some(Running { remote, thread, state_listener, mut previews }) = self.running.take() {
            previews.stop();
            self.context.app.unlisten(state_listener);
            remote.send(Event::Stop);
            sta::join_soon(thread, Duration::from_secs(3));
        }
    }

    fn suspend(&mut self, suspended: bool) {
        if let Some(running) = &mut self.running {
            if suspended {
                running.previews.stop();
            }
            running.remote.send(Event::Suspend(suspended));
        }
    }

    fn dock_lost(&mut self) {
        // Windows draws them onto the dock's window, which outlives its page.
        if let Some(running) = &self.running {
            running.previews.clear();
        }
    }

    fn intent(&mut self, intent: Value) -> Result<(), String> {
        let intent: AppsIntent = serde_json::from_value(intent).map_err(|e| format!("not an apps intent: {e}"))?;
        let running = self.running.as_mut().ok_or("the apps island is not running")?;
        if let AppsIntent::ShowPreviews { previews } = intent {
            let dock = self.context.app.get_webview_window(crate::dock::LABEL).and_then(|window| window.hwnd().ok());
            running.previews.show(dock.ok_or("the dock window is not there")?, previews);
        } else {
            running.remote.send(Event::Intent(intent));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::contract::{DockState, IslandState, Settings, StateMessage};

    fn sent(message: StateMessage) -> Value {
        serde_json::to_value(message).unwrap()
    }

    #[test]
    fn the_shared_state_is_read_in_the_form_it_is_sent() {
        let dock = DockState {
            width: 0.0,
            height: 0.0,
            scale: 1.0,
            taskbar_height: 48.0,
            suspended: false,
            replaces_taskbar: true,
        };
        assert!(matches!(read_state(&sent(StateMessage::Dock(dock))), Some(Event::ReplacesTaskbar(true))));
        let settings = sent(StateMessage::Settings(Settings::default()));
        assert!(matches!(read_state(&settings), Some(Event::SettingsChanged)));
    }

    #[test]
    fn island_messages_are_recognised_without_reading_them() {
        let island = IslandState { id: "apps".into(), data: Value::Null };
        assert!(sent(StateMessage::Island(island)).to_string().starts_with(ISLAND_MESSAGE));
    }
}
