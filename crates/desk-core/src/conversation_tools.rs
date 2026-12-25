//! What a conversation asks of the core while it runs a turn (`Tools`): the tools it offers and
//! runs, the desk in words (ADR 0109), the context before a turn and the episode after it (ADR
//! 0096). Split from conversation.rs, which holds the turn loop.

use std::time::Duration;

use desk_brain::{ToolCall, ToolDefinition, TurnContext, WorkContext};
use desk_bridge::{BrainDesk, BrainTurnReason, BrainTurnTool, MemoryStep};
use serde_json::Value;

use crate::answer_shown::Shown;
use crate::conversation::{BrainMode, Limits};
use crate::core_doing::Begun;
use crate::desk_context;

/// A command call's step before it has run: no answer, no place and no gist yet (ADR 0089, ADR 0760).
pub(crate) fn call_step(
    call_id: String,
    command: String,
    provider: String,
    title: Option<String>,
) -> BrainTurnTool {
    BrainTurnTool {
        call_id,
        command,
        provider,
        title,
        ok: None,
        message: None,
        focus: None,
        gist: None,
    }
}

/// A command call's step once it has run: whether it failed, the first line of why, and what its
/// answer showed; a failed call keeps its place but shows no gist (ADR 0760).
pub(crate) fn result_step(
    tool: BrainTurnTool,
    failed: bool,
    message: Option<String>,
    shown: Shown,
) -> BrainTurnTool {
    BrainTurnTool {
        ok: Some(!failed),
        message,
        focus: shown.focus,
        gist: shown.gist.filter(|_| !failed),
        ..tool
    }
}

/// What one call of a group did: its output, whether it failed, and what its answer showed.
pub(crate) struct Ran {
    pub(crate) output: Value,
    pub(crate) failed: bool,
    pub(crate) shown: Shown,
}

/// A call of a group, by its place in the group, starts or ends (ADR 0776).
pub(crate) enum GroupEvent {
    Started(usize),
    Done(usize, Ran),
}

/// What tells with an answer where its call led.
pub(crate) type Led<'c> = Box<dyn FnOnce(&mut Value) + 'c>;

/// What runs the tools the brain asks for: the core, once it routes them (CORE-14, ADR 0088), and
/// the step the desk shows for each command call of Eris's loop (ADR 0089).
pub(crate) trait Tools: Send + Sync {
    /// The step the desk shows for a call that runs a command.
    fn step(&self, _call: &ToolCall) -> Option<BrainTurnTool> {
        None
    }
    /// Whether the call changes something, so Eris checks the task before she says it is done
    /// (ADR 0671).
    fn acted(&self, _call: &ToolCall) -> bool {
        false
    }
    /// Whether the call acts on the person's screen, where the acts after it in the same answer
    /// stand on what it did (ADR 0899).
    fn on_screen(&self, _call: &ToolCall) -> bool {
        false
    }
    /// What tells with the answer of `call`, the last one of an answer in turn `turn`, where it led
    /// (ADR 0996): asked for before the call runs. `None`: it goes nowhere the desk could tell.
    fn leads<'c>(&'c self, _turn: &'c str, _call: &ToolCall) -> Option<Led<'c>> {
        None
    }
    /// The tool's output, and whether it failed. `turn` is the desk's turn the call belongs to.
    fn run(&self, turn: &str, call: &ToolCall) -> (Value, bool);
    /// What the answer to turn `turn`'s last call showed, taken once after `run` (ADR 0760).
    fn shown(&self, _turn: &str) -> Shown {
        Shown::default()
    }
    /// Which calls of one answer may run at the same time as this one: those with the same key
    /// (ADR 0776). `None`: it runs alone, in its place.
    fn together(&self, _call: &ToolCall) -> Option<String> {
        None
    }
    /// Run `calls` of turn `turn`, starting them in their order with at most `most` running at a
    /// time; `on` hears each start and each end. This default runs them one after another.
    fn run_group(
        &self,
        turn: &str,
        calls: &[ToolCall],
        _most: usize,
        on: &mut dyn FnMut(GroupEvent),
    ) {
        for (at, call) in calls.iter().enumerate() {
            on(GroupEvent::Started(at));
            let (output, failed) = self.run(turn, call);
            let shown = self.shown(turn);
            on(GroupEvent::Done(
                at,
                Ran {
                    output,
                    failed,
                    shown,
                },
            ));
        }
    }
    fn session(&self, _turn: &str, _mode: &BrainMode, _session: &str) {}
    fn session_closed(&self) {}
    /// The desk's turn `turn` begins in conversation `conversation`, before anything else of it.
    fn begun(&self, _turn: &str, _conversation: &str) {}
    /// The folder turn `turn` works in (ADR 0892).
    fn work(&self, _turn: &str) -> Option<WorkContext> {
        None
    }
    /// Whether the folder turn `turn` works in changed since its brain was last told of it, asked
    /// once: what it is offered and told is then new.
    fn work_changed(&self, _turn: &str) -> bool {
        false
    }
    /// The brain of turn `turn` gets one answer on the folder it works in whole up to `bytes`, by
    /// the window its session states: said before the first call there.
    fn holds(&self, _turn: &str, _bytes: usize) {}
    /// `text`, an answer to a call of turn `turn` longer than `bytes`, cut within them with how to
    /// read on, and kept whole for that (ADR 0893). `None` where nothing is kept.
    fn keep(&self, _turn: &str, _text: &str, _bytes: usize) -> Option<String> {
        None
    }
    /// What turn `turn` may take, as it is now (ADR 0893).
    fn limits(&self, _turn: &str) -> Limits {
        Limits::default()
    }
    /// How long turn `turn` has waited for the person so far, which is no part of its work.
    fn waited(&self, _turn: &str) -> Duration {
        Duration::ZERO
    }
    /// The person's line of the desk's turn `turn`, before the brain hears it.
    fn heard(&self, _turn: &str, _line: &str) {}
    /// Whether turn `turn` took the person's `line` without the brain (ADR 0472).
    fn quick(&self, _turn: &str, _line: &str) -> bool {
        false
    }
    /// What `quick` did for turn `turn`'s line before it left it to the brain (ADR 0977, ADR 0992).
    fn did(&self, _turn: &str) -> Option<Begun> {
        None
    }
    /// The desk's turn `turn` ended.
    fn ended(&self, _turn: &str) {}
    /// Turn `turn`'s stop (brain.stop, ADR 0409): raised, the turn makes no further call and says
    /// nothing more.
    fn stop(&self, _turn: &str) -> Option<std::sync::Arc<std::sync::atomic::AtomicBool>> {
        None
    }
    /// Turn `turn`'s end: raised once it said completed or failed, so no later line counts it as
    /// still going (ADR 0779).
    fn done(&self, _turn: &str) -> Option<std::sync::Arc<std::sync::atomic::AtomicBool>> {
        None
    }
    /// The tools turn `turn` on `line` offers the brain, those it bears on and those of the apps
    /// on `desk` first; `None` offers none.
    fn offer(
        &self,
        _turn: &str,
        _desk: Option<&BrainDesk>,
        _line: &str,
    ) -> Option<Vec<ToolDefinition>> {
        None
    }
    /// The desk in words for the brain, each app with its tools (ADR 0109).
    fn describe(&self, desk: &BrainDesk) -> String {
        desk_context::render(desk, &|_| Vec::new())
    }
    /// What the brain is told before a turn on `line` (ADR 0096).
    fn context(&self, _line: &str) -> Option<TurnContext> {
        None
    }
    /// The desk's turn `turn` failed for `reason`; `why` is what the brain said, if it said anything.
    fn failed(
        &self,
        _turn: &str,
        _mode: &BrainMode,
        _reason: BrainTurnReason,
        _why: Option<desk_brain::BrainFailure>,
    ) {
    }
    /// The chosen brain (in `mode`) could not be reached for turn `turn`, and `answering` takes it
    /// in its place: the first turn of an outage. `why` is what the chosen brain's call met.
    fn stood_in(
        &self,
        _turn: &str,
        _mode: &BrainMode,
        _answering: desk_bridge::BrainName,
        _why: Option<desk_brain::BrainFailure>,
    ) {
    }
    /// `asked`, the last brain (in `mode`) asked to take turn `turn` in the chosen one's place,
    /// could not either for `why`: the turn is the chosen brain's again (ADR 0902).
    fn stood_down(
        &self,
        _turn: &str,
        _mode: &BrainMode,
        _asked: desk_bridge::BrainName,
        _why: Option<desk_brain::BrainFailure>,
    ) {
    }
    /// A turn ended in words: what was asked, the answer and the commands its errands ran.
    fn finished(&self, _asked: &str, _answered: &str, _steps: Vec<MemoryStep>) {}
    /// Whether turn `turn` offers the brain any of the desk's tools: a brain that answers in words
    /// only hands it on (ADR 0794), unless the decision model is sure the line needs words alone
    /// (ADR 0799).
    fn offers(&self, _turn: &str) -> bool {
        false
    }
    /// Whether the decision model is asked at turn `turn`'s end whether all of `line` was done (`met`):
    /// the brain is then not told that its check may end the turn (ADR 0993).
    fn judges(&self, _turn: &str, _line: &str) -> bool {
        false
    }
    /// Whether the decision model is sure turn `turn` did all `line` asked, with the commands it
    /// ran (`steps`) and its `answer`: the brain is then not asked to check (ADR 0801).
    fn met(&self, _turn: &str, _line: &str, _steps: &[MemoryStep], _answer: &str) -> bool {
        false
    }
    /// Turn `turn` offers the desk's tools, so a brain that answers in words only handed it to
    /// `to` before it began (ADR 0794).
    fn handed(&self, _turn: &str, _to: desk_bridge::BrainName) {}
    /// Part `part` of turn `turn` took `took` (ADR 0794): `ready`, `answer`, `tools`, `led` within it (ADR
    /// 0996), `met` (ADR 0801), `check` or `closed` (ADR 0991, ADR 0993); `notes` after it (ADR 1011).
    fn timed(&self, _turn: &str, _part: &str, _took: Duration) {}
    /// What the brain says its answer in part `part` of turn `turn` took (ADR 0972).
    fn took(&self, _turn: &str, _part: &str, _took: &desk_brain::TurnUsage) {}
}
