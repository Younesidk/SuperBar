//! The apps that use the most memory. All processes of one program count together, as people think of them.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Instant;

use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
use windows::Win32::System::ProcessStatus::{
    K32EnumProcesses, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
};
use windows::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
};
use windows::core::PWSTR;

use super::super::common::names::file_description;
use super::contract::HeavyApp;
use super::meter::{megabytes, ticks};

const SHOWN: usize = 5;

struct Handle(HANDLE);

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: opened by us and closed once.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

struct Process {
    id: u32,
    path: PathBuf,
    memory: u64,
    /// Processor time so far, in units of 100 ns.
    time: u64,
}

pub struct Heavy {
    /// Processor time of each process at the last reading.
    before: HashMap<u32, u64>,
    at: Instant,
    cores: u64,
    names: HashMap<PathBuf, String>,
}

impl Heavy {
    pub fn new() -> Self {
        let cores = std::thread::available_parallelism().map_or(1, |cores| cores.get() as u64);
        let mut heavy = Self { before: HashMap::new(), at: Instant::now(), cores, names: HashMap::new() };
        heavy.before = processes().iter().map(|process| (process.id, process.time)).collect();
        heavy
    }

    pub fn read(&mut self) -> Vec<HeavyApp> {
        let processes = processes();
        let passed = (self.at.elapsed().as_nanos() / 100) as u64 * self.cores;
        self.at = Instant::now();
        let apps = heaviest(&processes, &self.before, passed);
        self.before = processes.iter().map(|process| (process.id, process.time)).collect();
        apps.into_iter()
            .map(|(path, memory, processor)| HeavyApp {
                name: self.name_of(path),
                memory: megabytes(memory),
                processor,
            })
            .collect()
    }

    fn name_of(&mut self, path: &Path) -> String {
        self.names.entry(path.to_owned()).or_insert_with(|| display_name(path)).clone()
    }
}

/// Programs by memory: path, bytes, percent of the processor.
fn heaviest<'a>(processes: &'a [Process], before: &HashMap<u32, u64>, passed: u64) -> Vec<(&'a Path, u64, u8)> {
    let mut apps: HashMap<&Path, (u64, u64)> = HashMap::new();
    for process in processes {
        let app = apps.entry(&process.path).or_default();
        app.0 += process.memory;
        // A process that was not there before has used all of its time since.
        app.1 += process.time.saturating_sub(before.get(&process.id).copied().unwrap_or(0));
    }
    let mut apps: Vec<_> = apps
        .into_iter()
        .map(|(path, (memory, time))| (path, memory, (time * 100 / passed.max(1)).min(100) as u8))
        .collect();
    apps.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(b.0)));
    apps.truncate(SHOWN);
    apps
}

/// Every process we are allowed to look at. Those of Windows itself and of other users are left out.
fn processes() -> Vec<Process> {
    let mut ids = vec![0u32; 1024];
    loop {
        let (size, mut filled) = (size_of_val(ids.as_slice()) as u32, 0);
        // SAFETY: the buffer is `size` bytes long, and both outlive the call.
        if !unsafe { K32EnumProcesses(ids.as_mut_ptr(), size, &mut filled) }.as_bool() {
            return Vec::new();
        }
        if filled < size {
            ids.truncate(filled as usize / size_of::<u32>());
            return ids.into_iter().filter_map(look_at).collect();
        }
        // Full to the brim: there may be more.
        ids.resize(ids.len() * 2, 0);
    }
}

fn look_at(id: u32) -> Option<Process> {
    // SAFETY: no pointers; the handle is closed by `Handle`.
    let process = Handle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id) }.ok()?);
    let mut path = [0u16; 1024];
    let mut length = path.len() as u32;
    // SAFETY: the buffer is as long as `length` says.
    unsafe { QueryFullProcessImageNameW(process.0, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length) }.ok()?;

    let size = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
    let mut memory = PROCESS_MEMORY_COUNTERS_EX { cb: size, ..PROCESS_MEMORY_COUNTERS_EX::default() };
    let counters = (&raw mut memory).cast::<PROCESS_MEMORY_COUNTERS>();
    // SAFETY: the longer structure begins with the shorter one, and `size` says which one it is.
    unsafe { K32GetProcessMemoryInfo(process.0, counters, size) }.ok().ok()?;

    let mut times = [FILETIME::default(); 4];
    let [created, ended, kernel, user] = &mut times;
    // SAFETY: four buffers that outlive the call.
    unsafe { GetProcessTimes(process.0, created, ended, kernel, user) }.ok()?;
    Some(Process {
        id,
        path: PathBuf::from(String::from_utf16_lossy(&path[..length as usize])),
        memory: memory.PrivateUsage as u64,
        time: ticks(*kernel) + ticks(*user),
    })
}

/// The name the program gives itself, or else its file name.
fn display_name(path: &Path) -> String {
    file_description(&path.to_string_lossy())
        .unwrap_or_else(|| path.file_stem().map(|stem| stem.to_string_lossy().into_owned()).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn process(id: u32, path: &str, memory: u64, time: u64) -> Process {
        Process { id, path: path.into(), memory, time }
    }

    #[test]
    fn the_processes_of_one_program_count_together() {
        let now = [process(1, "a", 10, 500), process(2, "a", 25, 300), process(3, "b", 30, 100), process(4, "c", 1, 0)];
        let before = HashMap::from([(1, 400), (2, 300), (3, 900)]);
        let apps = heaviest(&now, &before, 1000);
        // `b` has a smaller time than before: the number belongs to a new process by now.
        assert_eq!(apps, [(Path::new("a"), 35, 10), (Path::new("b"), 30, 0), (Path::new("c"), 1, 0)]);
    }

    #[test]
    fn only_the_first_few_are_kept() {
        let names = ["a", "b", "c", "d", "e", "f", "g"];
        let many: Vec<_> = names.iter().zip(1..).map(|(name, id)| process(id, name, u64::from(id), 0)).collect();
        let apps = heaviest(&many, &HashMap::new(), 0);
        assert_eq!(apps.iter().map(|app| app.1).collect::<Vec<_>>(), [7, 6, 5, 4, 3]);
    }
}
