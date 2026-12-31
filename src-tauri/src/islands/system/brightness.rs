//! The brightness of the built-in display, through WMI: the only way that keeps Windows' own slider in step. A power
//! notification says when it changed. On its own thread, because WMI is slow.

use std::ffi::c_void;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HANDLE, WIN32_ERROR};
use windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, CoCreateInstance, CoSetProxyBlanket, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL,
    RPC_C_IMP_LEVEL_IMPERSONATE,
};
use windows::Win32::System::Power::{
    DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS, HPOWERNOTIFY, PowerSettingRegisterNotification,
    PowerSettingUnregisterNotification,
};
use windows::Win32::System::SystemServices::GUID_DEVICE_POWER_POLICY_VIDEO_BRIGHTNESS;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::{
    IEnumWbemClassObject, IWbemClassObject, IWbemLocator, IWbemServices, WBEM_E_INVALID_CLASS, WBEM_E_NOT_FOUND,
    WBEM_E_NOT_SUPPORTED, WBEM_FLAG_FORWARD_ONLY, WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_FLAG_RETURN_WBEM_COMPLETE,
    WbemLocator,
};
use windows::Win32::UI::WindowsAndMessaging::DEVICE_NOTIFY_CALLBACK;
use windows::core::{BSTR, Error, IUnknown, PCWSTR, Result, w};

use super::board::{Board, Settled};
use super::callbacks::{Listener, call};
use crate::islands::common::burst::{Burst, earliest};
use crate::islands::common::{Inbox, Mailbox, Next, Worker};

const NTLM: u32 = 10;
const NO_AUTHORIZATION: u32 = 0;
const ANSWER_LIMIT_MS: i32 = 5000;
/// Windows fades to the new level. Before that is over, its answers only confuse the slider.
const SETTLE: Duration = Duration::from_millis(600);

pub enum Message {
    /// Windows or the brightness keys changed it.
    Changed,
    Set(u8),
    Suspend(bool),
    /// Also when displays came or went, for example when the lid was closed.
    Refresh,
}

pub fn start(board: Board) -> Worker<Message> {
    Worker::start("system-brightness", move |inbox, mailbox| run(inbox, mailbox, board))
}

fn run(inbox: &Inbox<Message>, mailbox: &Mailbox<Message>, board: Board) {
    let _notification = Notification::register(mailbox)
        .map_err(|e| log::info!("changes of the brightness will not be noticed: {}", e.code()))
        .ok();
    let mut desk = Desk {
        board,
        panel: None,
        changes: Burst::new(150, 500),
        wanted: None,
        settle: None,
        settled: Settled::default(),
        suspended: false,
    };
    desk.read(None);
    while !inbox.stopping() {
        match inbox.next(desk.due()) {
            Next::Message(message) => desk.handle(message),
            Next::Due => desk.catch_up(),
            Next::Stop => break,
        }
    }
}

struct Notification {
    handle: HPOWERNOTIFY,
    _listener: Listener,
}

unsafe extern "system" fn on_power_setting(context: *const c_void, _: u32, _: *const c_void) -> u32 {
    call(context, 0);
    0
}

impl Notification {
    fn register(mailbox: &Mailbox<Message>) -> Result<Self> {
        let mailbox = mailbox.clone();
        let listener = Listener::new(move |_| mailbox.send(Message::Changed));
        let recipient =
            DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback: Some(on_power_setting), Context: listener.context() };
        let mut handle = std::ptr::null_mut();
        // SAFETY: Windows copies `recipient` during the call. The context is a number, not a pointer.
        let answer = unsafe {
            PowerSettingRegisterNotification(
                &GUID_DEVICE_POWER_POLICY_VIDEO_BRIGHTNESS,
                DEVICE_NOTIFY_CALLBACK,
                HANDLE((&raw const recipient).cast_mut().cast()),
                &mut handle,
            )
        };
        if answer != WIN32_ERROR(0) {
            return Err(Error::from(answer.to_hresult()));
        }
        Ok(Self { handle: HPOWERNOTIFY(handle as isize), _listener: listener })
    }
}

impl Drop for Notification {
    fn drop(&mut self) {
        // SAFETY: the handle from `register`, given back once.
        let _ = unsafe { PowerSettingUnregisterNotification(self.handle) };
    }
}

/// Calls into WMI run with the rights of this user. Must be the very pointer that is used later: a `cast` gives another
/// proxy, with settings of its own.
fn allow_impersonation<'a>(proxy: impl Into<&'a IUnknown>) -> Result<()> {
    let proxy: &IUnknown = proxy.into();
    // SAFETY: a COM call on a live proxy, with no pointers to our memory.
    unsafe {
        CoSetProxyBlanket(
            proxy,
            NTLM,
            NO_AUTHORIZATION,
            PCWSTR::null(),
            RPC_C_AUTHN_LEVEL_CALL,
            RPC_C_IMP_LEVEL_IMPERSONATE,
            None,
            EOAC_NONE,
        )
    }
}

/// The connection to WMI.
struct Panel(IWbemServices);

impl Panel {
    fn connect() -> Result<Self> {
        let nobody = BSTR::new();
        // SAFETY: plain COM calls; the strings live until they return.
        let services = unsafe {
            let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
            locator.ConnectServer(&BSTR::from("ROOT\\WMI"), &nobody, &nobody, &nobody, 0, &nobody, None)?
        };
        allow_impersonation(&services)?;
        Ok(Self(services))
    }

    /// Which display it is, and its level. `None` when there is no built-in display that is on.
    fn read(&self) -> Result<Option<(String, u8)>> {
        match self.query() {
            Err(e)
                if [WBEM_E_NOT_SUPPORTED, WBEM_E_NOT_FOUND, WBEM_E_INVALID_CLASS].iter().any(|n| n.0 == e.code().0) =>
            {
                Ok(None)
            }
            answer => answer,
        }
    }

    fn query(&self) -> Result<Option<(String, u8)>> {
        let query = BSTR::from("SELECT InstanceName, CurrentBrightness FROM WmiMonitorBrightness WHERE Active = TRUE");
        let mut found = [None];
        let mut count = 0;
        // SAFETY: COM calls on live objects; `found` and `count` outlive the call that fills them.
        unsafe {
            let flags = WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY;
            let answers: IEnumWbemClassObject = self.0.ExecQuery(&BSTR::from("WQL"), &query, flags, None)?;
            allow_impersonation(&answers)?;
            answers.Next(ANSWER_LIMIT_MS, &mut found, &mut count).ok()?;
        }
        let Some(display) = found[0].take() else { return Ok(None) };
        let name = BSTR::try_from(&property(&display, w!("InstanceName"))?)?.to_string();
        let level = u32::try_from(&property(&display, w!("CurrentBrightness"))?)?;
        Ok(Some((name, level.min(100) as u8)))
    }

    fn set(&self, level: u8) -> Result<()> {
        let Some((name, _)) = self.read()? else { return Ok(()) };
        let class = BSTR::from("WmiMonitorBrightnessMethods");
        let method = w!("WmiSetBrightness");
        let name = name.replace('\\', "\\\\").replace('"', "\\\"");
        let display = BSTR::from(format!("WmiMonitorBrightnessMethods.InstanceName=\"{name}\""));
        // SAFETY: COM calls on live objects; every out pointer is a local that outlives its call.
        unsafe {
            let (mut definition, mut inputs, mut outputs) = (None, None, None);
            self.0.GetObject(&class, WBEM_FLAG_RETURN_WBEM_COMPLETE, None, Some(&mut definition), None)?;
            let definition: IWbemClassObject = definition.ok_or_else(Error::empty)?;
            definition.GetMethod(method, 0, &mut inputs, &mut outputs)?;
            let inputs = inputs.ok_or_else(Error::empty)?.SpawnInstance(0)?;
            inputs.Put(w!("Timeout"), 0, &VARIANT::from(1i32), 0)?;
            inputs.Put(w!("Brightness"), 0, &VARIANT::from(level), 0)?;
            let method = BSTR::from(method.to_string()?);
            self.0.ExecMethod(&display, &method, WBEM_FLAG_RETURN_WBEM_COMPLETE, None, &inputs, None, None)
        }
    }
}

fn property(object: &IWbemClassObject, name: PCWSTR) -> Result<VARIANT> {
    let mut value = VARIANT::default();
    // SAFETY: a COM call that fills the local.
    unsafe { object.Get(name, 0, &mut value, None, None)? };
    Ok(value)
}

struct Desk {
    board: Board,
    /// Connected when it is needed first, and again after WMI restarted.
    panel: Option<Panel>,
    changes: Burst,
    /// The newest wish of the slider. Older ones are never carried out.
    wanted: Option<u8>,
    settle: Option<(Instant, u8)>,
    settled: Settled,
    suspended: bool,
}

impl Desk {
    fn due(&self) -> Option<Instant> {
        // A wish is carried out as soon as no newer one is waiting in the inbox.
        let wish = self.wanted.map(|_| Instant::now());
        let changes = if self.suspended { None } else { self.changes.due() };
        earliest([wish, changes, self.settle.map(|(due, _)| due)])
    }

    fn handle(&mut self, message: Message) {
        match message {
            Message::Set(level) => self.wanted = Some(level.min(100)),
            Message::Changed if self.settle.is_none() && self.wanted.is_none() => self.changes.hit(Instant::now()),
            Message::Changed => {}
            Message::Refresh => self.changes.hit(Instant::now()),
            Message::Suspend(suspended) => {
                self.suspended = suspended;
                if !suspended {
                    self.read(None);
                }
            }
        }
    }

    fn catch_up(&mut self) {
        let now = Instant::now();
        if let Some(level) = self.wanted.take() {
            match self.with_panel(|panel| panel.set(level)) {
                Ok(()) => {
                    self.board.change(|state| state.brightness = state.brightness.map(|_| level));
                    self.settle = Some((Instant::now() + SETTLE, level));
                }
                Err(e) => {
                    log::info!("the brightness could not be changed: {}", e.code());
                    self.read(None);
                }
            }
        }
        if let Some((due, wanted)) = self.settle
            && due <= now
        {
            self.settle = None;
            self.read(Some(wanted));
        }
        if !self.suspended && self.changes.take(now) {
            self.read(None);
        }
    }

    /// Connects when needed. After an error the connection is made anew once: WMI may have been restarted.
    fn with_panel<T>(&mut self, task: impl Fn(&Panel) -> Result<T>) -> Result<T> {
        if let Some(panel) = &self.panel
            && let Ok(answer) = task(panel)
        {
            return Ok(answer);
        }
        self.panel = None;
        let panel = Panel::connect()?;
        let answer = task(&panel)?;
        self.panel = Some(panel);
        Ok(answer)
    }

    fn read(&mut self, wanted: Option<u8>) {
        let level = match self.with_panel(Panel::read) {
            Ok(display) => display.map(|(_, level)| level),
            Err(e) => {
                log::info!("the brightness cannot be read: {}", e.code());
                None
            }
        };
        let shown = level.map(|level| match wanted {
            Some(wanted) => self.settled.after(wanted, level),
            None => self.settled.shown(level),
        });
        self.board.change(|state| state.brightness = shown);
    }
}

/// For the tests: the display without the island in between.
#[cfg(test)]
pub fn read_directly() -> Option<u8> {
    Panel::connect().and_then(|panel| panel.read()).unwrap().map(|(_, level)| level)
}

#[cfg(test)]
pub fn set_directly(level: u8) -> Result<()> {
    Panel::connect()?.set(level)
}
