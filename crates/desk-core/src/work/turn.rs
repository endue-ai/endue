//! What a turn of a conversation that works in a folder is offered and told (ADR 0892): the commands
//! on the folder before any other, whatever the line says, and the folder with its instructions as
//! part of the turn's context. A turn that is given a folder while it runs hears both anew with the
//! next result.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_brain::{ToolDefinition, TurnContext, WorkContext, WorkContextAccess, WorkInstructions};
use desk_bridge::{CommandInfo, WorkAccess};
use desk_confine::{Availability, Ears, availability};
use desk_work::stamp;

use super::clock::Clock;
use super::commands::{NEEDS_EDIT, OPEN, OUTPUT, PROGRAMS, is_work_command};
use super::{ERIS, Seat, Turn};
use crate::agent_run_fields::work_tree;
use crate::approvals::current_task;
use crate::conversations_work::Work;
use crate::handler::Core;
use crate::sync::lock;
use crate::tool_rank::direct;

impl Seat {
    /// Turn `turn` belongs to conversation `conversation`: said before anything else of it.
    pub(crate) fn begun(&self, turn: &str, conversation: &str) {
        let new = Turn {
            conversation: conversation.to_owned(),
            ..Turn::default()
        };
        lock(&self.turns).insert(turn.to_owned(), new);
    }

    pub(crate) fn ended(&self, turn: &str) {
        lock(&self.turns).remove(turn);
    }

    /// The going turns of conversation `id` hear of its folder with their next result.
    pub(super) fn folder_changed(&self, id: &str) {
        let mut turns = lock(&self.turns);
        for turn in turns.values_mut().filter(|turn| turn.conversation == id) {
            turn.changed = true;
        }
    }

    /// Turn `turn` is told with its next result what it is offered now.
    pub(super) fn told_anew(&self, turn: &str) {
        if let Some(turn) = lock(&self.turns).get_mut(turn) {
            turn.changed = true;
        }
    }

    /// The brain of turn `turn` gets one answer on its folder whole up to `bytes`.
    pub(crate) fn is_held(&self, turn: &str, bytes: usize) {
        if let Some(turn) = lock(&self.turns).get_mut(turn) {
            turn.holds = Some(bytes);
        }
    }

    pub(super) fn holds(&self, turn: &str) -> usize {
        let turns = lock(&self.turns);
        turns
            .get(turn)
            .and_then(|turn| turn.holds)
            .unwrap_or(usize::MAX)
    }

    /// Whether turn `turn` was given another folder since it was last told, asked once.
    pub(crate) fn news(&self, turn: &str) -> bool {
        let mut turns = lock(&self.turns);
        (turns.get_mut(turn)).is_some_and(|turn| std::mem::take(&mut turn.changed))
    }

    /// Of the files `guides`, those turn `turn` was not told of before.
    pub(super) fn unnamed(&self, turn: &str, guides: Vec<String>) -> Vec<String> {
        let mut turns = lock(&self.turns);
        let Some(turn) = turns.get_mut(turn) else {
            return Vec::new();
        };
        (guides.into_iter())
            .filter(|path| turn.named.insert(path.clone()))
            .collect()
    }

    /// Turn `turn` left `bytes` in the file at `path`, or no file there.
    pub(super) fn left(&self, turn: &str, path: &Path, bytes: Option<&[u8]>) {
        if let Some(turn) = lock(&self.turns).get_mut(turn) {
            turn.left.insert(path.to_owned(), bytes.map(stamp));
        }
    }

    /// Whether a call of turn `turn` waits for the person now.
    pub(crate) fn asks(&self, turn: &str) -> bool {
        let turns = lock(&self.turns);
        turns.get(turn).is_some_and(|turn| turn.clock.stands())
    }

    /// How long turn `turn` has waited for the person so far.
    pub(crate) fn waited(&self, turn: &str) -> Duration {
        let turns = lock(&self.turns);
        let turn = turns.get(turn);
        turn.map_or(Duration::ZERO, |turn| turn.clock.waited(Instant::now()))
    }

    /// What tells the programs of turn `turn` what the confinement refused them: one reader for all
    /// of them, opened with the first.
    pub(super) fn ears(&self, turn: &str) -> Arc<Ears> {
        let open = lock(&self.turns)
            .get(turn)
            .and_then(|turn| turn.ears.clone());
        open.unwrap_or_else(|| {
            // It takes a moment to listen, which nobody else waits for.
            let ears = Ears::open();
            if let Some(turn) = lock(&self.turns).get_mut(turn) {
                turn.ears = Some(Arc::clone(&ears));
            }
            ears
        })
    }

    /// Whether `bytes`, what the file at `path` holds, are what turn `turn` left there.
    pub(super) fn is_left(&self, turn: &str, path: &Path, bytes: Option<&[u8]>) -> bool {
        let turns = lock(&self.turns);
        let left = turns.get(turn).and_then(|turn| turn.left.get(path));
        left == Some(&bytes.map(stamp))
    }
}

/// Which of the commands on a folder a turn can use now.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reach {
    /// None: it is no turn of a conversation with the person.
    Nothing,
    /// The one that asks for a folder: there is none, or the one there was is gone. The one that
    /// reads on once a long answer is `kept`.
    Ask {
        kept: bool,
    },
    Read,
    Edit,
}

impl Reach {
    fn takes(self, info: &CommandInfo) -> bool {
        let id = info.id.as_str();
        match self {
            Self::Nothing => false,
            Self::Ask { kept } => id == OPEN || (kept && id == OUTPUT),
            Self::Read => needs(id) == WorkAccess::Read,
            Self::Edit => true,
        }
    }
}

/// Whether the OS confines the programs Eris runs in a folder on this computer.
fn confined() -> bool {
    availability() != Availability::None
}

/// What of the folder the command `id` needs. A program that is not confined could change it.
pub(super) fn needs(id: &str) -> WorkAccess {
    let changes = NEEDS_EDIT.contains(&id) || (PROGRAMS.contains(&id) && !confined());
    if changes {
        WorkAccess::Edit
    } else {
        WorkAccess::Read
    }
}

impl Core {
    /// `ask` the person for the turn this thread's call belongs to: the time its calls have to answer
    /// in stands still meanwhile, and it is no part of how long the turn works.
    pub(crate) fn while_asking<T>(&self, ask: impl FnOnce() -> T) -> T {
        let turn = current_task();
        let count = |step: fn(&mut Clock, Instant)| {
            let mut turns = lock(&self.work.turns);
            if let Some(turn) = turn.as_deref().and_then(|turn| turns.get_mut(turn)) {
                step(&mut turn.clock, Instant::now());
            }
        };
        count(Clock::asks);
        let answer = ask();
        count(Clock::answered);
        answer
    }

    /// Whether turn `turn` works in a folder.
    pub(crate) fn works(&self, turn: &str) -> bool {
        self.work_of_turn(turn).is_some()
    }

    fn work_reach(&self, turn: Option<&str>) -> Reach {
        let conversation = turn.and_then(|turn| self.conversation_of(turn));
        let (Some(turn), Some(conversation)) = (turn, conversation) else {
            return Reach::Nothing;
        };
        match self.work_of_turn(turn) {
            Some(work) if self.workable(&work.folder).is_ok() => match work.access {
                WorkAccess::Read => Reach::Read,
                WorkAccess::Edit => Reach::Edit,
            },
            _ => Reach::Ask {
                kept: self.work.answers.any(&conversation),
            },
        }
    }

    /// What turn `turn` offers of `commands`: those it ranks, and the tools on the folder its
    /// conversation works in, which come before them whatever the line says. Without a folder a
    /// conversation ranks the one that asks for one with the rest, and what reads on in a long
    /// answer it has comes first; a turn of no conversation has none of them.
    pub(crate) fn work_offered(
        &self,
        turn: &str,
        commands: Vec<CommandInfo>,
    ) -> (Vec<CommandInfo>, Vec<ToolDefinition>) {
        let (mut mine, mut others): (Vec<_>, Vec<_>) =
            commands.into_iter().partition(is_work_command);
        let reach = self.work_reach(Some(turn));
        mine.retain(|c| reach.takes(c));
        let works = self.works(turn);
        let (first, ranked): (Vec<_>, Vec<_>) =
            (mine.into_iter()).partition(|c| works || c.id == OUTPUT);
        others.extend(ranked);
        let first = first.iter().filter_map(|c| direct(c, None)).collect();
        (others, first)
    }

    /// `commands` as `caller` is listed them: those on a folder only as Eris's turn may use them.
    pub(crate) fn work_listed(
        &self,
        caller: &str,
        mut commands: Vec<CommandInfo>,
    ) -> Vec<CommandInfo> {
        let turn = current_task().filter(|_| caller == ERIS);
        let reach = self.work_reach(turn.as_deref());
        commands.retain(|c| !is_work_command(c) || reach.takes(c));
        commands
    }

    pub(crate) fn confines_work(&self) -> bool {
        confined()
    }

    /// What turn `turn` is told of the folder it works in; none without one, or when it is gone.
    pub(crate) fn work_context(&self, turn: &str) -> Option<WorkContext> {
        let Work { folder, access } = self.work_of_turn(turn)?;
        let (_, at) = self.workable(&folder).ok()?;
        let instructions: Vec<WorkInstructions> = desk_work::guides(&at)
            .into_iter()
            .map(|guide| WorkInstructions {
                path: guide.path,
                text: guide.text,
                cut: guide.cut.then_some(true),
            })
            .collect();
        Some(WorkContext {
            branch: work_tree(at.root()).and_then(|(_, branch)| branch),
            folder,
            access: match access {
                WorkAccess::Read => WorkContextAccess::Read,
                WorkAccess::Edit => WorkContextAccess::Edit,
            },
            confined: self.confines_work(),
            instructions: (!instructions.is_empty()).then_some(instructions),
            programs: self
                .conversation_of(turn)
                .and_then(|id| self.programs_of(&id)),
        })
    }
}

/// `context` with the folder the turn works in.
pub(crate) fn with_work(
    context: Option<TurnContext>,
    work: Option<WorkContext>,
) -> Option<TurnContext> {
    if work.is_none() {
        return context;
    }
    let mut context = context.unwrap_or(TurnContext {
        facts: None,
        episodes: None,
        working: None,
        work: None,
    });
    context.work = work;
    Some(context)
}
