//! The desk's undo stack (ADR 0077): one for the desk, whoever pushed. The registry pushes an entry
//! when a command that names an `undo` is answered ok (`core_cmd`), and the fs side when a write
//! keeps a version (`core_fs`, `core_history`) and a rename, copy or mkdir changes files (ADR 0125);
//! cmd.undo runs the newest entry's inverse with `{ args, result }` (a write: restores its version;
//! a file operation: `core_fs::undo` reverses it) and moves it to the redo side, which cmd.redo
//! walks back and a new entry clears. Inverses and redos the stack runs push nothing of their own,
//! but a redone command's answer lands on the stack again. A command's entry whose inverse cannot
//! start for any reason but a refusal to the caller (it is not registered any more, it does not
//! accept the args) leaves the stack with the error, so it never blocks the entries before it.
//! File operations a caller gave one `group` and that sit next to each other are one step: undone
//! newest first and redone oldest first by one call (ADR 0247), and so are the entries of one request
//! of Eris's, which carry its group and `request` (ADR 0655, `core_acts_undo`). Kept in memory: 200
//! entries.

use std::collections::VecDeque;
use std::sync::MutexGuard;

use desk_app_host::rfc3339;
use desk_bridge::{
    BridgeError, BridgeEvent, CmdRedoParams, CmdRedoResult, CmdUndoParams, CmdUndoResult,
    CmdUndoneData, CmdUndoneEvent, ErrorCode, EventName, FsWritePermission, Permission, UndoEntry,
};
use serde_json::{Map, Value, json};

use crate::core_cmd::Kind;
use crate::core_fs::is_fs_op;
use crate::handler::{Answer, Core, json as answer};
use crate::perm::Target;
use crate::work::{is_work_change, work_paths};

/// How many entries the stack keeps; the oldest goes first.
pub(crate) const MAX_ENTRIES: usize = 200;

/// The command id a write's entry is undone and redone with.
const RESTORE: &str = "fs.restore";

#[derive(Default)]
pub(crate) struct Stacks {
    pub(crate) undo: VecDeque<UndoEntry>,
    pub(crate) redo: Vec<UndoEntry>,
}

/// Whether `entry` is a write the core kept a version of: undone and redone by restoring one.
fn is_write(entry: &UndoEntry) -> bool {
    entry.inverse == RESTORE && matches!(entry.command.as_str(), "fs.write" | "fs.restore")
}

/// Whether `entry` stays on the stack after its undo failed with `why`. A write and a file operation
/// stay (ADR 0076, 0125): the person can clear the way and undo again. A command's entry stays when
/// its inverse was refused to this caller (another caller, or the person's later yes, may run it);
/// an inverse that is gone or refuses the entry's `{ args, result }` never will.
pub(crate) fn stays(entry: &UndoEntry, why: &BridgeError) -> bool {
    is_write(entry)
        || is_fs_op(entry)
        || is_work_change(entry)
        || why.code == ErrorCode::PermissionDenied
}

/// Whether `next` is one step with `first`: the same caller and group, both file operations (ADR
/// 0247) or both of one request of Eris's (ADR 0655).
fn same_group(next: &UndoEntry, first: &UndoEntry) -> bool {
    let kind =
        (is_fs_op(next) && is_fs_op(first)) || (next.request.is_some() && first.request.is_some());
    first.group.is_some() && next.group == first.group && next.caller == first.caller && kind
}

/// `entry` with `result.version` set to `version`.
fn with_version(entry: &UndoEntry, version: String) -> UndoEntry {
    let mut next = entry.clone();
    next.result = Some(json!({ "version": version }));
    next
}

impl Core {
    /// Push an entry; a new one (not a redo's) clears what is left to redo.
    pub(crate) fn push_undo(&self, entry: UndoEntry, clear_redo: bool) {
        let mut stacks = self.stacks();
        if clear_redo {
            stacks.redo.clear();
        }
        stacks.undo.push_back(entry);
        while stacks.undo.len() > MAX_ENTRIES {
            stacks.undo.pop_front();
        }
    }

    /// The entry for an invocation of `command` answered with `result`.
    pub(crate) fn command_entry(
        &self,
        command: &str,
        args: Option<Map<String, Value>>,
        result: Option<Value>,
        caller: &str,
        inverse: &str,
    ) -> UndoEntry {
        UndoEntry {
            command: command.to_owned(),
            args,
            result,
            caller: caller.to_owned(),
            at: rfc3339(self.clock.now()),
            inverse: inverse.to_owned(),
            group: None,
            request: None,
        }
    }

    /// Push a write of `path` (a bridge path) that kept `version`.
    pub(crate) fn push_write(&self, caller: &str, command: &str, path: &str, version: String) {
        let mut args = Map::new();
        args.insert("path".to_owned(), json!(path));
        let result = Some(json!({ "version": version }));
        let entry = self.command_entry(command, Some(args), result, caller, RESTORE);
        self.push_undo(entry, true);
    }

    pub(crate) fn cmd_undo(&self, caller: &str, params: CmdUndoParams) -> Answer {
        let scope = Permission::CmdInvoke(params.scope);
        let Some(top) = self.stacks().undo.back().cloned() else {
            return answer(CmdUndoResult {
                undone: None,
                invocation_id: None,
            });
        };
        self.check(caller, &scope, &Target::CommandId(&top.inverse))?;
        self.may_change(caller, &top)?;
        let Some(entry) = self.stacks().undo.pop_back() else {
            return answer(CmdUndoResult {
                undone: None,
                invocation_id: None,
            });
        };
        let undone = self.reverse(caller, &scope, &entry);
        let invocation_id = match undone {
            Ok((invocation, redo)) => {
                self.stacks().redo.extend(redo);
                self.acts_moved(&entry, true);
                invocation
            }
            Err(why) if stays(&entry, &why) => {
                self.stacks().undo.push_back(entry);
                return Err(why);
            }
            Err(why) => {
                let message = format!(
                    "{} cannot be undone, so it left the undo stack: {}",
                    entry.command, why.message
                );
                return Err(BridgeError { message, ..why });
            }
        };
        // The rest of its group goes with it (ADR 0247); a failure there leaves what was undone so.
        let rest = self.undo_group(caller, &scope, &entry);
        self.undone(caller, &entry, false);
        rest?;
        answer(CmdUndoResult {
            undone: Some(entry),
            invocation_id,
        })
    }

    pub(crate) fn cmd_redo(&self, caller: &str, params: CmdRedoParams) -> Answer {
        let scope = Permission::CmdInvoke(params.scope);
        let Some(top) = self.stacks().redo.last().cloned() else {
            return answer(CmdRedoResult {
                undone: None,
                invocation_id: None,
            });
        };
        let target = if is_write(&top) {
            RESTORE
        } else {
            &top.command
        };
        self.check(caller, &scope, &Target::CommandId(target))?;
        self.may_change(caller, &top)?;
        let Some(entry) = self.stacks().redo.pop() else {
            return answer(CmdRedoResult {
                undone: None,
                invocation_id: None,
            });
        };
        let invocation_id = match self.redo_entry(caller, &scope, &entry) {
            Ok(invocation) => invocation,
            Err(why) => {
                self.stacks().redo.push(entry);
                return Err(why);
            }
        };
        let rest = self.redo_group(caller, &scope, &entry);
        self.undone(caller, &entry, true);
        rest?;
        answer(CmdRedoResult {
            undone: Some(entry),
            invocation_id,
        })
    }

    /// Undo the entries under `first` that share its group, newest first. One that is refused or
    /// fails stays on the undo side with those under it, and its error is the answer.
    fn undo_group(
        &self,
        caller: &str,
        scope: &Permission,
        first: &UndoEntry,
    ) -> Result<(), BridgeError> {
        loop {
            let top = self.stacks().undo.back().cloned();
            let Some(next) = top.filter(|next| same_group(next, first)) else {
                return Ok(());
            };
            self.check(caller, scope, &Target::CommandId(&next.inverse))?;
            self.may_change(caller, &next)?;
            let Some(entry) = self.stacks().undo.pop_back() else {
                return Ok(());
            };
            match self.reverse(caller, scope, &entry) {
                Ok((_, redo)) => {
                    self.acts_moved(&entry, true);
                    self.stacks().redo.extend(redo);
                }
                Err(why) => {
                    if stays(&entry, &why) {
                        self.stacks().undo.push_back(entry);
                    }
                    return Err(why);
                }
            }
        }
    }

    /// Redo the entries after `first` that share its group, oldest first, as undo_group undid them.
    fn redo_group(
        &self,
        caller: &str,
        scope: &Permission,
        first: &UndoEntry,
    ) -> Result<(), BridgeError> {
        loop {
            let top = self.stacks().redo.last().cloned();
            let Some(next) = top.filter(|next| same_group(next, first)) else {
                return Ok(());
            };
            self.check(caller, scope, &Target::CommandId(&next.command))?;
            self.may_change(caller, &next)?;
            let Some(entry) = self.stacks().redo.pop() else {
                return Ok(());
            };
            if let Err(why) = self.redo_entry(caller, scope, &entry) {
                self.stacks().redo.push(entry);
                return Err(why);
            }
        }
    }

    /// Do `entry` again as `caller`, pushing what it did back on the undo stack: the invocation
    /// it started, for a command (whose answer pushes it, with the entry's group and request).
    pub(crate) fn redo_entry(
        &self,
        caller: &str,
        scope: &Permission,
        entry: &UndoEntry,
    ) -> Result<Option<String>, BridgeError> {
        let redone = if is_write(entry) {
            self.restore_entry(caller, scope, entry).map(|kept| {
                if let Some(version) = kept {
                    self.push_undo(with_version(entry, version), false);
                }
                None
            })
        } else if is_fs_op(entry) {
            self.redo_fs_op(entry).map(|next| {
                self.push_undo(next, false);
                None
            })
        } else if is_work_change(entry) {
            self.put_back(caller, entry).map(|next| {
                next.into_iter()
                    .for_each(|next| self.push_undo(next, false));
                None
            })
        } else {
            let args = entry.args.clone();
            let invocation =
                self.start_invocation(caller, scope, &entry.command, args, Kind::Redo)?;
            self.regroup(&invocation, entry);
            Ok(Some(invocation))
        };
        if redone.is_ok() {
            self.acts_moved(entry, false);
        }
        redone
    }

    /// Run `entry`'s inverse as `caller`: the invocation it started, if any, and what goes on the
    /// redo side.
    pub(crate) fn reverse(
        &self,
        caller: &str,
        scope: &Permission,
        entry: &UndoEntry,
    ) -> Result<(Option<String>, Option<UndoEntry>), BridgeError> {
        if is_write(entry) {
            let kept = self.restore_entry(caller, scope, entry)?;
            return Ok((None, kept.map(|version| with_version(entry, version))));
        }
        if is_fs_op(entry) {
            // A rename, a copy or a new folder: core_fs runs its inverse (ADR 0125).
            self.undo_fs_op(entry)?;
            return Ok((None, Some(entry.clone())));
        }
        if is_work_change(entry) {
            return Ok((None, self.put_back(caller, entry)?));
        }
        let mut args = Map::new();
        args.insert(
            "args".to_owned(),
            Value::Object(entry.args.clone().unwrap_or_default()),
        );
        args.insert(
            "result".to_owned(),
            entry.result.clone().unwrap_or(Value::Null),
        );
        let invocation =
            self.start_invocation(caller, scope, &entry.inverse, Some(args), Kind::Undo)?;
        Ok((Some(invocation), Some(entry.clone())))
    }

    /// Restore the version a write's entry names, as `caller`: the version that keeps what the
    /// restore replaced.
    fn restore_entry(
        &self,
        caller: &str,
        scope: &Permission,
        entry: &UndoEntry,
    ) -> Result<Option<String>, BridgeError> {
        let field = |value: Option<&Value>, key: &str| {
            value
                .and_then(|v| v.get(key))
                .and_then(Value::as_str)
                .map(str::to_owned)
        };
        let args = entry.args.as_ref().map(|a| Value::Object(a.clone()));
        let path = field(args.as_ref(), "path").unwrap_or_default();
        let version = field(entry.result.as_ref(), "version").unwrap_or_default();
        self.restore_as(caller, scope, &path, &version)
    }

    /// `cmd.undone` for the caller that did it and the callers subscribed to it.
    pub(crate) fn undone(&self, caller: &str, entry: &UndoEntry, redo: bool) {
        let to = self.recipients(EventName::CmdUndone, vec![caller.to_owned()]);
        self.events().publish_to(
            to,
            BridgeEvent::CmdUndone(CmdUndoneEvent {
                event: Default::default(),
                data: CmdUndoneData {
                    entry: entry.clone(),
                    by: caller.to_owned(),
                    redo,
                },
            }),
        );
    }

    /// Refuse to undo or redo a change of files that `caller` did not make and may not write: the
    /// stack is the desk's, but a file is changed only by one who may change it. The runtime (the
    /// person's Undo) and the CLI may, and so may the caller that made the change.
    pub(crate) fn may_change(&self, caller: &str, entry: &UndoEntry) -> Result<(), BridgeError> {
        if ["desk", "cli"].contains(&caller) || entry.caller == caller {
            return Ok(());
        }
        if !is_write(entry) && !is_fs_op(entry) && !is_work_change(entry) {
            return Ok(());
        }
        let args = entry.args.as_ref();
        let paths = ["path", "from", "to"]
            .iter()
            .filter_map(|key| args.and_then(|a| a.get(*key)).and_then(Value::as_str))
            .chain(work_paths(entry));
        for path in paths {
            let scope = Permission::FsWrite(FsWritePermission {
                permission: Default::default(),
                paths: vec![path.to_owned()],
            });
            self.check(caller, &scope, &Target::Path(path))?;
        }
        Ok(())
    }

    pub(crate) fn stacks(&self) -> MutexGuard<'_, Stacks> {
        self.undo
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
