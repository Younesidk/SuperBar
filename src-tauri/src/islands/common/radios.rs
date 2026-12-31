//! The Wi-Fi and Bluetooth radios.

use std::time::Duration;

use windows::Devices::Enumeration::DeviceInformationKind;
use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
use windows::Foundation::TypedEventHandler;
use windows::core::Result;

use super::devices::DeviceWatch;
use super::wait;

const LIMIT: Duration = Duration::from_secs(10);

struct Known {
    radio: Radio,
    kind: RadioKind,
    token: i64,
}

/// The radios of this PC. Calls back when one is switched, added or removed; read them again then.
pub struct Radios {
    known: Vec<Known>,
    changed: Box<dyn Fn() -> TypedEventHandler<Radio, windows::core::IInspectable> + Send>,
    _watch: Option<DeviceWatch>,
}

impl Radios {
    pub fn start(changed: impl Fn() + Clone + Send + 'static) -> Self {
        // A Bluetooth stick can be plugged in later.
        let watch = Radio::GetDeviceSelector()
            .and_then(|query| DeviceWatch::start(&query, &[], DeviceInformationKind::DeviceInterface, changed.clone()))
            .map_err(|e| log::info!("new radios will not be noticed: {}", e.code()))
            .ok();
        let handler = move || {
            let changed = changed.clone();
            TypedEventHandler::new(move |_, _| {
                changed();
                Ok(())
            })
        };
        Self { known: Vec::new(), changed: Box::new(handler), _watch: watch }
    }

    /// Asks Windows which radios there are.
    pub fn read(&mut self) -> Result<()> {
        let radios = wait(&Radio::GetRadiosAsync()?, LIMIT)?;
        self.forget();
        for radio in radios {
            let (Ok(kind), Ok(token)) = (radio.Kind(), radio.StateChanged(&(self.changed)())) else { continue };
            self.known.push(Known { radio, kind, token });
        }
        Ok(())
    }

    /// `None` when there is no such radio. With several, one that is on speaks for all.
    pub fn state(&self, kind: RadioKind) -> Option<RadioState> {
        let states = || self.of(kind).filter_map(|radio| radio.State().ok());
        states().find(|state| *state == RadioState::On).or_else(|| states().next())
    }

    /// Whether Windows lets this app switch radios. Changes nothing.
    pub fn may_switch() -> bool {
        Radio::RequestAccessAsync()
            .and_then(|request| wait(&request, LIMIT))
            .is_ok_and(|status| status == RadioAccessStatus::Allowed)
    }

    /// Switches every radio of this kind. False when Windows refuses.
    pub fn switch(&self, kind: RadioKind, on: bool) -> Result<bool> {
        let mut allowed = true;
        for radio in self.of(kind) {
            let target = if on { RadioState::On } else { RadioState::Off };
            allowed &= wait(&radio.SetStateAsync(target)?, LIMIT)? == RadioAccessStatus::Allowed;
        }
        Ok(allowed)
    }

    fn of(&self, kind: RadioKind) -> impl Iterator<Item = &Radio> {
        self.known.iter().filter(move |known| known.kind == kind).map(|known| &known.radio)
    }

    fn forget(&mut self) {
        for known in self.known.drain(..) {
            let _ = known.radio.RemoveStateChanged(known.token);
        }
    }
}

impl Drop for Radios {
    fn drop(&mut self) {
        self.forget();
    }
}
