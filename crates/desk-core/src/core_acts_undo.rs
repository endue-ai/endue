//! brain.undo and brain.acts (JV-19, ADR 0655): her acts (`core_acts`) as the person asks about
//! them. brain.undo takes back her newest request that still has an act to undo: its entries on the
//! undo stack, newest first, wherever they sit, unless a later entry of another request or caller
//! touches the same path or command; then it undoes nothing and names that change. It names what
//! of the request cannot be undone. `redo` does her newest undone request again, oldest first.
//! `requests` takes her newest few as one, as a protocol run's steps (ADR 0622); `turnId` what one
//! turn did, as its card's Undo (ADR 0892). Only the runtime calls them.

use desk_bridge::{
    BrainActsParams, BrainActsResult, BrainUndoParams, BrainUndoResult, BridgeError,
    CmdInvokePermission, ErrorCode, Permission, UndoEntry,
};
use serde_json::Value;

use crate::agent_tools::ERIS;
use crate::agents::agent_caller;
use crate::core_acts::{Act, Kind, Request, kind_of};
use crate::core_undo::stays;
use crate::handler::{Answer, Core, error, json};
use crate::work::{is_work_change, work_paths, work_title};

/// The runtime: the only caller, and who runs the inverses.
const RUNTIME: &str = "desk";
/// How many requests brain.acts lists when the caller does not say.
const LIMIT: u64 = 5;

/// Whether `entry` is one of request `group`'s.
fn of(entry: &UndoEntry, group: &str) -> bool {
    entry.request.is_some() && entry.group.as_deref() == Some(group)
}

/// The paths an entry's args name, or its change of files in a folder of work.
fn paths(entry: &UndoEntry) -> Vec<&str> {
    let args = entry.args.as_ref();
    let named = ["path", "from", "to"].into_iter();
    named
        .filter_map(|key| args.and_then(|a| a.get(key)).and_then(Value::as_str))
        .chain(work_paths(entry))
        .collect()
}

/// Whether a later change `later` touches what `ours` changed: the same command or a same path.
/// Her changes of files in a folder touch only through the files.
fn touches(ours: &UndoEntry, later: &UndoEntry) -> bool {
    let theirs = paths(later);
    (ours.command == later.command && !is_work_change(ours))
        || paths(ours).iter().any(|p| theirs.contains(p))
}

fn only_runtime(caller: &str) -> Result<(), BridgeError> {
    if caller == RUNTIME {
        return Ok(());
    }
    let only = "only the person undoes what Eris did, through the desk".to_owned();
    Err(error(ErrorCode::PermissionDenied, only))
}

/// What brain.undo answers when there is nothing to do.
fn nothing() -> BrainUndoResult {
    BrainUndoResult {
        request: None,
        done: Vec::new(),
        kept: Vec::new(),
        after: None,
        invocations: None,
        error: None,
    }
}

impl Core {
    /// Keep an ok answer of `id` for `caller` in turn `turn` when it is one of hers: the group and
    /// request its entry carries when `undoable`.
    pub(crate) fn her_act(
        &self,
        id: &str,
        caller: &str,
        turn: &str,
        undoable: bool,
    ) -> Option<(Option<String>, Option<String>)> {
        let eris = agent_caller(ERIS);
        if caller != RUNTIME && Some(caller) != eris.as_deref() {
            return None;
        }
        let info = self.command(id);
        let kind = kind_of(id, info.as_ref(), undoable)?;
        let title = info.map_or_else(|| id.to_owned(), |info| self.name_of(&info));
        let routine = self
            .routines
            .turns()
            .get(turn)
            .map(|a| a.routine.name.clone());
        let act = Act {
            command: id.to_owned(),
            title,
            kind,
            undone: false,
        };
        let at = desk_app_host::rfc3339(self.clock.now());
        let (group, request) = self.acts.record(turn, routine, act, at);
        Some((Some(group), Some(request)))
    }

    /// `entry` was undone (or done again): the act it stands for, when it is one of hers.
    pub(crate) fn acts_moved(&self, entry: &UndoEntry, undone: bool) {
        if let (Some(group), Some(_)) = (&entry.group, &entry.request) {
            self.acts.mark(group, &entry.command, undone);
        }
    }

    pub(crate) fn brain_acts(&self, caller: &str, params: BrainActsParams) -> Answer {
        only_runtime(caller)?;
        let limit = params.limit.unwrap_or(LIMIT).clamp(1, 20);
        let limit = usize::try_from(limit).unwrap_or(20);
        json(BrainActsResult {
            requests: self.acts.list(limit),
        })
    }

    pub(crate) fn brain_undo(&self, caller: &str, params: BrainUndoParams) -> Answer {
        only_runtime(caller)?;
        let redo = params.redo == Some(true);
        json(match (params.turn_id, params.requests) {
            (Some(turn), _) => self.undo_that(self.acts.of_turn(&turn, redo), redo),
            (_, Some(n)) => self.undo_run(redo, usize::try_from(n.clamp(1, 20)).unwrap_or(1)),
            _ => self.undo_hers(redo),
        })
    }

    /// Take back her newest request, or do her newest undone one again.
    pub(crate) fn undo_hers(&self, redo: bool) -> BrainUndoResult {
        self.undo_that(self.acts.target(redo), redo)
    }

    fn undo_that(&self, request: Option<Request>, redo: bool) -> BrainUndoResult {
        request.map_or_else(nothing, |request| self.undo_one(&request, redo))
    }

    /// Take back her newest `n` requests as one (a protocol run's, ADR 0622), newest first, until
    /// one is kept from it; or do them again, oldest first. Named after the newest.
    fn undo_run(&self, redo: bool, n: usize) -> BrainUndoResult {
        let mut run = self.acts.newest(n);
        let mut answer = nothing();
        answer.request = run.first().map(|r| r.name.clone());
        if redo {
            run.reverse();
        }
        for request in run.iter().filter(|r| self.acts.has_left(&r.group, redo)) {
            let one = self.undo_one(request, redo);
            answer.done.extend(one.done);
            answer.kept.extend(one.kept);
            if let Some(started) = one.invocations {
                answer
                    .invocations
                    .get_or_insert_with(Vec::new)
                    .extend(started);
            }
            if one.after.is_some() || one.error.is_some() {
                answer.after = one.after;
                answer.error = one.error;
                break;
            }
        }
        if answer.done.is_empty() && answer.kept.is_empty() && answer.after.is_none() {
            return nothing();
        }
        answer
    }

    /// Take back `request`, or do it again.
    fn undo_one(&self, request: &Request, redo: bool) -> BrainUndoResult {
        let scope = Permission::CmdInvoke(CmdInvokePermission {
            permission: Default::default(),
            ids: vec!["*".to_owned()],
        });
        let mut answer = nothing();
        answer.request = Some(request.name.clone());
        let ran = if redo {
            self.redo_request(&request.group, &scope)
        } else {
            answer.kept = request.titles(Kind::Cannot, false);
            self.acts.told(&request.group);
            match self.later_than(&request.group) {
                after if !after.is_empty() => {
                    answer.after = Some(after);
                    return answer;
                }
                _ => self.undo_request(&request.group, &scope),
            }
        };
        let title = |e: &UndoEntry| {
            let known = work_title(e).or_else(|| self.acts.title(&request.group, &e.command));
            known.unwrap_or_else(|| e.command.clone())
        };
        answer.done = ran.done.iter().map(title).collect();
        // Her undoable acts whose entries left the stack (200 newer ones) cannot be undone now.
        if !redo && ran.done.is_empty() && ran.error.is_none() {
            answer.kept.extend(self.acts.gone(&request.group));
        }
        answer.invocations = (!ran.invocations.is_empty()).then_some(ran.invocations);
        answer.error = ran.error;
        let newest = if redo {
            ran.done.last()
        } else {
            ran.done.first()
        };
        if let Some(newest) = newest {
            self.undone(RUNTIME, newest, redo);
        }
        answer
    }

    /// The titles of later changes that touch what request `group`'s entries changed.
    fn later_than(&self, group: &str) -> Vec<String> {
        let later: Vec<UndoEntry> = {
            let stacks = self.stacks();
            let Some(first) = stacks.undo.iter().position(|e| of(e, group)) else {
                return Vec::new();
            };
            let ours: Vec<&UndoEntry> = stacks.undo.iter().filter(|e| of(e, group)).collect();
            let since = stacks.undo.iter().skip(first).filter(|e| !of(e, group));
            since
                .filter(|l| ours.iter().any(|o| touches(o, l)))
                .cloned()
                .collect()
        };
        let mut titles: Vec<String> = later
            .iter()
            .map(|e| work_title(e).unwrap_or_else(|| self.name_of_id(&e.command)))
            .collect();
        titles.dedup();
        titles
    }

    /// Undo request `group`'s entries on the undo stack, newest first.
    fn undo_request(&self, group: &str, scope: &Permission) -> Ran {
        let mut ran = Ran::default();
        loop {
            let found = {
                let stacks = self.stacks();
                let at = stacks.undo.iter().rposition(|e| of(e, group));
                at.map(|at| (at, stacks.undo[at].clone()))
            };
            let Some((at, entry)) = found else { return ran };
            self.stacks().undo.remove(at);
            match self.reverse(RUNTIME, scope, &entry) {
                Ok((invocation, redo)) => {
                    self.stacks().redo.extend(redo);
                    self.acts_moved(&entry, true);
                    ran.invocations.extend(invocation);
                    ran.done.push(entry);
                }
                Err(why) => {
                    if stays(&entry, &why) {
                        let mut stacks = self.stacks();
                        let at = at.min(stacks.undo.len());
                        stacks.undo.insert(at, entry);
                    }
                    ran.error = Some(why.message);
                    return ran;
                }
            }
        }
    }

    /// Do request `group`'s undone entries again, oldest first.
    fn redo_request(&self, group: &str, scope: &Permission) -> Ran {
        let mut ran = Ran::default();
        loop {
            let found = {
                let mut stacks = self.stacks();
                let at = stacks.redo.iter().rposition(|e| of(e, group));
                at.map(|at| stacks.redo.remove(at))
            };
            let Some(entry) = found else { return ran };
            match self.redo_entry(RUNTIME, scope, &entry) {
                Ok(invocation) => {
                    ran.invocations.extend(invocation);
                    ran.done.push(entry);
                }
                Err(why) => {
                    self.stacks().redo.push(entry);
                    ran.error = Some(why.message);
                    return ran;
                }
            }
        }
    }
}

/// What an undo or a redo of one request did.
#[derive(Default)]
struct Ran {
    done: Vec<UndoEntry>,
    invocations: Vec<String>,
    error: Option<String>,
}
