//! Tests on the real machine. They only run when asked for: `cargo test music -- --ignored --nocapture`.

use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, SetForegroundWindow};

use super::contract::{MusicIntent, MusicState};
use super::worker::{Message, start};
use crate::images::Images;
use crate::islands::common::{masked, open_handles};

fn show(state: &MusicState, started: Instant) {
    println!(
        "[{:6.2} s] current {:?}, {} session(s)",
        started.elapsed().as_secs_f32(),
        state.current,
        state.sessions.len()
    );
    for s in &state.sessions {
        println!(
            "    {} {} title {} artist {} album {} art {:?} colour {:?} playing {} toggle {} next {} previous {} seek {} {:?}",
            s.id,
            masked(&s.app),
            masked(&s.title),
            masked(s.artist.as_deref().unwrap_or_default()),
            masked(s.album.as_deref().unwrap_or_default()),
            s.artwork,
            s.colour,
            s.playing,
            s.can_play_pause,
            s.can_next,
            s.can_previous,
            s.can_seek,
            s.timeline,
        );
    }
}

/// Reads states until `done` accepts one, and returns it.
fn until(states: &Receiver<MusicState>, limit: Duration, done: impl Fn(&MusicState) -> bool) -> Option<MusicState> {
    let end = Instant::now() + limit;
    let started = Instant::now();
    let mut last = None;
    while let Ok(state) = states.recv_timeout(end.saturating_duration_since(Instant::now())) {
        if last.as_ref() != Some(&state) {
            show(&state, started);
        }
        if done(&state) {
            return Some(state);
        }
        last = Some(state);
    }
    None
}

/// Prints what happens for `SUPERBAR_WATCH` seconds (default 4). Presses nothing.
#[test]
#[ignore = "reads the real media sessions"]
fn live_watch() {
    let seconds = std::env::var("SUPERBAR_WATCH").ok().and_then(|s| s.parse().ok()).unwrap_or(4);
    let (out, states) = channel();
    let worker = start(Images::default(), move |state| {
        let _ = out.send(state.clone());
    });
    until(&states, Duration::from_secs(seconds), |_| false);
    drop(worker);
}

/// Drives the page that `SUPERBAR_TEST_PLAYER` names (a part of its title), never the user's own player.
#[test]
#[ignore = "needs the test player"]
fn live_commands() {
    let Ok(marker) = std::env::var("SUPERBAR_TEST_PLAYER") else { panic!("start the test player first") };
    let (out, states) = channel();
    let worker = start(Images::default(), move |state| {
        let _ = out.send(state.clone());
    });
    let limit = Duration::from_secs(6);
    let ours = |state: &MusicState| state.sessions.iter().find(|s| s.title.contains(&marker)).cloned();
    let first = until(&states, limit, |state| ours(state).is_some_and(|s| s.playing)).expect("the test player plays");
    let before = ours(&first).unwrap();
    let id = before.id.clone();
    let send = |intent| worker.send(Message::Intent(intent));
    assert!(before.can_play_pause && before.can_next && before.can_seek);

    send(MusicIntent::Select { session: id.clone() });
    until(&states, limit, |state| state.current.as_ref() == Some(&id)).expect("selected");

    send(MusicIntent::PlayPause { session: id.clone() });
    let paused = until(&states, limit, |state| ours(state).is_some_and(|s| !s.playing)).expect("paused");
    assert_eq!(ours(&paused).unwrap().timeline.map(|t| t.rate), Some(0.0));

    for position in 1..=20 {
        send(MusicIntent::Seek { session: id.clone(), position: f64::from(position) });
    }
    until(&states, limit, |state| {
        ours(state).and_then(|s| s.timeline).is_some_and(|t| (t.position - 20.0).abs() < 1.0)
    })
    .expect("jumped to the newest position");

    send(MusicIntent::PlayPause { session: id.clone() });
    until(&states, limit, |state| ours(state).is_some_and(|s| s.playing)).expect("playing again");

    // The page sends the new title with the old picture first, as slow players do.
    send(MusicIntent::Next { session: id.clone() });
    let next = until(&states, limit, |state| {
        let Some(s) = ours(state).filter(|s| s.title != before.title) else { return false };
        assert_ne!(s.artwork, before.artwork, "the new title with the picture of the song before");
        s.artwork.is_some()
    });
    next.expect("the next song with its own picture");

    // SAFETY: only asks which window is in front.
    let front = || unsafe { GetForegroundWindow() };
    let was = front();
    send(MusicIntent::OpenApp { session: id });
    std::thread::sleep(Duration::from_millis(800));
    let now = front();
    println!("the player came to the front: {}", now != was);
    // SAFETY: gives the front back to the window that had it; fails harmlessly when that is gone.
    let _ = unsafe { SetForegroundWindow(was) };
    let mut title = [0; 200];
    // SAFETY: fills at most the buffer.
    let length = unsafe { GetWindowTextW(now, &mut title) } as usize;
    assert!(String::from_utf16_lossy(&title[..length]).starts_with("player"), "another window is in front");
}

#[test]
#[ignore = "starts and stops the island 50 times"]
fn live_handles_stay_flat() {
    let round = || {
        let (out, states) = channel();
        let worker = start(Images::default(), move |state| {
            let _ = out.send(state.clone());
        });
        states.recv_timeout(Duration::from_secs(5)).expect("a first state");
        drop(worker);
    };
    (0..5).for_each(|_| round());
    let before = open_handles();
    (0..50).for_each(|_| round());
    let after = open_handles();
    println!("handles: {before} before, {after} after 50 rounds");
    assert!(after <= before + 10, "{before} -> {after}");
}
