//! What the dock shows and what a click does, computed from plain data.

use std::collections::HashMap;

use crate::contract::Pin;

use super::contract::{AppItem, AppWindow, AppsState, HiddenApp};
use super::identity::{self, filled, find_pin, pin_key, window_key};
use super::pins::{arrange, is_shown};

const WS_EX_TOOLWINDOW: u32 = 0x80;
const WS_EX_APPWINDOW: u32 = 0x4_0000;
const WS_EX_NOACTIVATE: u32 = 0x800_0000;

/// Desktop, taskbars, and the inner window of a Store app (its frame is listed instead).
const SHELL_CLASSES: [&str; 5] =
    ["Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow"];

/// The facts that decide whether a window gets a button.
#[derive(Debug, Clone, Default)]
pub struct Traits {
    pub visible: bool,
    /// Drawn nowhere: a suspended Store app, or a window on another virtual desktop.
    pub cloaked: bool,
    /// Inside another window, like a document in an older editor.
    pub child: bool,
    pub owned: bool,
    pub extended_style: u32,
    pub titled: bool,
    pub class: String,
}

/// Who gets a button on the Windows taskbar, checked against Windows 11 26H1 with one window per style. A tool window
/// never does, whatever else it claims (Raycast claims a lot). Only windows without a title are our own exception.
pub fn gets_button(window: &Traits) -> bool {
    let has = |style: u32| window.extended_style & style != 0;
    window.visible
        && !window.cloaked
        && !window.child
        && window.titled
        && !SHELL_CLASSES.contains(&window.class.as_str())
        && !has(WS_EX_TOOLWINDOW)
        && (has(WS_EX_APPWINDOW) || !(has(WS_EX_NOACTIVATE) || window.owned))
}

/// What an app tells the taskbar about starting it again. Browsers use it for web apps and profiles.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Relaunch {
    pub command: Option<String>,
    pub name: Option<String>,
    pub icon: Option<String>,
}

/// One window that has a button.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Window {
    pub id: isize,
    pub process: u32,
    pub path: Option<String>,
    /// The app id set on the window itself.
    pub own_id: Option<String>,
    /// The id of the Store app behind it.
    pub package: Option<String>,
    pub relaunch: Relaunch,
    pub title: String,
    pub minimised: bool,
    pub attention: bool,
    pub badge: Option<String>,
}

impl Window {
    pub fn app_id(&self) -> Option<&str> {
        filled(self.own_id.as_ref()).or_else(|| filled(self.package.as_ref()))
    }

    /// The exe, if starting it brings this app back. Store apps have to be started by their id.
    pub fn exe(&self) -> Option<&str> {
        let packaged = self.package.is_some() || self.app_id().is_some_and(identity::is_packaged_id);
        filled(self.path.as_ref()).filter(|path| !packaged && !identity::is_frame_host(path))
    }

    /// Shown until a better name is known.
    fn plain_name(&self) -> &str {
        let is_web_app = self.app_id().is_some_and(identity::is_web_app);
        match filled(self.path.as_ref()) {
            Some(path) if !is_web_app && !identity::is_host(path) => identity::file_stem(path),
            _ => &self.title,
        }
    }
}

/// One button.
#[derive(Debug, Clone)]
pub struct Group<'a> {
    pub key: String,
    pub pin: Option<&'a Pin>,
    pub windows: Vec<&'a Window>,
}

/// Pins first, then running apps in the order they appeared, then the order the user dragged them into (`manual`).
pub fn group<'a>(pins: &'a [Pin], follow: bool, windows: &'a [Window], manual: &[String]) -> Vec<Group<'a>> {
    let shown: Vec<&Pin> = pins.iter().filter(|pin| is_shown(pin, follow)).collect();
    let mut groups: Vec<Group> = Vec::new();
    let mut index = HashMap::new();
    for &pin in &shown {
        let key = pin_key(pin);
        if index.insert(key.clone(), groups.len()).is_none() {
            groups.push(Group { key, pin: Some(pin), windows: Vec::new() });
        } else {
            // The same app twice: the first pin has the button.
            index.insert(key.clone(), groups.iter().position(|g| g.key == key).unwrap_or(0));
        }
    }
    for window in windows {
        let key = match find_pin(&shown, window.app_id(), filled(window.path.as_ref())) {
            Some(pin) => pin_key(shown[pin]),
            None => window_key(window),
        };
        let at = *index.entry(key.clone()).or_insert_with(|| {
            groups.push(Group { key, pin: None, windows: Vec::new() });
            groups.len() - 1
        });
        groups[at].windows.push(window);
    }
    arrange(groups, |group| group.key.clone(), manual)
}

/// The app at a position, counted from 0, in the order the page shows them (`seen`). What it has not shown yet comes last.
pub fn numbered<'a>(seen: &'a [String], groups: &'a [Group], index: usize) -> Option<&'a str> {
    let there = seen.iter().filter(|key| groups.iter().any(|group| group.key == **key));
    let new = groups.iter().map(|group| &group.key).filter(|key| !seen.contains(key));
    there.chain(new).nth(index).map(String::as_str)
}

/// Pinned in Windows, hidden here.
pub fn hidden_pins(pins: &[Pin], follow: bool) -> impl Iterator<Item = &Pin> {
    pins.iter().filter(move |pin| follow && pin.hidden && pin.pinned_in_windows && !is_shown(pin, follow))
}

/// The window in front of all others, as far as it matters here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Front {
    /// In our list. A dialog counts as the window it belongs to.
    Listed(isize),
    /// Nothing (focus is moving) or one of SuperBar's own windows.
    Ours,
    /// The desktop, Start, another part of Windows.
    Other,
}

/// Using the dock must not take the active mark away, or a click could never minimise the window it belongs to.
pub fn active_window(current: Option<isize>, front: Front, windows: &[Window]) -> Option<isize> {
    match front {
        Front::Listed(window) => Some(window),
        Front::Ours => current.filter(|id| windows.iter().any(|w| w.id == *id && !w.minimised)),
        Front::Other => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Click {
    Launch,
    Focus(isize),
    Minimise(isize),
}

pub fn click(windows: &[&Window], active: Option<isize>) -> Click {
    match windows {
        [] => Click::Launch,
        [only] if active == Some(only.id) && !only.minimised => Click::Minimise(only.id),
        [only] => Click::Focus(only.id),
        several => {
            let next = several.iter().position(|w| active == Some(w.id)).map_or(0, |at| (at + 1) % several.len());
            Click::Focus(several[next].id)
        }
    }
}

/// Several windows, one badge: that of the active window, else the first one there is.
fn badge(windows: &[&Window], active: Option<isize>) -> Option<String> {
    let of_active = windows.iter().find(|w| active == Some(w.id)).and_then(|w| w.badge.clone());
    of_active.or_else(|| windows.iter().find_map(|w| w.badge.clone()))
}

/// Name and icon, once they have been looked up.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Look {
    pub name: Option<String>,
    pub icon: Option<String>,
    /// The file or the Store app behind a pin is gone.
    pub missing: bool,
    /// The app's own window was the only source, so the icon may change or come later.
    pub from_window: bool,
}

pub fn state(
    pins: &[Pin],
    follow: bool,
    groups: &[Group],
    active: Option<isize>,
    look: impl Fn(&str) -> Look,
) -> AppsState {
    let items = groups
        .iter()
        .map(|group| {
            let look = look(&group.key);
            let first = group.windows.first();
            let name = group
                .pin
                .map(|pin| pin.name.clone())
                .filter(|name| !name.trim().is_empty())
                .or(look.name)
                .or_else(|| first.map(|window| window.plain_name().to_owned()))
                .or_else(|| group.pin.map(|pin| identity::file_stem(&pin.path).to_owned()))
                .unwrap_or_default();
            let file = match group.pin {
                Some(pin) => Some(pin.path.as_str()),
                None => first.and_then(|window| window.exe()),
            };
            AppItem {
                key: group.key.clone(),
                name,
                icon: look.icon,
                pinned: group.pin.is_some(),
                windows: group
                    .windows
                    .iter()
                    .map(|window| AppWindow {
                        // Window handles fit into 32 bits, on 64-bit Windows too.
                        id: window.id as u32,
                        title: window.title.clone(),
                        active: active == Some(window.id),
                        minimised: window.minimised,
                        attention: window.attention,
                    })
                    .collect(),
                badge: badge(&group.windows, active),
                missing: group.pin.is_some() && look.missing,
                has_file: file
                    .is_some_and(|path| identity::is_full_path(&identity::expand(path)) && identity::is_exe(path)),
            }
        })
        .collect();
    let mut hidden: Vec<HiddenApp> = Vec::new();
    for pin in hidden_pins(pins, follow) {
        let key = pin_key(pin);
        // The same app twice: once is enough, and no more when its other pin is on the dock.
        let on_dock = groups.iter().any(|group| group.pin.is_some() && group.key == key);
        if !on_dock && hidden.iter().all(|known| known.key != key) {
            hidden.push(HiddenApp { name: pin.name.clone(), icon: look(&key).icon, key });
        }
    }
    AppsState { items, hidden }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn normal() -> Traits {
        Traits { visible: true, titled: true, class: "Notepad".into(), ..Traits::default() }
    }

    #[test]
    fn ordinary_windows_get_a_button_and_helpers_do_not() {
        assert!(gets_button(&normal()));
        for (reason, window) in [
            ("tool window", Traits { extended_style: WS_EX_TOOLWINDOW, ..normal() }),
            ("tool window all the same", Traits { extended_style: WS_EX_TOOLWINDOW | WS_EX_APPWINDOW, ..normal() }),
            ("never active", Traits { extended_style: WS_EX_NOACTIVATE, ..normal() }),
            ("owned", Traits { owned: true, ..normal() }),
            ("cloaked", Traits { cloaked: true, ..normal() }),
            ("inside another", Traits { child: true, extended_style: WS_EX_APPWINDOW, ..normal() }),
            ("hidden", Traits { visible: false, ..normal() }),
            ("no title", Traits { titled: false, ..normal() }),
            ("desktop", Traits { class: "Progman".into(), ..normal() }),
            ("taskbar", Traits { class: "Shell_TrayWnd".into(), extended_style: WS_EX_APPWINDOW, ..normal() }),
        ] {
            assert!(!gets_button(&window), "{reason}");
        }
        let forced = Traits { extended_style: WS_EX_APPWINDOW | WS_EX_NOACTIVATE, owned: true, ..normal() };
        assert!(gets_button(&forced));
    }

    fn window(id: isize, path: &str, app_id: Option<&str>) -> Window {
        Window {
            id,
            path: Some(path.into()),
            own_id: app_id.map(Into::into),
            title: format!("title {id}"),
            ..Window::default()
        }
    }

    fn pin(path: &str, app_id: Option<&str>) -> Pin {
        Pin { path: path.into(), app_id: app_id.map(Into::into), pinned_here: true, ..Pin::default() }
    }

    fn summary(groups: &[Group]) -> Vec<(String, Vec<isize>)> {
        groups.iter().map(|g| (g.key.clone(), g.windows.iter().map(|w| w.id).collect())).collect()
    }

    #[test]
    fn windows_are_grouped_behind_their_pins() {
        let pins = [pin("C:\\a.exe", None), pin("C:\\b.exe", Some("B"))];
        let windows = [
            window(1, "C:\\new.exe", None),
            window(2, "C:\\A.EXE", None),
            window(3, "C:\\b.exe", Some("b")),
            window(4, "C:\\new.exe", None),
            window(5, "C:\\new.exe", Some("New.Web")),
        ];
        let expected = [
            ("c:\\a.exe".to_owned(), vec![2]),
            ("aumid:b".to_owned(), vec![3]),
            ("c:\\new.exe".to_owned(), vec![1, 4]),
            ("aumid:new.web".to_owned(), vec![5]),
        ];
        assert_eq!(summary(&group(&pins, true, &windows, &[])), expected);
        // Dragged: the web app first, the rest as named, what is new at the end.
        let manual = ["aumid:new.web".to_owned(), "aumid:b".to_owned(), "c:\\a.exe".to_owned()];
        let keys: Vec<_> = group(&pins, true, &windows, &manual).into_iter().map(|g| g.key).collect();
        assert_eq!(keys, ["aumid:new.web", "aumid:b", "c:\\a.exe", "c:\\new.exe"]);
    }

    #[test]
    fn the_same_pin_twice_is_one_button() {
        let pins = [pin("C:\\a.exe", None), pin("C:\\b.exe", None), pin("c:\\A.exe", None)];
        let windows = [window(1, "C:\\a.exe", None)];
        let groups = group(&pins, true, &windows, &[]);
        assert_eq!(summary(&groups), [("c:\\a.exe".to_owned(), vec![1]), ("c:\\b.exe".to_owned(), vec![])]);
    }

    #[test]
    fn a_hidden_pin_is_listed_apart_and_its_running_app_still_shows() {
        let pins = [Pin {
            pinned_here: false,
            pinned_in_windows: true,
            hidden: true,
            name: "A".into(),
            ..pin("C:\\a.exe", None)
        }];
        let windows = [window(1, "C:\\a.exe", None)];
        let groups = group(&pins, true, &windows, &[]);
        let state = state(&pins, true, &groups, None, |_| Look::default());
        assert!(!state.items[0].pinned);
        assert_eq!(state.hidden.iter().map(|h| h.key.as_str()).collect::<Vec<_>>(), ["c:\\a.exe"]);
        assert_eq!(hidden_pins(&pins, false).count(), 0);
    }

    #[test]
    fn pins_of_one_exe_have_keys_of_their_own() {
        let folder = |arguments: &str| Pin {
            arguments: Some(arguments.into()),
            pinned_in_windows: true,
            pinned_here: false,
            ..pin("C:\\Windows\\explorer.exe", None)
        };
        let mut pins = vec![folder("D:\\A"), folder("D:\\B"), folder("D:\\B")];
        let windows = [window(1, "C:\\Windows\\explorer.exe", None)];
        let (a, b) = ("c:\\windows\\explorer.exe|D:\\A".to_owned(), "c:\\windows\\explorer.exe|D:\\B".to_owned());
        let expected = [(a.clone(), vec![]), (b.clone(), vec![]), ("c:\\windows\\explorer.exe".to_owned(), vec![1])];
        assert_eq!(summary(&group(&pins, true, &windows, &[])), expected);
        let hidden = |pins: &[Pin]| {
            let state = state(pins, true, &group(pins, true, &windows, &[]), None, |_| Look::default());
            state.hidden.into_iter().map(|app| app.key).collect::<Vec<_>>()
        };
        pins.iter_mut().for_each(|pin| pin.hidden = true);
        assert_eq!(hidden(&pins), [a.clone(), b]);
        pins[1].hidden = false;
        assert_eq!(hidden(&pins), [a]);
    }

    #[test]
    fn a_click_launches_focuses_minimises_or_cycles() {
        let (a, b, c) = (window(1, "x", None), window(2, "x", None), window(3, "x", None));
        assert_eq!(click(&[], None), Click::Launch);
        assert_eq!(click(&[&a], None), Click::Focus(1));
        assert_eq!(click(&[&a], Some(1)), Click::Minimise(1));
        let away = Window { minimised: true, ..a.clone() };
        assert_eq!(click(&[&away], Some(1)), Click::Focus(1));
        assert_eq!(click(&[&a, &b, &c], None), Click::Focus(1));
        assert_eq!(click(&[&a, &b, &c], Some(1)), Click::Focus(2));
        assert_eq!(click(&[&a, &b, &c], Some(3)), Click::Focus(1));
    }

    #[test]
    fn using_the_dock_keeps_the_active_window() {
        let windows = [window(1, "x", None), Window { minimised: true, ..window(2, "x", None) }];
        assert_eq!(active_window(Some(1), Front::Listed(2), &windows), Some(2));
        assert_eq!(active_window(Some(1), Front::Ours, &windows), Some(1));
        assert_eq!(active_window(Some(2), Front::Ours, &windows), None);
        assert_eq!(active_window(Some(9), Front::Ours, &windows), None);
        assert_eq!(active_window(Some(1), Front::Other, &windows), None);
    }

    #[test]
    fn a_group_shows_the_badge_of_its_active_window_first() {
        let (a, mut b) = (Window { badge: Some("one".into()), ..window(1, "x", None) }, window(2, "x", None));
        assert_eq!(badge(&[&b, &a], Some(2)).as_deref(), Some("one"));
        b.badge = Some("two".into());
        assert_eq!(badge(&[&a, &b], Some(2)).as_deref(), Some("two"));
        assert_eq!(badge(&[&a, &b], None).as_deref(), Some("one"));
        assert_eq!(badge(&[], None), None);
    }

    #[test]
    fn names_get_better_as_more_is_known() {
        let store = Window {
            package: Some("Pkg!App".into()),
            title: "Photos".into(),
            ..window(1, "C:\\Windows\\System32\\ApplicationFrameHost.exe", None)
        };
        let java = Window { title: "My Tool".into(), ..window(2, "C:\\jdk\\bin\\javaw.exe", None) };
        let windows = [store, java, window(3, "C:\\Code\\Code.exe", None)];
        let groups = group(&[], true, &windows, &[]);
        let before = state(&[], true, &groups, Some(3), |_| Look::default());
        let names: Vec<_> = before.items.iter().map(|item| item.name.as_str()).collect();
        assert_eq!(names, ["Photos", "My Tool", "Code"]);
        assert_eq!(before.items.iter().map(|item| item.has_file).collect::<Vec<_>>(), [false, true, true]);
        assert!(before.items[2].windows[0].active);
        let known = Look { name: Some("Visual Studio Code".into()), icon: Some("apps/1".into()), ..Look::default() };
        let after = state(&[], true, &groups, None, |_| known.clone());
        assert_eq!(
            (after.items[2].name.as_str(), after.items[2].icon.as_deref()),
            ("Visual Studio Code", Some("apps/1"))
        );
    }

    #[test]
    fn attention_and_minimised_reach_the_ui_per_window() {
        let windows =
            [Window { attention: true, minimised: true, ..window(7, "C:\\a.exe", None) }, window(8, "C:\\a.exe", None)];
        let state = state(&[], true, &group(&[], true, &windows, &[]), Some(8), |_| Look::default());
        let flags: Vec<_> = state.items[0].windows.iter().map(|w| (w.id, w.active, w.minimised, w.attention)).collect();
        assert_eq!(flags, [(7, false, true, true), (8, true, false, false)]);
    }

    #[test]
    fn a_number_counts_what_is_seen() {
        let pins = [pin("C:\\a.exe", None), pin("C:\\b.exe", None)];
        let windows = [window(1, "C:\\run.exe", None), window(2, "C:\\new.exe", None)];
        let groups = group(&pins, false, &windows, &[]);
        let all = |seen: &[&str]| {
            let seen: Vec<String> = seen.iter().map(|key| (*key).to_owned()).collect();
            (0..6).map_while(|index| numbered(&seen, &groups, index).map(str::to_owned)).collect::<Vec<_>>()
        };
        let (a, b, run, new) = ("c:\\a.exe", "c:\\b.exe", "c:\\run.exe", "c:\\new.exe");
        assert_eq!(all(&[]), [a, b, run, new], "before the page said anything");
        // No room for b: it is behind "+N", after everything in the row.
        assert_eq!(all(&[a, run, new, b]), [a, run, new, b]);
        assert_eq!(all(&[b, a, run]), [b, a, run, new], "just opened");
        assert_eq!(all(&[a, "c:\\closed.exe", b, run, new]), [a, b, run, new], "just closed");
    }
}
