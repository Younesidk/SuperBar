//! Reserving a strip at the bottom edge, so maximised windows stop above the dock.
//!
//! The app bar belongs to the hidden shell window, not to the dock window: the dock is far taller than the strip.

use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::UI::Shell::{
    ABE_BOTTOM, ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, ABN_FULLSCREENAPP, ABN_POSCHANGED, APPBARDATA,
    SHAppBarMessage,
};

use super::monitor::Monitor;

pub const POSITION_CHANGED: u32 = ABN_POSCHANGED;
pub const FULLSCREEN: u32 = ABN_FULLSCREENAPP;

pub struct AppBar {
    window: HWND,
    message: u32,
    registered: bool,
    /// The last answer of the shell and what we made of it, to notice when nothing changed.
    last: Option<(RECT, RECT)>,
}

impl AppBar {
    pub fn new(window: HWND, message: u32) -> Self {
        Self { window, message, registered: false, last: None }
    }

    fn data(&self) -> APPBARDATA {
        APPBARDATA {
            cbSize: size_of::<APPBARDATA>() as u32,
            hWnd: self.window,
            uCallbackMessage: self.message,
            uEdge: ABE_BOTTOM,
            ..Default::default()
        }
    }

    fn send(&self, message: u32, data: &mut APPBARDATA) -> usize {
        // SAFETY: `data` is a valid, sized APPBARDATA for the whole call.
        unsafe { SHAppBarMessage(message, data) }
    }

    /// Returns the bottom edge for the dock, in physical pixels. A thickness of 0 reserves nothing but stays
    /// registered, because the shell only reports fullscreen apps to registered bars.
    pub fn place(&mut self, monitor: &Monitor, thickness: i32, owns_edge: bool, verify: bool) -> i32 {
        if !self.registered {
            let mut data = self.data();
            self.registered = self.send(ABM_NEW, &mut data) != 0;
            self.last = None;
            if !self.registered {
                log::warn!("the shell refused the app bar; no space is reserved");
                return monitor.bounds.bottom;
            }
        }
        let proposed = RECT { top: monitor.bounds.bottom - thickness, ..monitor.bounds };
        let mut data = self.data();
        data.rc = proposed;
        self.send(ABM_QUERYPOS, &mut data);
        let answer = data.rc;
        let placed = resolve(proposed, answer, thickness, owns_edge);
        if verify && self.last == Some((answer, placed)) {
            return placed.bottom;
        }
        self.last = Some((answer, placed));
        data.rc = placed;
        self.send(ABM_SETPOS, &mut data);
        placed.bottom
    }

    pub fn remove(&mut self) {
        if self.registered {
            let mut data = self.data();
            self.send(ABM_REMOVE, &mut data);
            self.registered = false;
        }
    }

    /// Explorer restarted and knows nothing about us any more.
    pub fn forget(&mut self) {
        self.remove();
        self.last = None;
    }
}

/// With the Windows taskbar hidden the edge is ours, whatever the shell says: it keeps reporting the old strip as
/// taken for a moment after the switch to auto-hide, and the dock would float above a gap. Otherwise the dock
/// stacks on top of whatever is there.
fn resolve(proposed: RECT, answer: RECT, thickness: i32, owns_edge: bool) -> RECT {
    if owns_edge {
        return proposed;
    }
    RECT { left: proposed.left, right: proposed.right, top: answer.bottom - thickness, bottom: answer.bottom }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROPOSED: RECT = RECT { left: 0, top: 1004, right: 1920, bottom: 1080 };
    const ABOVE_TASKBAR: RECT = RECT { left: 0, top: 1004, right: 1920, bottom: 1032 };

    #[test]
    fn the_edge_is_ours_while_the_taskbar_is_hidden() {
        assert_eq!(resolve(PROPOSED, ABOVE_TASKBAR, 76, true), PROPOSED);
    }

    #[test]
    fn otherwise_the_dock_stacks_above_the_taskbar_with_its_full_height() {
        let placed = resolve(PROPOSED, ABOVE_TASKBAR, 76, false);
        assert_eq!((placed.top, placed.bottom), (956, 1032));
        assert_eq!(resolve(PROPOSED, PROPOSED, 76, false), PROPOSED);
    }
}
