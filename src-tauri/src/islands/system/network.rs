//! Which connection this PC uses.

use std::collections::HashMap;
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};

use windows::Networking::Connectivity::{
    ConnectionProfile, NetworkConnectivityLevel, NetworkInformation, NetworkStatusChangedEventHandler,
};
use windows::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, HANDLE, NO_ERROR};
use windows::Win32::NetworkManagement::IpHelper::{
    GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, GAA_FLAG_SKIP_UNICAST,
    GetAdaptersAddresses, IP_ADAPTER_ADDRESSES_LH,
};
use windows::Win32::NetworkManagement::WiFi::{
    L2_NOTIFICATION_DATA, WLAN_NOTIFICATION_SOURCE_MSM, WlanCloseHandle, WlanOpenHandle, WlanRegisterNotification,
    wlan_notification_msm_signal_quality_change,
};
use windows::Win32::Networking::WinSock::AF_UNSPEC;
use windows::core::Result;

use super::callbacks::{Listener, call};
use super::contract::{Network, NetworkKind};

// Interface types as IANA numbers them.
const ETHERNET: u32 = 6;
const PPP: u32 = 23;
const LOOPBACK: u32 = 24;
const VIRTUAL: u32 = 53;
const WIFI: u32 = 71;
const TUNNEL: u32 = 131;
const MOBILE: [u32; 2] = [243, 244];

/// Names of adapters that belong to virtual machines and containers. They always say "connected".
const MACHINE_WORDS: [&str; 10] =
    ["hyper-v", "vethernet", "virtual", "vmware", "virtualbox", "wsl", "docker", "loopback", "npcap", "wi-fi direct"];
/// Names of adapters that carry the traffic of a VPN.
const VPN_WORDS: [&str; 16] = [
    "tap-",
    "tunnel",
    "wireguard",
    "wintun",
    "tailscale",
    "zerotier",
    "openvpn",
    "vpn",
    "wan miniport",
    "fortinet",
    "anyconnect",
    "juniper",
    "nordlynx",
    "expressvpn",
    "mullvad",
    "cloudflare",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Layer {
    /// A cable or an antenna.
    Physical,
    /// A switch for virtual machines.
    Machine,
    Vpn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Reach {
    Local,
    /// A sign-in page is in the way, for example.
    Limited,
    Internet,
}

#[derive(Debug, Clone, PartialEq)]
struct Link {
    kind: NetworkKind,
    reach: Reach,
    layer: Layer,
    name: String,
    bars: Option<u8>,
    /// Windows sends internet traffic here.
    is_default: bool,
}

fn layer_of(iana: u32, words: &str) -> Layer {
    let words = words.to_lowercase();
    let has = |list: &[&str]| list.iter().any(|word| words.contains(word));
    if has(&VPN_WORDS) || iana == TUNNEL {
        return Layer::Vpn;
    }
    if has(&MACHINE_WORDS) || iana == LOOPBACK {
        return Layer::Machine;
    }
    // The VPNs built into Windows are dial-up connections, but so is a DSL line without a router.
    let is_dsl = has(&["pppoe", "broadband"]);
    if iana == VIRTUAL || (iana == PPP && !is_dsl) { Layer::Vpn } else { Layer::Physical }
}

fn kind_of(iana: u32, wifi: bool, mobile: bool) -> NetworkKind {
    if wifi || iana == WIFI {
        NetworkKind::Wifi
    } else if mobile || MOBILE.contains(&iana) {
        NetworkKind::Cellular
    } else if iana == ETHERNET {
        NetworkKind::Ethernet
    } else {
        NetworkKind::Other
    }
}

/// Windows counts 0 to 5 bars, the UI draws 1 to 4.
fn bars_of(bars: u8) -> u8 {
    bars.clamp(1, 4)
}

/// The connection to show. Windows' default route wins. When that is a VPN, the link below it is shown together with
/// the name of the VPN. Without a default route: the best real link.
fn resolve(links: &[Link]) -> Network {
    let order = |link: &&Link| {
        let kind = match link.kind {
            NetworkKind::Ethernet => 3,
            NetworkKind::Wifi => 2,
            NetworkKind::Cellular => 1,
            NetworkKind::Other | NetworkKind::Offline => 0,
        };
        (link.is_default, link.reach, kind)
    };
    let physical = links.iter().rev().filter(|link| link.layer == Layer::Physical).max_by_key(order);
    let default = links.iter().find(|link| link.is_default);
    let Some(shown) = physical.or(default) else { return Network::default() };
    let vpn = default.filter(|link| link.layer == Layer::Vpn);
    let reach = default.map_or(shown.reach, |link| link.reach.max(shown.reach));
    let name = |link: &Link| (!link.name.trim().is_empty()).then(|| link.name.trim().to_owned());
    Network {
        kind: shown.kind,
        name: name(shown),
        bars: shown.bars,
        internet: reach == Reach::Internet,
        vpn: vpn.map(|link| name(link).unwrap_or_else(|| "VPN".to_owned())),
    }
}

/// What Windows says about the hardware behind a connection.
struct Adapter {
    description: String,
    name: String,
}

/// Every adapter by its id, in lower case and with braces.
fn adapters() -> HashMap<String, Adapter> {
    let flags = GAA_FLAG_SKIP_UNICAST | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size = 16 * 1024;
    // The list can grow between two calls.
    for _ in 0..3 {
        // In units of 8 bytes, which is how the entries are aligned.
        let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // SAFETY: the buffer has at least `size` bytes. After success it holds a list whose pointers all stay inside
        // it, and it lives until the loop below is done with it.
        unsafe {
            let answer = GetAdaptersAddresses(u32::from(AF_UNSPEC.0), flags, None, Some(first), &mut size);
            if answer == ERROR_BUFFER_OVERFLOW.0 {
                continue;
            }
            let mut found = HashMap::new();
            let mut next = if answer == NO_ERROR.0 { first.cast_const() } else { std::ptr::null() };
            while let Some(adapter) = next.as_ref() {
                let id = adapter.AdapterName.to_string().unwrap_or_default().to_lowercase();
                let text = |text: windows::core::PWSTR| {
                    if text.is_null() { String::new() } else { text.to_string().unwrap_or_default() }
                };
                let adapter_text = Adapter { description: text(adapter.Description), name: text(adapter.FriendlyName) };
                found.insert(id, adapter_text);
                next = adapter.Next;
            }
            return found;
        }
    }
    HashMap::new()
}

/// `None` for a profile that is not connected, or that disappears while it is read.
fn link_of(profile: &ConnectionProfile, default: Option<&str>, adapters: &HashMap<String, Adapter>) -> Option<Link> {
    let reach = match profile.GetNetworkConnectivityLevel().ok()? {
        NetworkConnectivityLevel::InternetAccess => Reach::Internet,
        NetworkConnectivityLevel::ConstrainedInternetAccess => Reach::Limited,
        NetworkConnectivityLevel::LocalAccess => Reach::Local,
        _ => return None,
    };
    let hardware = profile.NetworkAdapter().ok();
    let iana = hardware.as_ref().and_then(|adapter| adapter.IanaInterfaceType().ok()).unwrap_or(0);
    let id = hardware.and_then(|adapter| adapter.NetworkAdapterId().ok());
    let adapter = id.and_then(|id| adapters.get(&format!("{{{id:?}}}").to_lowercase()));
    let kind = kind_of(
        iana,
        profile.IsWlanConnectionProfile().unwrap_or(false),
        profile.IsWwanConnectionProfile().unwrap_or(false),
    );
    let layer = layer_of(iana, &adapter.map(|a| format!("{} {}", a.description, a.name)).unwrap_or_default());
    // For Wi-Fi the profile has the name of the network. Asking for the SSID itself would make Windows ask the user
    // for the location permission. All others are called what Windows calls their adapter.
    let profile_name = profile.ProfileName().map(|name| name.to_string_lossy()).unwrap_or_default();
    let name = match (kind, adapter) {
        (NetworkKind::Wifi | NetworkKind::Cellular, _) | (_, None) => profile_name.clone(),
        (_, Some(adapter)) if adapter.name.is_empty() => profile_name.clone(),
        (_, Some(adapter)) => adapter.name.clone(),
    };
    let has_bars = matches!(kind, NetworkKind::Wifi | NetworkKind::Cellular);
    let bars = has_bars.then(|| profile.GetSignalBars().and_then(|bars| bars.Value()).ok()).flatten().map(bars_of);
    let is_default = default.is_some_and(|default| key_of(profile).as_deref() == Some(default));
    Some(Link { kind, reach, layer, name, bars, is_default })
}

/// Windows hands out a new object every time, so profiles are told apart by adapter and name.
fn key_of(profile: &ConnectionProfile) -> Option<String> {
    Some(format!("{:?}|{}", profile.NetworkAdapter().ok()?.NetworkAdapterId().ok()?, profile.ProfileName().ok()?))
}

pub fn read() -> Result<Network> {
    let internet = NetworkInformation::GetInternetConnectionProfile().ok();
    let default = internet.as_ref().and_then(key_of);
    let adapters = adapters();
    let profiles = NetworkInformation::GetConnectionProfiles()?;
    let links: Vec<Link> =
        profiles.into_iter().filter_map(|profile| link_of(&profile, default.as_deref(), &adapters)).collect();
    Ok(resolve(&links))
}

/// Calls back when a connection changed, and when the Wi-Fi signal got clearly better or worse.
pub struct Watch {
    token: Option<i64>,
    wifi: HANDLE,
    _listener: Listener,
}

unsafe extern "system" fn on_wifi(data: *mut L2_NOTIFICATION_DATA, context: *mut c_void) {
    // SAFETY: Windows passes a valid notification for the duration of the call. The code says that its data is one
    // 32-bit number, and the size is checked as well.
    let quality = unsafe {
        data.as_ref()
            .filter(|data| data.NotificationCode == wlan_notification_msm_signal_quality_change.0 as u32)
            .filter(|data| data.dwDataSize as usize >= size_of::<u32>() && !data.pData.is_null())
            .map(|data| data.pData.cast::<u32>().read_unaligned())
    };
    if let Some(quality) = quality {
        call(context, quality);
    }
}

impl Watch {
    pub fn start(changed: impl Fn() + Clone + Send + Sync + 'static) -> Self {
        let on_change = changed.clone();
        let handler = NetworkStatusChangedEventHandler::new(move |_| {
            on_change();
            Ok(())
        });
        let token = NetworkInformation::NetworkStatusChanged(&handler)
            .map_err(|e| log::warn!("changes of the network will not be noticed: {}", e.code()))
            .ok();
        // The signal wavers all the time; only steps of 10 % are worth a look.
        let last = AtomicU32::new(u32::MAX);
        let listener = Listener::new(move |quality| {
            if last.swap(quality / 10, Ordering::Relaxed) != quality / 10 {
                changed();
            }
        });
        let mut wifi = HANDLE::default();
        let mut version = 0;
        // SAFETY: the out pointers are locals. The context is a number, not a pointer. Without the Wi-Fi service or
        // an adapter both calls only return an error.
        let watched = unsafe {
            // A PC without Wi-Fi fails here, which is fine.
            if WlanOpenHandle(2, None, &mut version, &mut wifi) == NO_ERROR.0 {
                let source = WLAN_NOTIFICATION_SOURCE_MSM;
                WlanRegisterNotification(wifi, source, true, Some(on_wifi), Some(listener.context()), None, None)
            } else {
                NO_ERROR.0
            }
        };
        if watched != NO_ERROR.0 {
            log::info!("changes of the wi-fi signal will not be noticed: error {watched}");
        }
        Self { token, wifi, _listener: listener }
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        if let Some(token) = self.token {
            let _ = NetworkInformation::RemoveNetworkStatusChanged(token);
        }
        if !self.wifi.is_invalid() {
            // SAFETY: the handle from `start`, closed once. This ends its notifications as well.
            unsafe { WlanCloseHandle(self.wifi, None) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(kind: NetworkKind, reach: Reach, layer: Layer, name: &str, is_default: bool) -> Link {
        Link { kind, reach, layer, name: name.to_owned(), bars: None, is_default }
    }

    #[test]
    fn the_default_route_wins() {
        let links = [
            link(NetworkKind::Ethernet, Reach::Internet, Layer::Physical, "Ethernet", false),
            Link { bars: Some(3), ..link(NetworkKind::Wifi, Reach::Internet, Layer::Physical, "Home", true) },
        ];
        let expected =
            Network { kind: NetworkKind::Wifi, name: Some("Home".into()), bars: Some(3), internet: true, vpn: None };
        assert_eq!(resolve(&links), expected);
    }

    #[test]
    fn a_vpn_shows_the_link_below_it() {
        let vpn = link(NetworkKind::Other, Reach::Internet, Layer::Vpn, "Work", true);
        let links = [vpn.clone(), link(NetworkKind::Wifi, Reach::Local, Layer::Physical, "Home", false)];
        let network = resolve(&links);
        assert_eq!((network.kind, network.internet, network.vpn.as_deref()), (NetworkKind::Wifi, true, Some("Work")));
        // Nothing below it that Windows would tell us about.
        let network = resolve(&[vpn]);
        assert_eq!((network.kind, network.internet, network.vpn.as_deref()), (NetworkKind::Other, true, Some("Work")));
    }

    #[test]
    fn a_switch_for_virtual_machines_is_not_a_vpn_and_not_a_connection() {
        let switch = link(NetworkKind::Ethernet, Reach::Local, Layer::Machine, "vEthernet", false);
        assert_eq!(resolve(std::slice::from_ref(&switch)), Network::default());
        // Unless the PC really goes online through it.
        let bridge = Link { is_default: true, reach: Reach::Internet, ..switch };
        let network = resolve(&[bridge]);
        assert_eq!((network.kind, network.internet, network.vpn), (NetworkKind::Ethernet, true, None));
    }

    #[test]
    fn an_idle_vpn_is_not_mentioned() {
        let links = [
            link(NetworkKind::Other, Reach::Local, Layer::Vpn, "Tailscale", false),
            link(NetworkKind::Wifi, Reach::Internet, Layer::Physical, "Home", true),
        ];
        assert_eq!(resolve(&links).vpn, None);
    }

    #[test]
    fn without_internet_the_best_link_is_shown_and_nothing_means_offline() {
        let links = [
            link(NetworkKind::Wifi, Reach::Limited, Layer::Physical, "Hotel", false),
            link(NetworkKind::Ethernet, Reach::Local, Layer::Physical, "Ethernet", false),
        ];
        let network = resolve(&links);
        assert_eq!((network.name.as_deref(), network.internet), (Some("Hotel"), false));
        assert_eq!(resolve(&[]), Network::default());
        assert_eq!(resolve(&[]).kind, NetworkKind::Offline);
    }

    #[test]
    fn adapters_are_sorted_into_layers() {
        assert_eq!(layer_of(ETHERNET, "Intel(R) Ethernet Connection Ethernet"), Layer::Physical);
        assert_eq!(layer_of(WIFI, "Realtek 8821CE Wireless LAN Wi-Fi"), Layer::Physical);
        assert_eq!(layer_of(ETHERNET, "Hyper-V Virtual Ethernet Adapter vEthernet (WSL)"), Layer::Machine);
        assert_eq!(layer_of(ETHERNET, "VirtualBox Host-Only Ethernet Adapter"), Layer::Machine);
        assert_eq!(layer_of(VIRTUAL, "Tailscale Tunnel Tailscale"), Layer::Vpn);
        assert_eq!(layer_of(ETHERNET, "TAP-Windows Adapter V9"), Layer::Vpn);
        assert_eq!(layer_of(PPP, "Office Office"), Layer::Vpn);
        assert_eq!(layer_of(PPP, "Broadband Connection"), Layer::Physical);
        assert_eq!(layer_of(ETHERNET, ""), Layer::Physical);
    }

    #[test]
    fn kinds_and_bars() {
        assert_eq!(kind_of(ETHERNET, true, false), NetworkKind::Wifi);
        assert_eq!(kind_of(243, false, false), NetworkKind::Cellular);
        assert_eq!(kind_of(ETHERNET, false, false), NetworkKind::Ethernet);
        assert_eq!(kind_of(0, false, false), NetworkKind::Other);
        assert_eq!([0, 1, 2, 3, 4, 5].map(bars_of), [1, 1, 2, 3, 4, 4]);
    }
}
