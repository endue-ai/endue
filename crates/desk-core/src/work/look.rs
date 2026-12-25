//! Looking in the folder: opening one, a file or a list read, and search inside files and by name.
//! What an answer leaves out it says, with how to go on.

use std::fs;
use std::sync::atomic::Ordering;

use base64::Engine as _;
use desk_brain::{ImageMediaType, MAX_IMAGE_BYTES};
use desk_bridge::WorkAccess;
use desk_work::{Lines, MOST_LINES, Names, Place, Room, Search, Unread};
use serde_json::json;

use super::answer::{Args, Done};
use super::commands::{FIND, READ, SEARCH, tool};
use super::said::AS_WRITTEN;
use super::{Bench, store};
use crate::conversations_work::Work;
use crate::handler::Core;

/// The most bytes one answer holds.
const BYTES: usize = 40_000;
/// How many matches and names one answer holds unless the call says.
const MATCHES: usize = 100;
const NAMES: usize = 200;

impl Bench {
    pub(super) fn place(&self, path: &str) -> Result<Place, String> {
        (self.folder.place(path)).map_err(|why| format!("{why}, {}", self.work.folder))
    }

    /// The most bytes of what one answer shows, beside what is said of it.
    fn bytes(&self) -> usize {
        BYTES.min(self.holds - self.holds / 8)
    }
}

impl Core {
    /// Whether turn `turn` was stopped: a search ends early.
    pub(super) fn turn_halted(&self, turn: &str) -> impl Fn() -> bool + Sync + use<> {
        let stop = self.turn_stops.flag(turn);
        move || stop.load(Ordering::SeqCst)
    }

    pub(super) fn open_folder(&self, turn: Option<&str>, args: &Args<'_>) -> Result<Done, String> {
        let Some(conversation) = turn.and_then(|turn| self.conversation_of(turn)) else {
            return Err("only a conversation with the person works in a folder".to_owned());
        };
        let asked = args.text("folder").unwrap_or_default();
        let (folder, at) = self.workable(asked).map_err(|why| why.message)?;
        let access = match args.text("access") {
            Some("edit") => WorkAccess::Edit,
            _ => WorkAccess::Read,
        };
        let work = Work { folder, access };
        let had = store(&self.conversations).work_of(&conversation).cloned();
        // Asking to read where she may already edit takes nothing back.
        let work = match had {
            Some(had) if had.folder == work.folder && had.access == WorkAccess::Edit => had,
            _ => work,
        };
        self.ask_for_folder(&work, args.text("why").unwrap_or_default())?;
        self.leave_folder(&conversation, Some(&work));
        self.work_in(&conversation, Some(work.clone()));
        let may = match work.access {
            WorkAccess::Read => "you may read and search it",
            WorkAccess::Edit => "you may read, search and change it and run programs in it",
        };
        let room = Room {
            lines: MOST_LINES,
            bytes: BYTES / 4,
        };
        let listed = at.place(".").map_err(|why| why.to_string())?;
        let listed = desk_work::list(&at, &listed, 1, room).unwrap_or_default();
        let more = if listed.more { "\n…" } else { "" };
        let text = format!(
            "This conversation works in {} now: {may}. In it:\n{}{more}",
            work.folder, listed.text
        );
        Ok(Done::said(text, work.folder))
    }

    pub(super) fn read_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let place = bench.place(args.path())?;
        let from = args.number("from").unwrap_or(1);
        let room = Room {
            lines: args.number("lines").unwrap_or(MOST_LINES),
            bytes: bench.bytes(),
        };
        if place.path.is_dir() {
            let listed = desk_work::list(&bench.folder, &place, from, room);
            let listed = listed.map_err(|why| format!("{}: {why}", place.shown))?;
            let text = paged(&listed, from, "names", "(an empty folder)");
            return Ok(Done::said(text, place.shown));
        }
        self.may_see(&place)?;
        let lines = match desk_work::lines(&place.path, from, room) {
            Ok(lines) => lines,
            Err(Unread::Binary) => return picture(&place),
            Err(why) => return Err(format!("{}: {why}", place.shown)),
        };
        (self.work.seen).read(&bench.conversation, &place.path, &lines);
        let mut text = paged(&lines, from, "lines", "(an empty file)");
        if lines.lossy {
            text.push_str("\n[Some of it is not UTF-8 and is shown as \u{fffd}.]");
        }
        for guide in self.unnamed_guides(bench, &place) {
            text.push_str(&format!(
                "\n[{guide} says how to work there: read it before you change files beside it.]"
            ));
        }
        Ok(Done::said(text, place.shown))
    }

    /// The instructions between the folder and `place` that the turn was not told of yet.
    pub(super) fn unnamed_guides(&self, bench: &Bench, place: &Place) -> Vec<String> {
        let mut guides = desk_work::nearer(&bench.folder, place);
        guides.retain(|guide| *guide != place.shown);
        self.work.unnamed(&bench.turn, guides)
    }

    pub(super) fn search_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let place = bench.place(args.path())?;
        if !place.path.exists() {
            return Err(format!("there is no {} in the folder", place.shown));
        }
        let said = args.text("pattern").unwrap_or_default();
        let (pattern, plain) = desk_work::pattern(said, args.is("ignoreCase"));
        let pattern = pattern.ok_or("the pattern is too large")?;
        let names = args.text("glob").map(Names::new).transpose()?;
        let from = args.number("from").unwrap_or(1);
        let search = Search {
            pattern: &pattern,
            names: names.as_ref(),
            around: args.number("around").unwrap_or(0),
            files_only: args.is("filesOnly"),
            from,
            limit: args.number("limit").unwrap_or(MATCHES),
            bytes: bench.bytes(),
        };
        let halted = self.turn_halted(&bench.turn);
        let found = desk_work::search(&bench.folder, &place, &search, &halted);
        let mut text = if plain {
            AS_WRITTEN.to_owned()
        } else {
            String::new()
        };
        text.push_str(if found.shown == 0 {
            "Nothing matches.\n"
        } else {
            &found.text
        });
        if found.more {
            text.push_str(&format!(
                "[There is more: go on with from {}, or narrow it with path, glob or the pattern.]\n",
                from.max(1) + found.shown
            ));
        }
        if found.secret + found.large > 0 {
            text.push_str(&format!(
                "[Not searched: {} that hold secrets, {} over 10 MiB.]\n",
                found.secret, found.large
            ));
        }
        let gist = format!("{said} · {}{}", found.shown, plus(found.more));
        Ok(Done::said(text.trim_end().to_owned(), gist))
    }

    pub(super) fn find_in(&self, bench: &Bench, args: &Args<'_>) -> Result<Done, String> {
        let place = bench.place(args.path())?;
        let glob = args.text("glob").unwrap_or_default();
        let limit = args.number("limit").unwrap_or(NAMES);
        let halted = self.turn_halted(&bench.turn);
        let names = Names::new(glob)?;
        let found = desk_work::find(&bench.folder, &place, &names, limit, &halted);
        let mut text = if found.paths.is_empty() {
            "No name matches.".to_owned()
        } else {
            found.paths.join("\n")
        };
        if found.more {
            text.push_str("\n[There are more: narrow the pattern or the path, or raise limit.]");
        }
        let gist = format!("{glob} · {}{}", found.paths.len(), plus(found.more));
        Ok(Done::said(text, gist))
    }
}

fn plus(more: bool) -> &'static str {
    if more { "+" } else { "" }
}

/// `lines` with what of the whole they are, when they are not all of it.
fn paged(lines: &Lines, from: usize, what: &str, empty: &str) -> String {
    if lines.from == 0 {
        return match lines.total {
            Some(0) => empty.to_owned(),
            Some(total) => format!("(it has {total} {what}: nothing from {from} on)"),
            None => empty.to_owned(),
        };
    }
    if lines.from == 1 && !lines.more {
        return lines.text.clone();
    }
    let of = lines.total.map_or(String::new(), |n| format!(" of {n}"));
    let on = if lines.more {
        format!("; read on with from {}", lines.to + 1)
    } else {
        String::new()
    };
    let (first, last) = (lines.from, lines.to);
    format!("{}\n[{what} {first} to {last}{of}{on}]", lines.text)
}

/// A file that is no text as a picture, when it is one a brain can see.
fn picture(place: &Place) -> Result<Done, String> {
    let name = &place.shown;
    let [read, search, find] = [READ, SEARCH, FIND].map(tool);
    let no_text =
        || format!("{name} is not text; {read}, {search} and {find} read text and pictures");
    let size = fs::metadata(&place.path).map_or(0, |file| file.len());
    if !usize::try_from(size).is_ok_and(|size| size <= MAX_IMAGE_BYTES) {
        return Err(no_text());
    }
    let bytes = fs::read(&place.path).map_err(|why| format!("{name}: {why}"))?;
    let media = ImageMediaType::sniff(&bytes).ok_or_else(no_text)?;
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(Done {
        result: json!({ "path": name, "image": data, "mediaType": media }),
        gist: Some(name.clone()),
    })
}
