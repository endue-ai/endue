//! What the confinement refused a program, in words for her: which of its refusals matter, what to
//! ask for so that it is let, and what else a program that failed may have met inside a sandbox.

use std::path::Path;
use std::time::Duration;

use desk_confine::Refusal;
use desk_confine::proxy::TURNED_AWAY;
use desk_work::Room;

use super::program::{Now, Program};
use super::wants::{DENIED, OPENS, Wants};

/// How long the system may take to tell of a refusal after the program ended, by far.
const TELLS: Duration = Duration::from_millis(600);
/// The same, where what the program printed says enough by itself.
const SOON: Duration = Duration::from_millis(100);
/// How much of the end is looked at for a sign that the confinement was in the way.
const END: Room = Room {
    lines: 60,
    bytes: 8 * 1024,
};
/// What a program says when it is refused something, or has no network.
const SIGNS: [&str; 14] = [
    "not permitted",
    "permission denied",
    "access denied",
    "eperm",
    "eacces",
    "could not resolve",
    "couldn't resolve",
    "enotfound",
    "eai_again",
    "name or service not known",
    "nodename nor servname",
    "econnrefused",
    "network is unreachable",
    "403",
];
/// What macOS says to a program that starts a sandbox of its own inside this one.
const NESTED: &str = "sandbox_apply";

/// How a program stands, for what is said of its refusals.
#[derive(Clone, Copy, PartialEq, Eq)]
enum How {
    Runs,
    Failed,
    /// It ended well, or somebody ended it.
    Over,
}

/// What is said of the confinement after what `program` printed, when it may have been in the way.
pub(super) fn note(program: &Program, now: &Now, home: &Path) -> Option<String> {
    let how = match now.ended {
        None => How::Runs,
        Some(_) if failed(now) => How::Failed,
        Some(_) => How::Over,
    };
    let noted = || noted(how, &end(now), &now.refused, &desk_work::real(home));
    program.new.confined.then(noted).flatten()
}

fn noted(how: How, end: &str, refusals: &[Refusal], home: &Path) -> Option<String> {
    let failed = how == How::Failed;
    let said = end.to_lowercase();
    if failed && said.contains(NESTED) {
        return Some(
            "[A program in it starts a sandbox of its own, which macOS lets nothing do inside \
             another. Turn that one off, as --disable-sandbox does for swift: the command is \
             confined already.]"
                .to_owned(),
        );
    }
    // One that prints what the desk's proxy answers ends well, and so does `a; b` whose first part was
    // refused a file.
    if how == How::Over && !met(&said) {
        return None;
    }
    let mut wants = Wants::of(refusals, home);
    let printed = Wants::printed(end, failed, home);
    if wants.none() || printed.all {
        wants = printed;
    }
    wants.told().or_else(|| {
        (failed && signs(&said)).then(|| {
            "[It runs confined: no network, and of files the folder and installed tools. When it \
             needs more, outside asks the person.]"
                .to_owned()
        })
    })
}

/// Whether what a program that ended well `said` tells of a refusal.
fn met(said: &str) -> bool {
    said.contains(TURNED_AWAY) || said.contains(DENIED)
}

/// How long to wait for word of what the confinement refused `program`, which has ended; none where
/// nothing it printed hints at it.
pub(super) fn waits(program: &Program, home: &Path) -> Option<Duration> {
    let now = program.now();
    if !program.new.confined || now.ended.is_none() || now.stopped {
        return None;
    }
    let (end, failed) = (end(&now), failed(&now));
    let said = end.to_lowercase();
    let hints = if failed { signs(&said) } else { met(&said) };
    let printed = || Wants::printed(&end, failed, &desk_work::real(home));
    hints.then(|| if printed().none() { TELLS } else { SOON })
}

fn failed(now: &Now) -> bool {
    now.ended.is_some() && now.code() != Some(0) && !now.stopped
}

/// The end of what it printed.
fn end(now: &Now) -> String {
    let last = now.kept.lines().saturating_sub(END.lines) + 1;
    let end = now.kept.from(last, END);
    end.map(|part| part.text).unwrap_or_default()
}

/// Whether what a program `said`, in small letters, tells of a refusal.
fn signs(said: &str) -> bool {
    let signs = SIGNS.iter().chain(&OPENS);
    signs.into_iter().any(|sign| said.contains(sign))
}

/// Whether `refusals` hold one to be said.
pub(super) fn tells(refusals: &[Refusal], home: &Path) -> bool {
    !Wants::of(refusals, &desk_work::real(home)).none()
}

#[cfg(test)]
#[path = "refused_tests.rs"]
mod tests;
