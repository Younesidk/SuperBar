//! Being told when devices come, go or change.

use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationKind, DeviceWatcher};
use windows::Foundation::TypedEventHandler;
use windows::core::{HSTRING, Result, RuntimeType};
use windows_collections::IIterable;

pub fn property_names(names: &[&str]) -> IIterable<HSTRING> {
    names.iter().map(|name| HSTRING::from(*name)).collect::<Vec<_>>().into()
}

/// Calls back when a device that matches the query appears, disappears, or changes one of `properties`. The first
/// listing calls back once per device, so whoever listens should wait for a quiet moment.
pub struct DeviceWatch {
    watcher: DeviceWatcher,
    added: i64,
    updated: i64,
    removed: i64,
}

fn handler<T: RuntimeType + 'static>(
    changed: &(impl Fn() + Clone + Send + 'static),
) -> TypedEventHandler<DeviceWatcher, T> {
    let changed = changed.clone();
    TypedEventHandler::new(move |_, _| {
        changed();
        Ok(())
    })
}

impl DeviceWatch {
    pub fn start(
        query: &HSTRING,
        properties: &[&str],
        kind: DeviceInformationKind,
        changed: impl Fn() + Clone + Send + 'static,
    ) -> Result<Self> {
        let watcher = DeviceInformation::CreateWatcherWithKindAqsFilterAndAdditionalProperties(
            query,
            &property_names(properties),
            kind,
        )?;
        // Windows only sends updates when all three have a listener.
        let watch = Self {
            added: watcher.Added(&handler(&changed))?,
            updated: watcher.Updated(&handler(&changed))?,
            removed: watcher.Removed(&handler(&changed))?,
            watcher,
        };
        watch.watcher.Start()?;
        Ok(watch)
    }
}

impl Drop for DeviceWatch {
    fn drop(&mut self) {
        let _ = self.watcher.Stop();
        let _ = self.watcher.RemoveAdded(self.added);
        let _ = self.watcher.RemoveUpdated(self.updated);
        let _ = self.watcher.RemoveRemoved(self.removed);
    }
}
