//! Reading and writing pictures with the codecs Windows has anyway (WIC), so no image crate is needed.

use windows::Win32::Foundation::GENERIC_READ;
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_ContainerFormatPng, GUID_WICPixelFormat32bppBGRA, IWICBitmapSource,
    IWICImagingFactory, WICBitmapDitherTypeNone, WICBitmapEncoderNoCache, WICBitmapInterpolationModeFant,
    WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, STREAM_SEEK_END, STREAM_SEEK_SET};
use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize};
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows::core::{Error, HSTRING, Result};

/// COM and WinRT on this thread, for as long as the value lives. Every thread that touches either needs one.
pub struct ComThread {
    owned: bool,
}

impl ComThread {
    pub fn new() -> Self {
        // SAFETY: balanced by the drop below. Fails when the thread is already set up differently; then it is usable
        // as it is and must not be torn down by us.
        Self { owned: unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok() }
    }
}

impl Drop for ComThread {
    fn drop(&mut self) {
        if self.owned {
            // SAFETY: balances the successful call in `new`.
            unsafe { RoUninitialize() };
        }
    }
}

/// Straight (not premultiplied) BGRA, top row first.
#[derive(Clone, PartialEq, Eq)]
pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub bgra: Vec<u8>,
}

fn factory() -> Result<IWICImagingFactory> {
    // SAFETY: a plain in-process COM object; the caller's thread holds a `ComThread`.
    unsafe { CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER) }
}

/// Reads a picture file, scaled down so that neither side is longer than `max_side`.
pub fn read_file(path: &str, max_side: u32) -> Result<Picture> {
    let factory = factory()?;
    // SAFETY: COM calls on objects that live to the end of the block.
    unsafe {
        let decoder = factory.CreateDecoderFromFilename(
            &HSTRING::from(path),
            None,
            GENERIC_READ,
            WICDecodeMetadataCacheOnDemand,
        )?;
        scaled(&factory, &decoder.GetFrame(0)?.into(), max_side)
    }
}

/// The same for a picture in memory.
pub fn read_bytes(bytes: &[u8], max_side: u32) -> Result<Picture> {
    let factory = factory()?;
    // SAFETY: SHCreateMemStream copies the bytes, so the stream does not depend on the slice.
    unsafe {
        let stream = SHCreateMemStream(Some(bytes)).ok_or_else(Error::from_thread)?;
        let decoder = factory.CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?;
        scaled(&factory, &decoder.GetFrame(0)?.into(), max_side)
    }
}

fn scaled(factory: &IWICImagingFactory, source: &IWICBitmapSource, max_side: u32) -> Result<Picture> {
    let (mut width, mut height) = (0, 0);
    // SAFETY: as in the callers. `bgra` is exactly as large as the stride and height say.
    unsafe {
        source.GetSize(&mut width, &mut height)?;
        let longest = width.max(height).max(1);
        if longest > max_side {
            width = (width * max_side / longest).max(1);
            height = (height * max_side / longest).max(1);
        }
        let scaler = factory.CreateBitmapScaler()?;
        scaler.Initialize(source, width, height, WICBitmapInterpolationModeFant)?;
        let converter = factory.CreateFormatConverter()?;
        converter.Initialize(
            &scaler,
            &GUID_WICPixelFormat32bppBGRA,
            WICBitmapDitherTypeNone,
            None,
            0.0,
            WICBitmapPaletteTypeCustom,
        )?;
        let mut bgra = vec![0; width as usize * height as usize * 4];
        converter.CopyPixels(std::ptr::null(), width * 4, &mut bgra)?;
        Ok(Picture { width, height, bgra })
    }
}

/// A PNG file, in memory.
pub fn to_png(picture: &Picture) -> Result<Vec<u8>> {
    let factory = factory()?;
    // SAFETY: COM calls on objects that live to the end of the block. The final read goes into a buffer of the size
    // the stream reported.
    unsafe {
        let stream = SHCreateMemStream(None).ok_or_else(Error::from_thread)?;
        let encoder = factory.CreateEncoder(&GUID_ContainerFormatPng, std::ptr::null())?;
        encoder.Initialize(&stream, WICBitmapEncoderNoCache)?;
        let mut frame = None;
        encoder.CreateNewFrame(&mut frame, std::ptr::null_mut())?;
        let frame = frame.ok_or_else(Error::from_thread)?;
        frame.Initialize(None)?;
        frame.SetSize(picture.width, picture.height)?;
        let mut format = GUID_WICPixelFormat32bppBGRA;
        frame.SetPixelFormat(&mut format)?;
        frame.WritePixels(picture.height, picture.width * 4, &picture.bgra)?;
        frame.Commit()?;
        encoder.Commit()?;
        let mut size = 0;
        stream.Seek(0, STREAM_SEEK_END, Some(&mut size))?;
        stream.Seek(0, STREAM_SEEK_SET, None)?;
        let mut bytes = vec![0u8; size as usize];
        let mut read = 0;
        stream.Read(bytes.as_mut_ptr().cast(), bytes.len() as u32, Some(&mut read)).ok()?;
        bytes.truncate(read as usize);
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_survives_the_trip_through_png_and_is_scaled_down() {
        let _com = ComThread::new();
        let picture = Picture { width: 64, height: 32, bgra: [10, 200, 90, 255].repeat(64 * 32) };
        let png = to_png(&picture).unwrap();
        assert_eq!(&png[1..4], b"PNG");
        assert!(read_bytes(&png, 64).unwrap() == picture);
        let small = read_bytes(&png, 16).unwrap();
        assert_eq!((small.width, small.height), (16, 8));
        assert_eq!(small.bgra[..4], [10, 200, 90, 255]);
    }

    #[test]
    fn garbage_is_an_error_not_a_crash() {
        let _com = ComThread::new();
        assert!(read_bytes(b"definitely not a picture", 16).is_err());
        assert!(read_file("C:\\does\\not\\exist.png", 16).is_err());
    }
}
