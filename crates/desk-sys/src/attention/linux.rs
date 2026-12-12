//! Linux's own ways for reading the room (ADR 0630):
//!
//! - Input: X11's screen-saver extension (time since any input) where the desk runs on X11; Wayland
//!   tells no app, so `None` there. The same reply says whether the screen saver is on: asleep
//!   (ADR 0631). The lock would need logind over D-Bus, which this sensor does not speak: `None`.
//! - The camera: a process holding a `/dev/video*` device open, read from `/proc` (only the
//!   person's own processes can be read, which is where a call runs), at most every 3 s.
//! - The microphone, the screen captured and presenting: no way an app can read, so `None`.
//! - Where sound goes (ADR 0632): PipeWire and PulseAudio name their ports differently on every
//!   distribution, so `None`; the parts that care read it as speakers.

use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use x11rb::connection::Connection;
use x11rb::protocol::screensaver::{ConnectionExt as _, State};
use x11rb::rust_connection::RustConnection;

use super::{Readings, Sensor};

/// How long a camera reading stands before `/proc` is read again.
const CAMERA_FOR: Duration = Duration::from_secs(3);

pub struct Linux {
    x11: Mutex<Option<(RustConnection, u32)>>,
    camera: Mutex<Option<(Instant, Option<bool>)>>,
}

impl Linux {
    pub fn new() -> Self {
        Self {
            x11: Mutex::new(None),
            camera: Mutex::new(None),
        }
    }

    /// The time since the last input, and whether the screen saver is on (the displays blanked).
    fn saver(&self) -> Option<(Duration, bool)> {
        desk_env::named("DISPLAY")?;
        let mut x11 = self.x11.lock().unwrap_or_else(|p| p.into_inner());
        if x11.is_none() {
            let (conn, screen) = x11rb::connect(None).ok()?;
            let root = conn.setup().roots.get(screen).map(|s| s.root)?;
            *x11 = Some((conn, root));
        }
        let (conn, root) = x11.as_ref()?;
        let info = conn
            .screensaver_query_info(*root)
            .ok()
            .and_then(|c| c.reply().ok());
        match info {
            Some(info) => Some((
                Duration::from_millis(u64::from(info.ms_since_user_input)),
                info.state == u8::from(State::ON),
            )),
            None => {
                // The display went away: connect again on the next read.
                *x11 = None;
                None
            }
        }
    }

    fn camera(&self) -> Option<bool> {
        let mut kept = self.camera.lock().unwrap_or_else(|p| p.into_inner());
        if let Some((at, camera)) = *kept
            && at.elapsed() < CAMERA_FOR
        {
            return camera;
        }
        let camera = video_open(Path::new("/proc"));
        *kept = Some((Instant::now(), camera));
        camera
    }
}

impl Sensor for Linux {
    fn read(&self) -> Readings {
        let saver = self.saver();
        Readings {
            idle: saver.map(|(idle, _)| idle),
            key_idle: None,
            microphone: None,
            camera: self.camera(),
            screen_captured: None,
            presenting: None,
            locked: None,
            asleep: saver.map(|(_, on)| on),
            output: None,
        }
    }
}

/// Whether a process under `proc` holds a video device open; `None` when `proc` cannot be read.
pub(crate) fn video_open(proc: &Path) -> Option<bool> {
    let entries = std::fs::read_dir(proc).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let Ok(fds) = std::fs::read_dir(entry.path().join("fd")) else {
            continue;
        };
        for fd in fds.flatten() {
            let Ok(target) = std::fs::read_link(fd.path()) else {
                continue;
            };
            if target.to_string_lossy().starts_with("/dev/video") {
                return Some(true);
            }
        }
    }
    Some(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_video_device_held_open_is_a_camera_in_use() {
        let root = std::env::temp_dir().join(format!("desk-attention-proc-{}", std::process::id()));
        let fd = root.join("4242").join("fd");
        std::fs::create_dir_all(&fd).unwrap();
        std::fs::create_dir_all(root.join("self")).unwrap();
        std::os::unix::fs::symlink("/dev/null", fd.join("0")).unwrap();
        assert_eq!(video_open(&root), Some(false));
        std::os::unix::fs::symlink("/dev/video0", fd.join("7")).unwrap();
        assert_eq!(video_open(&root), Some(true));
        std::fs::remove_dir_all(&root).unwrap();
        assert_eq!(video_open(&root), None);
    }
}
