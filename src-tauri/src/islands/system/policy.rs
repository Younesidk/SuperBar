//! Changing the default sound output. Windows has no public call for it. This is the interface its own settings use;
//! it has been the same since Windows 7, but nothing guarantees that, so it is kept apart and every answer is checked.

use windows::Win32::Media::Audio::{ERole, eCommunications, eConsole, eMultimedia};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
use windows::core::{GUID, HRESULT, HSTRING, IUnknown, IUnknown_Vtbl, PCWSTR, Result, interface};

const POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

/// Only `set_default_endpoint` is ever called. The ones before it are here because the order is the interface.
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn get_mix_format(&self) -> HRESULT;
    fn get_device_format(&self) -> HRESULT;
    fn reset_device_format(&self) -> HRESULT;
    fn set_device_format(&self) -> HRESULT;
    fn get_processing_period(&self) -> HRESULT;
    fn set_processing_period(&self) -> HRESULT;
    fn get_share_mode(&self) -> HRESULT;
    fn set_share_mode(&self) -> HRESULT;
    fn get_property_value(&self) -> HRESULT;
    fn set_property_value(&self) -> HRESULT;
    fn set_default_endpoint(&self, device: PCWSTR, role: ERole) -> HRESULT;
}

fn client() -> Result<IPolicyConfig> {
    // SAFETY: a plain COM object; it is asked for exactly this interface and gives an error when it lacks it.
    unsafe { CoCreateInstance(&POLICY_CONFIG_CLIENT, None, CLSCTX_ALL) }
}

/// Makes this the output for everything, calls included, as the Windows volume flyout does. `device` must be the id
/// of an active output.
pub fn make_default(device: &str) -> Result<()> {
    let client = client()?;
    let device = HSTRING::from(device);
    for role in [eConsole, eMultimedia, eCommunications] {
        // SAFETY: the signature Windows has used since version 7; the string outlives the call.
        unsafe { client.set_default_endpoint(PCWSTR(device.as_ptr()), role) }.ok()?;
    }
    Ok(())
}

/// Whether this Windows still has the interface. Changes nothing.
#[cfg(test)]
pub fn is_available() -> bool {
    client().is_ok()
}
