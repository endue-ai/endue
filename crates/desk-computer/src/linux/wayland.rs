//! The screen on Wayland, where a client may see nothing of others but through the desktop portal:
//! the monitors are the RemoteDesktop session's streams, screenshots are the Screenshot portal's
//! (not interactive; the file it writes is read and deleted), and the window list is the
//! accessibility bus's top-level windows. One window alone cannot be captured.

use std::os::unix::ffi::OsStringExt;
use std::path::PathBuf;
use std::time::Duration;

use zbus::{Connection, Variant};

use super::bus;
use super::pixels::{self, Image};
use super::portal;
use super::remote::Remote;
use crate::screen::{Capture, Display, Screenshot, Target};
use crate::{Error, ErrorCode, Rect, invalid, not_found};

const SCREENSHOT: &str = "org.freedesktop.portal.Screenshot";
/// The first screenshot may show the desktop's permission dialog.
const DIALOG: Duration = Duration::from_secs(180);

/// Whether the portal offers screenshots.
pub(crate) fn has_screenshot(connection: &Connection) -> bool {
    let connection = connection.clone();
    bus::run(bus::CALL_TIMEOUT, "asking the portal", async move {
        Ok(portal::version(&connection, SCREENSHOT).await)
    })
    .ok()
    .flatten()
    .is_some()
}

/// The monitors, when remote control is allowed (it gives their places); else in words.
pub(crate) fn displays(remote: &Remote) -> Result<Vec<Display>, Error> {
    if !remote.allowed() {
        return Err(not_allowed("listing the displays"));
    }
    Ok(remote
        .streams()?
        .into_iter()
        .enumerate()
        .map(|(index, stream)| Display {
            id: stream.node,
            bounds: stream.bounds,
            // The portal does not say where the panels are.
            work: stream.bounds,
            scale: 1.0,
            main: index == 0,
            builtin: false,
        })
        .collect())
}

/// What a call that needs the RemoteDesktop session answers before the person allowed it.
pub(crate) fn not_allowed(what: &str) -> Error {
    Error::new(
        ErrorCode::PermissionDenied,
        format!(
            "{what} needs the desktop's permission to share the screen and control input, which \
             has not been given; request the Accessibility permission, and allow the desk in the \
             dialog the desktop shows"
        ),
    )
}

/// The whole desktop through the Screenshot portal.
pub(crate) fn grab(connection: &Connection) -> Result<Image, Error> {
    let connection = connection.clone();
    let what = "a screenshot";
    let uri = bus::run(DIALOG, what, async move {
        let mut results = portal::request(&connection, SCREENSHOT, "Screenshot", what, |mut o| {
            o.insert("interactive", Variant::from(false));
            ("", o)
        })
        .await?;
        results
            .remove("uri")
            .and_then(|uri| String::try_from(uri).ok())
            .ok_or_else(|| Error::new(ErrorCode::IoError, "the portal answered no screenshot"))
    })?;
    let path = file_path(&uri).ok_or_else(|| {
        Error::new(
            ErrorCode::IoError,
            format!("the screenshot is not a file: {uri}"),
        )
    })?;
    let bytes = std::fs::read(&path);
    // The portal saved it for us alone (GNOME into Pictures): it is not the person's.
    let _ = std::fs::remove_file(&path);
    let bytes = bytes.map_err(|e| {
        Error::new(
            ErrorCode::IoError,
            format!("reading the screenshot {}: {e}", path.display()),
        )
    })?;
    pixels::from_png(&bytes)
}

pub(crate) fn screenshot(
    connection: &Connection,
    remote: &Remote,
    capture: &Capture,
) -> Result<Screenshot, Error> {
    if let Target::Window(id) = capture.target {
        return Err(alone(id));
    }
    let image = grab(connection)?;
    let streams = if remote.running() {
        remote.streams()?
    } else {
        Vec::new()
    };
    // The portal's image covers every monitor; without the session's streams, it is one screen.
    let desktop = streams
        .iter()
        .map(|s| s.bounds)
        .reduce(union)
        .unwrap_or_else(|| Rect::new(0.0, 0.0, image.width.into(), image.height.into()));
    let bounds = match capture.target {
        Target::MainDisplay => streams.first().map_or(desktop, |s| s.bounds),
        Target::Display(id) => streams
            .iter()
            .find(|s| s.node == id)
            .map(|s| s.bounds)
            .ok_or_else(|| not_found(format!("there is no display {id}")))?,
        Target::Region(region) => region,
        Target::Window(id) => return Err(alone(id)),
    };
    let (x, y, w, h) = pixels::region_pixels(desktop, image.width, image.height, bounds)
        .ok_or_else(|| invalid(format!("{bounds} is off the screen")))?;
    let scale = f64::from(image.width) / desktop.width;
    let shown = Rect::new(
        desktop.x + f64::from(x) / scale,
        desktop.y + f64::from(y) / scale,
        f64::from(w) / scale,
        f64::from(h) / scale,
    );
    let (width, height) = capture.pixels(shown, scale)?;
    let image = image.crop(x, y, w, h)?.scaled(width, height);
    Screenshot::from_rgba(image.width, image.height, &image.rgba, shown)
}

fn alone(id: u32) -> Error {
    Error::new(
        ErrorCode::Unsupported,
        format!(
            "window {id} cannot be captured alone: Wayland does not let one app capture another's \
             window; capture its display or its region instead"
        ),
    )
}

fn union(a: Rect, b: Rect) -> Rect {
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    let right = (a.x + a.width).max(b.x + b.width);
    let bottom = (a.y + a.height).max(b.y + b.height);
    Rect::new(x, y, right - x, bottom - y)
}

/// The path of a `file://` URI, its percent escapes decoded.
pub(crate) fn file_path(uri: &str) -> Option<PathBuf> {
    let rest = uri.strip_prefix("file://")?;
    let path = rest.strip_prefix("localhost").unwrap_or(rest);
    if !path.starts_with('/') {
        return None;
    }
    let bytes = path.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    Some(PathBuf::from(std::ffi::OsString::from_vec(out)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_screenshot_uri_is_a_file() {
        assert_eq!(
            file_path("file:///home/a/Pictures/Screenshot%20from%202026.png"),
            Some(PathBuf::from("/home/a/Pictures/Screenshot from 2026.png"))
        );
        assert_eq!(
            file_path("file://localhost/tmp/x.png"),
            Some(PathBuf::from("/tmp/x.png"))
        );
        assert_eq!(file_path("https://example.com/x.png"), None);
        assert_eq!(file_path("file:///tmp/bad%zz"), None);
        assert_eq!(file_path("file:///tmp/cut%2"), None);
    }
}
