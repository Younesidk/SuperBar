//! Network, sound, brightness, power, do not disturb and radios. The clock itself runs in the UI.
//!
//! Three threads: one for the volume, one for the brightness and one for the rest, so a slow answer of one never
//! holds up a slider. Nothing here polls; Windows has an event for each of these. Only an audio service that went away
//! has none, so that one is asked again now and then.

mod audio;
mod board;
mod brightness;
mod callbacks;
pub mod contract;
mod network;
mod policy;
mod power;
mod quiet;
mod region;
#[cfg(test)]
mod tests;
mod worker;

use serde_json::Value;
use windows::Devices::Radios::RadioKind;

use self::board::Board;
use self::contract::{SystemIntent, SystemState};
use super::common::Worker;
use super::{Context, Provider};
use crate::shell::ShellEvent;

/// The running parts. Dropping it ends them all.
struct Parts {
    board: Board,
    audio: Worker<audio::Message>,
    brightness: Worker<brightness::Message>,
    rest: Worker<worker::Message>,
}

impl Parts {
    fn start(publish: impl Fn(&SystemState) + Send + 'static) -> Self {
        let board = Board::new(publish);
        Self {
            audio: audio::start(board.clone()),
            brightness: brightness::start(board.clone()),
            rest: worker::start(board.clone()),
            board,
        }
    }

    fn suspend(&self, suspended: bool) {
        self.audio.send(audio::Message::Suspend(suspended));
        self.brightness.send(brightness::Message::Suspend(suspended));
        self.rest.send(worker::Message::Suspend(suspended));
    }

    fn intent(&self, intent: SystemIntent) -> Result<(), String> {
        let has = |present: fn(&SystemState) -> bool, problem: &str| {
            if self.board.read(present) { Ok(()) } else { Err(problem.to_owned()) }
        };
        const NO_SOUND: &str = "this PC has no sound output right now";
        const NO_SWITCH: &str = "Windows does not let apps switch this";
        match intent {
            SystemIntent::SetVolume { level } => {
                has(|state| state.volume.is_some(), NO_SOUND)?;
                self.audio.send(audio::Message::SetVolume(level));
            }
            SystemIntent::SetMuted { muted } => {
                has(|state| state.volume.is_some(), NO_SOUND)?;
                self.audio.send(audio::Message::SetMuted(muted));
            }
            SystemIntent::SetOutput { id } => {
                if !self.board.read(|state| state.outputs.iter().any(|output| output.id == id)) {
                    return Err("this sound output is gone".to_owned());
                }
                self.audio.send(audio::Message::SetOutput(id));
            }
            SystemIntent::SetBrightness { level } => {
                has(|state| state.brightness.is_some(), "the brightness of this display cannot be changed")?;
                self.brightness.send(brightness::Message::Set(level));
            }
            SystemIntent::SetWifi { on } => {
                has(|state| state.wifi.is_some_and(|wifi| wifi.can_change), NO_SWITCH)?;
                self.rest.send(worker::Message::SwitchRadio(RadioKind::WiFi, on));
            }
            SystemIntent::SetBluetooth { on } => {
                has(|state| state.bluetooth.is_some_and(|bluetooth| bluetooth.can_change), NO_SWITCH)?;
                self.rest.send(worker::Message::SwitchRadio(RadioKind::Bluetooth, on));
            }
        }
        Ok(())
    }
}

impl Drop for Parts {
    fn drop(&mut self) {
        self.board.close();
        // All at once, so the wait is as long as the slowest and not the sum.
        self.audio.ask_to_stop();
        self.brightness.ask_to_stop();
        self.rest.ask_to_stop();
    }
}

pub struct System {
    context: Context,
    parts: Option<Parts>,
}

impl System {
    pub fn new(context: Context) -> Self {
        Self { context, parts: None }
    }
}

impl Provider for System {
    fn start(&mut self) {
        let publisher = self.context.publisher.clone();
        let parts = Parts::start(move |state| publisher.publish(state));
        // The shell keeps listeners for good. After `stop` these mailboxes lead nowhere.
        let (audio, brightness, rest) = (parts.audio.mailbox(), parts.brightness.mailbox(), parts.rest.mailbox());
        self.context.shell.subscribe(move |event| match event {
            ShellEvent::Resumed => {
                audio.send(audio::Message::Refresh);
                brightness.send(brightness::Message::Refresh);
                rest.send(worker::Message::Refresh);
            }
            ShellEvent::DisplayChanged => brightness.send(brightness::Message::Refresh),
            ShellEvent::SettingChanged { section } if section == "intl" => rest.send(worker::Message::Region),
            _ => {}
        });
        self.parts = Some(parts);
    }

    fn stop(&mut self) {
        self.parts = None;
    }

    fn suspend(&mut self, suspended: bool) {
        if let Some(parts) = &self.parts {
            parts.suspend(suspended);
        }
    }

    fn intent(&mut self, intent: Value) -> Result<(), String> {
        let intent = serde_json::from_value(intent).map_err(|e| format!("not a system command: {e}"))?;
        self.parts.as_ref().ok_or("the system island is not running")?.intent(intent)
    }
}
