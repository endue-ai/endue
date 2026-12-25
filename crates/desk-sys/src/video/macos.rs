//! An H.264 MP4 through AVFoundation (ADR 0831): an AVAssetWriter with one video input fed by a
//! pixel buffer adaptor. Each picture becomes a BGRA CVPixelBuffer stamped with the time it starts;
//! the session ends at the sum of the holds, so the last picture shows its whole time.
// Each unsafe block calls AVFoundation or CoreVideo as their headers say; see its SAFETY line.
#![allow(unsafe_code)]

use std::path::Path;
use std::ptr::NonNull;
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_av_foundation::{
    AVAssetWriter, AVAssetWriterInput, AVAssetWriterInputPixelBufferAdaptor, AVAssetWriterStatus,
    AVFileTypeMPEG4, AVMediaTypeVideo, AVVideoCodecKey, AVVideoCodecTypeH264, AVVideoHeightKey,
    AVVideoWidthKey,
};
use objc2_core_media::CMTime;
use objc2_core_video::{
    CVPixelBuffer, CVPixelBufferCreate, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow,
    CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress,
    kCVPixelFormatType_32BGRA, kCVReturnSuccess,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};

use super::{Picture, Size};
use crate::{Error, ErrorCode};

/// Milliseconds: the time scale of the stamps.
const SCALE: i32 = 1000;
/// How long the writer may take to take the next picture, and to finish.
const WAIT: Duration = Duration::from_secs(60);

fn failed(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::IoError, message)
}

fn stamp(at: Duration) -> CMTime {
    let ms = i64::try_from(at.as_millis()).unwrap_or(i64::MAX);
    // SAFETY: a plain value constructor with a positive time scale.
    unsafe { CMTime::new(ms, SCALE) }
}

/// One picture as a BGRA pixel buffer of `size`.
fn buffer(picture: &Picture, size: Size) -> Result<Retained<CVPixelBuffer>, Error> {
    let index = |n: u32| usize::try_from(n).unwrap_or(usize::MAX);
    let (width, height) = (index(size.width), index(size.height));
    let mut out: *mut CVPixelBuffer = std::ptr::null_mut();
    // SAFETY: `out` is a valid place for the new buffer; no attributes, the default allocator.
    let made = unsafe {
        CVPixelBufferCreate(
            None,
            width,
            height,
            kCVPixelFormatType_32BGRA,
            None,
            NonNull::from(&mut out),
        )
    };
    let made_ok = made == kCVReturnSuccess;
    // SAFETY: CVPixelBufferCreate hands over a +1 reference on success.
    let pixels = NonNull::new(out)
        .filter(|_| made_ok)
        .and_then(|p| unsafe { Retained::from_raw(p.as_ptr()) })
        .ok_or_else(|| failed("the system did not make a picture buffer"))?;
    // SAFETY: the buffer is ours, locked for writing while its rows are copied in.
    unsafe {
        if CVPixelBufferLockBaseAddress(&pixels, CVPixelBufferLockFlags(0)) != kCVReturnSuccess {
            return Err(failed("the system did not lend the picture buffer"));
        }
        let base = CVPixelBufferGetBaseAddress(&pixels).cast::<u8>();
        let stride = CVPixelBufferGetBytesPerRow(&pixels);
        if !base.is_null() && stride >= width * 4 {
            for (y, row) in picture
                .rgba
                .chunks_exact(width * 4)
                .take(height)
                .enumerate()
            {
                let line = std::slice::from_raw_parts_mut(base.add(y * stride), width * 4);
                let (to, _) = line.as_chunks_mut::<4>();
                let (from, _) = row.as_chunks::<4>();
                for (to, [r, g, b, a]) in to.iter_mut().zip(from) {
                    *to = [*b, *g, *r, *a];
                }
            }
        }
        CVPixelBufferUnlockBaseAddress(&pixels, CVPixelBufferLockFlags(0));
    }
    Ok(pixels)
}

/// What the writer said went wrong, or `what`.
fn why(writer: &AVAssetWriter, what: &str) -> Error {
    // SAFETY: reading the writer's own error, on the thread that drives it.
    let error = unsafe { writer.error() };
    let said = error.map(|e| e.localizedDescription().to_string());
    failed(said.map_or_else(|| what.to_owned(), |s| format!("{what}: {s}")))
}

pub(super) fn write(pictures: &[Picture], size: Size, out: &Path) -> Result<(), Error> {
    let path = NSString::from_str(&out.to_string_lossy());
    let url = NSURL::fileURLWithPath(&path);
    // SAFETY: AVFoundation's constants are present on every supported macOS; a missing one fails.
    let (file_type, media, codec, codec_key, width_key, height_key) = unsafe {
        (
            AVFileTypeMPEG4,
            AVMediaTypeVideo,
            AVVideoCodecTypeH264,
            AVVideoCodecKey,
            AVVideoWidthKey,
            AVVideoHeightKey,
        )
    };
    let missing = || failed("this macOS cannot write H.264 video");
    let (file_type, media) = (file_type.ok_or_else(missing)?, media.ok_or_else(missing)?);
    let (codec, codec_key) = (codec.ok_or_else(missing)?, codec_key.ok_or_else(missing)?);
    let (width_key, height_key) = (
        width_key.ok_or_else(missing)?,
        height_key.ok_or_else(missing)?,
    );
    // SAFETY: a file URL and a container type AVFoundation declares.
    let writer = unsafe { AVAssetWriter::assetWriterWithURL_fileType_error(&url, file_type) }
        .map_err(|e| failed(e.localizedDescription().to_string()))?;
    let width = NSNumber::new_u32(size.width);
    let height = NSNumber::new_u32(size.height);
    let codec_value: &AnyObject = codec.as_ref();
    let values: [&AnyObject; 3] = [codec_value, width.as_ref(), height.as_ref()];
    let settings = NSDictionary::from_slices(&[codec_key, width_key, height_key], &values);
    // SAFETY: video output settings of a codec, a width and a height, as AVVideoSettings.h says.
    let input = unsafe {
        AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(media, Some(&settings))
    };
    // SAFETY: the input is new and not yet added; no source attributes, so any buffer is taken.
    let adaptor = unsafe {
        input.setExpectsMediaDataInRealTime(false);
        AVAssetWriterInputPixelBufferAdaptor::assetWriterInputPixelBufferAdaptorWithAssetWriterInput_sourcePixelBufferAttributes(&input, None)
    };
    // SAFETY: the writer and its input are driven from this thread alone until finished.
    unsafe {
        writer.addInput(&input);
        if !writer.startWriting() {
            return Err(why(&writer, "the video could not start"));
        }
        writer.startSessionAtSourceTime(stamp(Duration::ZERO));
    }
    let mut at = Duration::ZERO;
    for picture in pictures {
        let pixels = buffer(picture, size)?;
        let waited = std::time::Instant::now();
        // SAFETY: as above.
        while !unsafe { input.isReadyForMoreMediaData() } {
            if waited.elapsed() > WAIT {
                return Err(failed("the video writer stopped taking pictures"));
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        // SAFETY: a BGRA buffer of the video's size, stamped after the one before.
        if !unsafe { adaptor.appendPixelBuffer_withPresentationTime(&pixels, stamp(at)) } {
            return Err(why(&writer, "a picture could not be written"));
        }
        at += picture.hold;
    }
    let (done, finished) = mpsc::channel::<()>();
    let handler = RcBlock::new(move || {
        let _ = done.send(());
    });
    // SAFETY: every picture is in; the handler only signals the channel.
    unsafe {
        input.markAsFinished();
        writer.endSessionAtSourceTime(stamp(at));
        writer.finishWritingWithCompletionHandler(&handler);
    }
    finished
        .recv_timeout(WAIT)
        .map_err(|_| failed("the video did not finish in time"))?;
    // SAFETY: as above.
    match unsafe { writer.status() } {
        AVAssetWriterStatus::Completed => Ok(()),
        _ => Err(why(&writer, "the video could not be finished")),
    }
}
