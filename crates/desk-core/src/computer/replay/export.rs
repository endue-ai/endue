//! A replay saved as a video to share (ADR 0831): each frame drawn on one canvas (the largest frame,
//! within `MOST`), the act's mark outlined in her gold, the masks filled when asked, the frame
//! before an act held `BEFORE` and the one after `AFTER`, written by desk-sys as an H.264 MP4 in the
//! Movies folder under a name that is free.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    BridgeError, ComputerPixels, ComputerReplayFrame, ComputerReplayMoment,
    ComputerReplaysExportResult, ErrorCode,
};
use desk_sys::video::{Picture, Size, write_mp4};

use super::Kept;
use crate::handler::{error, sys_error};

/// The largest canvas, in pixels.
const MOST: (u32, u32) = (1280, 800);
const BEFORE: Duration = Duration::from_millis(800);
const AFTER: Duration = Duration::from_millis(1200);
/// The canvas behind a smaller frame, the masks and the mark's outline, as RGBA.
const INK: [u8; 4] = [23, 22, 27, 255];
const MASK: [u8; 4] = [72, 70, 80, 255];
const GOLD: [u8; 4] = [245, 226, 180, 255];
/// The outline's width in canvas pixels.
const LINE: u32 = 3;

/// A frame's pixels and size.
struct Image {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
}

fn decode(png_bytes: &[u8]) -> Option<Image> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(png_bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buffer).ok()?;
    let (width, height) = (info.width, info.height);
    let pixels = (width * height) as usize;
    let rgba = match info.color_type {
        png::ColorType::Rgba => buffer[..pixels * 4].to_vec(),
        png::ColorType::Rgb => (buffer[..pixels * 3].as_chunks::<3>().0.iter())
            .flat_map(|[r, g, b]| [*r, *g, *b, 255])
            .collect(),
        png::ColorType::GrayscaleAlpha => (buffer[..pixels * 2].as_chunks::<2>().0.iter())
            .flat_map(|[g, a]| [*g, *g, *g, *a])
            .collect(),
        png::ColorType::Grayscale => buffer[..pixels].iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => return None,
    };
    Some(Image {
        rgba,
        width,
        height,
    })
}

/// The canvas: the largest frame, within `MOST`, both sides even.
fn canvas_of(frames: &[ComputerReplayFrame]) -> Size {
    let width = frames.iter().map(|f| f.width).max().unwrap_or(16);
    let height = frames.iter().map(|f| f.height).max().unwrap_or(16);
    let scale = (f64::from(MOST.0) / width as f64)
        .min(f64::from(MOST.1) / height as f64)
        .min(1.0);
    let even = |v: f64| ((v as u32).max(16) / 2) * 2;
    Size {
        width: even(width as f64 * scale),
        height: even(height as f64 * scale),
    }
}

/// `image` drawn on a canvas of `size`, scaled to fit and centred; the place a frame pixel lands.
fn place(image: &Image, size: Size) -> (Vec<u8>, impl Fn(u64, u64) -> (i64, i64), f64) {
    let scale = (f64::from(size.width) / f64::from(image.width))
        .min(f64::from(size.height) / f64::from(image.height))
        .min(1.0);
    let (w, h) = (
        (f64::from(image.width) * scale) as u32,
        (f64::from(image.height) * scale) as u32,
    );
    let (left, top) = ((size.width - w.min(size.width)) / 2, (size.height - h.min(size.height)) / 2);
    let mut rgba = INK.repeat((size.width * size.height) as usize);
    for y in 0..h.min(size.height) {
        let from_y = ((f64::from(y) / scale) as u32).min(image.height - 1);
        for x in 0..w.min(size.width) {
            let from_x = ((f64::from(x) / scale) as u32).min(image.width - 1);
            let from = ((from_y * image.width + from_x) * 4) as usize;
            let to = (((top + y) * size.width + left + x) * 4) as usize;
            rgba[to..to + 4].copy_from_slice(&image.rgba[from..from + 4]);
        }
    }
    let at = move |x: u64, y: u64| {
        (
            i64::from(left) + (x as f64 * scale) as i64,
            i64::from(top) + (y as f64 * scale) as i64,
        )
    };
    (rgba, at, scale)
}

/// Fill (or outline, `line` wide) the canvas rectangle from `a` to `b` with `colour`.
fn paint(rgba: &mut [u8], size: Size, (a, b): ((i64, i64), (i64, i64)), colour: [u8; 4], line: Option<u32>) {
    let (w, h) = (i64::from(size.width), i64::from(size.height));
    let (x0, y0, x1, y1) = (a.0.clamp(0, w), a.1.clamp(0, h), b.0.clamp(0, w), b.1.clamp(0, h));
    for y in y0..y1 {
        for x in x0..x1 {
            let edge = line.map(i64::from).is_none_or(|l| {
                x < x0 + l || x >= x1 - l || y < y0 + l || y >= y1 - l
            });
            if edge {
                let at = ((y * w + x) * 4) as usize;
                rgba[at..at + 4].copy_from_slice(&colour);
            }
        }
    }
}

fn corners(r: &ComputerPixels, at: &impl Fn(u64, u64) -> (i64, i64)) -> ((i64, i64), (i64, i64)) {
    (at(r.x, r.y), at(r.x + r.width, r.y + r.height))
}

/// The pictures of `kept`'s frames in `dir` on one canvas, masks filled when `mask`.
fn pictures(dir: &Path, kept: &Kept, mask: bool) -> (Vec<Picture>, Size) {
    let size = canvas_of(&kept.replay.frames);
    let mut out = Vec::new();
    for frame in &kept.replay.frames {
        let Some(image) = fs::read(dir.join(format!("{:04}.png", frame.n)))
            .ok()
            .and_then(|bytes| decode(&bytes))
        else {
            continue;
        };
        let (mut rgba, at, _) = place(&image, size);
        if mask {
            for hidden in &frame.masks {
                paint(&mut rgba, size, corners(hidden, &at), MASK, None);
            }
        }
        if let Some(mark) = &frame.mark {
            let (a, b) = corners(mark, &at);
            let grow = i64::from(LINE) + 2;
            let around = ((a.0 - grow, a.1 - grow), (b.0 + grow, b.1 + grow));
            paint(&mut rgba, size, around, GOLD, Some(LINE));
        }
        let hold = match frame.when {
            ComputerReplayMoment::Before => BEFORE,
            ComputerReplayMoment::After => AFTER,
        };
        out.push(Picture { rgba, hold });
    }
    (out, size)
}

/// A free name in the Movies folder for the replay saved at `now`.
fn movie_path(home: &Path, now: SystemTime) -> PathBuf {
    let stamp = crate::time::rfc3339_millis(now);
    let day = stamp.get(..10).unwrap_or("replay").replace('-', "");
    let time = stamp.get(11..19).unwrap_or("").replace(':', "");
    let dir = home.join("Movies");
    let mut path = dir.join(format!("eris-replay-{day}-{time}.mp4"));
    let mut n = 1;
    while path.exists() {
        n += 1;
        path = dir.join(format!("eris-replay-{day}-{time}-{n}.mp4"));
    }
    path
}

/// Save `kept` (in `dir`) as a video under the person's home.
pub(super) fn export(
    dir: &Path,
    kept: &Kept,
    mask: bool,
    home: &Path,
    now: SystemTime,
) -> Result<ComputerReplaysExportResult, BridgeError> {
    let (pictures, size) = pictures(dir, kept, mask);
    if pictures.is_empty() {
        let none = "this replay has no picture to save";
        return Err(error(ErrorCode::NotFound, none.to_owned()));
    }
    let path = movie_path(home, now);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(crate::handler::io_error)?;
    }
    let length = write_mp4(&pictures, size, &path).map_err(sys_error)?;
    Ok(ComputerReplaysExportResult {
        path: path.to_string_lossy().into_owned(),
        seconds: length.as_secs_f64(),
    })
}
