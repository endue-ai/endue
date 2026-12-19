//! What a run's program said, applied to its run: each output line's steps (`output`), published to
//! the run's callers and told to its watch, its errors kept for a failure (the last 4000 bytes), and
//! the run's end (`end`).

use desk_bridge::{
    AgentsRunEvent, BridgeEvent, LocalAgentId, LocalAgentRun, LocalAgentRunData, LocalAgentRunKind,
    LocalAgentRunState,
};

use super::output::{Step, steps};
use super::run::Entry;
use super::watch::Seen;
use super::{TEXT_MAX, clip};
use crate::events::EventBus;
use crate::time::rfc3339_now;

/// How much of the program's error output is kept, for a run that fails.
const STDERR_MAX: usize = 4000;

pub(super) fn step(
    run: &LocalAgentRun,
    kind: LocalAgentRunKind,
    whole: Option<LocalAgentRun>,
) -> LocalAgentRunData {
    LocalAgentRunData {
        run_id: run.run_id.clone(),
        agent: run.agent,
        kind,
        text: None,
        tool: None,
        detail: None,
        session_id: run.session_id.clone(),
        run: whole,
    }
}

pub(super) fn publish(events: &EventBus, to: &[String], data: LocalAgentRunData) {
    let event = AgentsRunEvent {
        event: Default::default(),
        data,
    };
    events.publish_to(to.to_vec(), BridgeEvent::AgentsRun(event));
}

/// Bytes the program wrote: each whole line read in order, the rest kept for the next.
pub(super) fn output(entry: &mut Entry, bytes: &[u8]) {
    entry.pending.extend_from_slice(bytes);
    while let Some(at) = entry.pending.iter().position(|b| *b == b'\n') {
        let line: Vec<u8> = entry.pending.drain(..=at).collect();
        read_line(entry, &line);
    }
}

/// Bytes of the program's error output: the last `STDERR_MAX` kept.
pub(super) fn errors(entry: &mut Entry, bytes: &[u8]) {
    if bytes.is_empty() {
        return;
    }
    entry.stderr.push_str(&String::from_utf8_lossy(bytes));
    if entry.stderr.len() > STDERR_MAX {
        let cut = entry.stderr.len() - STDERR_MAX;
        let at = (cut..entry.stderr.len())
            .find(|i| entry.stderr.is_char_boundary(*i))
            .unwrap_or(0);
        entry.stderr.drain(..at);
    }
}

/// The program ended with `code` (None: by a signal, or unknown for a joined run): its last line
/// read, the run ended and its confinement let go; a confined run that failed says so (`failed`).
pub(super) fn finish(entry: &mut Entry, code: Option<i32>) {
    let rest = std::mem::take(&mut entry.pending);
    read_line(entry, &rest);
    entry.program = None;
    drop(std::mem::take(&mut entry.images));
    end(entry, code);
    if let Some(held) = entry.confinement.take() {
        held.end();
    }
    if entry.run.state == LocalAgentRunState::Failed
        && let Some(failed) = entry.failed.take()
    {
        failed();
    }
}

/// One line of the program's output: its steps, applied to the run and published.
fn read_line(entry: &mut Entry, line: &[u8]) {
    if entry.stopping.is_some() {
        return;
    }
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(line) else {
        return;
    };
    for s in steps(entry.run.agent, &value) {
        match s {
            Step::Session(id) => {
                entry.run.session_id = Some(id);
                entry.seen(Seen::Step);
            }
            Step::Text(text) => {
                let joined = if entry.run.text.is_empty() {
                    text.clone()
                } else {
                    format!("{}\n\n{text}", entry.run.text)
                };
                entry.run.text = clip(&joined, TEXT_MAX).0;
                let mut data = step(&entry.run, LocalAgentRunKind::Text, None);
                data.text = Some(clip(&text, TEXT_MAX).0);
                publish(&entry.events, &entry.to, data);
                entry.seen(Seen::Step);
            }
            Step::Tool(name, detail) => {
                entry.run.tools += 1;
                let mut data = step(&entry.run, LocalAgentRunKind::Tool, None);
                data.tool = Some(clip(&name, 128).0);
                data.detail = (!detail.is_empty()).then(|| clip(&detail, 500).0);
                publish(&entry.events, &entry.to, data);
                entry.seen(Seen::Step);
            }
            Step::Ask(question) => entry.seen(Seen::Asked(&question)),
            Step::Final(answer) => entry.answer = Some(answer),
            Step::Error(why, true) => entry.fatal = Some(why),
            Step::Error(..) => {}
        }
    }
}

/// The run's end: stopped when agents.stop ended it, failed when the program said so or exited
/// with an error and no answer (with the window it ran into, when it was its limit), else done
/// with its answer.
fn end(entry: &mut Entry, code: Option<i32>) {
    let run = &mut entry.run;
    run.pid = None;
    let kind = if run.state == LocalAgentRunState::Stopped {
        entry.stopping = None;
        LocalAgentRunKind::Stopped
    } else {
        run.ended_at = Some(rfc3339_now());
        let answered = entry.answer.is_some() || !run.text.is_empty();
        let failed = entry.fatal.is_some() || (code != Some(0) && !answered);
        if failed {
            run.state = LocalAgentRunState::Failed;
            let why = entry.fatal.clone().or_else(|| {
                let said = entry.stderr.trim();
                (!said.is_empty()).then(|| said.to_owned())
            });
            let why = why.unwrap_or_else(|| match code {
                Some(code) => format!("The program ended with code {code}."),
                None => "The program was ended.".to_owned(),
            });
            let active_writer = |line: &str| {
                line.contains("thread-store conflict")
                    && line.contains("already has an active writer")
            };
            if run.agent == LocalAgentId::Codex
                && run.session_id.is_some()
                && (active_writer(&why) || active_writer(&entry.stderr))
            {
                run.session_busy = Some(true);
            }
            run.limit = (entry.limit)(&why);
            run.error = Some(clip(&why, 2000).0);
            LocalAgentRunKind::Failed
        } else {
            run.state = LocalAgentRunState::Done;
            if let Some(answer) = &entry.answer {
                run.text = clip(answer, TEXT_MAX).0;
            }
            LocalAgentRunKind::Done
        }
    };
    let whole = run.clone();
    publish(
        &entry.events,
        &entry.to,
        step(&whole, kind, Some(whole.clone())),
    );
    entry.seen(Seen::Ended);
}
