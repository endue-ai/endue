//! Video files (ADR 0831): pictures held for their times become an H.264 MP4 on macOS; elsewhere
//! saving a video is `unsupported`.
#![cfg(feature = "video")]

use std::time::Duration;

use desk_sys::ErrorCode;
use desk_sys::video::{Picture, Size, write_mp4};

fn pictures() -> Vec<Picture> {
    let size = 64 * 32 * 4;
    [(0u8, 500), (128, 1000), (255, 500)]
        .into_iter()
        .map(|(shade, ms)| Picture {
            rgba: [shade, 64, 255 - shade, 255].repeat(size / 4),
            hold: Duration::from_millis(ms),
        })
        .collect()
}

#[test]
fn pictures_become_an_mp4_or_say_unsupported() {
    let dir = std::env::temp_dir().join(format!("desk-video-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let out = dir.join("replay.mp4");
    let _ = std::fs::remove_file(&out);
    let size = Size {
        width: 64,
        height: 32,
    };
    match write_mp4(&pictures(), size, &out) {
        Ok(length) => {
            assert_eq!(length, Duration::from_secs(2));
            let bytes = std::fs::read(&out).unwrap();
            assert!(bytes.len() > 100, "{} bytes", bytes.len());
            assert_eq!(
                &bytes[4..8],
                b"ftyp",
                "an MP4 starts with its file type box"
            );
            let again = write_mp4(&pictures(), size, &out).unwrap_err();
            assert_eq!(
                again.code,
                ErrorCode::AlreadyExists,
                "it never writes over a file"
            );
        }
        Err(error) => {
            if cfg!(target_os = "macos") {
                panic!("macOS writes video: {error:?}");
            }
            assert_eq!(error.code, ErrorCode::Unsupported);
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
}
