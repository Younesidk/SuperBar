//! What SuperBar's two pages may open, and what happens when a browser process behind them dies. Without the second
//! part a crash would leave a PC with neither a dock nor a taskbar.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, Url, WebviewWindow, Wry};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE, ICoreWebView2_19,
};
use webview2_com::ProcessFailedEventHandler;
use windows::core::Interface;

use crate::app::App;
use crate::dock;

/// What every page starts with. Both windows must say the same, because they share one browser.
/// - The disabled features are what Tauri sets by itself.
/// - Coloured subpixels leave fringes on a see-through window, so all text is smoothed in grey.
/// - SuperBar's pages load nothing from the network. The part of the browser that would do it does not need a process of
///   its own; that saves 4 MB.
pub const BROWSER_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    " --disable-lcd-text",
    " --enable-features=NetworkServiceInProcess2"
);

/// Given to the new process when SuperBar restarts because its browser died.
pub const RECOVERED_ARG: &str = "--recovered";

/// The CSP says what a page may load, but not where it may go, and an address can carry anything out of the PC.
fn may_open(url: &Url, dev_server: Option<&Url>) -> bool {
    url.scheme() == "http" && url.host_str() == Some("tauri.localhost") && url.port().is_none()
        || dev_server.is_some_and(|dev| dev.origin() == url.origin())
}

/// For `on_navigation`: a page only ever goes to SuperBar's own pages.
pub fn only_own_pages(app: &AppHandle<Wry>) -> impl Fn(&Url) -> bool + Send + 'static {
    let dev_server = if tauri::is_dev() { app.config().build.dev_url.clone() } else { None };
    move |url| {
        let allowed = may_open(url, dev_server.as_ref());
        if !allowed {
            log::warn!("a page wanted to leave SuperBar; stopped");
        }
        allowed
    }
}

/// While nobody uses a page, its browser drops the pictures and buffers it keeps for the next opening. Otherwise it
/// holds on to about 130 MB of them after a few openings.
/// The price is an opening that starts up to 50 ms later after a rest.
pub fn save_memory(app: &AppHandle<Wry>, label: &str, save: bool) {
    let Some(window) = app.get_webview_window(label) else { return };
    let level =
        if save { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
    let _ = window.with_webview(move |webview| {
        // SAFETY: called by Tauri on the UI thread, where the controller lives.
        let result = unsafe {
            webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_19>())
                .and_then(|core| core.SetMemoryUsageTargetLevel(level))
        };
        if let Err(e) = result {
            log::debug!("this WebView2 cannot save memory: {e}");
        }
    });
}

// ----- Crashes -----------------------------------------------------------------------------------------------------

/// More than this many crashes within `CRASH_WINDOW`, and starting over does not help.
const MAX_CRASHES: usize = 3;
const CRASH_WINDOW: Duration = Duration::from_secs(60);
/// Windows repeats every few seconds that a page does not react. One report is normal on a busy PC.
const MAX_FROZEN: usize = 3;
const FROZEN_WINDOW: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Failure {
    Page,
    Frozen,
    Browser,
    /// The GPU process and the like. WebView2 starts those again by itself.
    Helper,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Remedy {
    Nothing,
    Reload,
    /// Nothing can be done with the windows of a dead browser.
    Restart,
    GiveUp,
}

fn failure_of(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> Failure {
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => Failure::Page,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => Failure::Frozen,
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => Failure::Browser,
        _ => Failure::Helper,
    }
}

/// What has gone wrong with one window lately.
#[derive(Default)]
struct Health {
    crashes: Vec<Instant>,
    frozen: Vec<Instant>,
}

impl Health {
    /// `recovering`: this process was itself started because of a dead browser, a moment ago.
    fn remedy(&mut self, failure: Failure, now: Instant, recovering: bool) -> Remedy {
        match failure {
            Failure::Helper => return Remedy::Nothing,
            Failure::Browser => return if recovering { Remedy::GiveUp } else { Remedy::Restart },
            Failure::Frozen => {
                self.frozen.retain(|then| now - *then < FROZEN_WINDOW);
                self.frozen.push(now);
                if self.frozen.len() < MAX_FROZEN {
                    return Remedy::Nothing;
                }
            }
            Failure::Page => {}
        }
        self.frozen.clear();
        self.crashes.retain(|then| now - *then < CRASH_WINDOW);
        self.crashes.push(now);
        if self.crashes.len() > MAX_CRASHES { Remedy::GiveUp } else { Remedy::Reload }
    }
}

fn is_recovering() -> bool {
    static STARTED: OnceLock<(bool, Instant)> = OnceLock::new();
    let (recovered, since) = STARTED.get_or_init(|| (std::env::args().any(|arg| arg == RECOVERED_ARG), Instant::now()));
    *recovered && since.elapsed() < CRASH_WINDOW
}

/// Acts when the page in this window, or the browser behind it, dies.
pub fn watch(window: &WebviewWindow<Wry>) {
    is_recovering();
    let (app, label) = (window.app_handle().clone(), window.label().to_owned());
    let watched = window.with_webview(move |webview| {
        let mut health = Health::default();
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
            if let Some(args) = args {
                // SAFETY: `kind` outlives the call.
                unsafe { args.ProcessFailedKind(&mut kind) }?;
            }
            let failure = failure_of(kind);
            let remedy = health.remedy(failure, Instant::now(), is_recovering());
            log::error!("the browser behind '{label}' has a problem: {failure:?} (kind {}) -> {remedy:?}", kind.0);
            act(&app, &label, remedy);
            Ok(())
        }));
        // SAFETY: called by Tauri on the UI thread, where the controller lives. The handler stays for the life of the
        // webview.
        let added =
            unsafe { webview.controller().CoreWebView2().and_then(|page| page.add_ProcessFailed(&handler, &mut 0)) };
        if let Err(e) = added {
            log::error!("a crash of the page will not be noticed: {}", e.code());
        }
    });
    if let Err(e) = watched {
        log::error!("a crash of the page will not be noticed: {e}");
    }
}

fn act(app: &AppHandle<Wry>, label: &str, remedy: Remedy) {
    let state = app.state::<App>();
    if remedy != Remedy::Nothing && (label == dock::LABEL || remedy == Remedy::Restart) {
        // First of all the taskbar comes back. The dock takes over again when its page has painted.
        state.shell.run(|shell| shell.dock_lost());
        state.islands.dock_lost();
    }
    let window = app.get_webview_window(label);
    match remedy {
        Remedy::Nothing => {}
        // On another thread, so that it reaches the browser after this event and not in the middle of it.
        Remedy::Reload => drop(std::thread::spawn(move || {
            if let Some(Err(e)) = window.map(|window| window.reload()) {
                log::error!("the page could not be loaded again: {e}");
            }
        })),
        Remedy::Restart => state.restart(),
        Remedy::GiveUp if label == dock::LABEL => state.give_up(),
        Remedy::GiveUp => {
            let _ = window.map(|window| window.destroy());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_can_only_open_our_own_pages() {
        let open = |url: &str| may_open(&Url::parse(url).unwrap(), None);
        assert!(open("http://tauri.localhost/index.html"));
        assert!(open("http://tauri.localhost/control.html#updates"));
        for url in [
            "https://example.com/?data=1",
            "http://tauri.localhost.example.com/",
            "http://tauri.localhost@example.com/",
            "http://tauri.localhost:8080/",
            "http://localhost:5317/index.html",
            "file:///C:/Windows/win.ini",
            "data:text/html,x",
            "about:blank",
            "ms-settings:display",
        ] {
            assert!(!open(url), "{url}");
        }
        let dev = Url::parse("http://localhost:5317").unwrap();
        assert!(may_open(&Url::parse("http://localhost:5317/index.html").unwrap(), Some(&dev)));
        assert!(!may_open(&Url::parse("http://localhost:5318/").unwrap(), Some(&dev)));
    }

    #[test]
    fn a_page_that_crashes_is_loaded_again_but_not_for_ever() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let mut health = Health::default();
        let mut crash = |seconds| health.remedy(Failure::Page, at(seconds), false);
        assert_eq!(
            [crash(0), crash(1), crash(2), crash(3)],
            [Remedy::Reload, Remedy::Reload, Remedy::Reload, Remedy::GiveUp]
        );
        // One crash a day is not a pattern.
        assert_eq!([crash(1000), crash(2000), crash(3000), crash(4000)], [Remedy::Reload; 4]);
    }

    #[test]
    fn a_page_that_is_slow_once_is_left_alone() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let mut health = Health::default();
        let mut frozen = |seconds| health.remedy(Failure::Frozen, at(seconds), false);
        assert_eq!([frozen(0), frozen(100), frozen(200)], [Remedy::Nothing; 3]);
        assert_eq!([frozen(300), frozen(305), frozen(310)], [Remedy::Nothing, Remedy::Nothing, Remedy::Reload]);
        assert_eq!(frozen(315), Remedy::Nothing, "counts from the start again");
    }

    #[test]
    fn a_dead_browser_means_one_restart() {
        let now = Instant::now();
        assert_eq!(Health::default().remedy(Failure::Browser, now, false), Remedy::Restart);
        assert_eq!(Health::default().remedy(Failure::Browser, now, true), Remedy::GiveUp);
        assert_eq!(Health::default().remedy(Failure::Helper, now, false), Remedy::Nothing);
    }
}
