//! The memory side of `Core` (ADR 0095): memory.list, memory.get and memory.search under
//! memory:read; memory.remember and memory.forget under memory:write. What Eris learned (ADR 0443)
//! is listed by memory.lessons.list and forgotten for good by memory.lessons.forget (ADR 0667),
//! under the same permissions. The store is desk-memory's,
//! in the folder `with_memory_dir` names. The caller is the writer: the runtime writes for the
//! person, `agent:eris` is Eris. Every change goes to the holders of memory:read as memory.changed.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{
    BridgeError, BridgeEvent, ErrorCode, MemoryChange, MemoryChangedData, MemoryChangedEvent,
    MemoryForgetParams, MemoryForgetResult, MemoryGetParams, MemoryGetResult, MemoryKind,
    MemoryLessonsForgetParams, MemoryLessonsForgetResult, MemoryLessonsListParams,
    MemoryLessonsListResult, MemoryListParams, MemoryListResult, MemoryReadPermission,
    MemoryRememberParams, MemoryRememberResult, MemorySearchParams, MemorySearchResult,
    MemoryWritePermission, Permission,
};
use desk_memory::learned::LocalLessons;
use desk_memory::{Meaning, Memory, MemoryEpisode, MemoryError, MemoryFact, MemoryStep};

use crate::approval_versions::AgentChange;
use crate::approvals::Action;
use crate::eris_context::{EPISODES, FACTS};
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// The page memory.list answers without a limit, and the hits memory.search does.
const LIST_DEFAULT: usize = 50;
const SEARCH_DEFAULT: usize = 20;
/// How long after the desk starts the meaning of what memory holds is read, unless a turn comes
/// first: the start has the computer to itself.
const READ_AFTER: Duration = Duration::from_secs(5);

impl Core {
    /// Keep Eris's memory in `dir` (`<data>/memory` in the app). Without it memory.* answers
    /// `unsupported`. A folder that cannot be opened is said on stderr and leaves memory off.
    pub fn with_memory_dir(mut self, dir: PathBuf) -> Self {
        match Memory::open(&dir) {
            Ok(memory) => self.memory = Some(Arc::new(memory)),
            Err(why) => eprintln!("endue: no memory ({why})"),
        }
        self
    }

    /// Find what memory holds by what it means too, told by `meaning` (ADR 0994): desk-meaning's
    /// model in the app, a made-up one in tests. It reads what is kept, and what comes, away from any
    /// turn; memory.search stays a search of words.
    pub fn with_meaning(self, meaning: Arc<dyn Meaning>) -> Self {
        if let Some(memory) = &self.memory {
            memory.understand(meaning);
            memory.read_along(READ_AFTER, FACTS, EPISODES);
        }
        self
    }

    /// The store, for the core's own callers (Eris's turns, #468).
    pub fn memory(&self) -> Option<&Arc<Memory>> {
        self.memory.as_ref()
    }

    /// Keep an episode of a turn written by `caller`, and say so to the holders of memory:read.
    pub fn record_episode(
        &self,
        asked: &str,
        answered: &str,
        steps: Vec<MemoryStep>,
        caller: &str,
    ) -> Option<MemoryEpisode> {
        self.episode_by(&writer(caller), asked, answered, steps)
    }

    /// Keep an episode by `by`, as the memory names its writers.
    pub(crate) fn episode_by(
        &self,
        by: &str,
        asked: &str,
        answered: &str,
        steps: Vec<MemoryStep>,
    ) -> Option<MemoryEpisode> {
        let episode = self
            .memory
            .as_ref()?
            .record(asked, answered, steps, by)
            .map_err(|why| eprintln!("endue: an episode was not kept ({why})"))
            .ok()?;
        self.memory_changed(
            MemoryChange::Recorded,
            vec![episode.id.clone()],
            Some(MemoryKind::Episode),
        );
        Some(episode)
    }

    pub(crate) fn memory_list(&self, caller: &str, params: MemoryListParams) -> Answer {
        let memory = self.reading(caller, params.scope)?;
        let limit = params
            .limit
            .map_or(LIST_DEFAULT, |n| usize::try_from(n).unwrap_or(LIST_DEFAULT));
        let page = memory
            .list(params.kind, limit, params.cursor.as_deref())
            .map_err(failed)?;
        json(MemoryListResult {
            entries: page.entries,
            next: page.next,
        })
    }

    pub(crate) fn memory_get(&self, caller: &str, params: MemoryGetParams) -> Answer {
        let memory = self.reading(caller, params.scope)?;
        let entry = memory.get(&params.id).map_err(failed)?;
        json(MemoryGetResult { entry })
    }

    pub(crate) fn memory_search(&self, caller: &str, params: MemorySearchParams) -> Answer {
        let memory = self.reading(caller, params.scope)?;
        let limit = params.limit.map_or(SEARCH_DEFAULT, |n| {
            usize::try_from(n).unwrap_or(SEARCH_DEFAULT)
        });
        let hits = memory
            .search(&params.query, params.kind, limit)
            .map_err(failed)?;
        json(MemorySearchResult { hits })
    }

    pub(crate) fn memory_remember(&self, caller: &str, params: MemoryRememberParams) -> Answer {
        let scope = Permission::MemoryWrite(params.scope);
        let memory = self.memory_or_unsupported()?;
        let action = Action::Remember { text: &params.text };
        if !self.use_action_grant(caller, &scope, &action)? {
            self.authorize_action(caller, &scope, action)?;
        }
        let (previous, fact, change) = match &params.id {
            Some(id) => {
                let (previous, fact) = memory
                    .edit_with_previous(id, &params.text, params.tags)
                    .map_err(failed)?;
                (Some(Box::new(previous)), fact, MemoryChange::Edited)
            }
            None => {
                let fact = memory
                    .remember(&params.text, params.tags, &writer(caller))
                    .map_err(failed)?;
                (None, fact, MemoryChange::Remembered)
            }
        };
        self.memory_changed(change, vec![fact.id.clone()], Some(MemoryKind::Fact));
        self.reversible_change(caller, || AgentChange::Fact {
            previous,
            saved: Box::new(fact.clone()),
        });
        json(MemoryRememberResult { fact })
    }

    /// Keep `text` as the person's own fact, with no card: the line that says so is their own
    /// act (ADR 0619, eris_keep.rs).
    pub(crate) fn keep_for_person(&self, text: &str) -> Result<MemoryFact, BridgeError> {
        let memory = self.memory_or_unsupported()?;
        let fact = memory
            .remember(text, None, &writer("desk"))
            .map_err(failed)?;
        self.memory_changed(
            MemoryChange::Remembered,
            vec![fact.id.clone()],
            Some(MemoryKind::Fact),
        );
        Ok(fact)
    }

    /// Forget the fact `id` because the person said so (ADR 0619); true when it went.
    pub(crate) fn forget_for_person(&self, id: &str) -> Result<bool, BridgeError> {
        let gone = self.memory_or_unsupported()?.forget(id).map_err(failed)? > 0;
        if gone {
            let ids = vec![id.to_owned()];
            self.memory_changed(MemoryChange::Forgotten, ids, Some(MemoryKind::Fact));
        }
        Ok(gone)
    }

    pub(crate) fn undo_fact_change(
        &self,
        saved: &MemoryFact,
        previous: Option<&MemoryFact>,
    ) -> Result<(), BridgeError> {
        self.memory_or_unsupported()?
            .undo_fact(saved, previous)
            .map_err(failed)?;
        let change = if previous.is_some() {
            MemoryChange::Edited
        } else {
            MemoryChange::Forgotten
        };
        self.memory_changed(change, vec![saved.id.clone()], Some(MemoryKind::Fact));
        Ok(())
    }

    pub(crate) fn memory_forget(&self, caller: &str, params: MemoryForgetParams) -> Answer {
        let (forgotten, ids, kind) = match params {
            MemoryForgetParams::MemoryForgetOne(one) => {
                let memory = self.writing(caller, one.scope)?;
                let kind = if one.id.starts_with("ep_") {
                    MemoryKind::Episode
                } else {
                    MemoryKind::Fact
                };
                let forgotten = memory.forget(&one.id).map_err(failed)?;
                (forgotten, Some(vec![one.id]), Some(kind))
            }
            MemoryForgetParams::MemoryForgetAll(all) => {
                let memory = self.writing(caller, all.scope)?;
                let forgotten = memory.forget_all(all.kind).map_err(failed)?;
                // "Forget everything" takes the conversations with it (ADR 0506).
                if all.kind.is_none() {
                    self.forget_conversations();
                }
                (forgotten, None, all.kind)
            }
        };
        if forgotten > 0 {
            self.memory_changed(MemoryChange::Forgotten, ids.unwrap_or_default(), kind);
        }
        json(MemoryForgetResult {
            forgotten: u64::try_from(forgotten).unwrap_or(u64::MAX),
        })
    }

    /// Every lesson that stands and is not forgotten, believed or not, oldest first.
    pub(crate) fn memory_lessons_list(
        &self,
        caller: &str,
        params: MemoryLessonsListParams,
    ) -> Answer {
        let memory = self.reading(caller, params.scope)?;
        let lessons = LocalLessons::open(memory.dir()).map_err(failed)?;
        json(MemoryLessonsListResult {
            lessons: lessons.kept(params.what),
        })
    }

    /// Forget one lesson or all (of one kind), and drop their older versions from this computer.
    pub(crate) fn memory_lessons_forget(
        &self,
        caller: &str,
        params: MemoryLessonsForgetParams,
    ) -> Answer {
        let forgotten = match params {
            MemoryLessonsForgetParams::MemoryLessonsForgetOne(one) => {
                let memory = self.writing(caller, one.scope)?;
                let lessons = LocalLessons::open(memory.dir()).map_err(failed)?;
                usize::from(lessons.forget_for_good(&one.id).map_err(failed)?)
            }
            MemoryLessonsForgetParams::MemoryLessonsForgetAll(all) => {
                let memory = self.writing(caller, all.scope)?;
                let lessons = LocalLessons::open(memory.dir()).map_err(failed)?;
                lessons.forget_lessons(all.what).map_err(failed)?
            }
        };
        json(MemoryLessonsForgetResult {
            forgotten: u64::try_from(forgotten).unwrap_or(u64::MAX),
        })
    }

    fn reading(
        &self,
        caller: &str,
        scope: MemoryReadPermission,
    ) -> Result<&Arc<Memory>, BridgeError> {
        self.check(caller, &Permission::MemoryRead(scope), &Target::None)?;
        self.memory_or_unsupported()
    }

    fn writing(
        &self,
        caller: &str,
        scope: MemoryWritePermission,
    ) -> Result<&Arc<Memory>, BridgeError> {
        self.check(caller, &Permission::MemoryWrite(scope), &Target::None)?;
        self.memory_or_unsupported()
    }

    fn memory_or_unsupported(&self) -> Result<&Arc<Memory>, BridgeError> {
        self.memory.as_ref().ok_or_else(|| {
            let message = "memory.* is not served: this desk keeps no memory".to_owned();
            error(ErrorCode::Unsupported, message)
        })
    }

    fn memory_changed(&self, change: MemoryChange, ids: Vec<String>, kind: Option<MemoryKind>) {
        let readers = self.holders(&Permission::MemoryRead(MemoryReadPermission {
            permission: Default::default(),
        }));
        let data = MemoryChangedData {
            change,
            ids: (!ids.is_empty()).then_some(ids),
            kind,
        };
        let event = MemoryChangedEvent {
            event: Default::default(),
            data,
        };
        self.events()
            .publish_to(readers, BridgeEvent::MemoryChanged(event));
    }
}

/// Who an entry says wrote it: the person for the runtime, eris for `agent:eris`, else the caller.
fn writer(caller: &str) -> String {
    match caller {
        "desk" => "person".to_owned(),
        "agent:eris" => "eris".to_owned(),
        other => other.to_owned(),
    }
}

fn failed(why: MemoryError) -> BridgeError {
    match why {
        MemoryError::NotFound(message) => error(ErrorCode::NotFound, message),
        MemoryError::Invalid(message) => error(ErrorCode::InvalidParams, message),
        MemoryError::Io(message) => error(ErrorCode::IoError, message),
    }
}
