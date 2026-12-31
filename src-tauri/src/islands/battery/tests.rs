use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

use serde_json::json;

use super::contract::BatteryPhase;
use super::devices::merge;
use super::worker::{Message, start};
use super::{query, threshold_in};
use crate::islands::common::{keep_com_alive, masked, open_handles};
use crate::picture::ComThread;

#[test]
fn the_threshold_option_is_tolerant() {
    let read = |value: serde_json::Value| threshold_in(value.as_object().unwrap());
    assert_eq!(read(json!({})), 20);
    assert_eq!(read(json!({ "lowThreshold": 30 })), 30);
    assert_eq!(read(json!({ "lowThreshold": 12.6 })), 13);
    assert_eq!(read(json!({ "lowThreshold": 1 })), 5);
    assert_eq!(read(json!({ "lowThreshold": 99 })), 40);
    assert_eq!(read(json!({ "lowThreshold": "many" })), 20);
}

// The tests below use the real machine and only run when asked for:
// `cargo test battery -- --ignored --nocapture`.

#[test]
#[ignore = "reads the real devices"]
fn live_state() {
    let started = Instant::now();
    let (out, states) = channel();
    let worker = start(20, move |state| {
        let _ = out.send(state.clone());
    });
    let mut last = None;
    while let Ok(state) = states.recv_timeout(Duration::from_secs(4)) {
        if last.as_ref() == Some(&state) {
            continue;
        }
        println!("[{} ms] {:?}, {} connected", started.elapsed().as_millis(), state.phase, state.devices.len());
        for device in &state.devices {
            println!("    {} {:?} level {:?} low {}", masked(&device.name), device.kind, device.level, device.low);
        }
        last = Some(state);
    }
    worker.send(Message::Refresh);
    assert_ne!(states.recv_timeout(Duration::from_secs(16)).unwrap().phase, BatteryPhase::Loading);
}

/// Goes through every paired device, connected or not, to see what the device tree gives.
#[test]
#[ignore = "reads the real devices"]
fn live_paired_devices() {
    keep_com_alive();
    let _com = ComThread::new();
    let started = Instant::now();
    let probes = query::probes("System.Devices.Paired:=System.StructuredQueryType.Boolean#True").unwrap();
    println!("{} paired containers in {} ms", probes.len(), started.elapsed().as_millis());
    for probe in &probes {
        println!(
            "    {} addresses {} levels {:?} class {:x?} mouse {} keyboard {} gamepad {}",
            masked(&probe.name),
            probe.addresses.len(),
            probe.levels,
            probe.class_of_device,
            probe.has_mouse,
            probe.has_keyboard,
            probe.has_gamepad,
        );
    }
    for reading in merge(probes) {
        println!("  = {} {:?} {:?}", masked(&reading.name), reading.kind, reading.level);
    }
}

#[test]
#[ignore = "starts and stops the island 50 times"]
fn live_handles_stay_flat() {
    let round = || {
        let (out, states) = channel();
        let worker = start(20, move |state| {
            let _ = out.send(state.phase);
        });
        while states.recv_timeout(Duration::from_secs(16)).expect("an answer") == BatteryPhase::Loading {}
        drop(worker);
    };
    (0..5).for_each(|_| round());
    let before = open_handles();
    (0..50).for_each(|_| round());
    let after = open_handles();
    println!("handles: {before} before, {after} after 50 rounds");
    assert!(after <= before + 10, "{before} -> {after}");
}
