//! The person's macOS Shortcuts (ADR 0640): list them and run one. A shortcut is what the person
//! built in the Shortcuts app, and it reaches what the desk cannot: HomeKit scenes, lights and
//! devices, and other apps' own actions. macOS's own `/usr/bin/shortcuts` runs them, one fixed
//! program with no shell, a shortcut named by its identifier so a rename keeps working; text input
//! goes on stdin and text output comes back on stdout. Windows and Linux have no Shortcuts: `os()`
//! is none there and [`not_here`] says where the person can turn instead. Who may run which
//! shortcut is decided above this crate; here a [`Shortcuts`] only does it. A run ends at once,
//! `cancelled`, when its [`Stop`] is raised ("stop everything", ADR 0642).
//!
//! [`parse_list`] and [`run_args`] are public so the tests on every platform read them; `mac`
//! runs them, and `fake` is a list in memory for tests here and in the crates above.

pub mod fake;
pub mod mac;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::{Error, ErrorCode};

/// The program that lists and runs shortcuts on macOS.
pub const PROGRAM: &str = "/usr/bin/shortcuts";

/// What a run may print and still be kept, in bytes; the rest is cut at a character's end.
pub const MAX_OUTPUT: usize = 4096;

/// One of the person's shortcuts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shortcut {
    /// Its identifier, a UUID that stays when the person renames it.
    pub id: String,
    /// Its name as the Shortcuts app shows it.
    pub name: String,
}

/// What a run gave back.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Ran {
    /// The text it printed, trimmed and at most [`MAX_OUTPUT`] bytes; none when it printed nothing
    /// or something that is not text.
    pub output: Option<String>,
}

/// Raised to end a run: shared by whoever runs it and whoever may stop it. A run whose stop is
/// raised, before or while it runs, ends `cancelled`.
#[derive(Debug, Clone, Default)]
pub struct Stop(Arc<AtomicBool>);

impl Stop {
    /// A stop not raised yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// End the run this stop belongs to.
    pub fn raise(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    /// Whether it was raised.
    pub fn raised(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// The answer of a run its [`Stop`] ended.
pub fn stopped() -> Error {
    Error::new(
        ErrorCode::Cancelled,
        "the shortcut was stopped before it finished",
    )
}

/// The person's shortcuts. A failed run is `io_error` with what the program said; one that takes
/// too long is `timeout`; one stopped is `cancelled` ([`stopped`]); a platform without Shortcuts
/// is `unsupported` ([`not_here`]).
pub trait Shortcuts: Send + Sync {
    /// Every shortcut, in the order the Shortcuts app keeps them.
    fn list(&self) -> Result<Vec<Shortcut>, Error>;
    /// Run the shortcut with identifier `id`, with `input` as its text input when given, until it
    /// ends or `stop` is raised.
    fn run(&self, id: &str, input: Option<&str>, stop: &Stop) -> Result<Ran, Error>;
}

/// macOS's Shortcuts; none on any other platform.
pub fn os() -> Option<Box<dyn Shortcuts>> {
    #[cfg(target_os = "macos")]
    {
        Some(Box::new(mac::Mac::default()))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// The answer where there are no Shortcuts, in words that say where the person can turn instead.
pub fn not_here() -> Error {
    Error::new(
        ErrorCode::Unsupported,
        "Shortcuts are on macOS only, so this computer has none yet. Lights, scenes and devices \
         are reached here through a local MCP server (Home Assistant has one), added in Settings \
         > Connections > Local MCP servers.",
    )
}

/// The shortcuts in what `shortcuts list --show-identifiers` printed: one `Name (UUID)` a line.
/// A name may hold parentheses itself, so the identifier is the last pair; a line without one, or
/// a blank line, is skipped.
pub fn parse_list(printed: &str) -> Vec<Shortcut> {
    printed.lines().filter_map(parse_line).collect()
}

fn parse_line(line: &str) -> Option<Shortcut> {
    let line = line.trim_end_matches(['\r', '\n']);
    let rest = line.strip_suffix(')')?;
    let open = rest.rfind(" (")?;
    let (name, id) = (&rest[..open], &rest[open + 2..]);
    let name = name.trim();
    if name.is_empty() || !is_identifier(id) {
        return None;
    }
    Some(Shortcut {
        id: id.to_owned(),
        name: name.to_owned(),
    })
}

/// Whether `text` is a UUID as Shortcuts writes one: 8-4-4-4-12 hexadecimal digits.
pub fn is_identifier(text: &str) -> bool {
    let groups: Vec<&str> = text.split('-').collect();
    let sizes = [8, 4, 4, 4, 12];
    groups.len() == sizes.len()
        && groups.iter().zip(sizes).all(|(group, size)| {
            group.len() == size && group.bytes().all(|b| b.is_ascii_hexdigit())
        })
}

/// The arguments that list the shortcuts with their identifiers.
pub fn list_args() -> Vec<String> {
    ["list", "--show-identifiers"].map(str::to_owned).to_vec()
}

/// The arguments that run shortcut `id`: its output on stdout, and its input from stdin only when
/// there is input.
pub fn run_args(id: &str, input: bool) -> Vec<String> {
    let mut args = vec!["run".to_owned(), id.to_owned()];
    if input {
        args.extend(["--input-path".to_owned(), "-".to_owned()]);
    }
    args.extend(["--output-path".to_owned(), "-".to_owned()]);
    args
}

/// What a run printed as [`Ran::output`]: text only, trimmed, cut to [`MAX_OUTPUT`] bytes.
pub fn output_of(printed: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(printed).ok()?;
    if text.contains('\0') {
        return None;
    }
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    let mut end = text.len().min(MAX_OUTPUT);
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    Some(text[..end].trim_end().to_owned())
}
