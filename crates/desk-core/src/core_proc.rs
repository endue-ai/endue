//! The proc side of `Core`: proc.spawn, proc.write, proc.resize and proc.kill, with `proc.output`
//! and `proc.exit` events for the caller that started the process. A process belongs to its caller:
//! later calls need a scope that still covers its command, another caller's id is `not_found`, and
//! the process ends when the caller unloads or its grants no longer cover the command (a revoke),
//! as a watch does. Output goes out as UTF-8 text split only at whole characters; bytes that are
//! not text go out as base64 (`chunks`). A program an agent asked the Terminal to run, one an app
//! runs while serving an agent's command (the invocation the SDK names, pending for that app), or
//! one an agent, an MCP server or a routine spawns itself, runs confined to that one's grants
//! (ADR 0590, ADR 0692); what the person or an app runs for itself does not.

mod chunks;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, Weak};

use base64::Engine as _;
use desk_bridge::{
    BridgeError, BridgeEvent, Encoding, ErrorCode, OutputStream, Permission, ProcExitData,
    ProcExitEvent, ProcKillParams, ProcKillResult, ProcOutputData, ProcOutputEvent,
    ProcResizeParams, ProcResizeResult, ProcSpawnParams, ProcSpawnPermission, ProcSpawnResult,
    ProcWriteParams, ProcWriteResult, Signal,
};
use desk_sys::proc::{self as sysproc, Event, Process, SpawnOptions, Stream};

use self::chunks::Chunks;
use crate::approvals::Action;
use crate::events::EventBus;
use crate::handler::{Answer, Core, denied, error, json, sys_error};
use crate::perm::{Denied, Target, scope_allows};

pub(crate) struct ProcEntry {
    pub(crate) caller: String,
    scope: Permission,
    command: String,
    approved: bool,
    /// None until it has started.
    pub(crate) process: Option<Arc<Process>>,
}

/// The processes callers started, by id. Shared with each process's reporter, which removes the
/// entry once the process has ended.
#[derive(Default)]
pub(crate) struct Processes {
    next: u64,
    pub(crate) entries: BTreeMap<String, ProcEntry>,
}

impl Core {
    pub(crate) fn proc_spawn(&self, caller: &str, mut params: ProcSpawnParams) -> Answer {
        let scope = Permission::ProcSpawn(params.scope.clone());
        if params.pty.is_some()
            && !matches!(&scope, Permission::ProcSpawn(s) if s.pty == Some(true))
        {
            return Err(denied(Denied {
                permission: scope,
                reason: "the scope does not allow a pseudo-terminal".to_owned(),
            }));
        }
        let args = params.args.as_deref().unwrap_or_default();
        let spawn = Action::Spawn {
            command: &params.command,
            args,
            cwd: params.cwd.as_deref(),
            env: params.env.as_ref(),
        };
        // Who approved it: the person, for the one program a Terminal run they reviewed names, or
        // else the caller's own grant, as for any spawn. Who it runs for is decided apart, from the
        // invocation (`spawn_confinement`): naming one only ever narrows what runs (ADR 0692).
        let approved = match params.invocation_id.as_deref() {
            Some(invocation) if self.provider_approves(caller, invocation, &scope, &params) => true,
            Some(invocation) if self.cmd_agent(caller, invocation, None).is_err() => {
                return Err(denied(Denied {
                    permission: scope,
                    reason: "The invocation does not approve this process: it is not one of \
                             yours that is still waiting for its answer"
                        .into(),
                }));
            }
            _ => self.authorize_action(caller, &scope, spawn)?,
        };
        let cwd = match &params.cwd {
            Some(path) => self.resolve(path)?,
            None => self.home().to_path_buf(),
        };
        let confined = self.spawn_confinement(caller, &mut params)?;
        let options = SpawnOptions {
            program: params.command.clone(),
            args: params.args.unwrap_or_default(),
            cwd: Some(cwd),
            env: params.env.unwrap_or_default(),
            pty: params.pty.map(size_of),
            confine: confined.as_ref().map(|(_, confine, _)| confine.clone()),
            ..SpawnOptions::default()
        };
        let mut processes = lock(&self.processes);
        processes.next += 1;
        let proc_id = format!("p-{}", processes.next);
        let entry = ProcEntry {
            caller: caller.to_owned(),
            scope,
            command: params.command,
            approved,
            process: None,
        };
        processes.entries.insert(proc_id.clone(), entry);
        drop(processes);
        self.routine_spawned(&proc_id, &options.program);
        let failed = confined.map(|(holder, _, heard)| {
            let me = self.me.get().cloned().unwrap_or_default();
            let command = options.program.clone();
            Box::new(move || {
                if let Some(core) = me.upgrade() {
                    core.offer_unconfined(&holder, &command, &heard);
                }
            }) as Failed
        });
        let report = reporter(
            proc_id.clone(),
            caller,
            self.events().clone(),
            Arc::downgrade(&self.processes),
            failed,
        );
        // Not under the table's lock: a program that starts slowly holds up no other process.
        let process = sysproc::spawn(&options, report)
            .inspect_err(|_| drop(lock(&self.processes).entries.remove(&proc_id)))
            .map_err(sys_error)?;
        let pid = process.pid().map(u64::from);
        // No entry: it ended at once, or its caller or grant has. Dropping it kills it.
        if let Some(entry) = lock(&self.processes).entries.get_mut(&proc_id) {
            entry.process = Some(Arc::new(process));
        }
        json(ProcSpawnResult { proc_id, pid })
    }

    /// Whether the run the person approved for `caller`'s pending `invocation` (the Terminal's
    /// `run`) is this spawn, used up once it is.
    fn provider_approves(
        &self,
        caller: &str,
        invocation: &str,
        scope: &Permission,
        params: &ProcSpawnParams,
    ) -> bool {
        !self.undeclared(caller, scope)
            && self.with_provider_approval(caller, invocation, |approval| {
                approval.use_spawn(scope, params)
            })
    }

    pub(crate) fn proc_write(&self, caller: &str, params: ProcWriteParams) -> Answer {
        let bytes = match params.encoding.unwrap_or(Encoding::Utf8) {
            Encoding::Utf8 => params.data.into_bytes(),
            Encoding::Base64 => base64::engine::general_purpose::STANDARD
                .decode(params.data)
                .map_err(|e| error(ErrorCode::InvalidParams, format!("not base64: {e}")))?,
        };
        let close = params.close == Some(true);
        self.with_process(caller, &params.proc_id, params.scope, |process| {
            if !close {
                return process.write(&bytes);
            }
            // A PTY answers `unsupported` before any byte is written, so nothing is half done.
            if process.has_pty() {
                return process.close_stdin();
            }
            if !bytes.is_empty() {
                process.write(&bytes)?;
            }
            process.close_stdin()
        })?;
        json(ProcWriteResult {})
    }

    pub(crate) fn proc_resize(&self, caller: &str, params: ProcResizeParams) -> Answer {
        let size = size_of(params.size);
        self.with_process(caller, &params.proc_id, params.scope, |process| {
            process.resize(size)
        })?;
        json(ProcResizeResult {})
    }

    pub(crate) fn proc_kill(&self, caller: &str, params: ProcKillParams) -> Answer {
        let signal = match params.signal.unwrap_or(Signal::Term) {
            Signal::Term => sysproc::Signal::Term,
            Signal::Kill => sysproc::Signal::Kill,
            Signal::Int => sysproc::Signal::Int,
            Signal::Hup => sysproc::Signal::Hup,
        };
        self.with_process(caller, &params.proc_id, params.scope, |process| {
            process.kill(signal)
        })?;
        json(ProcKillResult {})
    }

    /// Run `act` on the caller's process `id`, once `scope` has passed the permission check for the
    /// process's command. Another caller's process, or one that has ended, is `not_found`.
    fn with_process(
        &self,
        caller: &str,
        id: &str,
        scope: ProcSpawnPermission,
        act: impl FnOnce(&Process) -> Result<(), desk_sys::Error>,
    ) -> Result<(), BridgeError> {
        let missing = || error(ErrorCode::NotFound, format!("{caller} has no process {id}"));
        let (command, approved) = lock(&self.processes)
            .entries
            .get(id)
            .filter(|entry| entry.caller == caller)
            .map(|entry| (entry.command.clone(), entry.approved))
            .ok_or_else(missing)?;
        // Not under the table's lock: a spent once grant prunes the table from inside the check.
        let scope = Permission::ProcSpawn(scope);
        let target = Target::Command(&command);
        if !approved || !scope_allows(&scope, &target) {
            self.check(caller, &scope, &target)?;
        }
        let process = lock(&self.processes)
            .entries
            .get(id)
            .filter(|entry| entry.caller == caller)
            .and_then(|entry| entry.process.clone())
            .ok_or_else(missing)?;
        // Nor this: a write waits for as long as the program does not read.
        act(&process).map_err(sys_error)
    }

    /// The caller unloaded: its processes end.
    pub(crate) fn drop_processes(&self, caller: &str) {
        let ended = take(&mut lock(&self.processes), |entry| entry.caller == caller);
        kill(ended);
    }

    /// End the caller's processes that its grants no longer cover.
    pub(crate) fn prune_processes(&self, caller: &str) {
        let ended = {
            let mut processes = lock(&self.processes);
            let permissions = self.permissions();
            take(&mut processes, |entry| {
                entry.caller == caller
                    && !entry.approved
                    && permissions
                        .authorize(caller, &entry.scope, &Target::Command(&entry.command))
                        .is_err()
            })
        };
        kill(ended);
    }

    /// How many processes are running, for tests and diagnostics.
    pub fn process_count(&self) -> usize {
        lock(&self.processes).entries.len()
    }
}

/// Remove the entries `ends` picks; their processes are to be killed once the table is unlocked.
fn take(processes: &mut Processes, ends: impl Fn(&ProcEntry) -> bool) -> Vec<Arc<Process>> {
    let ids: Vec<String> = processes
        .entries
        .iter()
        .filter(|(_, entry)| ends(entry))
        .map(|(id, _)| id.clone())
        .collect();
    ids.iter()
        .filter_map(|id| processes.entries.remove(id)?.process)
        .collect()
}

/// Not left to the drop: a call still writing to one holds it too.
fn kill(processes: Vec<Arc<Process>>) {
    for process in processes {
        let _ = process.kill(sysproc::Signal::Kill);
    }
}

/// What a confined process that ended in failure does: ask whether it may run unconfined.
type Failed = Box<dyn FnOnce() + Send>;

/// The callback of one process: its output as `proc.output` events for the caller, then its exit as
/// `proc.exit`, once the entry has left the table. A confined one that failed calls `failed`.
fn reporter(
    proc_id: String,
    caller: &str,
    events: EventBus,
    processes: Weak<Mutex<Processes>>,
    mut failed: Option<Failed>,
) -> impl FnMut(Event) + Send + 'static {
    let to = vec![caller.to_owned()];
    let mut chunks = Chunks::default();
    move |event| match event {
        Event::Output { stream, data } => {
            if let Some((data, encoding)) = chunks.push(stream, &data) {
                events.publish_to(to.clone(), output(&proc_id, stream, data, encoding));
            }
        }
        Event::Exit(exit) => {
            if let Some(processes) = processes.upgrade() {
                lock(&processes).entries.remove(&proc_id);
            }
            if exit.code != Some(0)
                && let Some(failed) = failed.take()
            {
                failed();
            }
            for (stream, data) in chunks.flush() {
                events.publish_to(to.clone(), output(&proc_id, stream, data, Encoding::Base64));
            }
            let signal = exit.signal.map(|signal| match signal {
                sysproc::Signal::Term => Signal::Term,
                sysproc::Signal::Kill => Signal::Kill,
                sysproc::Signal::Int => Signal::Int,
                sysproc::Signal::Hup => Signal::Hup,
            });
            events.publish_to(
                to.clone(),
                BridgeEvent::ProcExit(ProcExitEvent {
                    event: Default::default(),
                    data: ProcExitData {
                        proc_id: proc_id.clone(),
                        code: exit.code.map(i64::from),
                        signal,
                    },
                }),
            );
        }
    }
}

fn output(proc_id: &str, stream: Stream, data: String, encoding: Encoding) -> BridgeEvent {
    BridgeEvent::ProcOutput(ProcOutputEvent {
        event: Default::default(),
        data: ProcOutputData {
            proc_id: proc_id.to_owned(),
            stream: match stream {
                Stream::Stdout => OutputStream::Stdout,
                Stream::Stderr => OutputStream::Stderr,
                Stream::Pty => OutputStream::Pty,
            },
            data,
            encoding,
        },
    })
}

fn size_of(size: desk_bridge::PtySize) -> sysproc::PtySize {
    let clamp = |n: u64| u16::try_from(n).unwrap_or(u16::MAX);
    sysproc::PtySize {
        cols: clamp(size.cols),
        rows: clamp(size.rows),
    }
}

pub(crate) fn lock(processes: &Mutex<Processes>) -> MutexGuard<'_, Processes> {
    processes
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
