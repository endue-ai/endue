//! Video files (ADR 0831): pictures of one size, each held for its time, written as an H.264 MP4.
//! macOS writes them with AVFoundation's AVAssetWriter (`video/macos.rs`); elsewhere `unsupported`.
//! The pictures are straight RGBA, `width * 4` bytes a row, top row first.

#[cfg(target_os = "macos")]
mod macos;

use std::path::Path;
use std::time::Duration;

use crate::{Error, ErrorCode};

/// One picture of a video and how long it shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    pub rgba: Vec<u8>,
    pub hold: Duration,
}

/// A video's size in pixels; H.264 wants both even.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

/// The pictures that would not make a video: none, a size that is not even and at least 16 pixels,
/// a picture of another size, or one held for no time.
pub fn check(pictures: &[Picture], size: Size) -> Result<(), Error> {
    let invalid = |message: &str| Err(Error::new(ErrorCode::InvalidParams, message));
    if pictures.is_empty() {
        return invalid("a video needs at least one picture");
    }
    if size.width < 16 || size.height < 16 || size.width % 2 == 1 || size.height % 2 == 1 {
        return invalid("a video's width and height are even and at least 16 pixels");
    }
    let pixels = u64::from(size.width) * u64::from(size.height);
    let bytes = usize::try_from(pixels * 4).unwrap_or(usize::MAX);
    if pictures.iter().any(|p| p.rgba.len() != bytes) {
        return invalid("every picture of a video has the video's size");
    }
    if pictures.iter().any(|p| p.hold.is_zero()) {
        return invalid("every picture of a video shows for some time");
    }
    Ok(())
}

/// How long `pictures` play.
pub fn length(pictures: &[Picture]) -> Duration {
    pictures.iter().map(|p| p.hold).sum()
}

/// Write `pictures` of `size` as an H.264 MP4 at `out`, replacing nothing: `already_exists` when a
/// file is there. Answers how long it plays.
pub fn write_mp4(pictures: &[Picture], size: Size, out: &Path) -> Result<Duration, Error> {
    check(pictures, size)?;
    if out.exists() {
        let message = format!("{} is there already", out.display());
        return Err(Error::new(ErrorCode::AlreadyExists, message));
    }
    #[cfg(target_os = "macos")]
    {
        macos::write(pictures, size, out)?;
        Ok(length(pictures))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = out;
        Err(Error::new(
            ErrorCode::Unsupported,
            "saving a video is not available on this system yet",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(width: u32, height: u32, ms: u64) -> Picture {
        Picture {
            rgba: vec![0; width as usize * height as usize * 4],
            hold: Duration::from_millis(ms),
        }
    }

    #[test]
    fn pictures_of_the_videos_size_held_for_some_time_make_a_video() {
        let size = Size {
            width: 64,
            height: 32,
        };
        assert!(check(&[picture(64, 32, 500), picture(64, 32, 1500)], size).is_ok());
        assert!(check(&[], size).is_err());
        assert!(check(&[picture(32, 32, 500)], size).is_err());
        assert!(check(&[picture(64, 32, 0)], size).is_err());
        let odd = Size {
            width: 63,
            height: 32,
        };
        assert!(check(&[picture(63, 32, 500)], odd).is_err());
        let held = [picture(64, 32, 500), picture(64, 32, 1500)];
        assert_eq!(length(&held), Duration::from_secs(2));
    }
}
