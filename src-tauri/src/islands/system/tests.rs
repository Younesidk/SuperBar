//! These tests use the real machine and only run when asked for:
//! `cargo test islands::system -- --ignored --nocapture --test-threads 1`.
//! None of them switches a radio or changes the sound output.

use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{IMMDeviceEnumerator, MMDeviceEnumerator, eConsole, eRender};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};

use super::contract::{SystemIntent, SystemState};
use super::{Parts, brightness, policy};
use crate::islands::common::{keep_com_alive, masked, open_handles};
use crate::picture::ComThread;

fn start() -> (Parts, Receiver<SystemState>) {
    let (out, states) = channel();
    let parts = Parts::start(move |state| {
        let _ = out.send(state.clone());
    });
    (parts, states)
}

/// The first state that fits, or a failed test.
fn until(states: &Receiver<SystemState>, what: &str, fits: impl Fn(&SystemState) -> bool) -> SystemState {
    let limit = Instant::now() + Duration::from_secs(8);
    while let Ok(state) = states.recv_timeout(limit.saturating_duration_since(Instant::now())) {
        if fits(&state) {
            return state;
        }
    }
    panic!("no state came with: {what}");
}

fn print(state: &SystemState) {
    let network = &state.network;
    let name = |name: &Option<String>| name.as_deref().map(masked);
    println!(
        "  network {:?} name {:?} bars {:?} internet {} vpn {:?}",
        network.kind,
        name(&network.name),
        network.bars,
        network.internet,
        name(&network.vpn)
    );
    println!("  wifi {:?} bluetooth {:?}", state.wifi, state.bluetooth);
    println!("  volume {:?} brightness {:?}", state.volume, state.brightness);
    for output in &state.outputs {
        println!("  output {} {:?} current {}", masked(&output.name), output.kind, output.current);
    }
    println!("  power {:?}", state.power);
    println!("  do not disturb {:?}, region {:?}", state.do_not_disturb, state.region);
}

#[test]
#[ignore = "reads the real machine"]
fn live_state() {
    let started = Instant::now();
    let (parts, states) = start();
    let mut last = None;
    while let Ok(state) = states.recv_timeout(Duration::from_secs(3)) {
        println!("[{} ms]", started.elapsed().as_millis());
        print(&state);
        last = Some(state);
    }
    println!("sound output can be changed on this Windows: {}", policy::is_available());
    let last = last.expect("a state");
    // Nothing may be sent while it is suspended, and coming back must not invent a change.
    parts.suspend(true);
    parts.suspend(false);
    std::thread::sleep(Duration::from_secs(1));
    let after: Vec<_> = states.try_iter().collect();
    after.iter().for_each(print);
    println!("{} states after suspend and resume", after.len());
    assert_eq!(parts.board.read(|state| state.region.clone()), last.region);
}

/// Puts the volume back to the exact value it had, whatever happens in the test.
struct OldVolume {
    volume: IAudioEndpointVolume,
    level: f32,
    muted: bool,
}

impl OldVolume {
    fn keep() -> Self {
        // SAFETY: plain COM calls on live objects.
        unsafe {
            let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).unwrap();
            let device = devices.GetDefaultAudioEndpoint(eRender, eConsole).unwrap();
            let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).unwrap();
            let (level, muted) = (volume.GetMasterVolumeLevelScalar().unwrap(), volume.GetMute().unwrap().as_bool());
            Self { volume, level, muted }
        }
    }

    fn set(&self, level: f32) {
        // SAFETY: a COM call on a live object; no marker, as any other app would do it.
        unsafe { self.volume.SetMasterVolumeLevelScalar(level, std::ptr::null()) }.unwrap();
    }
}

impl Drop for OldVolume {
    fn drop(&mut self) {
        self.set(self.level);
        // SAFETY: as above.
        let now = unsafe {
            self.volume.SetMute(self.muted, std::ptr::null()).unwrap();
            (self.volume.GetMasterVolumeLevelScalar().unwrap(), self.volume.GetMute().unwrap().as_bool())
        };
        println!("volume was {} muted {}, is {} muted {}", self.level, self.muted, now.0, now.1);
    }
}

#[test]
#[ignore = "changes the volume by 2 % and puts it back"]
fn live_volume() {
    keep_com_alive();
    let _com = ComThread::new();
    let old = OldVolume::keep();
    let (parts, states) = start();
    let first = until(&states, "a volume", |state| state.volume.is_some()).volume.unwrap();
    println!("starts at {first:?}");
    let step = |by: u8| if first.level >= 50 { first.level - by } else { first.level + by };

    // Many wishes at once: only the way to the newest may show, and nothing may bounce afterwards.
    let sent = Instant::now();
    for by in [1, 2, 1, 2, 1, 2] {
        parts.intent(SystemIntent::SetVolume { level: step(by) }).unwrap();
    }
    until(&states, "the volume we asked for", |state| state.volume.is_some_and(|v| v.level == step(2)));
    println!("our own change arrived after {} ms", sent.elapsed().as_millis());
    std::thread::sleep(Duration::from_millis(700));
    let late: Vec<_> = states.try_iter().filter_map(|state| state.volume).collect();
    println!("after that: {late:?}");
    assert!(late.iter().all(|volume| volume.level == step(2)));

    // Somebody else changes it.
    let sent = Instant::now();
    old.set(f32::from(step(1)) / 100.0);
    until(&states, "the volume of somebody else", |state| state.volume.is_some_and(|v| v.level == step(1)));
    println!("a change of another app arrived after {} ms", sent.elapsed().as_millis());
    // Only the call itself: it stays as it is.
    parts.intent(SystemIntent::SetMuted { muted: old.muted }).unwrap();
}

struct OldBrightness(u8);

impl Drop for OldBrightness {
    fn drop(&mut self) {
        brightness::set_directly(self.0).unwrap();
        // The display fades.
        std::thread::sleep(Duration::from_millis(800));
        println!("brightness was {}, is {:?}", self.0, brightness::read_directly());
    }
}

#[test]
#[ignore = "changes the brightness by 2 % and puts it back"]
fn live_brightness() {
    keep_com_alive();
    let _com = ComThread::new();
    let Some(level) = brightness::read_directly() else { return println!("no display with a brightness here") };
    let _old = OldBrightness(level);
    let (parts, states) = start();
    let first = until(&states, "a brightness", |state| state.brightness.is_some()).brightness.unwrap();
    assert_eq!(first, level);
    let step = |by: u8| if first >= 50 { first - by } else { first + by };

    let sent = Instant::now();
    for by in [1, 2, 1, 2] {
        parts.intent(SystemIntent::SetBrightness { level: step(by) }).unwrap();
    }
    until(&states, "the brightness we asked for", |state| state.brightness == Some(step(2)));
    println!("our own change arrived after {} ms", sent.elapsed().as_millis());
    std::thread::sleep(Duration::from_millis(1500));
    let late: Vec<_> = states.try_iter().filter_map(|state| state.brightness).collect();
    println!("after that: {late:?}, the display says {:?}", brightness::read_directly());
    assert!(late.iter().all(|level| *level == step(2)));

    let sent = Instant::now();
    brightness::set_directly(step(1)).unwrap();
    until(&states, "the brightness of somebody else", |state| state.brightness == Some(step(1)));
    println!("a change of another app arrived after {} ms", sent.elapsed().as_millis());
}

#[test]
#[ignore = "starts and stops the island 50 times"]
fn live_handles_stay_flat() {
    let round = || {
        let (parts, states) = start();
        until(&states, "anything", |_| true);
        drop(parts);
    };
    (0..5).for_each(|_| round());
    let before = open_handles();
    let started = Instant::now();
    (0..50).for_each(|_| round());
    let after = open_handles();
    println!("handles: {before} before, {after} after 50 rounds in {} ms", started.elapsed().as_millis());
    assert!(after <= before + 10, "{before} -> {after}");
}
