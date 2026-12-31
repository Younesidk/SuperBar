//! Pictures of apps, as large and as clean as Windows has them.

use windows::Win32::Foundation::{HWND, LPARAM, PROPERTYKEY, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC, GetDIBits, GetObjectW, HBITMAP,
    ReleaseDC,
};
use windows::Win32::UI::Shell::{
    ExtractIconExW, IShellItem2, IShellItemImageFactory, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY,
    SIIGBF_ICONONLY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, GCLP_HICON, GCLP_HICONSM, GetClassLongPtrW, GetIconInfo, HICON, ICON_BIG, ICON_SMALL, ICON_SMALL2,
    ICONINFO, PrivateExtractIconsW, SMTO_ABORTIFHUNG, SMTO_BLOCK, SendMessageTimeoutW, WM_GETICON,
};
use windows::core::{HSTRING, Interface, Result};

use crate::picture::Picture;

use super::sta::taken;

/// The largest size icon files and packages come in.
pub const SIZE_PX: i32 = 256;
/// A hung window is skipped after this long.
const WINDOW_PATIENCE_MS: u32 = 100;

/// Name and picture of anything the shell can parse: a file, a shortcut, `shell:AppsFolder\<id>`.
pub struct ShellItem(IShellItem2);

impl From<IShellItem2> for ShellItem {
    fn from(item: IShellItem2) -> Self {
        Self(item)
    }
}

impl ShellItem {
    pub fn open(name: &str) -> Result<Self> {
        // SAFETY: the string outlives the call; the calling thread has COM.
        unsafe { SHCreateItemFromParsingName(&HSTRING::from(name), None) }.map(Self)
    }

    pub fn text(&self, key: &PROPERTYKEY) -> Option<String> {
        // SAFETY: a COM call; the string is freed by `taken`.
        unsafe { self.0.GetString(key) }.ok().and_then(taken)
    }

    pub fn name(&self) -> Option<String> {
        // SAFETY: a COM call; the string is freed by `taken`.
        unsafe { self.0.GetDisplayName(SIGDN_NORMALDISPLAY) }.ok().and_then(taken)
    }

    pub fn picture(&self) -> Option<Picture> {
        // SAFETY: a COM call that hands us the bitmap, which is deleted below.
        let bitmap = unsafe {
            let factory: IShellItemImageFactory = self.0.cast().ok()?;
            factory.GetImage(SIZE { cx: SIZE_PX, cy: SIZE_PX }, SIIGBF_ICONONLY).ok()?
        };
        let picture = read_bitmap(bitmap).map(|mut picture| {
            if !has_alpha(&picture) {
                picture.bgra.chunks_exact_mut(4).for_each(|pixel| pixel[3] = 255);
            }
            picture
        });
        // SAFETY: ours, and not used any more.
        let _ = unsafe { DeleteObject(bitmap.into()) };
        picture
    }
}

/// How many icons a file has inside.
pub fn count(path: &str) -> u32 {
    // SAFETY: with index -1 the call only counts.
    unsafe { ExtractIconExW(&HSTRING::from(path), -1, None, None, 0) }
}

/// An icon out of an exe, dll or ico file.
pub fn from_file(path: &str, index: i32) -> Option<Picture> {
    let mut name = [0u16; 260];
    let mut length = 0;
    for (slot, unit) in name.iter_mut().zip(path.encode_utf16()) {
        *slot = unit;
        length += 1;
    }
    // Longer paths do not fit into this call.
    if length >= name.len() {
        return None;
    }
    let mut icons = [HICON::default()];
    // SAFETY: the name is null-terminated and the array has room for the one icon asked for.
    let found = unsafe { PrivateExtractIconsW(&name, index, SIZE_PX, SIZE_PX, Some(&mut icons), None, 0) };
    if found == 0 || found == u32::MAX || icons[0].is_invalid() {
        return None;
    }
    let picture = from_icon(icons[0]);
    // SAFETY: ours, and not used any more.
    let _ = unsafe { DestroyIcon(icons[0]) };
    picture
}

/// The icon a window shows in its corner. It belongs to the window: it is copied, never destroyed.
pub fn from_window(window: HWND) -> Option<Picture> {
    for kind in [ICON_BIG, ICON_SMALL2, ICON_SMALL] {
        let mut icon = 0;
        // SAFETY: `icon` outlives the call, which gives up on hung windows.
        let answered = unsafe {
            SendMessageTimeoutW(
                window,
                WM_GETICON,
                WPARAM(kind as usize),
                LPARAM(0),
                SMTO_ABORTIFHUNG | SMTO_BLOCK,
                WINDOW_PATIENCE_MS,
                Some(&mut icon),
            )
        };
        if answered.0 == 0 {
            break;
        }
        if icon != 0 {
            return from_icon(HICON(icon as *mut _));
        }
    }
    // SAFETY: reads a number; a dead window gives 0.
    let class = unsafe { [GetClassLongPtrW(window, GCLP_HICON), GetClassLongPtrW(window, GCLP_HICONSM)] };
    class.into_iter().find(|icon| *icon != 0).and_then(|icon| from_icon(HICON(icon as *mut _)))
}

pub fn from_icon(icon: HICON) -> Option<Picture> {
    let mut info = ICONINFO::default();
    // SAFETY: `info` outlives the call. Its two bitmaps are ours and deleted below.
    unsafe { GetIconInfo(icon, &mut info) }.ok()?;
    let picture = if info.hbmColor.is_invalid() { None } else { read_bitmap(info.hbmColor) };
    let picture = picture.map(|mut picture| {
        if !has_alpha(&picture) {
            // An old icon: the second bitmap says where it is transparent (white).
            let mask = read_bitmap(info.hbmMask).filter(|mask| mask.bgra.len() == picture.bgra.len());
            for (at, pixel) in picture.bgra.chunks_exact_mut(4).enumerate() {
                pixel[3] = if mask.as_ref().is_some_and(|mask| mask.bgra[at * 4] != 0) { 0 } else { 255 };
            }
        }
        picture
    });
    for bitmap in [info.hbmColor, info.hbmMask] {
        if !bitmap.is_invalid() {
            // SAFETY: ours, and not used any more.
            let _ = unsafe { DeleteObject(bitmap.into()) };
        }
    }
    picture
}

fn has_alpha(picture: &Picture) -> bool {
    picture.bgra.chunks_exact(4).any(|pixel| pixel[3] != 0)
}

fn read_bitmap(bitmap: HBITMAP) -> Option<Picture> {
    let mut info = BITMAP::default();
    // SAFETY: the buffer is a whole BITMAP and the size says so.
    let read = unsafe { GetObjectW(bitmap.into(), size_of::<BITMAP>() as i32, Some((&raw mut info).cast())) };
    let (width, height) = (info.bmWidth, info.bmHeight.abs());
    if read == 0 || !(1..=1024).contains(&width) || !(1..=1024).contains(&height) {
        return None;
    }
    let mut bgra = vec![0u8; width as usize * height as usize * 4];
    let mut header = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            // Negative: top row first.
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    // SAFETY: `bgra` holds exactly the rows and the format the header asks for. The screen's DC is given back.
    let lines = unsafe {
        let dc = GetDC(None);
        let lines =
            GetDIBits(dc, bitmap, 0, height as u32, Some(bgra.as_mut_ptr().cast()), &mut header, DIB_RGB_COLORS);
        ReleaseDC(None, dc);
        lines
    };
    (lines != 0).then_some(Picture { width: width as u32, height: height as u32, bgra })
}
