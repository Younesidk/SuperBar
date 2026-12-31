//! The monitor the dock lives on: the one with the Windows taskbar, which is always the primary one.

use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromPoint,
    MonitorFromWindow,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetWindowRect, GetWindowThreadProcessId};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Monitor {
    /// The whole monitor in physical pixels. Never the work area: that one already excludes the dock.
    pub bounds: RECT,
    /// Physical pixels per CSS pixel of the dock: what Windows uses here, times the size the user chose.
    pub scale: f64,
    handle: isize,
}

impl Monitor {
    pub fn primary() -> Self {
        // SAFETY: a pure lookup that always finds the primary monitor.
        Self::from_handle(unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) })
    }

    fn from_handle(handle: HMONITOR) -> Self {
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let (mut dpi, mut dpi_y) = (96, 96);
        // SAFETY: every out pointer lives until the calls return, and `cbSize` is set.
        unsafe {
            if !GetMonitorInfoW(handle, &mut info).as_bool() {
                // Happens for a moment while displays are being switched. A sane guess beats a zero-sized dock.
                log::warn!("the monitor could not be read");
                info.rcMonitor = RECT { left: 0, top: 0, right: 1920, bottom: 1080 };
            }
            let _ = GetDpiForMonitor(handle, MDT_EFFECTIVE_DPI, &mut dpi, &mut dpi_y);
        }
        Self { bounds: info.rcMonitor, scale: f64::from(dpi.max(48)) / 96.0, handle: handle.0 as isize }
    }

    /// The same monitor for a dock drawn `zoom` times as large.
    pub fn zoomed(self, zoom: f64) -> Self {
        Self { scale: self.scale * zoom, ..self }
    }

    pub fn width(&self) -> i32 {
        self.bounds.right - self.bounds.left
    }

    pub fn height(&self) -> i32 {
        self.bounds.bottom - self.bounds.top
    }

    pub fn to_pixels(self, css: f64) -> i32 {
        (css * self.scale).round() as i32
    }

    /// True for a window that covers this whole monitor and is neither the desktop nor ours. Maximised windows stop
    /// at the dock, so they do not count.
    pub fn is_covered_by(&self, window: HWND) -> bool {
        if window.is_invalid() {
            return false;
        }
        let mut class = [0u16; 32];
        let mut rect = RECT::default();
        let mut process = 0;
        // SAFETY: buffers and out pointers live until the calls return; a dead window makes them fail.
        unsafe {
            let length = GetClassNameW(window, &mut class) as usize;
            let class = String::from_utf16_lossy(&class[..length]);
            GetWindowThreadProcessId(window, Some(&mut process));
            if matches!(class.as_str(), "Progman" | "WorkerW")
                || process == std::process::id()
                || MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST).0 as isize != self.handle
                || GetWindowRect(window, &mut rect).is_err()
            {
                return false;
            }
        }
        covers(&rect, &self.bounds)
    }
}

fn covers(window: &RECT, monitor: &RECT) -> bool {
    window.left <= monitor.left
        && window.top <= monitor.top
        && window.right >= monitor.right
        && window.bottom >= monitor.bottom
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn rect(left: i32, top: i32, right: i32, bottom: i32) -> RECT {
        RECT { left, top, right, bottom }
    }

    #[test]
    fn only_a_window_over_the_whole_monitor_is_fullscreen() {
        let monitor = rect(0, 0, 1920, 1080);
        assert!(covers(&rect(0, 0, 1920, 1080), &monitor));
        assert!(covers(&rect(-1, -1, 1921, 1081), &monitor));
        // Maximised above a 76 px dock: the frame hangs over three edges, not over the bottom.
        assert!(!covers(&rect(-8, -8, 1928, 1012), &monitor));
        assert!(!covers(&rect(0, 0, 960, 1080), &monitor));
    }

    #[test]
    fn sizes_are_rounded_to_whole_pixels() {
        let at = |scale| Monitor { bounds: rect(0, 0, 2560, 1440), scale, handle: 0 };
        assert_eq!(at(1.0).to_pixels(76.0), 76);
        assert_eq!(at(1.25).to_pixels(76.0), 95);
        assert_eq!(at(1.5).to_pixels(75.0), 113);
        assert_eq!(at(2.0).to_pixels(76.5), 153);
    }
}
