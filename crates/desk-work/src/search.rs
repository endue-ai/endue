//! Search inside a folder's files by a regular expression, line by line: which lines match, with the
//! lines around them, each file under its name. Files that hold secrets, that are no text or that are
//! too large are left out and counted.

mod hits;

use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use regex::{Regex, RegexBuilder};

use crate::folder::{Folder, Place};
use crate::names::Names;
use crate::walk::{Halted, Item, walk};
use hits::{Hits, Skipped, hits};

/// How many files are searched before the ones found are looked at.
const BATCH: usize = 256;
/// The most threads that search at once.
const THREADS: usize = 8;

/// What to look for, and how much of it to show.
pub struct Search<'a> {
    pub pattern: &'a Regex,
    /// Only in files by these names, from the place looked in.
    pub names: Option<&'a Names>,
    /// Lines shown before and after each match.
    pub around: usize,
    /// Only the files' names and how many lines match in each.
    pub files_only: bool,
    /// The first match shown, counted from 1 (the first file with `files_only`).
    pub from: usize,
    pub limit: usize,
    pub bytes: usize,
}

/// What a search found.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Found {
    /// Each file's name, then its lines: `12: the match`, `13- a line around it`.
    pub text: String,
    /// The matches shown (the files with `files_only`) and in how many files they are.
    pub shown: usize,
    pub files: usize,
    /// Whether there are more matches, or files not searched yet.
    pub more: bool,
    /// Files left out: with secrets, and larger than is searched.
    pub secret: usize,
    pub large: usize,
}

/// `text` as a pattern. One that is no regular expression is looked for as it is written, and the
/// second answer says so.
pub fn pattern(text: &str, ignore_case: bool) -> (Option<Regex>, bool) {
    let build = |text: &str| {
        RegexBuilder::new(text)
            .case_insensitive(ignore_case)
            .multi_line(true)
            .crlf(true)
            .build()
            .ok()
    };
    match build(text) {
        Some(pattern) => (Some(pattern), false),
        None => (build(&regex::escape(text)), true),
    }
}

/// What `search` finds under `place`.
pub fn search(folder: &Folder, place: &Place, search: &Search<'_>, halted: Halted<'_>) -> Found {
    let walked = walk(&place.path, false, halted);
    let mut out = Found {
        more: walked.more,
        ..Found::default()
    };
    let files: Vec<Item> = walked
        .files
        .into_iter()
        .filter(|item| item.plain && named(search, place, &item.path))
        .collect();
    let mut passed = 0;
    for batch in files.chunks(BATCH) {
        if halted() {
            out.more = true;
            break;
        }
        for (item, found) in batch.iter().zip(all(batch, search)) {
            match found {
                Ok(hits) if hits.count > 0 => {
                    let name = folder.shown(&item.path);
                    if !out.take(&name, &hits, search, &mut passed) {
                        out.more = true;
                        return out;
                    }
                }
                Ok(_) | Err(Skipped::NoText) => {}
                Err(Skipped::Secret) => out.secret += 1,
                Err(Skipped::Large) => out.large += 1,
            }
        }
    }
    out
}

fn named(search: &Search<'_>, place: &Place, path: &Path) -> bool {
    let Some(names) = search.names else {
        return true;
    };
    match path.strip_prefix(&place.path) {
        // The place is the file itself: its name decides.
        Ok(from) if from.as_os_str().is_empty() => path
            .file_name()
            .is_some_and(|name| names.is(Path::new(name))),
        Ok(from) => names.is(from),
        Err(_) => false,
    }
}

/// What each file of `batch` holds, in its order.
fn all(batch: &[Item], search: &Search<'_>) -> Vec<Result<Hits, Skipped>> {
    let most = search.from.saturating_add(search.limit);
    let one = |item: &Item| hits(&item.path, search.pattern, search.around, most);
    let threads = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(THREADS);
    if threads == 1 || batch.len() < THREADS {
        return batch.iter().map(one).collect();
    }
    let next = AtomicUsize::new(0);
    let done: Mutex<Vec<(usize, Result<Hits, Skipped>)>> = Mutex::new(Vec::new());
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                let mut mine = Vec::new();
                while let Some((at, item)) = {
                    let at = next.fetch_add(1, Ordering::Relaxed);
                    batch.get(at).map(|item| (at, item))
                } {
                    mine.push((at, one(item)));
                }
                done.lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .append(&mut mine);
            });
        }
    });
    let mut done = done
        .into_inner()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    done.sort_by_key(|(at, _)| *at);
    done.into_iter().map(|(_, found)| found).collect()
}

impl Found {
    /// A file's matches onto the answer, past the ones already shown before; false when there is no
    /// more room.
    fn take(&mut self, name: &str, hits: &Hits, search: &Search<'_>, passed: &mut usize) -> bool {
        let skip = search.from.max(1) - 1;
        if search.files_only {
            *passed += 1;
            if *passed <= skip {
                return true;
            }
            let more = if hits.more { "+" } else { "" };
            return self.shown < search.limit
                && self.add(&format!("{name} ({}{more})\n", hits.count), search.bytes, 1);
        }
        let before = *passed;
        *passed += hits.count;
        if *passed <= skip {
            return true;
        }
        let first = skip.saturating_sub(before);
        let room = search.limit - self.shown;
        let last = hits.count.min(first + room);
        if first >= last {
            return false;
        }
        let head = if self.text.is_empty() {
            format!("{name}\n")
        } else {
            format!("\n{name}\n")
        };
        // As many of the file's matches as fit, one at least when nothing is shown yet.
        let mut end = last;
        while end > first {
            let text = format!("{head}{}", hits.shown(first..end));
            if self.add(&text, search.bytes, end - first) {
                self.files += 1;
                return end == hits.count && !hits.more;
            }
            end -= (end - first).div_ceil(2);
        }
        false
    }

    fn add(&mut self, text: &str, bytes: usize, matches: usize) -> bool {
        let first = self.shown == 0 && matches == 1;
        if !first && self.text.len() + text.len() > bytes {
            return false;
        }
        self.text.push_str(text);
        self.shown += matches;
        true
    }
}

#[cfg(test)]
mod tests;
