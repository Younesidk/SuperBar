//! Volume, mute and the sound outputs, on a thread of their own so that a slider never waits for anything else.

use std::time::{Duration, Instant};

use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::Media::Audio::Endpoints::{
    IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl,
};
use windows::Win32::Media::Audio::{
    AUDIO_VOLUME_NOTIFICATION_DATA, DEVICE_STATE, DEVICE_STATE_ACTIVE, DigitalAudioDisplayDevice, EDataFlow, ERole,
    EndpointFormFactor, Headphones, Headset, IMMDevice, IMMDeviceEnumerator, IMMNotificationClient,
    IMMNotificationClient_Impl, MMDeviceEnumerator, PKEY_AudioEndpoint_FormFactor, Speakers, eConsole, eRender,
};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance, CoTaskMemFree, STGM_READ};
use windows::core::{GUID, PCWSTR, Result, implement};

use super::board::{Board, Settled, percent};
use super::contract::{AudioOutput, OutputKind, Volume};
use super::policy;
use crate::islands::common::burst::{Burst, earliest};
use crate::islands::common::{Inbox, Mailbox, Next, Worker};

/// Marks our own changes, so that they are not taken for somebody else's when Windows reports them back.
const OURS: GUID = GUID::from_u128(0x3f1c7a52_90d4_4e0b_8d3a_57b0c6e1a94f);
/// How long after our last change the device is asked what it made of it.
const SETTLE: Duration = Duration::from_millis(300);
/// After the audio service went away: ask again, at first soon and then less and less often.
const FIRST_RETRY: Duration = Duration::from_secs(2);
const LAST_RETRY: Duration = Duration::from_secs(300);
/// Moving the slider unmutes, as in Windows. Not in a test: it must never make somebody's muted PC loud.
const UNMUTES: bool = !cfg!(test);

pub enum Message {
    /// An output came, went, was renamed, or became the default.
    Outputs,
    /// Somebody else changed the volume.
    Volume,
    SetVolume(u8),
    SetMuted(bool),
    SetOutput(String),
    Suspend(bool),
    Refresh,
}

pub fn start(board: Board) -> Worker<Message> {
    Worker::start("system-audio", move |inbox, mailbox| run(inbox, mailbox, board))
}

fn run(inbox: &Inbox<Message>, mailbox: &Mailbox<Message>, board: Board) {
    let mut desk = Desk {
        board,
        mailbox: mailbox.clone(),
        devices: None,
        endpoint: None,
        outputs: Burst::new(150, 1000),
        wanted: None,
        settle: None,
        settled: Settled::default(),
        retry: Retry::default(),
        suspended: false,
    };
    desk.read_outputs();
    while !inbox.stopping() {
        match inbox.next(desk.due()) {
            Next::Message(message) => desk.handle(message),
            Next::Due => desk.catch_up(),
            Next::Stop => break,
        }
    }
}

// Both listeners run on threads of the audio service's choosing, and must not call it back. So they only post.

#[implement(IMMNotificationClient)]
struct OutputListener(Mailbox<Message>);

impl IMMNotificationClient_Impl for OutputListener_Impl {
    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> Result<()> {
        self.0.send(Message::Outputs);
        Ok(())
    }

    fn OnDeviceAdded(&self, _: &PCWSTR) -> Result<()> {
        self.0.send(Message::Outputs);
        Ok(())
    }

    fn OnDeviceRemoved(&self, _: &PCWSTR) -> Result<()> {
        self.0.send(Message::Outputs);
        Ok(())
    }

    fn OnDefaultDeviceChanged(&self, flow: EDataFlow, role: ERole, _: &PCWSTR) -> Result<()> {
        if flow == eRender && role == eConsole {
            self.0.send(Message::Outputs);
        }
        Ok(())
    }

    fn OnPropertyValueChanged(&self, _: &PCWSTR, key: &PROPERTYKEY) -> Result<()> {
        if *key == PKEY_Device_FriendlyName {
            self.0.send(Message::Outputs);
        }
        Ok(())
    }
}

#[implement(IAudioEndpointVolumeCallback)]
struct VolumeListener(Mailbox<Message>);

impl IAudioEndpointVolumeCallback_Impl for VolumeListener_Impl {
    fn OnNotify(&self, data: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> Result<()> {
        // SAFETY: Windows passes a valid pointer for the duration of the call; null is checked anyway.
        if unsafe { data.as_ref() }.is_none_or(|data| data.guidEventContext != OURS) {
            self.0.send(Message::Volume);
        }
        Ok(())
    }
}

/// The list of outputs, and being told about changes in it.
struct Devices {
    enumerator: IMMDeviceEnumerator,
    listener: IMMNotificationClient,
}

impl Devices {
    fn open(mailbox: &Mailbox<Message>) -> Result<Self> {
        let listener: IMMNotificationClient = OutputListener(mailbox.clone()).into();
        // SAFETY: plain COM calls. The listener is unregistered in `drop`, before it is released.
        unsafe {
            let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            enumerator.RegisterEndpointNotificationCallback(&listener)?;
            Ok(Self { enumerator, listener })
        }
    }

    /// `None` when this PC has no output at all, which is a normal state.
    fn default_output(&self) -> Option<IMMDevice> {
        // SAFETY: a COM call on a live object.
        unsafe { self.enumerator.GetDefaultAudioEndpoint(eRender, eConsole) }.ok()
    }

    fn outputs(&self, current: Option<&str>) -> Result<Vec<AudioOutput>> {
        // SAFETY: COM calls on live objects; the index stays below the count.
        let devices: Vec<IMMDevice> = unsafe {
            let list = self.enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            (0..list.GetCount()?).filter_map(|index| list.Item(index).ok()).collect()
        };
        let mut outputs: Vec<AudioOutput> = devices.iter().filter_map(|device| describe(device, current)).collect();
        outputs.sort_by_cached_key(|output| (output.name.to_lowercase(), output.id.clone()));
        Ok(outputs)
    }
}

impl Drop for Devices {
    fn drop(&mut self) {
        // SAFETY: the same listener that was registered in `open`.
        let _ = unsafe { self.enumerator.UnregisterEndpointNotificationCallback(&self.listener) };
    }
}

fn id_of(device: &IMMDevice) -> Option<String> {
    // SAFETY: Windows allocates the string for us; it is copied and then freed once.
    unsafe {
        let raw = device.GetId().ok()?;
        let id = raw.to_string().ok();
        CoTaskMemFree(Some(raw.0.cast()));
        id
    }
}

/// `None` for a device that disappears while it is read.
fn describe(device: &IMMDevice, current: Option<&str>) -> Option<AudioOutput> {
    let id = id_of(device)?;
    // SAFETY: COM calls on live objects with static keys.
    let (name, form) = unsafe {
        let store = device.OpenPropertyStore(STGM_READ).ok()?;
        let name = store.GetValue(&PKEY_Device_FriendlyName).ok()?.to_string();
        (name, store.GetValue(&PKEY_AudioEndpoint_FormFactor).ok().and_then(|form| u32::try_from(&form).ok()))
    };
    Some(AudioOutput { current: current == Some(id.as_str()), name, kind: kind_of(form), id })
}

fn kind_of(form: Option<u32>) -> OutputKind {
    match form.and_then(|form| i32::try_from(form).ok()).map(EndpointFormFactor) {
        Some(form) if form == Speakers => OutputKind::Speakers,
        Some(form) if form == Headphones || form == Headset => OutputKind::Headphones,
        Some(form) if form == DigitalAudioDisplayDevice => OutputKind::Display,
        _ => OutputKind::Other,
    }
}

/// The volume of the output that plays now.
struct Endpoint {
    id: String,
    volume: IAudioEndpointVolume,
    listener: IAudioEndpointVolumeCallback,
}

impl Endpoint {
    fn open(id: String, device: &IMMDevice, mailbox: &Mailbox<Message>) -> Result<Self> {
        let listener: IAudioEndpointVolumeCallback = VolumeListener(mailbox.clone()).into();
        // SAFETY: plain COM calls. The listener is unregistered in `drop`, before it is released.
        unsafe {
            let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)?;
            volume.RegisterControlChangeNotify(&listener)?;
            Ok(Self { id, volume, listener })
        }
    }

    fn read(&self) -> Result<Volume> {
        // SAFETY: COM calls on a live object.
        unsafe {
            Ok(Volume {
                level: percent(self.volume.GetMasterVolumeLevelScalar()?),
                muted: self.volume.GetMute()?.as_bool(),
            })
        }
    }

    /// What it is after the change.
    fn set_level(&self, level: u8) -> Result<Volume> {
        // SAFETY: as above; the marker is a constant.
        unsafe {
            self.volume.SetMasterVolumeLevelScalar(f32::from(level.min(100)) / 100.0, &OURS)?;
            let mut muted = self.volume.GetMute()?.as_bool();
            if muted && UNMUTES {
                self.volume.SetMute(false, &OURS)?;
                muted = false;
            }
            Ok(Volume { level, muted })
        }
    }

    fn set_muted(&self, muted: bool) -> Result<()> {
        // SAFETY: as above.
        unsafe { self.volume.SetMute(muted, &OURS) }
    }
}

impl Drop for Endpoint {
    fn drop(&mut self) {
        // SAFETY: the same listener that was registered in `open`.
        let _ = unsafe { self.volume.UnregisterControlChangeNotify(&self.listener) };
    }
}

/// When to ask the audio service again. It sends no event when it is back.
#[derive(Default)]
struct Retry {
    due: Option<Instant>,
    failures: u32,
}

impl Retry {
    fn failed(&mut self, now: Instant) {
        self.due = Some(now + (FIRST_RETRY * 2u32.pow(self.failures.min(10))).min(LAST_RETRY));
        self.failures += 1;
    }

    /// True once, when it is time.
    fn take(&mut self, now: Instant) -> bool {
        self.due.take_if(|due| *due <= now).is_some()
    }
}

struct Desk {
    board: Board,
    mailbox: Mailbox<Message>,
    devices: Option<Devices>,
    endpoint: Option<Endpoint>,
    outputs: Burst,
    /// The newest wish of the slider. Older ones are never carried out.
    wanted: Option<u8>,
    /// When to ask the device what it made of our change, and the level we asked for.
    settle: Option<(Instant, Option<u8>)>,
    settled: Settled,
    retry: Retry,
    suspended: bool,
}

impl Desk {
    fn due(&self) -> Option<Instant> {
        // A wish is carried out as soon as no newer one is waiting in the inbox.
        let wish = self.wanted.map(|_| Instant::now());
        let events = if self.suspended { None } else { earliest([self.outputs.due(), self.retry.due]) };
        earliest([wish, events, self.settle.map(|(due, _)| due)])
    }

    fn handle(&mut self, message: Message) {
        match message {
            Message::SetVolume(level) => self.wanted = Some(level.min(100)),
            Message::SetMuted(muted) => self.set_muted(muted),
            Message::SetOutput(id) => self.set_output(&id),
            Message::Suspend(suspended) => {
                self.suspended = suspended;
                if !suspended {
                    self.start_over();
                }
            }
            Message::Refresh => self.start_over(),
            // While the user drags, reports only say what we did a moment ago.
            Message::Volume if self.suspended || self.settle.is_some() || self.wanted.is_some() => {}
            Message::Volume => self.read_volume(None),
            Message::Outputs => self.outputs.hit(Instant::now()),
        }
    }

    fn catch_up(&mut self) {
        let now = Instant::now();
        if let Some(level) = self.wanted.take() {
            self.set_level(level);
        }
        if let Some((due, wanted)) = self.settle
            && due <= now
        {
            self.settle = None;
            self.read_volume(wanted);
        }
        if !self.suspended && self.retry.take(now) {
            self.start_over();
        } else if !self.suspended && self.outputs.take(now) {
            self.read_outputs();
        }
    }

    fn set_level(&mut self, level: u8) {
        let Some(endpoint) = &self.endpoint else { return };
        match endpoint.set_level(level) {
            Ok(volume) => {
                self.board.change(|state| state.volume = Some(volume));
                self.settle = Some((Instant::now() + SETTLE, Some(level)));
            }
            Err(e) => self.failed("the volume could not be changed", &e),
        }
    }

    fn set_muted(&mut self, muted: bool) {
        let Some(endpoint) = &self.endpoint else { return };
        match endpoint.set_muted(muted) {
            Ok(()) => self.board.change(|state| {
                if let Some(volume) = &mut state.volume {
                    volume.muted = muted;
                }
            }),
            Err(e) => self.failed("mute could not be changed", &e),
        }
    }

    fn set_output(&mut self, id: &str) {
        // Only ever an id that Windows gave us.
        if !self.board.read(|state| state.outputs.iter().any(|output| output.id == id)) {
            return log::info!("a sound output was picked that is gone");
        }
        if let Err(e) = policy::make_default(id) {
            log::warn!("the sound output could not be changed: {}", e.code());
            // The page where it can be done by hand.
            crate::shell::flyouts::windows_settings("sound");
        }
        self.read_outputs();
    }

    fn failed(&mut self, what: &str, error: &windows::core::Error) {
        log::info!("{what}: {}", error.code());
        self.read_outputs();
    }

    fn read_volume(&mut self, wanted: Option<u8>) {
        let volume = match self.endpoint.as_ref().map(Endpoint::read) {
            Some(Ok(volume)) => Some(volume),
            Some(Err(e)) => {
                log::info!("the volume cannot be read: {}", e.code());
                self.lost();
                None
            }
            None => None,
        };
        let volume = volume.map(|volume| Volume {
            level: match wanted {
                Some(wanted) => self.settled.after(wanted, volume.level),
                None => self.settled.shown(volume.level),
            },
            ..volume
        });
        self.board.change(|state| state.volume = volume);
    }

    /// The audio service went away. What we have of it is dead, even if the output comes back with the same id.
    fn lost(&mut self) {
        self.devices = None;
        self.endpoint = None;
        self.retry.failed(Instant::now());
    }

    /// Registers anew as well: if the audio service was restarted, the old listener hears nothing any more.
    fn start_over(&mut self) {
        self.devices = None;
        self.read_outputs();
    }

    /// Reads the outputs, and moves over to another one when the default changed.
    fn read_outputs(&mut self) {
        self.outputs.take(Instant::now());
        self.retry.due = None;
        if self.devices.is_none() {
            match Devices::open(&self.mailbox) {
                Ok(devices) => self.devices = Some(devices),
                Err(e) => {
                    log::warn!("the sound outputs cannot be watched: {}", e.code());
                    self.lost();
                }
            }
        }
        let (mut outputs, mut current) = (Vec::new(), None);
        if let Some(devices) = &self.devices {
            let device = devices.default_output();
            current = device.as_ref().and_then(|device| Some((id_of(device)?, device.clone())));
            match devices.outputs(current.as_ref().map(|(id, _)| id.as_str())) {
                Ok(found) => outputs = found,
                Err(e) => {
                    log::info!("the sound outputs cannot be read: {}", e.code());
                    self.lost();
                    current = None;
                }
            }
        }
        if self.endpoint.as_ref().map(|endpoint| &endpoint.id) != current.as_ref().map(|(id, _)| id) {
            self.settle = None;
            self.settled = Settled::default();
            // The old one first: it must be unregistered while its device may be on the way out.
            self.endpoint = None;
            if let Some((id, device)) = current {
                match Endpoint::open(id, &device, &self.mailbox) {
                    Ok(endpoint) => self.endpoint = Some(endpoint),
                    Err(e) => {
                        log::info!("the volume of an output cannot be read: {}", e.code());
                        self.lost();
                    }
                }
            }
        }
        self.board.change(|state| state.outputs = outputs);
        if self.settle.is_none() {
            self.read_volume(None);
        }
        if self.retry.due.is_none() {
            self.retry.failures = 0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_audio_service_is_asked_for_less_and_less_often() {
        let now = Instant::now();
        let mut retry = Retry::default();
        assert!(!retry.take(now), "nothing failed");
        let mut waits = Vec::new();
        for _ in 0..12 {
            retry.failed(now);
            waits.push((retry.due.unwrap() - now).as_secs());
        }
        assert_eq!(waits, [2, 4, 8, 16, 32, 64, 128, 256, 300, 300, 300, 300]);
        assert!(!retry.take(now + Duration::from_secs(299)));
        assert!(retry.take(now + Duration::from_secs(300)));
        assert!(!retry.take(now + Duration::from_secs(900)), "once per failure");
    }

    #[test]
    fn the_shape_of_an_output_decides_its_kind() {
        assert_eq!(
            [Some(1), Some(3), Some(5), Some(9), Some(8), Some(99), None].map(kind_of),
            [
                OutputKind::Speakers,
                OutputKind::Headphones,
                OutputKind::Headphones,
                OutputKind::Display,
                OutputKind::Other,
                OutputKind::Other,
                OutputKind::Other,
            ]
        );
    }
}
