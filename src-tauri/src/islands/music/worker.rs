//! The music thread: follows every media session Windows knows of. Nothing here polls; Windows' events only post a
//! message, and the thread then reads what changed.

use std::collections::HashMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::core::{HSTRING, Result, RuntimeType};
use windows_future::IAsyncOperation;

use super::artwork::Gallery;
use super::choice::{Candidate, choose};
use super::contract::{MusicIntent, MusicSession, MusicState};
use super::player;
use super::song::{Sleeve, Song};
use super::timeline::{Clock, Report};
use crate::images::Images;
use crate::islands::common::burst::{Burst, earliest};
use crate::islands::common::{Inbox, Mailbox, Next, Worker, wait};

const LIMIT: Duration = Duration::from_secs(3);
/// After Windows' media service went away: ask again, at first soon and then less and less often.
const FIRST_RETRY: Duration = Duration::from_secs(5);
const LAST_RETRY: Duration = Duration::from_secs(300);

pub enum Message {
    /// Sessions came or went, or Windows prefers another one.
    Sessions,
    Properties(u64),
    /// Playing, paused, other buttons, or a new time report.
    Playback(u64),
    /// A jump is done. True when the player accepted it.
    Jumped(u64, bool),
    Intent(MusicIntent),
    Suspend(bool),
    /// Read everything again, for example after sleep.
    Refresh,
}

pub fn start(images: Images, publish: impl Fn(&MusicState) + Send + 'static) -> Worker<Message> {
    Worker::start("music", move |inbox, mailbox| run(inbox, mailbox, images, &publish))
}

fn run(inbox: &Inbox<Message>, mailbox: &Mailbox<Message>, images: Images, publish: &dyn Fn(&MusicState)) {
    let mut desk = Desk {
        mailbox: mailbox.clone(),
        gallery: Gallery::new(images),
        names: HashMap::new(),
        manager: None,
        players: Vec::new(),
        next_number: 1,
        windows_choice: None,
        picked: None,
        shown: None,
        suspended: false,
        reconnect: None,
        retry: FIRST_RETRY,
    };
    desk.connect();
    while !inbox.stopping() {
        publish(&desk.state());
        match inbox.next(desk.due()) {
            Next::Message(message) => desk.handle(message),
            Next::Due => desk.catch_up(),
            Next::Stop => break,
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64)
}

/// The connection to Windows' media service, with its two events.
struct Manager {
    manager: SessionManager,
    sessions: i64,
    current: i64,
}

impl Manager {
    fn connect(mailbox: &Mailbox<Message>) -> Result<Self> {
        fn handler<T: RuntimeType + 'static>(mailbox: &Mailbox<Message>) -> TypedEventHandler<SessionManager, T> {
            let mailbox = mailbox.clone();
            TypedEventHandler::new(move |_, _| {
                mailbox.send(Message::Sessions);
                Ok(())
            })
        }
        let manager = wait(&SessionManager::RequestAsync()?, LIMIT)?;
        let sessions = manager.SessionsChanged(&handler(mailbox))?;
        let current = manager.CurrentSessionChanged(&handler(mailbox))?;
        Ok(Self { manager, sessions, current })
    }
}

impl Drop for Manager {
    fn drop(&mut self) {
        let _ = self.manager.RemoveSessionsChanged(self.sessions);
        let _ = self.manager.RemoveCurrentSessionChanged(self.current);
    }
}

/// The parts of a session that are read again on every playback event.
#[derive(Default, Clone, Copy)]
struct Playback {
    playing: bool,
    closed: bool,
    can_toggle: bool,
    can_play_or_pause: bool,
    can_next: bool,
    can_previous: bool,
    can_seek: bool,
}

struct Player {
    /// Tells sessions apart: one app can have several, all with the same app id.
    number: u64,
    session: Session,
    properties_token: Option<i64>,
    playback_token: Option<i64>,
    timeline_token: Option<i64>,
    app_id: String,
    app: String,
    /// Apps change title, artist and picture in several steps.
    properties: Burst,
    sleeve: Sleeve,
    clock: Clock,
    playback: Playback,
    /// Where the user wants to go. While a jump is under way only the newest wish is kept.
    jump_to: Option<f64>,
    jumping: Option<f64>,
}

impl Player {
    fn new(number: u64, session: Session, app_id: String, app: String, mailbox: &Mailbox<Message>) -> Self {
        fn handler<T: RuntimeType + 'static>(
            mailbox: &Mailbox<Message>,
            message: impl Fn() -> Message + Send + 'static,
        ) -> TypedEventHandler<Session, T> {
            let mailbox = mailbox.clone();
            TypedEventHandler::new(move |_, _| {
                mailbox.send(message());
                Ok(())
            })
        }
        Self {
            number,
            properties_token: session
                .MediaPropertiesChanged(&handler(mailbox, move || Message::Properties(number)))
                .ok(),
            playback_token: session.PlaybackInfoChanged(&handler(mailbox, move || Message::Playback(number))).ok(),
            timeline_token: session
                .TimelinePropertiesChanged(&handler(mailbox, move || Message::Playback(number)))
                .ok(),
            session,
            app_id,
            app,
            properties: Burst::new(70, 300),
            sleeve: Sleeve::default(),
            clock: Clock::default(),
            playback: Playback::default(),
            jump_to: None,
            jumping: None,
        }
    }

    fn id(&self) -> String {
        self.number.to_string()
    }

    fn read_playback(&mut self) -> Result<()> {
        let info = self.session.GetPlaybackInfo()?;
        let status = info.PlaybackStatus()?;
        let controls = info.Controls()?;
        let on = |value: Result<bool>| value.unwrap_or(false);
        self.playback = Playback {
            playing: status == Status::Playing,
            closed: status == Status::Closed,
            can_toggle: on(controls.IsPlayPauseToggleEnabled()),
            can_play_or_pause: on(controls.IsPlayEnabled()) || on(controls.IsPauseEnabled()),
            can_next: on(controls.IsNextEnabled()),
            can_previous: on(controls.IsPreviousEnabled()),
            can_seek: on(controls.IsPlaybackPositionEnabled()),
        };
        // Most apps leave the rate empty, and some say 0 although they play.
        let rate = info.PlaybackRate().and_then(|rate| rate.Value()).ok().filter(|rate| *rate > 0.0).unwrap_or(1.0);
        let times = self.session.GetTimelineProperties()?;
        let report = Report {
            start: times.StartTime()?.Duration,
            end: times.EndTime()?.Duration,
            position: times.Position()?.Duration,
            updated: times.LastUpdatedTime()?.UniversalTime,
        };
        self.clock.update(report, if self.playback.playing { rate } else { 0.0 }, now_ms());
        Ok(())
    }

    /// True when one song followed another.
    fn read_properties(&mut self, gallery: &mut Gallery) -> Result<bool> {
        let properties = wait(&self.session.TryGetMediaPropertiesAsync()?, LIMIT)?;
        let text = |value: Result<HSTRING>| {
            value.ok().map(|text| text.to_string_lossy().trim().to_owned()).filter(|text| !text.is_empty())
        };
        let song = Song {
            title: text(properties.Title()).unwrap_or_default(),
            artist: text(properties.Artist()).or_else(|| text(properties.AlbumArtist())),
            album: text(properties.AlbumTitle()),
        };
        let artwork = properties.Thumbnail().ok().and_then(|picture| gallery.fetch(&picture));
        let had_one = !self.sleeve.song.title.is_empty();
        Ok(self.sleeve.update(song, artwork, Instant::now()) && had_one)
    }

    fn state(&self) -> MusicSession {
        let Sleeve { song, artwork, .. } = &self.sleeve;
        MusicSession {
            id: self.id(),
            app: self.app.clone(),
            title: song.title.clone(),
            artist: song.artist.clone(),
            album: song.album.clone(),
            artwork: artwork.as_ref().map(|artwork| artwork.key.clone()),
            colour: artwork.as_ref().and_then(|artwork| artwork.colour),
            playing: self.playback.playing,
            can_play_pause: self.playback.can_toggle || self.playback.can_play_or_pause,
            can_next: self.playback.can_next,
            can_previous: self.playback.can_previous,
            can_seek: self.playback.can_seek,
            timeline: self.clock.timeline(now_ms()),
        }
    }

    fn has_something_to_show(&self) -> bool {
        !self.sleeve.song.title.is_empty() && !self.playback.closed
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        // A session whose app is gone answers with an error, which is fine.
        if let Some(token) = self.properties_token {
            let _ = self.session.RemoveMediaPropertiesChanged(token);
        }
        if let Some(token) = self.playback_token {
            let _ = self.session.RemovePlaybackInfoChanged(token);
        }
        if let Some(token) = self.timeline_token {
            let _ = self.session.RemoveTimelinePropertiesChanged(token);
        }
    }
}

struct Desk {
    mailbox: Mailbox<Message>,
    gallery: Gallery,
    /// App id to display name. Looking one up is slow, and there are only ever a few.
    names: HashMap<String, String>,
    manager: Option<Manager>,
    players: Vec<Player>,
    next_number: u64,
    windows_choice: Option<u64>,
    picked: Option<String>,
    shown: Option<String>,
    suspended: bool,
    reconnect: Option<Instant>,
    retry: Duration,
}

impl Desk {
    fn connect(&mut self) {
        self.reconnect = None;
        match Manager::connect(&self.mailbox) {
            Ok(manager) => {
                self.manager = Some(manager);
                self.list_sessions();
            }
            Err(e) => self.lost(&e),
        }
    }

    /// Windows' media service does not answer (it restarts now and then). Without it there is nothing to show.
    fn lost(&mut self, error: &windows::core::Error) {
        log::info!("no media sessions from windows ({}); asking again in {} s", error.code(), self.retry.as_secs());
        self.players.clear();
        self.manager = None;
        self.reconnect = Some(Instant::now() + self.retry);
        self.retry = (self.retry * 2).min(LAST_RETRY);
    }

    fn list_sessions(&mut self) {
        if let Err(e) = self.try_list_sessions() {
            self.lost(&e);
        } else {
            self.retry = FIRST_RETRY;
        }
    }

    fn try_list_sessions(&mut self) -> Result<()> {
        let Some(Manager { manager, .. }) = &self.manager else { return Ok(()) };
        let listed: Vec<Session> = manager.GetSessions()?.into_iter().collect();
        let current = manager.GetCurrentSession().ok();
        self.players.retain(|player| listed.contains(&player.session));
        for session in listed {
            if self.players.iter().any(|player| player.session == session) {
                continue;
            }
            let app_id = session.SourceAppUserModelId().map(|id| id.to_string_lossy()).unwrap_or_default();
            let app = self.names.entry(app_id.clone()).or_insert_with(|| player::display_name(&app_id)).clone();
            let mut player = Player::new(self.next_number, session, app_id, app, &self.mailbox);
            self.next_number += 1;
            refresh(&mut player, &mut self.gallery);
            self.players.push(player);
        }
        self.windows_choice =
            self.players.iter().find(|player| Some(&player.session) == current.as_ref()).map(|player| player.number);
        if self.picked.as_ref().is_some_and(|picked| self.players.iter().all(|player| player.id() != *picked)) {
            self.picked = None;
        }
        Ok(())
    }

    fn player(&mut self, number: u64) -> Option<&mut Player> {
        self.players.iter_mut().find(|player| player.number == number)
    }

    fn handle(&mut self, message: Message) {
        match message {
            Message::Suspend(suspended) => {
                self.suspended = suspended;
                if !suspended {
                    self.refresh_all();
                }
            }
            Message::Intent(intent) => self.act(intent),
            Message::Jumped(number, accepted) => {
                if let Some(player) = self.player(number)
                    && let Some(position) = player.jumping.take()
                    && accepted
                {
                    player.clock.jumped(position, now_ms());
                }
            }
            // Nobody sees it now, and everything is read again afterwards.
            _ if self.suspended => {}
            Message::Refresh => self.refresh_all(),
            Message::Sessions => self.list_sessions(),
            Message::Properties(number) => {
                if let Some(player) = self.player(number) {
                    player.properties.hit(Instant::now());
                }
            }
            Message::Playback(number) => {
                if let Some(player) = self.player(number)
                    && let Err(e) = player.read_playback()
                {
                    log::debug!("a media session did not answer: {}", e.code());
                }
            }
        }
    }

    fn refresh_all(&mut self) {
        if self.manager.is_none() {
            self.retry = FIRST_RETRY;
            return self.connect();
        }
        self.list_sessions();
        for player in &mut self.players {
            refresh(player, &mut self.gallery);
        }
    }

    fn due(&self) -> Option<Instant> {
        if self.suspended {
            return None;
        }
        let player = |player: &Player| {
            // A jump is sent as soon as no newer one is waiting in the inbox.
            let jump = (player.jump_to.is_some() && player.jumping.is_none()).then(Instant::now);
            earliest([player.properties.due(), player.sleeve.due(), jump])
        };
        earliest([self.reconnect, self.players.iter().filter_map(player).min()])
    }

    fn catch_up(&mut self) {
        let now = Instant::now();
        if self.reconnect.is_some_and(|due| due <= now) {
            self.connect();
        }
        for player in &mut self.players {
            if player.properties.take(now) {
                match player.read_properties(&mut self.gallery) {
                    Ok(true) => player.clock.new_song(now_ms()),
                    Ok(false) => {}
                    Err(e) => log::debug!("a media session did not answer: {}", e.code()),
                }
            }
            player.sleeve.settle(now);
            if player.jumping.is_none()
                && let Some(position) = player.jump_to.take()
            {
                jump(player, position, &self.mailbox);
            }
        }
        let players = &self.players;
        self.gallery.tidy(|key| players.iter().any(|player| player.sleeve.uses(key)));
    }

    fn state(&mut self) -> MusicState {
        let visible: Vec<&Player> = self.players.iter().filter(|player| player.has_something_to_show()).collect();
        let ids: Vec<String> = visible.iter().map(|player| player.id()).collect();
        let candidates: Vec<Candidate> = visible
            .iter()
            .zip(&ids)
            .map(|(player, id)| Candidate {
                id,
                playing: player.playback.playing,
                windows_choice: self.windows_choice == Some(player.number),
            })
            .collect();
        let current = choose(&candidates, self.picked.as_deref(), self.shown.as_deref()).map(ToOwned::to_owned);
        let sessions = visible.iter().map(|player| player.state()).collect();
        self.shown.clone_from(&current);
        MusicState { sessions, current }
    }

    fn act(&mut self, intent: MusicIntent) {
        let (MusicIntent::PlayPause { session }
        | MusicIntent::Next { session }
        | MusicIntent::Previous { session }
        | MusicIntent::Seek { session, .. }
        | MusicIntent::Select { session }
        | MusicIntent::OpenApp { session }) = &intent;
        let Some(player) = self.players.iter_mut().find(|player| player.id() == *session) else {
            return log::debug!("a player was asked for that is gone");
        };
        let target = &player.session;
        match intent {
            MusicIntent::PlayPause { .. } => {
                send(if player.playback.can_toggle || !player.playback.can_play_or_pause {
                    target.TryTogglePlayPauseAsync()
                } else if player.playback.playing {
                    target.TryPauseAsync()
                } else {
                    target.TryPlayAsync()
                })
            }
            MusicIntent::Next { .. } => send(target.TrySkipNextAsync()),
            MusicIntent::Previous { .. } => send(target.TrySkipPreviousAsync()),
            MusicIntent::Seek { position, .. } if position.is_finite() => player.jump_to = Some(position),
            MusicIntent::Seek { .. } => {}
            MusicIntent::Select { session } => self.picked = Some(session),
            MusicIntent::OpenApp { .. } => {
                if !player::open(&player.app_id, &player.sleeve.song.title) {
                    log::info!("the player could not be brought to the front");
                }
            }
        }
    }
}

/// Reads title and time together, so here an old report is about this song.
fn refresh(player: &mut Player, gallery: &mut Gallery) {
    if let Err(e) = player.read_playback().and_then(|()| player.read_properties(gallery)) {
        log::debug!("a media session did not answer: {}", e.code());
    }
}

/// Sends a command without waiting for the player. Its answer only matters for the log.
fn send(command: Result<IAsyncOperation<bool>>) {
    let sent = command.and_then(|command| {
        command.when(|answer| {
            if !answer.unwrap_or(false) {
                log::info!("the player did not accept a command");
            }
        })
    });
    if let Err(e) = sent {
        log::info!("the player could not be reached: {}", e.code());
    }
}

fn jump(player: &mut Player, position: f64, mailbox: &Mailbox<Message>) {
    let (number, done) = (player.number, mailbox.clone());
    let ticks = player.clock.to_ticks(position);
    let sent = player
        .session
        .TryChangePlaybackPositionAsync(ticks)
        .and_then(|command| command.when(move |answer| done.send(Message::Jumped(number, answer.unwrap_or(false)))));
    match sent {
        Ok(()) => player.jumping = Some(position),
        Err(e) => log::info!("the player could not be reached: {}", e.code()),
    }
}
