//! From what Windows says about its device nodes to one line per physical device.

use super::contract::DeviceKind;

/// One device container: Windows' idea of a physical device, with what its nodes say.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Probe {
    pub container: String,
    pub name: String,
    /// The Bluetooth addresses found on the nodes. Empty means that it is not a Bluetooth device.
    pub addresses: Vec<String>,
    /// Every level a node reported, not checked yet.
    pub levels: Vec<i64>,
    /// The 24-bit class of device. Only classic Bluetooth has one.
    pub class_of_device: Option<u32>,
    pub has_mouse: bool,
    pub has_keyboard: bool,
    pub has_gamepad: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Reading {
    pub id: String,
    pub name: String,
    pub kind: DeviceKind,
    pub level: Option<u8>,
}

/// One entry per physical device: lowest level first, unknown last, then by name so that the order never flickers.
pub fn merge(probes: Vec<Probe>) -> Vec<Reading> {
    let mut devices: Vec<Probe> = Vec::new();
    for probe in probes.into_iter().filter(|probe| !probe.addresses.is_empty()) {
        match devices.iter_mut().find(|known| is_same_device(known, &probe)) {
            Some(known) => absorb(known, probe),
            None => devices.push(probe),
        }
    }
    let mut readings: Vec<Reading> = devices.into_iter().map(reading).collect();
    readings.sort_by_cached_key(|r| (r.level.is_none(), r.level, r.name.to_lowercase(), r.id.clone()));
    readings
}

/// Headphones that speak both kinds of Bluetooth can show up twice, the second time as `LE_<name>`.
fn is_same_device(a: &Probe, b: &Probe) -> bool {
    a.container == b.container
        || a.addresses.iter().any(|address| b.addresses.iter().any(|other| address.eq_ignore_ascii_case(other)))
        || (is_low_energy_twin(&a.name) != is_low_energy_twin(&b.name) && plain_name(&a.name) == plain_name(&b.name))
}

fn is_low_energy_twin(name: &str) -> bool {
    plain_name(name).len() != name.trim().len()
}

fn plain_name(name: &str) -> &str {
    let name = name.trim();
    ["LE_", "LE-"].iter().find_map(|prefix| name.strip_prefix(prefix)).filter(|rest| !rest.is_empty()).unwrap_or(name)
}

fn absorb(known: &mut Probe, other: Probe) {
    if known.name.trim().is_empty() || is_low_energy_twin(&known.name) {
        known.name = other.name;
        known.container = other.container;
    }
    known.addresses.extend(other.addresses);
    known.levels.extend(other.levels);
    known.class_of_device = known.class_of_device.or(other.class_of_device);
    known.has_mouse |= other.has_mouse;
    known.has_keyboard |= other.has_keyboard;
    known.has_gamepad |= other.has_gamepad;
}

fn reading(probe: Probe) -> Reading {
    let name = plain_name(&probe.name);
    Reading {
        kind: kind_of(&probe),
        // The lowest one is the safe answer for a pair of earbuds, or for a node with an old value.
        level: probe.levels.iter().filter_map(|level| u8::try_from(*level).ok()).filter(|level| *level <= 100).min(),
        name: if name.is_empty() { "Bluetooth device".to_owned() } else { name.to_owned() },
        id: probe.container,
    }
}

fn kind_of(probe: &Probe) -> DeviceKind {
    let by_name = kind_from_name(&probe.name);
    // Earbuds say they are a headset; only their name tells them apart.
    if by_name == Some(DeviceKind::Earbuds) {
        return DeviceKind::Earbuds;
    }
    let by_node = if probe.has_gamepad {
        Some(DeviceKind::Gamepad)
    } else if probe.has_mouse {
        // Before the keyboard: mice often add one for their extra buttons.
        Some(DeviceKind::Mouse)
    } else {
        probe.has_keyboard.then_some(DeviceKind::Keyboard)
    };
    probe.class_of_device.and_then(kind_from_class).or(by_name).or(by_node).unwrap_or(DeviceKind::Other)
}

/// The Bluetooth "class of device": major in bits 8 to 12, minor in bits 2 to 7.
fn kind_from_class(class: u32) -> Option<DeviceKind> {
    let (major, minor) = ((class >> 8) & 0x1F, (class >> 2) & 0x3F);
    match (major, minor) {
        (2, _) => Some(DeviceKind::Phone),
        (4, 1 | 2 | 6) => Some(DeviceKind::Headphones),
        (4, 5 | 7 | 10) => Some(DeviceKind::Speaker),
        (5, _) => match ((minor >> 4) & 3, minor & 15) {
            (1 | 3, _) => Some(DeviceKind::Keyboard),
            (2, _) => Some(DeviceKind::Mouse),
            (_, 1 | 2) => Some(DeviceKind::Gamepad),
            (_, 7) => Some(DeviceKind::Pen),
            _ => None,
        },
        _ => None,
    }
}

fn kind_from_name(name: &str) -> Option<DeviceKind> {
    const WORDS: [(DeviceKind, &[&str]); 8] = [
        (DeviceKind::Earbuds, &["buds", "airpods", "earbud", "tws"]),
        (DeviceKind::Headphones, &["headphone", "headset", "hands-free", "wh-1000", "quietcomfort"]),
        (DeviceKind::Mouse, &["mouse", "mx master", "mx anywhere", "trackball"]),
        (DeviceKind::Keyboard, &["keyboard"]),
        (DeviceKind::Gamepad, &["controller", "gamepad", "dualsense", "dualshock", "joy-con"]),
        (DeviceKind::Speaker, &["speaker", "soundbar", "soundlink", "boombox"]),
        (DeviceKind::Pen, &["surface pen", "slim pen", "stylus"]),
        (DeviceKind::Phone, &["iphone", "phone"]),
    ];
    let name = name.to_lowercase();
    WORDS.iter().find(|(_, words)| words.iter().any(|word| name.contains(word))).map(|(kind, _)| *kind)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn probe(container: &str, name: &str, levels: &[i64]) -> Probe {
        Probe {
            container: container.to_owned(),
            name: name.to_owned(),
            addresses: vec![format!("address of {container}")],
            levels: levels.to_vec(),
            ..Probe::default()
        }
    }

    #[test]
    fn lowest_first_and_unknown_last() {
        let readings = merge(vec![
            probe("1", "Keyboard", &[]),
            probe("2", "Mouse", &[80]),
            probe("3", "headset", &[30]),
            probe("4", "Adapter", &[80]),
        ]);
        let order: Vec<_> = readings.iter().map(|r| (r.name.as_str(), r.level)).collect();
        assert_eq!(order, [("headset", Some(30)), ("Adapter", Some(80)), ("Mouse", Some(80)), ("Keyboard", None)]);
    }

    #[test]
    fn nonsense_levels_are_dropped_and_never_replaced_by_a_guess() {
        assert_eq!(merge(vec![probe("1", "A", &[255, -1, 101])])[0].level, None);
        assert_eq!(merge(vec![probe("1", "A", &[255, 90, 70])])[0].level, Some(70));
        assert_eq!(merge(vec![probe("1", "A", &[0])])[0].level, Some(0));
    }

    #[test]
    fn things_without_a_bluetooth_address_are_not_ours() {
        assert_eq!(merge(vec![Probe { addresses: Vec::new(), ..probe("1", "USB mouse", &[50]) }]), []);
    }

    #[test]
    fn the_parts_of_one_device_become_one_line() {
        let mut second = probe("2", "LE_WH-1000XM4", &[60]);
        let first = probe("1", "WH-1000XM4", &[70]);
        for probes in [vec![first.clone(), second.clone()], vec![second.clone(), first.clone()]] {
            let readings = merge(probes);
            assert_eq!(readings.len(), 1);
            assert_eq!((readings[0].id.as_str(), readings[0].name.as_str()), ("1", "WH-1000XM4"));
            assert_eq!(readings[0].level, Some(60));
        }
        second.name = "Something else".to_owned();
        second.addresses = vec!["ADDRESS OF 1".to_owned()];
        assert_eq!(merge(vec![first, second]).len(), 1);
    }

    #[test]
    fn two_equal_controllers_stay_two() {
        let pads = vec![probe("1", "Xbox Wireless Controller", &[50]), probe("2", "Xbox Wireless Controller", &[40])];
        assert_eq!(merge(pads).len(), 2);
    }

    #[test]
    fn the_kind_comes_from_name_class_and_nodes() {
        let kind = |name: &str, class: Option<u32>, change: fn(&mut Probe)| {
            let mut probe = Probe { class_of_device: class, ..probe("1", name, &[]) };
            change(&mut probe);
            kind_of(&probe)
        };
        let nothing = |_: &mut Probe| {};
        // A headset by class, earbuds by name.
        assert_eq!(kind("Galaxy Buds2", Some(0x24_04_04), nothing), DeviceKind::Earbuds);
        assert_eq!(kind("Foo", Some(0x24_04_04), nothing), DeviceKind::Headphones);
        assert_eq!(kind("Foo", Some(0x24_04_14), nothing), DeviceKind::Speaker);
        assert_eq!(kind("Foo", Some(0x00_05_80), nothing), DeviceKind::Mouse);
        assert_eq!(kind("Foo", Some(0x00_05_40), nothing), DeviceKind::Keyboard);
        assert_eq!(kind("Foo", Some(0x00_25_08), nothing), DeviceKind::Gamepad);
        assert_eq!(kind("Foo", Some(0x5A_02_0C), nothing), DeviceKind::Phone);
        assert_eq!(kind("MX Master 3", None, nothing), DeviceKind::Mouse);
        assert_eq!(kind("Foo", None, |p| (p.has_mouse, p.has_keyboard) = (true, true)), DeviceKind::Mouse);
        assert_eq!(kind("Foo", None, |p| p.has_keyboard = true), DeviceKind::Keyboard);
        assert_eq!(kind("Foo", None, nothing), DeviceKind::Other);
        // "headphone" contains "phone"; the headphones must win.
        assert_eq!(kind("My Headphones", None, nothing), DeviceKind::Headphones);
    }
}
