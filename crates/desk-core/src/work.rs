//! Eris at work in one folder (ADR 0892). The person gives a conversation a folder (`work.set`, or
//! her `desk.work.open` they allow), and every turn of that conversation then offers the core's own
//! commands on it, `desk.work.*`: reading, searching and, with access `edit`, changing its files and
//! running programs in it. The folder is kept with the conversation (`conversations_work`); the
//! permission is `fs:work`, held by `agent:eris` alone. `folder` gives and takes it, `commands`
//! describes the commands and `answer` runs them: `look` reads (what she saw of a file is `seen`,
//! files with secrets are `secrets`), `change` changes files so that one undo takes it back
//! (`files`), and `run` runs a command line in its `shell`, under the confinement `policy` writes,
//! with what it may `reach` beyond the folder, once the person was `asked` where it waits for them.
//! `running` tells the runtime of the `programs`, each a `program`, and ends them. `turn` is what a
//! turn is offered and told, `limits` how long it may go on, the time it waits for the person
//! (`clock`) left out, and `titles` what its steps are called. A long answer of any other command is
//! `kept` as what a program printed is, to be read on in. The work itself, without the desk, is the
//! crate `desk-work`.

mod answer;
mod asked;
mod change;
mod clock;
mod commands;
mod files;
mod folder;
mod kept;
mod limits;
mod look;
mod pipe;
mod policy;
mod program;
mod programs;
mod reach;
mod refused;
mod report;
pub(crate) mod repositories;
mod run;
mod running;
mod said;
mod secrets;
mod seen;
mod shell;
mod turn;
mod wants;

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_bridge::{FsWorkPermission, Permission, WorkAccess};
use desk_confine::Ears;
use desk_work::{Folder, Stamp};

pub(crate) use asked::Asked;
pub(crate) use commands::{OPEN, is_work_command, is_work_tool};
pub(crate) use files::{is_work_change, work_paths, work_title};
pub(crate) use kept::reads_answer;
pub(crate) use turn::with_work;

use commands::tool;

use crate::conversations_turn::lock as store;
use crate::conversations_work::Work;
use crate::handler::Core;
use crate::perm::Target;
use crate::sync::lock;

/// Who works: Eris, in a conversation with the person. No other agent and no routine does.
pub(crate) const ERIS: &str = "agent:eris";

/// The turns going on, the conversations they belong to, what those saw of the files, the programs
/// they run, what the person let those do for as long as the conversation goes on, and the long
/// answers they were given.
#[derive(Default)]
pub(crate) struct Seat {
    turns: Mutex<BTreeMap<String, Turn>>,
    seen: seen::Seen,
    programs: programs::Programs,
    passes: Mutex<BTreeMap<String, asked::Passes>>,
    answers: kept::Answers,
}

/// One turn of a conversation.
#[derive(Default)]
struct Turn {
    conversation: String,
    /// It was given another folder or other access, or what reads on in a long answer, and its brain
    /// has not been told yet.
    changed: bool,
    /// The most bytes of one answer on its folder that its brain gets whole, once that is known.
    holds: Option<usize>,
    /// The instructions deeper in the folder it was told of.
    named: BTreeSet<String>,
    /// The files it changed, each with the stamp of what it left there (none: no file).
    left: BTreeMap<PathBuf, Option<Stamp>>,
    /// How long its calls wait for the person.
    clock: clock::Clock,
    /// What tells its programs what the confinement refused them.
    ears: Option<Arc<Ears>>,
}

/// The folder one call works in.
struct Bench {
    turn: String,
    conversation: String,
    work: Work,
    folder: Folder,
    /// The most bytes its answer has.
    holds: usize,
}

/// `fs:work` on `folder`.
pub(crate) fn work_scope(folder: &str, access: WorkAccess) -> Permission {
    Permission::FsWork(FsWorkPermission {
        permission: Default::default(),
        folders: vec![folder.to_owned()],
        access,
    })
}

impl Core {
    /// The conversation turn `turn` belongs to: none for a routine's, an app's or an agent's turn.
    pub(crate) fn conversation_of(&self, turn: &str) -> Option<String> {
        let turns = lock(&self.work.turns);
        turns.get(turn).map(|turn| turn.conversation.clone())
    }

    /// The folder turn `turn` works in, as its conversation has it now.
    pub(crate) fn work_of_turn(&self, turn: &str) -> Option<Work> {
        let conversation = self.conversation_of(turn)?;
        store(&self.conversations).work_of(&conversation).cloned()
    }

    /// The folder a call of turn `turn` works in with `needs`, or why it cannot, in words for Eris.
    /// The person is asked again when what they allowed is gone: after a restart, or taken back.
    fn bench(&self, turn: Option<&str>, needs: WorkAccess) -> Result<Bench, String> {
        let conversation = turn.and_then(|turn| self.conversation_of(turn));
        let (Some(turn), Some(conversation)) = (turn, conversation) else {
            return Err("only a conversation with the person works in a folder".to_owned());
        };
        let work = store(&self.conversations).work_of(&conversation).cloned();
        let work = work.ok_or_else(|| {
            let open = tool(OPEN);
            format!("this conversation has no folder to work in; ask for one with {open}")
        })?;
        if needs == WorkAccess::Edit && work.access == WorkAccess::Read {
            return Err(format!(
                "you may only read in {}; ask for more with {} (access edit)",
                work.folder,
                tool(OPEN)
            ));
        }
        let (_, folder) = self.workable(&work.folder).map_err(|why| why.message)?;
        let scope = work_scope(&work.folder, needs);
        let target = Target::Path(&work.folder);
        if (self.permissions().authorize(ERIS, &scope, &target)).is_err() {
            self.ask_for_folder(&work, "")?;
        }
        Ok(Bench {
            holds: self.work.holds(turn),
            turn: turn.to_owned(),
            conversation,
            work,
            folder,
        })
    }
}
