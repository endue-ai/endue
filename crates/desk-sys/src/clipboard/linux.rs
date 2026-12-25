//! The Linux clipboard: text is read and written; copied files and pictures show in its state but
//! are not read yet. Wayland's data-control protocol (`wayland.rs`) where the compositor offers it,
//! else X11's `CLIPBOARD` selection (`x11.rs`), through Xwayland on a Wayland session without
//! data-control (GNOME). Both are pure Rust clients and run a thread of their own that serves the
//! desk's copy and counts every new selection, so `state` reads a count and the offered targets,
//! never the text.

use std::ffi::OsStr;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use super::{Clipboard, Marks, unsaved};
use crate::{Error, ErrorCode};

/// The targets (X11) and MIME types (Wayland) that are text, the desk's preference first. `STRING`
/// is Latin-1; the others are UTF-8.
pub(super) const TEXT_TARGETS: [&str; 5] = [
    "text/plain;charset=utf-8",
    "UTF8_STRING",
    "text/plain",
    "TEXT",
    "STRING",
];

/// The UTF-8 targets the desk offers for its own copy.
pub(super) const OFFERED: [&str; 3] = ["text/plain;charset=utf-8", "UTF8_STRING", "text/plain"];

/// The targets of copied files (a file manager's copy): `file://` URIs.
pub(super) const FILE_TARGETS: [&str; 2] = ["text/uri-list", "x-special/gnome-copied-files"];

/// The picture targets the desk recognises.
pub(super) const IMAGE_TARGETS: [&str; 4] = ["image/png", "image/jpeg", "image/bmp", "image/tiff"];

/// What a selection's targets offer, without its contents.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Offer {
    pub text: bool,
    pub files: bool,
    pub image: bool,
    /// More than the desk could put back: formatted text, or an app's own kind.
    pub rich: bool,
    pub marks: Marks,
}

/// The offer when the desk can put it back whole (`Clipboard::save`): plain text, or nothing.
pub(super) fn plain(offer: Offer) -> Result<(), Error> {
    if offer.files || offer.image || offer.rich {
        return Err(unsaved("more than plain text"));
    }
    Ok(())
}

/// KDE's mark for a copy no history keeps, and the value that means it.
pub(super) const HINT: &str = "x-kde-passwordManagerHint";
pub(super) const HINT_SECRET: &[u8] = b"secret";

/// How long a read waits for the app that holds the clipboard to answer.
pub(super) const ANSWER: Duration = Duration::from_secs(2);
/// How long a write waits to see its own selection counted.
const OWN_CHANGE: Duration = Duration::from_millis(500);

/// Which display servers the environment names, in the order to try them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Server {
    Wayland,
    X11,
}

/// The servers to try for this environment: Wayland when `WAYLAND_DISPLAY` is set, then X11 when
/// `DISPLAY` is, so a Wayland session without data-control falls back to Xwayland.
pub(super) fn servers(wayland: Option<&OsStr>, display: Option<&OsStr>) -> Vec<Server> {
    let set = |value: Option<&OsStr>| value.is_some_and(|value| !value.is_empty());
    let mut servers = Vec::new();
    if set(wayland) {
        servers.push(Server::Wayland);
    }
    if set(display) {
        servers.push(Server::X11);
    }
    servers
}

/// Whether `targets` hold text, and the marks they carry.
pub(super) fn classify<'a>(targets: impl IntoIterator<Item = &'a str>) -> Offer {
    let mut offer = Offer::default();
    let mut hint = false;
    for target in targets {
        offer.text |= TEXT_TARGETS.contains(&target);
        offer.files |= FILE_TARGETS.contains(&target);
        offer.image |= IMAGE_TARGETS.contains(&target);
        hint |= target == HINT;
        // X11's own targets (TARGETS, TIMESTAMP, …) have no slash, as a kind of contents has.
        offer.rich |= target.contains('/')
            && !TEXT_TARGETS.contains(&target)
            && !target.starts_with("text/plain");
    }
    offer.marks = Marks {
        concealed: hint,
        transient: hint,
    };
    offer
}

/// The `unsupported` a Linux read of copied files or a picture answers: the state says they are
/// there, but this driver reads text only so far.
pub(super) fn text_only(what: &str) -> Error {
    Error::new(
        ErrorCode::Unsupported,
        format!("reading copied {what} from the Linux clipboard is not built yet; text is"),
    )
}

/// The targets the desk offers for a copy marked `marks`.
pub(super) fn offered(marks: Marks) -> Vec<&'static str> {
    let mut targets = OFFERED.to_vec();
    if marks.concealed || marks.transient {
        targets.push(HINT);
    }
    targets
}

/// Text from the bytes of `target`: Latin-1 for `STRING`, UTF-8 (lossy) otherwise, without a
/// trailing NUL some apps send.
pub(super) fn decode(target: &str, bytes: &[u8]) -> String {
    let bytes = bytes.strip_suffix(&[0]).unwrap_or(bytes);
    if target == "STRING" {
        return bytes.iter().map(|&byte| char::from(byte)).collect();
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// The desk's own copy, served while it holds the selection.
#[derive(Debug, Clone)]
pub(super) struct Owned {
    pub text: Arc<str>,
    pub marks: Marks,
}

impl Owned {
    /// The bytes served for `target`, `None` for a target the desk does not offer.
    pub fn bytes(&self, target: &str) -> Option<Vec<u8>> {
        if OFFERED.contains(&target) {
            return Some(self.text.as_bytes().to_vec());
        }
        let marked = self.marks.concealed || self.marks.transient;
        (marked && target == HINT).then(|| HINT_SECRET.to_vec())
    }
}

/// A count of new selections that a server thread advances and a writer waits on.
#[derive(Debug, Default)]
pub(super) struct Counter {
    count: Mutex<u64>,
    changed: Condvar,
}

impl Counter {
    fn lock(&self) -> MutexGuard<'_, u64> {
        self.count.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn get(&self) -> u64 {
        *self.lock()
    }

    /// A new selection was seen.
    pub fn advance(&self) {
        *self.lock() += 1;
        self.changed.notify_all();
    }

    /// Wait until the count moves past `from`; if the server's event never comes, count the change
    /// here, so a write always changes the count.
    pub fn wait_past(&self, from: u64) {
        let until = Instant::now() + OWN_CHANGE;
        let mut count = self.lock();
        while *count == from {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                *count += 1;
                break;
            }
            count = self
                .changed
                .wait_timeout(count, left)
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
    }
}

pub(super) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

pub(super) fn io_error(what: impl std::fmt::Display) -> Error {
    Error::new(ErrorCode::IoError, what.to_string())
}

/// The OS clipboard, made once per process: its thread serves the desk's copy for as long as the
/// desk runs.
pub(super) fn os() -> Result<Arc<dyn Clipboard>, Error> {
    static OS: OnceLock<Arc<dyn Clipboard>> = OnceLock::new();
    if let Some(found) = OS.get() {
        return Ok(Arc::clone(found));
    }
    // The display server's own variables, which the desk does not set: not in desk-env's table.
    let wayland = desk_env::named("WAYLAND_DISPLAY");
    let display = desk_env::named("DISPLAY");
    let mut why = Vec::new();
    for server in servers(wayland.as_deref(), display.as_deref()) {
        let made: Result<Arc<dyn Clipboard>, Error> = match server {
            Server::Wayland => {
                super::wayland::WaylandClipboard::connect().map(|c| Arc::new(c) as _)
            }
            Server::X11 => super::x11::X11Clipboard::connect().map(|c| Arc::new(c) as _),
        };
        match made {
            Ok(clipboard) => return Ok(Arc::clone(OS.get_or_init(|| clipboard))),
            Err(err) => why.push(format!("{server:?}: {}", err.message)),
        }
    }
    let why = if why.is_empty() {
        "no display session: neither WAYLAND_DISPLAY nor DISPLAY is set".to_owned()
    } else {
        format!("no clipboard in this session ({})", why.join("; "))
    };
    Err(Error::new(ErrorCode::Unsupported, why))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_session_names_the_servers_to_try_wayland_first() {
        let some = |s: &'static str| Some(OsStr::new(s));
        assert_eq!(
            servers(some("wayland-0"), some(":0")),
            [Server::Wayland, Server::X11]
        );
        assert_eq!(servers(some("wayland-0"), None), [Server::Wayland]);
        assert_eq!(servers(None, some(":1")), [Server::X11]);
        assert_eq!(servers(some(""), some("")), []);
        assert_eq!(servers(None, None), []);
    }

    #[test]
    fn text_targets_and_the_kde_hint_are_read_from_the_offer() {
        let picture = classify(["TARGETS", "image/png"]);
        assert!(!picture.text && picture.image && !picture.files);
        assert_eq!(picture.marks, Marks::default());
        assert!(classify(["text/uri-list", "text/plain"]).files);
        assert!(classify(["UTF8_STRING"]).text);
        assert!(classify(["text/plain;charset=utf-8"]).text);
        assert!(classify(["STRING"]).text);
        let both = Marks {
            concealed: true,
            transient: true,
        };
        let marked = classify(["text/plain", HINT]);
        assert!(marked.text);
        assert_eq!(marked.marks, both);
    }

    #[test]
    fn a_marked_copy_offers_the_hint_and_serves_secret() {
        let plain = Owned {
            text: Arc::from("héllo"),
            marks: Marks::default(),
        };
        assert_eq!(offered(plain.marks), OFFERED);
        assert_eq!(
            plain.bytes("UTF8_STRING").as_deref(),
            Some("héllo".as_bytes())
        );
        assert_eq!(plain.bytes(HINT), None);
        assert_eq!(plain.bytes("image/png"), None);
        let transient = Owned {
            marks: Marks {
                concealed: false,
                transient: true,
            },
            ..plain
        };
        assert!(offered(transient.marks).contains(&HINT));
        assert_eq!(transient.bytes(HINT).as_deref(), Some(HINT_SECRET));
    }

    #[test]
    fn latin1_and_utf8_decode_and_a_trailing_nul_goes() {
        assert_eq!(decode("STRING", &[0x68, 0xE9, 0]), "hé");
        assert_eq!(decode("UTF8_STRING", "hé😀".as_bytes()), "hé😀");
        assert_eq!(decode("text/plain", b"a\0"), "a");
    }

    #[test]
    fn a_write_changes_the_count_even_without_the_servers_event() {
        let counter = Counter::default();
        counter.wait_past(0);
        assert_eq!(counter.get(), 1);
        counter.advance();
        counter.wait_past(1);
        assert_eq!(counter.get(), 2);
    }
}
