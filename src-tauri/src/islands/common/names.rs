//! What a program calls itself.

use windows::Win32::Storage::EnhancedStorage::PKEY_FileDescription;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{IShellItem2, SHCreateItemFromParsingName};
use windows::core::HSTRING;

/// "Visual Studio Code" for the path of `Code.exe`. The calling thread must have COM.
pub fn file_description(path: &str) -> Option<String> {
    // SAFETY: COM calls on a live object; the string is copied, then given back to the allocator it came from.
    unsafe {
        let item: IShellItem2 = SHCreateItemFromParsingName(&HSTRING::from(path), None).ok()?;
        let text = item.GetString(&PKEY_FileDescription).ok()?;
        let copy = text.to_string().ok();
        CoTaskMemFree(Some(text.0.cast()));
        copy.map(|name| name.trim().to_owned()).filter(|name| !name.is_empty())
    }
}
