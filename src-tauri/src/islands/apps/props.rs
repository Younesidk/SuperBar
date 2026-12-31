//! The shell properties this island reads.

use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::core::{BSTR, GUID};

const fn key(fmtid: u128, pid: u32) -> PROPERTYKEY {
    PROPERTYKEY { fmtid: GUID::from_u128(fmtid), pid }
}

const APP_USER_MODEL: u128 = 0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3;

pub const RELAUNCH_COMMAND: PROPERTYKEY = key(APP_USER_MODEL, 2);
pub const RELAUNCH_ICON: PROPERTYKEY = key(APP_USER_MODEL, 3);
pub const RELAUNCH_NAME: PROPERTYKEY = key(APP_USER_MODEL, 4);
pub const APP_ID: PROPERTYKEY = key(APP_USER_MODEL, 5);
/// What an entry of the Start menu's list starts, and with which arguments.
pub const LINK_TARGET: PROPERTYKEY = key(0xb9b4b3fc_2b51_4a42_b5d8_324146afcf25, 2);
pub const LINK_ARGUMENTS: PROPERTYKEY = key(0x436f2667_14e2_4feb_b30a_146c53b5b674, 100);
/// "Visual Studio Code" rather than "Code.exe".
pub const FILE_DESCRIPTION: PROPERTYKEY = key(0x0cef7d53_fa64_11d1_a203_0000f81fedee, 3);

pub fn text(store: &IPropertyStore, key: &PROPERTYKEY) -> Option<String> {
    // SAFETY: a COM call; the value frees itself.
    let value = unsafe { store.GetValue(key) }.ok()?;
    let text = BSTR::try_from(&value).ok()?.to_string();
    (!text.trim().is_empty()).then_some(text)
}
