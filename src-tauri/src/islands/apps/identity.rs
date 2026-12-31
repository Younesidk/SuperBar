//! Which app is it, and how is it started? Pure rules, the same ones the Windows taskbar follows: an explicit app id
//! (AppUserModelID) decides when both sides have one, otherwise the exe does.

use crate::contract::Pin;

use super::rules::Window;

pub const APPS_FOLDER: &str = r"shell:AppsFolder\";

/// Every Store app runs its window in this process. It says nothing about the app and cannot be started.
const FRAME_HOST: &str = "applicationframehost.exe";

/// Programs that run somebody else's app: their own icon and name would be the wrong ones.
const HOSTS: [&str; 9] = [
    "java.exe",
    "javaw.exe",
    "python.exe",
    "pythonw.exe",
    "mmc.exe",
    "mshta.exe",
    "wscript.exe",
    "rundll32.exe",
    "electron.exe",
];

/// `None` for an empty text as well: imported settings have both.
pub fn filled(text: Option<&String>) -> Option<&str> {
    text.map(|t| t.trim()).filter(|t| !t.is_empty())
}

pub fn apps_folder_path(app_id: &str) -> String {
    format!("{APPS_FOLDER}{app_id}")
}

/// The app id in a `shell:AppsFolder\...` path.
pub fn apps_folder_id(path: &str) -> Option<&str> {
    let start = path.get(..APPS_FOLDER.len())?;
    let id = &path[APPS_FOLDER.len()..];
    (start.eq_ignore_ascii_case(APPS_FOLDER) && !id.is_empty()).then_some(id)
}

/// Packaged apps have ids like `PackageFamily!App`. Nobody else uses the `!`.
pub fn is_packaged_id(app_id: &str) -> bool {
    app_id.contains('!')
}

pub fn file_name(path: &str) -> &str {
    path.rsplit(['\\', '/']).next().unwrap_or(path)
}

pub fn file_stem(path: &str) -> &str {
    let name = file_name(path);
    name.rsplit_once('.').map_or(name, |(stem, _)| if stem.is_empty() { name } else { stem })
}

fn parent(path: &str) -> &str {
    path.rfind('\\').map_or("", |end| &path[..end])
}

pub fn is_frame_host(path: &str) -> bool {
    file_name(path).eq_ignore_ascii_case(FRAME_HOST)
}

pub fn is_host(path: &str) -> bool {
    is_frame_host(path) || HOSTS.iter().any(|host| file_name(path).eq_ignore_ascii_case(host))
}

/// A web app installed from a Chromium browser. It runs in the browser's exe, under its own id.
pub fn is_web_app(app_id: &str) -> bool {
    app_id.contains("_crx_")
}

/// `C:\...` or `\\server\...`.
pub fn is_full_path(path: &str) -> bool {
    let bytes = path.as_bytes();
    path.starts_with(r"\\") || (bytes.len() > 3 && bytes[0].is_ascii_alphabetic() && &bytes[1..3] == br":\")
}

pub fn is_exe(path: &str) -> bool {
    let end = path.len().saturating_sub(4);
    path.get(end..).is_some_and(|end| end.eq_ignore_ascii_case(".exe"))
}

/// Replaces `%NAME%` with the environment variable. Unknown names stay as they are.
pub fn expand(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('%') {
        let Some(length) = rest[start + 1..].find('%') else { break };
        let name = &rest[start + 1..start + 1 + length];
        result.push_str(&rest[..start]);
        match std::env::var(name) {
            Ok(value) if !name.is_empty() => {
                result.push_str(&value);
                rest = &rest[start + length + 2..];
            }
            // The second `%` may be the start of a real name.
            _ => {
                result.push_str(&rest[start..start + 1 + length]);
                rest = &rest[start + 1 + length..];
            }
        }
    }
    result + rest
}

fn normalised(path: &str) -> String {
    expand(path).trim().trim_matches('"').replace('/', r"\").to_lowercase()
}

pub fn same_path(a: &str, b: &str) -> bool {
    !a.is_empty() && !b.is_empty() && normalised(a) == normalised(b)
}

fn same_id(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// A pin from the Start menu's list has its id in the path as well, and pins of old versions only there.
fn id_of(pin: &Pin) -> Option<&str> {
    filled(pin.app_id.as_ref()).or(apps_folder_id(&pin.path))
}

/// Without an id the arguments count too: two folders on the dock both start `explorer.exe`. No path contains a `|`.
pub fn pin_key(pin: &Pin) -> String {
    match (id_of(pin), filled(pin.arguments.as_ref())) {
        (Some(id), _) => format!("aumid:{}", id.to_lowercase()),
        (None, Some(arguments)) => format!("{}|{arguments}", pin.path.to_lowercase()),
        (None, None) => pin.path.to_lowercase(),
    }
}

/// The key of a window that belongs to no pin.
pub fn window_key(window: &Window) -> String {
    match (window.app_id(), &window.path) {
        (Some(id), _) => format!("aumid:{}", id.to_lowercase()),
        (None, Some(path)) if !is_frame_host(path) => path.to_lowercase(),
        _ => format!("hwnd:{:x}", window.id),
    }
}

/// The value of `--processStart`, which Squirrel's `Update.exe` starts.
fn process_start(arguments: &str) -> Option<&str> {
    const FLAG: &str = "--processstart";
    let start = arguments.to_ascii_lowercase().find(FLAG)? + FLAG.len();
    let rest = &arguments[start..];
    let value = rest.strip_prefix('=').or_else(|| rest.starts_with(char::is_whitespace).then(|| rest.trim_start()))?;
    let value = match value.strip_prefix('"') {
        Some(quoted) => quoted.split('"').next(),
        None => value.split_whitespace().next(),
    };
    value.filter(|v| !v.is_empty())
}

/// Self-updating apps are started through a stub that runs the real exe from a versioned folder below it:
/// `<root>\Update.exe --processStart App.exe` or `<root>\App.exe`, and then `<root>\app-1.2.3\App.exe`.
pub fn starts_process(pin: &Pin, process: &str) -> bool {
    if apps_folder_id(&pin.path).is_some() {
        return false;
    }
    let path = normalised(&pin.path);
    let exe = filled(pin.arguments.as_ref()).and_then(process_start).unwrap_or(file_name(&path));
    let root = parent(&path);
    is_exe(exe)
        && file_name(process).eq_ignore_ascii_case(exe)
        && is_full_path(&format!(r"{root}\"))
        && normalised(process).starts_with(&format!(r"{}\", root.trim_end_matches('\\')))
}

/// A folder, or a place like "This PC". All of Explorer's windows look alike from outside, so none can be told to show
/// this one.
fn opens_a_place(pin: &Pin) -> bool {
    id_of(pin).is_none()
        && filled(pin.arguments.as_ref()).is_some()
        && file_name(&normalised(&pin.path)) == "explorer.exe"
}

/// The pin a window belongs to. An exe match does not count when both have an id and they differ: two browser profiles
/// run the same exe and are two apps.
///
/// A window does not say which arguments it was started with. So the pin without any comes first, then the only one
/// there is. With several to choose from, a button of its own is better than the wrong one.
pub fn find_pin(pins: &[&Pin], app_id: Option<&str>, path: Option<&str>) -> Option<usize> {
    let by_id = app_id.and_then(|id| pins.iter().position(|pin| id_of(pin).is_some_and(|own| same_id(own, id))));
    by_id.or_else(|| {
        // A web app runs in the exe of its browser, but is not the browser.
        let path = path.filter(|_| !app_id.is_some_and(is_web_app))?;
        let fits = |pin: &Pin| {
            (app_id.is_none() || id_of(pin).is_none())
                && (same_path(&pin.path, path) || starts_process(pin, path))
                && !opens_a_place(pin)
        };
        // `--processStart` only names the exe, and that fits.
        let is_plain = |pin: &Pin| filled(pin.arguments.as_ref()).is_none_or(|text| process_start(text).is_some());
        let fitting: Vec<usize> = (0..pins.len()).filter(|index| fits(pins[*index])).collect();
        let plain = fitting.iter().copied().find(|index| is_plain(pins[*index]));
        plain.or(if let [only] = fitting[..] { Some(only) } else { None })
    })
}

pub fn same_app(a: &Pin, b: &Pin) -> bool {
    let arguments = |pin: &Pin| filled(pin.arguments.as_ref()).map(expand);
    match (id_of(a), id_of(b)) {
        (Some(a), Some(b)) => same_id(a, b),
        _ if same_path(&a.path, &b.path) => arguments(a) == arguments(b),
        _ => starts_process(a, &b.path) || starts_process(b, &a.path),
    }
}

/// One way to start an app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    /// Carries everything: arguments, folder, app id, "run as administrator".
    Shortcut(String),
    /// A Store app, by its id.
    Package {
        app_id: String,
        arguments: Option<String>,
    },
    /// Anything in the Start menu's list, by its id. Explorer finds it.
    Listed(String),
    File {
        path: String,
        arguments: Option<String>,
        directory: Option<String>,
    },
}

/// How to start a pin: the first one that works, in this order.
pub fn pin_targets(pin: &Pin) -> Vec<Target> {
    let mut targets = Vec::new();
    let shortcut = filled(pin.shortcut.as_ref());
    let listed = apps_folder_id(&pin.path);
    let id = id_of(pin);
    let owned = |text: Option<&String>| filled(text).map(str::to_owned);
    if let Some(shortcut) = shortcut {
        targets.push(Target::Shortcut(shortcut.to_owned()));
    }
    if let Some(id) = id {
        if is_packaged_id(id) {
            targets.push(Target::Package { app_id: id.to_owned(), arguments: owned(pin.arguments.as_ref()) });
        }
        // A desktop app pinned from the Start menu's list has an id, no shortcut, and maybe arguments only the list
        // knows about.
        if is_packaged_id(id) || listed.is_some() || (shortcut.is_none() && pin.pinned_in_windows) {
            targets.push(Target::Listed(id.to_owned()));
        }
    }
    if listed.is_none() {
        targets.push(Target::File {
            path: pin.path.clone(),
            arguments: owned(pin.arguments.as_ref()),
            directory: owned(pin.working_directory.as_ref()),
        });
    }
    targets
}

/// How to start another window of a running app that is not pinned.
pub fn window_targets(window: &Window) -> Vec<Target> {
    let mut targets = Vec::new();
    // A browser says here how to open this web app or profile. Its exe alone would open the browser.
    if let Some((path, arguments)) = filled(window.relaunch.command.as_ref()).and_then(split_command) {
        targets.push(Target::File { path, arguments, directory: None });
    }
    for id in [window.app_id(), filled(window.package.as_ref())].into_iter().flatten() {
        if is_packaged_id(id) && !targets.contains(&Target::Listed(id.to_owned())) {
            targets.push(Target::Package { app_id: id.to_owned(), arguments: None });
            targets.push(Target::Listed(id.to_owned()));
        }
    }
    if let Some(path) = window.exe() {
        targets.push(Target::File { path: path.to_owned(), arguments: None, directory: None });
    }
    targets
}

/// Splits a command line into the exe and its arguments. Only full paths to an exe count.
pub fn split_command(command: &str) -> Option<(String, Option<String>)> {
    let command = command.trim();
    let (path, rest) = match command.strip_prefix('"') {
        Some(quoted) => quoted.split_once('"')?,
        // Not quoted, and the path may contain spaces: it ends at the first ".exe".
        None => command.split_at(command.to_ascii_lowercase().find(".exe")? + 4),
    };
    let rest = rest.trim();
    (is_full_path(path) && is_exe(path)).then(|| (path.to_owned(), (!rest.is_empty()).then(|| rest.to_owned())))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pin(path: &str, arguments: Option<&str>, app_id: Option<&str>) -> Pin {
        Pin {
            path: path.into(),
            arguments: arguments.map(Into::into),
            app_id: app_id.map(Into::into),
            ..Pin::default()
        }
    }

    const TERMINAL: &str = "Microsoft.WindowsTerminal_8wekyb3d8bbwe!App";

    fn pins() -> [Pin; 7] {
        [
            pin(r"C:\WINDOWS\explorer.exe", None, Some("Microsoft.Windows.Explorer")),
            pin(&apps_folder_path(TERMINAL), None, Some(TERMINAL)),
            pin(
                r"C:\Users\u\AppData\Local\Discord\Update.exe",
                Some("--processStart Discord.exe"),
                Some("com.squirrel.Discord.Discord"),
            ),
            pin(r"C:\Users\u\AppData\Local\Google\Gemini\Gemini.exe", None, Some("com.google.gemini.windows")),
            pin(r"C:\Program Files\Browser\Application\Browser.exe", None, Some("Browser")),
            pin(r"C:\Program Files\Browser\Application\proxy.exe", None, Some("Browser._crx_jfljafihf")),
            pin(r"C:\Users\u\AppData\Local\Programs\Rider\bin\rider64.exe", None, None),
        ]
    }

    fn found(app_id: Option<&str>, path: Option<&str>) -> Option<usize> {
        let pins = pins();
        find_pin(&pins.iter().collect::<Vec<_>>(), app_id, path)
    }

    #[test]
    fn windows_join_their_pin_by_id_or_by_exe() {
        assert_eq!(
            found(Some(&TERMINAL.to_lowercase()), Some(r"C:\Program Files\WindowsApps\T_1.0\WindowsTerminal.exe")),
            Some(1)
        );
        assert_eq!(found(None, Some(r"c:\users\u\appdata\local\programs\rider\BIN\RIDER64.exe")), Some(6));
        assert_eq!(found(None, Some(r"C:\Windows\explorer.exe")), Some(0));
        // An id the pin does not have: the exe still decides.
        assert_eq!(
            found(Some("JetBrains.Rider"), Some(r"C:\Users\u\AppData\Local\Programs\Rider\bin\rider64.exe")),
            Some(6)
        );
        assert_eq!(found(None, None), None);
    }

    #[test]
    fn self_updating_apps_join_the_pin_of_their_starter() {
        assert_eq!(found(None, Some(r"C:\Users\u\AppData\Local\Discord\app-1.0.9219\Discord.exe")), Some(2));
        assert_eq!(found(None, Some(r"C:\Users\u\AppData\Local\Google\Gemini\app-1.21.1\Gemini.exe")), Some(3));
        assert_eq!(found(None, Some(r"C:\Other\Discord.exe")), None);
    }

    #[test]
    fn web_apps_and_browser_profiles_stay_apart() {
        let exe = r"C:\Program Files\Browser\Application\Browser.exe";
        let browser = Some(exe);
        assert_eq!(found(Some("Browser._crx_jfljafihf"), browser), Some(5));
        assert_eq!(found(Some("Browser"), browser), Some(4));
        assert_eq!(found(Some("Browser.Profile2"), browser), None);
        // Pinned as a plain file, the browser has no id.
        let plain = pin(exe, None, None);
        assert_eq!(find_pin(&[&plain], Some("Browser"), browser), Some(0));
        assert_eq!(find_pin(&[&plain], Some("Browser._crx_jfljafihf"), browser), None);
    }

    #[test]
    fn a_window_goes_to_the_pin_without_arguments_or_to_the_only_one() {
        let explorer = r"C:\Windows\explorer.exe";
        let id = "Microsoft.Windows.Explorer";
        let (stuff, music) = (pin(explorer, Some(r"D:\Stuff"), None), pin(explorer, Some(r"D:\Music"), None));
        let (plain, known) = (pin(explorer, None, None), pin(explorer, None, Some(id)));
        assert_eq!(find_pin(&[&stuff, &music, &plain], None, Some(explorer)), Some(2));
        assert_eq!(find_pin(&[&stuff, &known], None, Some(explorer)), Some(1));
        assert_eq!(find_pin(&[&stuff, &known], Some(id), Some(explorer)), Some(1));
        // Any folder may be open in it.
        assert_eq!(find_pin(&[&stuff], None, Some(explorer)), None);
        assert_eq!(find_pin(&[&stuff, &music], Some(id), Some(explorer)), None);

        let exe = r"C:\Tools\tool.exe";
        let (one, two) = (pin(exe, Some("--profile 1"), None), pin(exe, Some("--profile 2"), None));
        assert_eq!(find_pin(&[&one], None, Some(exe)), Some(0));
        assert_eq!(find_pin(&[&one, &two], None, Some(exe)), None);
        assert_eq!(find_pin(&[&one, &two, &pin(exe, Some(" "), None)], None, Some(exe)), Some(2));
    }

    #[test]
    fn the_same_app_is_recognised_between_pins() {
        let discord = &pins()[2];
        assert!(same_app(discord, &pin(r"C:\Users\u\AppData\Local\Discord\app-1.0.9219\Discord.exe", None, None)));
        assert!(!same_app(&pins()[4], &pins()[5]));
        assert!(!same_app(discord, &pin("", None, None)));
        let folder = |arguments| pin(r"C:\Windows\explorer.exe", arguments, None);
        assert!(same_app(&folder(Some(r"D:\A")), &folder(Some(r" D:\A "))));
        assert!(!same_app(&folder(Some(r"D:\A")), &folder(Some(r"D:\B"))));
        assert!(!same_app(&folder(Some(r"D:\A")), &folder(None)));
    }

    #[test]
    fn process_start_is_read_in_every_spelling() {
        for (arguments, expected) in [
            ("--processStart Slack.exe", Some("Slack.exe")),
            ("--processStart=\"My App.exe\" --other", Some("My App.exe")),
            ("-x --PROCESSSTART   a.exe", Some("a.exe")),
            ("--processStart", None),
            ("--processStartAndWait a.exe", None),
        ] {
            assert_eq!(process_start(arguments), expected, "{arguments}");
        }
    }

    #[test]
    fn paths_are_compared_the_way_people_write_them() {
        let windows = std::env::var("SystemRoot").unwrap();
        assert!(same_path("%SystemRoot%\\notepad.exe", &format!("\"{windows}/NOTEPAD.EXE\"")));
        assert_eq!(expand("100% sure, %NOPE_NOT_SET% %"), "100% sure, %NOPE_NOT_SET% %");
        assert!(!same_path("", ""));
    }

    #[test]
    fn keys_are_the_id_or_the_path_with_its_arguments() {
        assert_eq!(pin_key(&pins()[4]), "aumid:browser");
        assert_eq!(pin_key(&pins()[6]), r"c:\users\u\appdata\local\programs\rider\bin\rider64.exe");
        // The import can bring an empty id.
        assert_eq!(pin_key(&pin("C:\\A.exe", None, Some(""))), "c:\\a.exe");
        assert_eq!(pin_key(&pin("C:\\A.exe", Some(""), None)), "c:\\a.exe");
        assert_eq!(pin_key(&pin("C:\\A.exe", Some("-X"), None)), "c:\\a.exe|-X");
        assert_eq!(pin_key(&pin("C:\\A.exe", Some("-X"), Some("A"))), "aumid:a");
        assert_eq!(pin_key(&pin(r"shell:AppsFolder\Pkg!App", None, None)), "aumid:pkg!app");
        let mut window = Window { id: 0xAB, path: Some(r"C:\X\ApplicationFrameHost.exe".into()), ..Window::default() };
        assert_eq!(window_key(&window), "hwnd:ab");
        window.package = Some("Pkg!App".into());
        assert_eq!(window_key(&window), "aumid:pkg!app");
        window.own_id = Some("Pkg.Web".into());
        assert_eq!(window_key(&window), "aumid:pkg.web");
    }

    #[test]
    fn pins_start_like_on_the_windows_taskbar() {
        assert_eq!(
            pin_targets(&pins()[1]),
            [Target::Package { app_id: TERMINAL.into(), arguments: None }, Target::Listed(TERMINAL.into())]
        );
        let with_shortcut =
            Pin { shortcut: Some(r"C:\Pinned\a.lnk".into()), ..pin(r"C:\a.exe", Some("-x"), Some("A")) };
        assert_eq!(
            pin_targets(&with_shortcut),
            [
                Target::Shortcut(r"C:\Pinned\a.lnk".into()),
                Target::File { path: r"C:\a.exe".into(), arguments: Some("-x".into()), directory: None }
            ]
        );
        let from_start_menu = Pin { pinned_in_windows: true, ..pins()[0].clone() };
        assert_eq!(pin_targets(&from_start_menu)[0], Target::Listed("Microsoft.Windows.Explorer".into()));
        assert_eq!(
            pin_targets(&pins()[6]),
            [Target::File { path: pins()[6].path.clone(), arguments: None, directory: None }]
        );
    }

    #[test]
    fn a_web_app_opens_itself_and_not_its_browser() {
        let mut window = Window { path: Some(r"C:\B\browser.exe".into()), ..Window::default() };
        window.own_id = Some("B._crx_abc".into());
        window.relaunch.command = Some(r#""C:\B\proxy.exe" --app-id=abc"#.into());
        assert_eq!(
            window_targets(&window)[0],
            Target::File { path: r"C:\B\proxy.exe".into(), arguments: Some("--app-id=abc".into()), directory: None }
        );
    }

    #[test]
    fn command_lines_are_split_carefully() {
        assert_eq!(split_command(r"C:\My Apps\a.exe -x y"), Some((r"C:\My Apps\a.exe".into(), Some("-x y".into()))));
        assert_eq!(split_command(r#""C:\a b\c.exe""#), Some((r"C:\a b\c.exe".into(), None)));
        assert_eq!(split_command("calc.exe"), None);
        assert_eq!(split_command("\"C:\\never closed.exe"), None);
        assert_eq!(split_command(""), None);
    }
}
