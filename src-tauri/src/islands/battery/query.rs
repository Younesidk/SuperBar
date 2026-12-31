//! Asking Windows for the connected Bluetooth devices.
//!
//! Windows collects the levels itself; they are read from its device tree, without a connection of our own. Containers
//! rather than association endpoints: a query for those waits for the radio, which takes up to 30 s.

use std::collections::HashMap;
use std::time::Duration;

use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationCollection, DeviceInformationKind};
use windows::Foundation::{IPropertyValue, PropertyType};
use windows::core::{GUID, HSTRING, IInspectable, Interface, Result};

use super::devices::Probe;
use crate::islands::common::devices::{DeviceWatch, property_names};
use crate::islands::common::wait;

const LIMIT: Duration = Duration::from_secs(15);

const LEVEL: &str = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";
const ADDRESS: &str = "{2BD67D8B-8BEB-48D5-87E0-6CDA3428040A} 1";
const CLASS_OF_DEVICE: &str = "{2BD67D8B-8BEB-48D5-87E0-6CDA3428040A} 10";
const SETUP_CLASS: &str = "System.Devices.ClassGuid";
const CONTAINER: &str = "System.Devices.ContainerId";

const PAIRED: &str = "System.Devices.Paired:=System.StructuredQueryType.Boolean#True";
const CONNECTED: &str = "System.Devices.Connected:=System.StructuredQueryType.Boolean#True";

const MOUSE: GUID = GUID::from_u128(0x4d36e96f_e325_11ce_bfc1_08002be10318);
const KEYBOARD: GUID = GUID::from_u128(0x4d36e96b_e325_11ce_bfc1_08002be10318);
/// The setup class of Xbox controllers.
const GAMEPAD: GUID = GUID::from_u128(0xd61ca365_5af4_4486_998b_9db734c6ca3d);

/// Every device that is connected now. An error means that Windows did not answer.
pub fn connected() -> Result<Vec<Probe>> {
    probes(&format!("{CONNECTED} AND {PAIRED}"))
}

pub(super) fn probes(filter: &str) -> Result<Vec<Probe>> {
    let containers = find(filter, &[], DeviceInformationKind::DeviceContainer)?;
    let mut probes = HashMap::new();
    for container in containers {
        let id = container.Id()?.to_string_lossy();
        let name = container.Name().map(|name| name.to_string_lossy()).unwrap_or_default();
        probes.insert(id.to_lowercase(), Probe { container: id, name, ..Probe::default() });
    }
    if probes.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<&str> = probes.keys().map(String::as_str).collect();
    let nodes = find(&nodes_of(&ids), &[LEVEL, ADDRESS, CLASS_OF_DEVICE, SETUP_CLASS, CONTAINER], NODE)?;
    for node in nodes {
        // A device that disconnects in between may have lost some properties.
        let Some(container) = value(&node, CONTAINER).and_then(|v| v.GetGuid().ok()) else { continue };
        let Some(probe) = probes.get_mut(&braced(container)) else { continue };
        if let Some(address) = value(&node, ADDRESS).and_then(|v| v.GetString().ok()).filter(|a| !a.is_empty()) {
            probe.addresses.push(address.to_string_lossy());
        }
        probe.levels.extend(number(&node, LEVEL));
        let class = number(&node, CLASS_OF_DEVICE).and_then(|class| u32::try_from(class).ok()).filter(|c| *c != 0);
        probe.class_of_device = probe.class_of_device.or(class);
        let setup = value(&node, SETUP_CLASS).and_then(|v| v.GetGuid().ok());
        probe.has_mouse |= setup == Some(MOUSE);
        probe.has_keyboard |= setup == Some(KEYBOARD);
        probe.has_gamepad |= setup == Some(GAMEPAD);
    }
    Ok(probes.into_values().collect())
}

const NODE: DeviceInformationKind = DeviceInformationKind::Device;

fn braced(id: GUID) -> String {
    format!("{{{id:?}}}").to_lowercase()
}

fn nodes_of(containers: &[&str]) -> String {
    let one = |id: &&str| format!("{CONTAINER}:=\"{id}\"");
    containers.iter().map(one).collect::<Vec<_>>().join(" OR ")
}

fn find(filter: &str, properties: &[&str], kind: DeviceInformationKind) -> Result<DeviceInformationCollection> {
    let search = DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(
        &HSTRING::from(filter),
        &property_names(properties),
        kind,
    )?;
    wait(&search, LIMIT)
}

fn value(node: &DeviceInformation, property: &str) -> Option<IPropertyValue> {
    let value: IInspectable = node.Properties().ok()?.Lookup(&HSTRING::from(property)).ok()?;
    value.cast().ok()
}

fn number(node: &DeviceInformation, property: &str) -> Option<i64> {
    let value = value(node, property)?;
    match value.Type().ok()? {
        PropertyType::UInt8 => value.GetUInt8().ok().map(i64::from),
        PropertyType::Int16 => value.GetInt16().ok().map(i64::from),
        PropertyType::UInt16 => value.GetUInt16().ok().map(i64::from),
        PropertyType::Int32 => value.GetInt32().ok().map(i64::from),
        PropertyType::UInt32 => value.GetUInt32().ok().map(i64::from),
        _ => None,
    }
}

/// Calls back when a device connects or disconnects.
pub fn watch_connections(changed: impl Fn() + Clone + Send + 'static) -> Result<DeviceWatch> {
    let filter = HSTRING::from(format!("{CONNECTED} AND {PAIRED}"));
    DeviceWatch::start(&filter, &[], DeviceInformationKind::DeviceContainer, changed)
}

/// Calls back when one of these devices reports another level.
pub fn watch_levels(containers: &[&str], changed: impl Fn() + Clone + Send + 'static) -> Result<DeviceWatch> {
    DeviceWatch::start(&HSTRING::from(nodes_of(containers)), &[LEVEL], NODE, changed)
}
