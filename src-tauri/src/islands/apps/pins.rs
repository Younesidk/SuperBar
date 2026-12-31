//! The list of pins: adding, hiding, ordering, and following the Windows taskbar. Pure.

use std::collections::HashMap;

use crate::contract::Pin;

use super::identity::{filled, pin_key, same_app, same_path};

/// A change to the saved pins. Data rather than a closure, because it is applied twice: at once to what is on
/// screen, and to the settings.
#[derive(Debug, Clone)]
pub enum Change {
    /// `position` counts the pins on the dock. `None`: a hidden pin comes back where it was, a new one goes last.
    Add {
        pin: Box<Pin>,
        position: Option<usize>,
        follow: bool,
    },
    Remove {
        key: String,
    },
    Reorder {
        keys: Vec<String>,
    },
    /// What the Windows taskbar has now. Not `complete`: something could not be read, so nothing is taken away.
    Merge {
        windows: Vec<Pin>,
        complete: bool,
    },
}

impl Change {
    pub fn apply(&self, pins: &mut Vec<Pin>) {
        match self {
            Self::Add { pin, position, follow } => add(pins, (**pin).clone(), *position, *follow),
            Self::Remove { key } => remove(pins, key),
            Self::Reorder { keys } => reorder(pins, keys),
            Self::Merge { windows, complete } => merge(pins, windows, *complete),
        }
    }
}

pub fn is_shown(pin: &Pin, follow: bool) -> bool {
    pin.pinned_here || (follow && pin.pinned_in_windows && !pin.hidden)
}

/// Items in the order of `keys`. Those it does not name go last and keep their order.
pub fn arrange<T>(mut items: Vec<T>, key: impl Fn(&T) -> String, keys: &[String]) -> Vec<T> {
    let mut rank = HashMap::new();
    for (index, key) in keys.iter().enumerate() {
        rank.entry(key.as_str()).or_insert(index);
    }
    items.sort_by_key(|item| rank.get(key(item).as_str()).copied().unwrap_or(usize::MAX));
    items
}

/// The pins in `keys` change places among themselves. The others are not on the dock and stay where they are: a hidden
/// pin comes back there.
fn reorder(pins: &mut [Pin], keys: &[String]) {
    let is_named = |pin: &Pin| keys.contains(&pin_key(pin));
    let named = pins.iter().filter(|pin| is_named(pin)).cloned().collect();
    let mut named = arrange(named, pin_key, keys).into_iter();
    for place in pins.iter_mut().filter(|pin| is_named(pin)) {
        if let Some(pin) = named.next() {
            *place = pin;
        }
    }
}

/// An app that is in the list already (hidden, or unpinned while Windows pins are off) is switched on instead of
/// added a second time.
fn add(pins: &mut Vec<Pin>, mut pin: Pin, position: Option<usize>, follow: bool) {
    let key = pin_key(&pin);
    let known = pins.iter().position(|p| pin_key(p) == key).or_else(|| pins.iter().position(|p| same_app(p, &pin)));
    if let Some(index) = known {
        if is_shown(&pins[index], follow) {
            return;
        }
        if position.is_none() {
            pins[index].pinned_here = true;
            pins[index].hidden = false;
            return;
        }
        pin = pins.remove(index);
    }
    pin.pinned_here = true;
    pin.hidden = false;
    let index = position
        .and_then(|n| pins.iter().enumerate().filter(|(_, p)| is_shown(p, follow)).nth(n))
        .map_or(pins.len(), |(index, _)| index);
    pins.insert(index, pin);
}

/// A pin that Windows has as well is hidden, not removed: the next look at the Windows taskbar would bring it back.
fn remove(pins: &mut Vec<Pin>, key: &str) {
    pins.retain_mut(|pin| {
        if pin_key(pin) != key {
            return true;
        }
        pin.pinned_here = false;
        pin.hidden = true;
        pin.pinned_in_windows
    });
}

/// Fits the order the user dragged on the dock to a new order of the pins: pins take the places pins had, new ones go
/// right behind their neighbour, and running apps stay where they are.
pub fn follow_pin_order(manual: &[String], pin_keys: &[String]) -> Vec<String> {
    if manual.is_empty() {
        return Vec::new();
    }
    let mut order: Vec<String> = Vec::with_capacity(manual.len());
    for key in manual {
        if !order.contains(key) {
            order.push(key.clone());
        }
    }
    let mut present = pin_keys.iter().filter(|key| order.contains(key)).cloned().collect::<Vec<_>>().into_iter();
    for slot in &mut order {
        if pin_keys.contains(slot)
            && let Some(key) = present.next()
        {
            *slot = key;
        }
    }
    for (index, key) in pin_keys.iter().enumerate() {
        if order.contains(key) {
            continue;
        }
        let behind = index.checked_sub(1).and_then(|before| order.iter().position(|k| *k == pin_keys[before]));
        let first_pin = || order.iter().position(|k| pin_keys.contains(k)).unwrap_or(0);
        let place = behind.map_or_else(first_pin, |before| before + 1);
        order.insert(place, key.clone());
    }
    order
}

/// The same pin with other arguments: its shortcut was edited, or an older version did not read all of it.
fn same_shortcut(a: &Pin, b: &Pin) -> bool {
    let shortcut = |pin: &Pin| filled(pin.shortcut.as_ref()).map(str::to_lowercase);
    shortcut(a).is_some() && shortcut(a) == shortcut(b) && same_path(&a.path, &b.path)
}

/// Brings our pins in line with the Windows taskbar's:
/// - pinned in Windows: on the dock. Unpinned there: gone, unless it was pinned here too.
/// - pinned in both: one entry. Hidden here: stays hidden until Windows unpins it.
/// - the first time, Windows' order wins. Later, whoever was reordered last wins: a new order in Windows moves the
///   Windows pins among their own places, and a drag on the dock holds until then.
fn merge(pins: &mut Vec<Pin>, windows: &[Pin], complete: bool) {
    let first_time = !pins.iter().any(|pin| pin.pinned_in_windows);
    // Pins are followed by a number while they move around: ids can be missing in imported settings.
    let mut entries: Vec<(usize, Pin)> = std::mem::take(pins).into_iter().enumerate().collect();
    let mut matched: Vec<Option<usize>> = vec![None; windows.len()];

    let rules: [fn(&Pin, &Pin) -> bool; 4] = [
        |ours, theirs| ours.pinned_in_windows && same_shortcut(ours, theirs),
        |ours, theirs| ours.pinned_in_windows && pin_key(ours) == pin_key(theirs),
        |ours, theirs| ours.pinned_in_windows && same_app(ours, theirs),
        |ours, theirs| !ours.pinned_in_windows && same_app(ours, theirs),
    ];
    for rule in rules {
        for (index, theirs) in windows.iter().enumerate() {
            if matched[index].is_none() {
                matched[index] = entries
                    .iter()
                    .find(|(number, ours)| !matched.contains(&Some(*number)) && rule(ours, theirs))
                    .map(|(number, _)| *number);
            }
        }
    }

    let find = |entries: &[(usize, Pin)], number: Option<usize>| entries.iter().position(|(n, _)| Some(*n) == number);
    let mut before: Vec<(u32, usize)> = (0..windows.len())
        .filter_map(|index| {
            let (_, ours) = &entries[find(&entries, matched[index])?];
            ours.windows_order.filter(|_| ours.pinned_in_windows).map(|order| (order, index))
        })
        .collect();
    before.sort_unstable();
    let reordered_in_windows = before.windows(2).any(|pair| pair[0].1 > pair[1].1);

    if complete {
        entries.retain_mut(|(number, pin)| {
            if !pin.pinned_in_windows || matched.contains(&Some(*number)) {
                return true;
            }
            pin.pinned_in_windows = false;
            pin.hidden = false;
            pin.windows_order = None;
            pin.pinned_here
        });
    }

    let mut next_number = entries.iter().map(|(number, _)| number + 1).max().unwrap_or(0).max(windows.len());
    for (index, theirs) in windows.iter().enumerate() {
        let at = find(&entries, matched[index]).unwrap_or_else(|| {
            let behind = (0..index).rev().find_map(|earlier| find(&entries, matched[earlier])).map(|at| at + 1);
            let at = behind.or_else(|| entries.iter().position(|(_, pin)| pin.pinned_in_windows)).unwrap_or(0);
            entries.insert(at, (next_number, Pin { id: theirs.id.clone(), ..Pin::default() }));
            matched[index] = Some(next_number);
            next_number += 1;
            at
        });
        let ours = &mut entries[at].1;
        *ours = Pin {
            id: std::mem::take(&mut ours.id),
            pinned_here: ours.pinned_here,
            hidden: ours.hidden,
            pinned_in_windows: true,
            // With the gaps of what could not be read, or the next complete list would look like a new order.
            windows_order: theirs.windows_order.or(Some(index as u32)),
            ..theirs.clone()
        };
    }

    if first_time && !windows.is_empty() {
        entries.sort_by_key(|(_, pin)| pin.windows_order.unwrap_or(u32::MAX));
    } else if reordered_in_windows {
        let mut theirs: Vec<_> = entries.iter().filter(|(_, pin)| pin.pinned_in_windows).cloned().collect();
        theirs.sort_by_key(|(_, pin)| pin.windows_order);
        let mut theirs = theirs.into_iter();
        for entry in entries.iter_mut().filter(|(_, pin)| pin.pinned_in_windows) {
            if let Some(next) = theirs.next() {
                *entry = next;
            }
        }
    }
    *pins = entries.into_iter().map(|(_, pin)| pin).collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn theirs(name: &str) -> Pin {
        Pin {
            name: name.into(),
            path: format!("C:\\Apps\\{name}.exe"),
            shortcut: Some(format!("C:\\Pinned\\{name}.lnk")),
            ..Pin::default()
        }
    }

    fn ours(name: &str) -> Pin {
        Pin { name: name.into(), path: format!("C:\\Apps\\{name}.exe"), pinned_here: true, ..Pin::default() }
    }

    fn key(name: &str) -> String {
        format!("c:\\apps\\{}.exe", name.to_lowercase())
    }

    fn sync(pins: &mut Vec<Pin>, names: &[&str]) {
        merge(pins, &names.iter().map(|name| theirs(name)).collect::<Vec<_>>(), true);
    }

    fn shown(pins: &[Pin]) -> String {
        pins.iter().filter(|pin| is_shown(pin, true)).map(|pin| pin.name.as_str()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn the_first_look_takes_the_windows_order_and_keeps_our_pins_behind() {
        let mut pins = vec![ours("Tools"), ours("B")];
        sync(&mut pins, &["A", "B", "C"]);
        assert_eq!(shown(&pins), "A B C Tools");
    }

    #[test]
    fn a_pin_in_both_places_is_one_and_survives_the_unpin_in_windows() {
        let mut pins = vec![ours("B")];
        sync(&mut pins, &["A", "B"]);
        assert_eq!(pins.len(), 2);
        assert!(pins[1].pinned_here && pins[1].pinned_in_windows);
        sync(&mut pins, &["A"]);
        assert_eq!(shown(&pins), "A B");
        assert!(!pins[1].pinned_in_windows && pins[1].windows_order.is_none());
    }

    #[test]
    fn unpinned_in_windows_leaves_but_never_after_a_partial_read() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B", "C"]);
        merge(&mut pins, &[theirs("A"), theirs("C")], false);
        assert_eq!(shown(&pins), "A B C");
        sync(&mut pins, &["A", "C"]);
        assert_eq!(shown(&pins), "A C");
    }

    #[test]
    fn a_partial_read_is_not_a_new_order() {
        let list = |names: &[(&str, u32)]| {
            names.iter().map(|(name, at)| Pin { windows_order: Some(*at), ..theirs(name) }).collect::<Vec<_>>()
        };
        let whole = list(&[("A", 0), ("B", 1), ("C", 2), ("D", 3)]);
        let mut pins = Vec::new();
        merge(&mut pins, &whole, true);
        Change::Reorder { keys: vec![key("D"), key("A"), key("B"), key("C")] }.apply(&mut pins);
        merge(&mut pins, &list(&[("A", 0), ("D", 3)]), false);
        merge(&mut pins, &whole, true);
        assert_eq!(shown(&pins), "D A B C");
    }

    #[test]
    fn a_new_windows_pin_goes_behind_its_neighbour() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B"]);
        pins.insert(1, ours("Mine"));
        sync(&mut pins, &["A", "New", "B"]);
        assert_eq!(shown(&pins), "A New Mine B");
        sync(&mut pins, &["First", "A", "New", "B"]);
        assert_eq!(shown(&pins), "First A New Mine B");
    }

    #[test]
    fn a_drag_holds_until_windows_is_reordered() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B", "C"]);
        Change::Reorder { keys: vec![key("C"), key("A"), key("B")] }.apply(&mut pins);
        let dragged = pins.clone();
        sync(&mut pins, &["A", "B", "C"]);
        assert_eq!(pins, dragged);
        sync(&mut pins, &["B", "A", "C"]);
        assert_eq!(shown(&pins), "B A C");
    }

    #[test]
    fn a_drag_leaves_hidden_pins_where_they_were() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B", "C", "D"]);
        Change::Remove { key: key("B") }.apply(&mut pins);
        // Running apps are named as well.
        Change::Reorder { keys: vec![key("D"), key("Running"), key("A"), key("C")] }.apply(&mut pins);
        assert_eq!(shown(&pins), "D A C");
        Change::Add { pin: Box::new(ours("B")), position: None, follow: true }.apply(&mut pins);
        assert_eq!(shown(&pins), "D B A C");
    }

    #[test]
    fn a_reorder_in_windows_leaves_our_own_pins_in_place() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B"]);
        pins.insert(1, ours("Mine"));
        sync(&mut pins, &["B", "A"]);
        assert_eq!(shown(&pins), "B Mine A");
    }

    #[test]
    fn a_hidden_pin_stays_hidden_until_windows_lets_go_of_it() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B"]);
        Change::Remove { key: key("B") }.apply(&mut pins);
        sync(&mut pins, &["A", "B"]);
        assert_eq!(shown(&pins), "A");
        assert!(pins[1].hidden);
        sync(&mut pins, &["A"]);
        sync(&mut pins, &["A", "B"]);
        assert_eq!(shown(&pins), "A B");
    }

    #[test]
    fn pinning_a_hidden_app_brings_the_same_entry_back() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B", "C"]);
        Change::Remove { key: key("B") }.apply(&mut pins);
        let hidden = pins.clone();
        // From the Control Center: where it was.
        Change::Add { pin: Box::new(ours("B")), position: None, follow: true }.apply(&mut pins);
        assert_eq!((shown(&pins).as_str(), pins.len()), ("A B C", 3));
        // From its running button at the end of the dock: there.
        pins = hidden;
        Change::Add { pin: Box::new(ours("B")), position: Some(2), follow: true }.apply(&mut pins);
        assert_eq!((shown(&pins).as_str(), pins.len()), ("A C B", 3));
        assert!(pins[2].pinned_in_windows);
    }

    #[test]
    fn a_new_pin_goes_where_its_button_is_past_the_hidden_ones() {
        let mut pins = Vec::new();
        sync(&mut pins, &["A", "B", "C"]);
        Change::Remove { key: key("A") }.apply(&mut pins);
        Change::Add { pin: Box::new(ours("New")), position: Some(1), follow: true }.apply(&mut pins);
        assert_eq!(shown(&pins), "B New C");
        Change::Add { pin: Box::new(ours("New")), position: Some(0), follow: true }.apply(&mut pins);
        assert_eq!(shown(&pins), "B New C");
    }

    #[test]
    fn unpinning_our_own_pin_removes_it() {
        let mut pins = vec![ours("A"), ours("B")];
        Change::Remove { key: key("A") }.apply(&mut pins);
        assert_eq!((shown(&pins).as_str(), pins.len()), ("B", 1));
    }

    #[test]
    fn details_follow_windows_and_the_id_stays() {
        let mut pins = vec![Pin { id: "mine".into(), ..ours("A") }];
        sync(&mut pins, &["A"]);
        let renamed = Pin { name: "A (renamed)".into(), arguments: Some("--profile 2".into()), ..theirs("A") };
        merge(&mut pins, std::slice::from_ref(&renamed), true);
        assert_eq!((pins[0].id.as_str(), pins[0].name.as_str()), ("mine", "A (renamed)"));
        assert_eq!(pins[0].arguments.as_deref(), Some("--profile 2"));
        let same = pins.clone();
        merge(&mut pins, &[renamed], true);
        assert_eq!(pins, same);
    }

    #[test]
    fn two_folders_are_two_pins() {
        let folder = |name: &str, arguments: Option<&str>| Pin {
            path: r"C:\Windows\explorer.exe".into(),
            arguments: arguments.map(Into::into),
            ..theirs(name)
        };
        // Saved by a version that did not read the places behind these shortcuts.
        let old = |name| Pin { id: format!("{name}-id"), pinned_in_windows: true, ..folder(name, None) };
        let mut pins = vec![Pin { hidden: true, ..old("Music") }, old("Stuff")];
        let windows = [folder("Stuff", Some(r"D:\Stuff")), folder("Music", Some(r"D:\Music"))];
        merge(&mut pins, &windows, true);
        assert_eq!(pins.iter().map(|pin| pin.id.as_str()).collect::<Vec<_>>(), ["Music-id", "Stuff-id"]);
        assert_eq!(shown(&pins), "Stuff");
        assert_eq!(pins[0].arguments.as_deref(), Some(r"D:\Music"));

        let third = Pin { shortcut: None, ..folder("Third", Some(r"D:\Third")) };
        Change::Add { pin: Box::new(third.clone()), position: None, follow: true }.apply(&mut pins);
        assert_eq!(shown(&pins), "Stuff Third");
        Change::Remove { key: pin_key(&third) }.apply(&mut pins);
        assert_eq!(shown(&pins), "Stuff");
    }

    #[test]
    fn profiles_of_one_browser_stay_separate_and_ours_show_without_following() {
        let profile =
            |name: &str| Pin { app_id: Some(format!("Chrome.{name}")), path: "C:\\chrome.exe".into(), ..theirs(name) };
        let mut pins = vec![ours("Mine")];
        merge(&mut pins, &[profile("Work"), profile("Home")], true);
        assert_eq!(shown(&pins), "Work Home Mine");
        assert_eq!(pins.iter().filter(|pin| is_shown(pin, false)).count(), 1);
    }

    #[test]
    fn the_dragged_order_follows_the_pins_and_leaves_running_apps_alone() {
        let list = |text: &str| text.split_whitespace().map(str::to_owned).collect::<Vec<_>>();
        let manual = list("a x b c");
        for (pins, expected) in
            [("c a b", "c x a b"), ("a n b c", "a n x b c"), ("a b c", "a x b c"), ("n a", "n a x b c")]
        {
            assert_eq!(follow_pin_order(&manual, &list(pins)), list(expected), "{pins}");
        }
        assert!(follow_pin_order(&[], &list("a")).is_empty());
    }
}
