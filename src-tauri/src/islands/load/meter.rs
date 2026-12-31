//! The two numbers of the row.

use windows::Win32::Foundation::FILETIME;
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;

pub const fn ticks(time: FILETIME) -> u64 {
    ((time.dwHighDateTime as u64) << 32) | time.dwLowDateTime as u64
}

/// Idle time and all time since the start of Windows, over all cores, in units of 100 ns.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Times {
    idle: u64,
    all: u64,
}

impl Times {
    fn now() -> Option<Self> {
        let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
        // SAFETY: three buffers that outlive the call.
        unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
        // The kernel's time contains the idle time.
        Some(Self { idle: ticks(idle), all: ticks(kernel) + ticks(user) })
    }

    fn busy_since(self, before: Self) -> Option<u8> {
        let all = self.all.checked_sub(before.all).filter(|all| *all > 0)?;
        let idle = self.idle.saturating_sub(before.idle).min(all);
        Some(((all - idle) as f64 / all as f64 * 100.0).round() as u8)
    }
}

/// How busy the processor was between two readings.
pub struct Processor {
    before: Option<Times>,
}

impl Processor {
    pub const fn new() -> Self {
        Self { before: None }
    }

    /// Nothing on the first reading: there is no time in between yet.
    pub fn read(&mut self) -> Option<u8> {
        let now = Times::now()?;
        self.before.replace(now).and_then(|before| now.busy_since(before))
    }
}

/// Amounts in MB.
pub struct Memory {
    pub percent: u8,
    pub used: u32,
    pub total: u32,
}

pub const fn megabytes(bytes: u64) -> u32 {
    (bytes >> 20) as u32
}

pub fn memory() -> Option<Memory> {
    let mut status = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..MEMORYSTATUSEX::default() };
    // SAFETY: the structure knows its own size and outlives the call.
    unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
    Some(Memory {
        percent: status.dwMemoryLoad.min(100) as u8,
        used: megabytes(status.ullTotalPhys.saturating_sub(status.ullAvailPhys)),
        total: megabytes(status.ullTotalPhys),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn busy_is_what_is_not_idle() {
        let before = Times { idle: 1000, all: 4000 };
        assert_eq!(Times { idle: 1750, all: 5000 }.busy_since(before), Some(25));
        assert_eq!(Times { idle: 2000, all: 5000 }.busy_since(before), Some(0));
        // The two counters are not read at the same moment, so idle can be a touch ahead.
        assert_eq!(Times { idle: 2001, all: 5000 }.busy_since(before), Some(0));
        assert_eq!(before.busy_since(before), None);
        assert_eq!(Times { idle: 0, all: 10 }.busy_since(before), None);
    }
}
