//! What is said of a program, in words for her: how it stands, what it printed and which files it
//! changed; what the confinement refused it is in `refused`.

use std::path::Path;
use std::time::Duration;

use desk_bridge::{WorkFileChange, WorkFileChangeKind as Fate};
use desk_work::{Kept, Room};

use super::answer::Args;
use super::commands::{OUTPUT, STOP, tool};
use super::program::{Now, Program};
use super::{pipe, refused};

/// How much of what a program printed one answer holds at most.
const ROOM: Room = Room {
    lines: 400,
    bytes: 24 * 1024,
};
/// What is said first of a pattern that could not be read, so that finding nothing is not taken for
/// there being nothing.
pub(super) const AS_WRITTEN: &str = "[The pattern is no regular expression this search reads (none \
    with look-around or back-references is): it was looked for as it is written.]\n";
/// The most characters of a line on a card.
const GIST: usize = 30;

/// Which lines of a long text are asked for: those not shown yet, without either.
#[derive(Default)]
pub(super) struct Show<'a> {
    /// Those from this one on.
    pub(super) from: Option<usize>,
    /// Those a pattern matches.
    pub(super) find: Option<&'a str>,
}

impl<'a> Show<'a> {
    pub(super) fn asked(args: &Args<'a>) -> Self {
        Self {
            from: args.number("from"),
            find: args.text("find").filter(|find| !find.is_empty()),
        }
    }
}

/// How much of a long text an answer of at most `holds` bytes shows, beside what is said of it.
pub(super) fn room(holds: usize) -> Room {
    Room {
        bytes: ROOM.bytes.min(holds / 4 * 3),
        ..ROOM
    }
}

/// The call that shows the lines of what `id` names from `from` on.
pub(super) fn reads_on(id: &str, from: usize) -> String {
    format!("{} {{\"id\":\"{id}\",\"from\":{from}}}", tool(OUTPUT))
}

/// The lines of `kept`, which `id` names, that `find` matches, from `from` on: as many as `room`
/// holds, each with its number.
pub(super) fn matching(
    kept: &Kept,
    id: &str,
    find: &str,
    from: Option<usize>,
    room: Room,
) -> Result<String, String> {
    let (pattern, plain) = desk_work::pattern(find, false);
    let pattern = pattern.ok_or("the pattern is too large")?;
    let found = (kept.matching(&pattern, from.unwrap_or(1), room))
        .map_err(|why| format!("{id} cannot be read back: {why}"))?;
    let (total, count, shown) = (kept.lines(), found.count, found.shown);
    let mut text = if plain {
        AS_WRITTEN.to_owned()
    } else {
        String::new()
    };
    text.push_str(&found.text);
    text.push_str(&match (found.next, count) {
        (Some(next), _) => format!("[{shown} of {count} lines that match: go on with from {next}]"),
        (None, 0) => format!("[none of its {total} lines matches]"),
        (None, _) => {
            format!("[{count} of its {total} lines: from, without find, shows what is around one]")
        }
    });
    Ok(text)
}

/// How `program` stands with what it printed since the last answer, or the lines `show` asks for, as
/// many as `room` holds, and a few characters for the card. `first` is the answer to the run itself.
pub(super) fn told(
    program: &Program,
    show: &Show<'_>,
    room: Room,
    first: bool,
    home: &Path,
) -> (String, String) {
    let long = duration(program.long());
    let mut now = program.now();
    let mut text = status(program, &now, first, &long);
    text.push('\n');
    text.push_str(&printed(program, &mut now, show, room));
    if let Some(note) = refused::note(program, &now, home) {
        text.push('\n');
        text.push_str(&note);
    }
    let mark = match now.ended {
        None => "…".to_owned(),
        Some(_) if now.stopped => "■".to_owned(),
        Some(_) => match now.code() {
            Some(0) => "✓".to_owned(),
            Some(code) => format!("✗ {code}"),
            None => "✗".to_owned(),
        },
    };
    let gist = format!("{} {mark}", desk_text::line(&program.new.line, GIST));
    (text, gist)
}

fn status(program: &Program, now: &Now, first: bool, long: &str) -> String {
    let id = &program.new.id;
    let Some(ended) = now.ended else {
        let ways = format!("{} reads on, {} ends it", tool(OUTPUT), tool(STOP));
        return if first {
            format!("Runs on as {id}, {long} so far: {ways}.")
        } else {
            format!("{id} runs, {long} so far.")
        };
    };
    let how = match (now.stopped, ended.exit.code, ended.exit.signal) {
        (true, ..) => "Stopped".to_owned(),
        (_, Some(code), _) => format!("Exit code {code}"),
        (_, _, Some(signal)) => format!("Ended by signal {}", format!("{signal:?}").to_uppercase()),
        _ => "Ended".to_owned(),
    };
    let pipe = pipe::told(&now.pipe, ended.exit.code).map(|told| format!(" {told}"));
    let pipe = pipe.unwrap_or_default();
    if first {
        format!("{how} after {long}.{pipe}")
    } else {
        format!("{id}: {how} after {long}.{pipe}")
    }
}

/// What it printed that no answer has shown, or the lines `show` asks for.
fn printed(program: &Program, now: &mut Now, show: &Show<'_>, room: Room) -> String {
    let id = &program.new.id;
    if let Some(find) = show.find {
        let found = matching(&now.kept, id, find, show.from, room);
        return found.unwrap_or_else(|why| format!("[{why}]"));
    }
    let more = |from: usize| reads_on(id, from);
    let part = match show.from {
        Some(from) => now.kept.from(from, room),
        None => now.kept.both_ends(now.shown + 1, room, |a, b| {
            let next = more(a);
            format!(
                "[lines {a} to {b} are left out: {next} shows them, with find those that match]"
            )
        }),
    };
    let part = match part {
        Ok(part) => part,
        Err(why) => return format!("[what it printed cannot be read back: {why}]"),
    };
    let mut text = part.text;
    if let Some(from) = show.from {
        if part.to == 0 {
            let total = part.total;
            return format!("[it printed {total} lines; there is no line {from}]");
        }
        if part.to < part.total {
            let next = more(part.to + 1);
            text = format!(
                "{}\n[line {} of {}: read on with {next}]",
                text.trim_end(),
                part.to,
                part.total
            );
        }
    }
    now.shown = now.shown.max(part.to);
    let unfinished = now.unfinished();
    if !unfinished.is_empty() && now.shown == part.total {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&unfinished);
    }
    let text = text.trim_end();
    if text.is_empty() {
        "[nothing printed]".to_owned()
    } else {
        text.to_owned()
    }
}

/// The files of the folder a line changed.
pub(super) fn changed(files: &[WorkFileChange], most: usize) -> String {
    let one = |file: &WorkFileChange| {
        let letter = match file.change {
            Fate::Added => 'A',
            Fate::Deleted => 'D',
            Fate::Changed | Fate::Moved => 'M',
        };
        format!("{letter} {}", file.path)
    };
    let mut named: Vec<String> = files.iter().take(most).map(one).collect();
    if files.len() > most {
        named.push(format!("and {} more", files.len() - most));
    }
    format!("\n[changed in the folder: {}]", named.join(", "))
}

/// `long` as a person says it.
pub(super) fn duration(long: Duration) -> String {
    let seconds = long.as_secs();
    match seconds {
        0..10 => format!("{:.1} s", long.as_secs_f64()),
        10..120 => format!("{seconds} s"),
        120..7200 => format!("{} min {} s", seconds / 60, seconds % 60),
        _ => format!("{} h {} min", seconds / 3600, seconds / 60 % 60),
    }
}

#[cfg(test)]
#[path = "said_tests.rs"]
mod tests;
