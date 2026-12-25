//! clipboard.* (ADR 0480): the system clipboard, through the `desk_sys::clipboard::Clipboard` the app
//! gives (`Core::with_clipboard`; `os()` in desk-boot, `FakeClipboard` in tests). `clipboard.read`
//! needs `clipboard:read` and answers text, copied files as paths or a picture as a PNG, and never
//! an entry its source marked concealed or transient. `clipboard.write` needs `clipboard:write` and
//! keeps the text it replaced, one write deep and in memory only, for `clipboard.restore`. Agents
//! never call these: they go through the desk's `desk.clipboard.read`, which waits for a card unless
//! the turn's line names the clipboard (`line_names_clipboard`), and `desk.clipboard.write`.
//! A desk given no clipboard answers `unsupported`.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use desk_bridge::{
    BridgeError, ClipboardKind, ClipboardReadParams, ClipboardReadResult,
    ClipboardReadResultMediaType, ClipboardRestoreParams, ClipboardRestoreResult,
    ClipboardWriteParams, ClipboardWriteResult, ErrorCode, Permission, True,
};
use desk_sys::clipboard::{Clipboard, Marks};

use crate::agents::agent_of;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;
use crate::sync::lock;

/// The desk command agents read the clipboard through; it waits for a card unless the line names
/// the clipboard.
pub(crate) const DESK_READ: &str = "desk.clipboard.read";
/// The most bytes of a picture answered, as ADR 0466 lets a turn carry one.
const MAX_PICTURE: usize = 5 * 1024 * 1024;

/// Words that name the clipboard in the desk's six languages, lower case.
const NAMES: &[&str] = &[
    "clipboard",
    "copied",
    "paste",
    "클립보드",
    "복사한",
    "복사해 둔",
    "붙여",
    "クリップボード",
    "コピーした",
    "剪贴板",
    "剪貼簿",
    "复制的",
    "複製的",
    "presse-papier",
    "copié",
    "zwischenablage",
    "kopiert",
];

/// Whether the person's line names the clipboard, so that reading it is what they asked for.
pub(crate) fn line_names_clipboard(line: &str) -> bool {
    let line = line.to_lowercase();
    NAMES.iter().any(|name| line.contains(name))
}

/// The text a write replaced, for `clipboard.restore`.
struct Kept {
    undo: String,
    /// The clipboard's count right after the write: a later copy moves it.
    count: u64,
    text: String,
    marks: Marks,
}

/// The clipboard the core reads and writes, the latest write's earlier text, and the turns whose
/// line named the clipboard.
#[derive(Default)]
pub(crate) struct Seat {
    clipboard: Mutex<Option<Arc<dyn Clipboard>>>,
    kept: Mutex<Option<Kept>>,
    writes: Mutex<u64>,
    naming: Mutex<BTreeSet<String>>,
}

fn unsupported() -> BridgeError {
    let none = "the desk has no clipboard here";
    error(ErrorCode::Unsupported, none.to_owned())
}

fn not_agents(caller: &str) -> Result<(), BridgeError> {
    if agent_of(caller).is_some() {
        let why = format!("{caller} reads and writes the clipboard through desk.clipboard.*");
        return Err(error(ErrorCode::PermissionDenied, why));
    }
    Ok(())
}

fn answer(kind: ClipboardKind) -> ClipboardReadResult {
    ClipboardReadResult {
        kind,
        text: None,
        paths: None,
        image: None,
        media_type: None,
    }
}

impl Core {
    /// Serve clipboard.* through `clipboard`: the OS's in the app, a fake in tests.
    pub fn with_clipboard(self, clipboard: Arc<dyn Clipboard>) -> Self {
        *lock(&self.clipboard.clipboard) = Some(clipboard);
        self
    }

    pub(crate) fn clipboard(&self) -> Result<Arc<dyn Clipboard>, BridgeError> {
        lock(&self.clipboard.clipboard)
            .clone()
            .ok_or_else(unsupported)
    }

    /// The person's line of `turn` was `line`: a read of the clipboard in that turn is theirs.
    pub(crate) fn heard_line(&self, turn: &str, line: &str) {
        if line_names_clipboard(line) {
            lock(&self.clipboard.naming).insert(turn.to_owned());
        }
    }

    pub(crate) fn turn_ended_for_clipboard(&self, turn: &str) {
        lock(&self.clipboard.naming).remove(turn);
    }

    /// Whether `id` is the clipboard read and the line of `turn` named the clipboard.
    pub(crate) fn line_asked_for(&self, id: &str, turn: Option<&str>) -> bool {
        id == DESK_READ && turn.is_some_and(|turn| lock(&self.clipboard.naming).contains(turn))
    }

    pub(crate) fn clipboard_read(&self, caller: &str, params: ClipboardReadParams) -> Answer {
        not_agents(caller)?;
        let scope = Permission::ClipboardRead(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let clipboard = self.clipboard()?;
        let state = clipboard.state().map_err(sys_error)?;
        if state.marks.concealed || state.marks.transient {
            return json(answer(ClipboardKind::Private));
        }
        if state.has_files
            && let Some(paths) = clipboard.read_files().map_err(sys_error)?
        {
            let paths = paths.iter().map(|p| p.display().to_string()).collect();
            return json(ClipboardReadResult {
                paths: Some(paths),
                ..answer(ClipboardKind::Files)
            });
        }
        if state.has_text
            && let Some(text) = clipboard.read_text().map_err(sys_error)?
        {
            return json(ClipboardReadResult {
                text: Some(text),
                ..answer(ClipboardKind::Text)
            });
        }
        if state.has_image
            && let Some(picture) = clipboard.read_image().map_err(sys_error)?
        {
            let png = picture.png.filter(|png| png.len() <= MAX_PICTURE);
            return json(ClipboardReadResult {
                image: png.as_ref().map(|png| STANDARD.encode(png)),
                media_type: png.map(|_| ClipboardReadResultMediaType::ImagePng),
                ..answer(ClipboardKind::Image)
            });
        }
        json(answer(ClipboardKind::Empty))
    }

    pub(crate) fn clipboard_write(&self, caller: &str, params: ClipboardWriteParams) -> Answer {
        not_agents(caller)?;
        let ClipboardWriteParams { text, scope } = params;
        self.check(caller, &Permission::ClipboardWrite(scope), &Target::None)?;
        let clipboard = self.clipboard()?;
        let before = clipboard.state().map_err(sys_error)?;
        let earlier = if before.has_text && !before.has_files {
            clipboard.read_text().map_err(sys_error)?
        } else {
            None
        };
        clipboard
            .write_text(&text, Marks::default())
            .map_err(sys_error)?;
        let count = clipboard.state().map_err(sys_error)?.count;
        let undo = earlier.map(|earlier| {
            let mut writes = lock(&self.clipboard.writes);
            *writes += 1;
            let undo = crate::unguessable::id("clip", *writes);
            *lock(&self.clipboard.kept) = Some(Kept {
                undo: undo.clone(),
                count,
                text: earlier,
                marks: before.marks,
            });
            undo
        });
        if undo.is_none() {
            *lock(&self.clipboard.kept) = None;
        }
        json(ClipboardWriteResult { undo })
    }

    pub(crate) fn clipboard_restore(&self, caller: &str, params: ClipboardRestoreParams) -> Answer {
        not_agents(caller)?;
        let ClipboardRestoreParams { undo, scope } = params;
        self.check(caller, &Permission::ClipboardWrite(scope), &Target::None)?;
        let clipboard = self.clipboard()?;
        let mut kept = lock(&self.clipboard.kept);
        let Some(earlier) = kept.as_ref().filter(|kept| kept.undo == undo) else {
            let gone = "that write is not the latest one, or was undone";
            return Err(error(ErrorCode::NotFound, gone.to_owned()));
        };
        if clipboard.state().map_err(sys_error)?.count != earlier.count {
            let moved = "the clipboard changed since that write; nothing was put back";
            return Err(error(ErrorCode::InvalidValue, moved.to_owned()));
        }
        clipboard
            .write_text(&earlier.text, earlier.marks)
            .map_err(sys_error)?;
        *kept = None;
        json(ClipboardRestoreResult { restored: True })
    }
}
