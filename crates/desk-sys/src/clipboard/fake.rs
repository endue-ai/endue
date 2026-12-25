//! A clipboard in memory, for tests here and in the crates above. It follows the same rules as the
//! OS clipboards: every copy advances the count and reading never does, `state` never reads the
//! contents, each read answers only its own kind (`None` for the others), and text holding a NUL is
//! refused before anything changes.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};

use super::{Clipboard, Marks, Picture, Saved, State, check_text, unsaved};
use crate::{Error, ErrorCode};

/// A `Clipboard` holding one text, files or a picture, or none. Starts empty with count 0; `copy`,
/// `copy_files`, `copy_image` and `copy_without_text` are another app's copies, `write_text` the
/// desk's.
#[derive(Debug, Default)]
pub struct FakeClipboard {
    contents: Mutex<Contents>,
    failures: AtomicUsize,
    breaks: Mutex<Option<&'static str>>,
    text_reads: AtomicUsize,
    reads: AtomicUsize,
    unsaved: AtomicBool,
    saves: Mutex<Vec<Contents>>,
}

#[derive(Debug, Default, Clone)]
struct Contents {
    count: u64,
    text: Option<String>,
    files: Option<Vec<PathBuf>>,
    image: Option<Picture>,
    marks: Marks,
}

impl Contents {
    fn replace(&mut self, text: Option<String>, marks: Marks) {
        self.count = self.count.wrapping_add(1);
        self.text = text;
        self.files = None;
        self.image = None;
        self.marks = marks;
    }
}

impl FakeClipboard {
    pub fn new() -> Self {
        Self::default()
    }

    /// Another app copies `text` with `marks`, as a password manager marks a password.
    pub fn copy(&self, text: &str, marks: Marks) {
        self.contents().replace(Some(text.to_owned()), marks);
    }

    /// Another app copies something that is neither text, files nor a picture.
    pub fn copy_without_text(&self) {
        self.contents().replace(None, Marks::default());
    }

    /// The file manager copies `paths`; `names` is the text it puts beside them, if any.
    pub fn copy_files(&self, paths: &[PathBuf], names: Option<&str>) {
        let mut contents = self.contents();
        contents.replace(names.map(str::to_owned), Marks::default());
        contents.files = Some(paths.to_vec());
    }

    /// An app copies a picture: `png` its bytes, `None` for one held as a bare bitmap.
    pub fn copy_image(&self, png: Option<&[u8]>) {
        let mut contents = self.contents();
        contents.replace(None, Marks::default());
        contents.image = Some(Picture {
            png: png.map(<[u8]>::to_vec),
        });
    }

    /// The next `n` calls (`state`, a read or `write_text`) answer `io_error` and change
    /// nothing; a NUL in `write_text`'s text is refused first.
    pub fn fail_next(&self, n: usize) {
        self.failures.store(n, Ordering::SeqCst);
    }

    /// The next `write_text` or `restore`, whichever `call` names, breaks half way: the clipboard is
    /// emptied, as it is before anything new goes on it, and the call answers `io_error`.
    pub fn break_on(&self, call: &'static str) {
        *self.breaks.lock().unwrap_or_else(|e| e.into_inner()) = Some(call);
    }

    /// From now on the clipboard holds something `save` cannot put back.
    pub fn refuse_save(&self) {
        self.unsaved.store(true, Ordering::SeqCst);
    }

    /// How many `read_text` calls reached the text.
    pub fn text_reads(&self) -> usize {
        self.text_reads.load(Ordering::SeqCst)
    }

    /// How many `read_text`, `read_files` and `read_image` calls reached the contents.
    pub fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }

    fn contents(&self) -> MutexGuard<'_, Contents> {
        self.contents.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Spends one of the failures `fail_next` asked for, if any is left, or the break of `break_on`.
    fn reach(&self, call: &str) -> Result<(), Error> {
        let failed = self
            .failures
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1))
            .is_ok();
        let mut breaks = self.breaks.lock().unwrap_or_else(|e| e.into_inner());
        let broke = breaks.take_if(|broken| *broken == call).is_some();
        if broke {
            self.contents().replace(None, Marks::default());
        }
        if failed || broke {
            return Err(Error::new(
                ErrorCode::IoError,
                format!("the fake clipboard failed {call} as asked"),
            ));
        }
        Ok(())
    }
}

impl Clipboard for FakeClipboard {
    fn state(&self) -> Result<State, Error> {
        self.reach("state")?;
        let contents = self.contents();
        Ok(State {
            count: contents.count,
            has_text: contents.text.is_some(),
            has_files: contents.files.is_some(),
            has_image: contents.image.is_some(),
            marks: contents.marks,
        })
    }

    fn read_text(&self) -> Result<Option<String>, Error> {
        self.reach("read_text")?;
        let text = self.contents().text.clone();
        self.text_reads.fetch_add(1, Ordering::SeqCst);
        self.reads.fetch_add(1, Ordering::SeqCst);
        Ok(text)
    }

    fn read_files(&self) -> Result<Option<Vec<PathBuf>>, Error> {
        self.reach("read_files")?;
        self.reads.fetch_add(1, Ordering::SeqCst);
        Ok(self.contents().files.clone())
    }

    fn read_image(&self) -> Result<Option<Picture>, Error> {
        self.reach("read_image")?;
        self.reads.fetch_add(1, Ordering::SeqCst);
        Ok(self.contents().image.clone())
    }

    fn write_text(&self, text: &str, marks: Marks) -> Result<(), Error> {
        check_text(text)?;
        self.reach("write_text")?;
        self.contents().replace(Some(text.to_owned()), marks);
        Ok(())
    }

    /// Every kind is kept whole, as the macOS clipboard keeps it.
    fn save(&self) -> Result<Saved, Error> {
        self.reach("save")?;
        if self.unsaved.load(Ordering::SeqCst) {
            return Err(unsaved("something of the test's"));
        }
        let mut saves = self.saves.lock().unwrap_or_else(|e| e.into_inner());
        saves.push(self.contents().clone());
        let number = saves.len() - 1;
        Ok(Saved {
            items: vec![vec![("save".to_owned(), number.to_string().into_bytes())]],
            marks: Marks::default(),
        })
    }

    fn restore(&self, saved: Saved) -> Result<(), Error> {
        self.reach("restore")?;
        let number = saved.items.first().and_then(|parts| parts.first());
        let number = number.and_then(|(_, bytes)| std::str::from_utf8(bytes).ok()?.parse().ok());
        let saves = self.saves.lock().unwrap_or_else(|e| e.into_inner());
        let held = number.and_then(|number: usize| saves.get(number).cloned());
        let mut contents = self.contents();
        let count = contents.count.wrapping_add(1);
        *contents = Contents {
            count,
            ..held.unwrap_or_default()
        };
        Ok(())
    }
}
