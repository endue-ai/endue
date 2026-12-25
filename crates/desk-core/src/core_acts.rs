//! Her acts (JV-19, ADR 0655). Every command answered ok inside one of Eris's turns (her tool call,
//! or the person's own short-path pick in her turn; a routine run is a turn of hers) is one act of
//! one request, named after the person's line or the routine. An act is `can` (its entry is on the
//! undo stack, with the request's group), `cannot` (irreversible, or a computer act with no
//! inverse), or `nothing` (it opened or showed something); read-only commands are not acts. The
//! last 20 requests are kept in memory, never logged. brain.acts lists them; brain.undo
//! (`core_acts_undo`) takes the newest back; a hands-free "undo" asks whether her act was the
//! last (`hers_last`).

use std::collections::VecDeque;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use desk_bridge::{BrainAct, BrainActUndo, BrainActs, CommandInfo};

use crate::work::is_work_command;

/// How many requests are kept, oldest dropped first.
const MAX_REQUESTS: usize = 20;
/// How many acts one request keeps.
const MAX_ACTS: usize = 64;
/// How long a request's name and a title may be, in characters.
const MAX_TEXT: usize = 200;
/// How many turns' lines and requests are remembered by turn id.
const MAX_TURNS: usize = 64;
/// How long after her last act a hands-free "undo" still means hers.
const FRESH: Duration = Duration::from_secs(10 * 60);

/// Computer acts with no inverse: what they changed stays (several steps, a click, typing, keys, a drag).
const NO_INVERSE: &[&str] = &[
    "endue.computer.steps",
    "endue.computer.click",
    "endue.computer.type",
    "endue.computer.keys",
    "endue.computer.drag",
    "endue.computer.control",
    "endue.computer.menu",
    "endue.computer.do",
    "endue.computer.quit",
    "endue.computer.force-quit",
];

/// The desk's own undo and redo, which are not acts of their own.
const NOT_ACTS: &[&str] = &["desk.undo", "desk.redo"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Can,
    Cannot,
    Nothing,
}

#[derive(Debug, Clone)]
pub(crate) struct Act {
    pub(crate) command: String,
    pub(crate) title: String,
    pub(crate) kind: Kind,
    pub(crate) undone: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct Request {
    /// The group its entries carry on the undo stack: unique on this desk.
    pub(crate) group: String,
    pub(crate) name: String,
    at: String,
    stopped: bool,
    /// brain.undo told the person what of it cannot be undone.
    told: bool,
    pub(crate) acts: Vec<Act>,
}

impl Request {
    /// The titles of its acts of `kind` (undone or not, as `undone` says).
    pub(crate) fn titles(&self, kind: Kind, undone: bool) -> Vec<String> {
        let acts = self.acts.iter();
        let picked = acts.filter(|a| a.kind == kind && a.undone == undone);
        picked.map(|a| a.title.clone()).collect()
    }

    fn has(&self, kind: Kind, undone: bool) -> bool {
        self.acts
            .iter()
            .any(|a| a.kind == kind && a.undone == undone)
    }
}

#[derive(Default)]
struct State {
    requests: VecDeque<Request>,
    /// The person's line of a turn, by turn id.
    lines: VecDeque<(String, String)>,
    /// The request a turn's acts go to, while the turn goes on.
    open: VecDeque<(String, String)>,
    /// The newest request of each turn, also once it ended.
    turns: VecDeque<(String, String)>,
    made: u64,
    seq: u64,
    /// Her newest act: its number and when.
    hers: Option<(u64, Instant)>,
    /// The number of the person's newest hands-free command.
    person: u64,
}

#[derive(Default)]
pub(crate) struct Acts {
    state: Mutex<State>,
}

fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    line.chars().take(MAX_TEXT).collect()
}

fn keep(list: &mut VecDeque<(String, String)>, key: &str, value: String) {
    list.retain(|(k, _)| k != key);
    list.push_back((key.to_owned(), value));
    while list.len() > MAX_TURNS {
        list.pop_front();
    }
}

fn find<'a>(list: &'a VecDeque<(String, String)>, key: &str) -> Option<&'a String> {
    list.iter().find(|(k, _)| k == key).map(|(_, v)| v)
}

/// What kind of act an ok answer of `info` is, and whether it landed on the undo stack; none for
/// a command that only reads, the desk's own undo and redo, and her work in a folder, which records
/// what it changed itself.
pub(crate) fn kind_of(id: &str, info: Option<&CommandInfo>, undoable: bool) -> Option<Kind> {
    let quiet = |i: &CommandInfo| i.read_only == Some(true) || is_work_command(i);
    if NOT_ACTS.contains(&id) || info.is_some_and(quiet) {
        return None;
    }
    if undoable {
        return Some(Kind::Can);
    }
    let irreversible = info.is_some_and(|i| i.irreversible == Some(true) || i.risk.is_some());
    if irreversible || NO_INVERSE.contains(&id) {
        return Some(Kind::Cannot);
    }
    Some(Kind::Nothing)
}

impl Acts {
    /// A new turn `turn` with the person's `line`: its acts make a new request.
    pub(crate) fn begin(&self, turn: &str, line: &str) {
        let mut state = self.lock();
        state.open.retain(|(t, _)| t != turn);
        keep(&mut state.lines, turn, short(line));
    }

    /// The person's line of `turn`, when none is known yet.
    pub(crate) fn line(&self, turn: &str, line: &str) {
        let mut state = self.lock();
        if find(&state.lines, turn).is_none() {
            keep(&mut state.lines, turn, short(line));
        }
    }

    /// Turn `turn` ended: an act answered later makes a request of its own.
    pub(crate) fn ended(&self, turn: &str) {
        self.lock().open.retain(|(t, _)| t != turn);
    }

    /// One act of turn `turn`, at `at`; `routine` names a routine run's request. The request's
    /// group and name, for the act's entry on the undo stack.
    pub(crate) fn record(
        &self,
        turn: &str,
        routine: Option<String>,
        act: Act,
        at: String,
    ) -> (String, String) {
        let mut state = self.lock();
        state.seq += 1;
        state.hers = Some((state.seq, Instant::now()));
        let group = match find(&state.open, turn).cloned() {
            Some(group) => group,
            None => {
                state.made += 1;
                let group = format!("eris-{}", state.made);
                let name = routine
                    .or_else(|| find(&state.lines, turn).cloned())
                    .unwrap_or_else(|| act.title.clone());
                let request = Request {
                    group: group.clone(),
                    name: short(&name),
                    at: at.clone(),
                    stopped: false,
                    told: false,
                    acts: Vec::new(),
                };
                state.requests.push_back(request);
                while state.requests.len() > MAX_REQUESTS {
                    state.requests.pop_front();
                }
                keep(&mut state.open, turn, group.clone());
                keep(&mut state.turns, turn, group.clone());
                group
            }
        };
        let request = state.requests.iter_mut().find(|r| r.group == group);
        let Some(request) = request else {
            return (group, short(&act.title));
        };
        request.at = at;
        if request.acts.len() < MAX_ACTS {
            request.acts.push(Act {
                title: short(&act.title),
                ..act
            });
        }
        (group, request.name.clone())
    }

    /// The group of the request turn `turn`'s acts go to, once it has one.
    pub(crate) fn open(&self, turn: &str) -> Option<String> {
        find(&self.lock().open, turn).cloned()
    }

    /// A halt stopped turn `turn`.
    pub(crate) fn stopped(&self, turn: &str) {
        let mut state = self.lock();
        let Some(group) = find(&state.open, turn).cloned() else {
            return;
        };
        if let Some(request) = state.requests.iter_mut().find(|r| r.group == group) {
            request.stopped = true;
        }
    }

    /// The person gave a hands-free command: their act is the newest.
    pub(crate) fn person_acted(&self) {
        let mut state = self.lock();
        state.seq += 1;
        state.person = state.seq;
    }

    /// Whether her act is newer than the person's last hands-free command, and fresh.
    pub(crate) fn hers_last(&self) -> bool {
        let state = self.lock();
        let person = state.person;
        state
            .hers
            .is_some_and(|(seq, at)| seq > person && at.elapsed() <= FRESH)
    }

    /// The request an undo takes back: her newest that still has an act to undo, or one that cannot
    /// be undone not told yet. A redo: her newest with an act undone.
    pub(crate) fn target(&self, redo: bool) -> Option<Request> {
        let state = self.lock();
        let mut newest = state.requests.iter().rev();
        newest.find(|r| left(r, redo)).cloned()
    }

    /// What turn `turn` did, while something of it is left to undo (or to do again).
    pub(crate) fn of_turn(&self, turn: &str, redo: bool) -> Option<Request> {
        let state = self.lock();
        let group = find(&state.turns, turn)?;
        let request = state.requests.iter().find(|r| r.group == *group)?;
        left(request, redo).then(|| request.clone())
    }

    /// Her newest `n` requests, newest first, whatever they hold.
    pub(crate) fn newest(&self, n: usize) -> Vec<Request> {
        self.lock().requests.iter().rev().take(n).cloned().collect()
    }

    /// Whether request `group` has something left to undo (or, with `redo`, to do again).
    pub(crate) fn has_left(&self, group: &str, redo: bool) -> bool {
        let state = self.lock();
        let request = state.requests.iter().find(|r| r.group == group);
        request.is_some_and(|r| left(r, redo))
    }

    /// brain.undo told the person about request `group`.
    pub(crate) fn told(&self, group: &str) {
        let mut state = self.lock();
        if let Some(request) = state.requests.iter_mut().find(|r| r.group == group) {
            request.told = true;
        }
    }

    /// One act of `command` in request `group` was undone (or done again): the first that was not.
    pub(crate) fn mark(&self, group: &str, command: &str, undone: bool) {
        let mut state = self.lock();
        let Some(request) = state.requests.iter_mut().find(|r| r.group == group) else {
            return;
        };
        let act = request
            .acts
            .iter_mut()
            .find(|a| a.kind == Kind::Can && a.command == command && a.undone != undone);
        if let Some(act) = act {
            act.undone = undone;
        }
    }

    /// Request `group`'s acts still to undo whose entries are gone: they cannot be undone now.
    pub(crate) fn gone(&self, group: &str) -> Vec<String> {
        let mut state = self.lock();
        let Some(request) = state.requests.iter_mut().find(|r| r.group == group) else {
            return Vec::new();
        };
        let left = request
            .acts
            .iter_mut()
            .filter(|a| a.kind == Kind::Can && !a.undone);
        left.map(|act| {
            act.kind = Kind::Cannot;
            act.title.clone()
        })
        .collect()
    }

    /// The title of the act of `command` in `group`, when it is one.
    pub(crate) fn title(&self, group: &str, command: &str) -> Option<String> {
        let state = self.lock();
        let request = state.requests.iter().find(|r| r.group == group)?;
        let act = request.acts.iter().find(|a| a.command == command)?;
        Some(act.title.clone())
    }

    /// Her newest `limit` requests, newest first.
    pub(crate) fn list(&self, limit: usize) -> Vec<BrainActs> {
        let state = self.lock();
        let newest = state.requests.iter().rev().take(limit);
        newest.map(listed).collect()
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|p| p.into_inner())
    }
}

/// Whether `request` has something left to undo: an undoable act, or acts that cannot be undone
/// the person was not told of yet; with `redo`, an undone act.
fn left(request: &Request, redo: bool) -> bool {
    if redo {
        request.has(Kind::Can, true)
    } else {
        request.has(Kind::Can, false) || (!request.told && request.has(Kind::Cannot, false))
    }
}

fn listed(request: &Request) -> BrainActs {
    let acts = request.acts.iter().map(|act| BrainAct {
        command: act.command.clone(),
        title: act.title.clone(),
        undo: match (act.kind, act.undone) {
            (Kind::Can, true) => BrainActUndo::Undone,
            (Kind::Can, false) => BrainActUndo::Can,
            (Kind::Cannot, _) => BrainActUndo::Cannot,
            (Kind::Nothing, _) => BrainActUndo::Nothing,
        },
    });
    BrainActs {
        request: request.name.clone(),
        at: request.at.clone(),
        stopped: request.stopped.then_some(true),
        acts: acts.collect(),
    }
}
