//! What a verb is done with, shared by hands-free use and Eris's `computer.do` (ADR 0475): the
//! connectors (the built-in ones, then those the apps on the desk bring), the lessons each path is
//! scored in (ADR 0443), and the guard of the control a ladder climbs with.

use std::sync::Arc;

use desk_bridge::{
    BridgeError, ComputerPathKind, ComputerVerbAbout, ComputerVerbTier, ComputerVerbTierName,
    ErrorCode,
};
use desk_computer::{Action, Computer, Verdict};
use desk_memory::MemoryError;
use desk_memory::learned::{
    Lesson, Lessons, LocalLessons, MemoryLesson, MemoryLessonKind, MemoryPathKind,
};
use desk_spoken::{Connector, Connectors, Ladder, Path, Then, Tier, builtin, verb_tier};

use crate::handler::{Core, error};

/// A desk without a memory folder learns nothing and still acts.
struct NoLessons;

impl Lessons for NoLessons {
    fn learn(&self, _: Lesson, _: &str) -> Result<MemoryLesson, MemoryError> {
        Err(MemoryError::Io("this desk keeps no memory".to_owned()))
    }
    fn lessons(&self, _: Option<MemoryLessonKind>) -> Result<Vec<MemoryLesson>, MemoryError> {
        Ok(Vec::new())
    }
    fn judge(&self, id: &str, _: bool) -> Result<MemoryLesson, MemoryError> {
        Err(MemoryError::NotFound(format!("no lesson {id}")))
    }
    fn forget_lesson(&self, _: &str) -> Result<bool, MemoryError> {
        Ok(false)
    }
    fn score(
        &self,
        _: &str,
        _: &str,
        _: MemoryPathKind,
        _: bool,
        _: u64,
    ) -> Result<(), MemoryError> {
        Ok(())
    }
    fn ranking(&self, _: &str, _: &str) -> Result<Vec<MemoryPathKind>, MemoryError> {
        Ok(Vec::new())
    }
}

impl Core {
    /// The lessons in the person's memory, which a spoken line and a typed one both score in.
    pub(crate) fn path_lessons(&self) -> Arc<dyn Lessons> {
        self.memory()
            .and_then(|memory| LocalLessons::open(memory.dir()).ok())
            .map_or_else(
                || Arc::new(NoLessons) as Arc<dyn Lessons>,
                |found| Arc::new(found),
            )
    }

    /// Every connector: the built-in ones, then those the apps on the desk bring
    /// (`contributes.computerVerbs`), which replace a built-in one for the same app. A
    /// contribution that does not read as a connector is left out, and a verb the shared table does
    /// not know waits at least for a yes, whatever the app's file says.
    pub(crate) fn verb_connectors(&self) -> Result<Connectors, BridgeError> {
        let mut connectors =
            builtin().map_err(|why| error(ErrorCode::Internal, why.to_string()))?;
        let brought = self.registry().computer_verbs();
        for mut contribution in brought {
            // An app's file may not let a verb the shared table does not know run unasked.
            for (verb, ladder) in &mut contribution.verbs {
                if verb_tier(verb).is_none() && ladder.tier == Some(ComputerVerbTierName::Now) {
                    ladder.tier = Some(ComputerVerbTierName::Confirm);
                }
            }
            let text = serde_json::to_string(&contribution).unwrap_or_default();
            if let Ok(connector) = Connector::parse(&text) {
                connectors.add(connector);
            }
        }
        Ok(connectors)
    }
}

/// The guard of a ladder's control: an act goes through only to the app `pid` it was approved
/// for. Keys and typing go to the app in front, so that must still be it.
pub(crate) fn only_to(computer: Arc<dyn Computer>, pid: i32) -> impl Fn(&Action) -> Verdict {
    move |action: &Action| {
        let reaches = match action {
            Action::Perform { element, .. } | Action::Set { element, .. } => element.pid == pid,
            Action::App { pid: to, op } => {
                *to == pid && *op == desk_computer::apps::AppOp::Activate
            }
            Action::Key(_) | Action::Text(_) => computer
                .apps()
                .ok()
                .and_then(|apps| apps.into_iter().find(|app| app.active))
                .is_some_and(|front| front.pid == pid),
            Action::Mouse(_)
            | Action::Gesture(_)
            | Action::Launch(_)
            | Action::Window { .. }
            | Action::Open(_)
            | Action::Visit(_) => false,
        };
        if reaches {
            Verdict::Allow
        } else {
            Verdict::Refuse("the act would reach another app than the one approved".to_owned())
        }
    }
}

pub(crate) fn tier(tier: Tier) -> ComputerVerbTier {
    match tier {
        Tier::Now => ComputerVerbTier::Now,
        Tier::Confirm => ComputerVerbTier::Confirm,
        Tier::Code => ComputerVerbTier::Code,
    }
}

pub(crate) fn kind(path: &Path) -> ComputerPathKind {
    match path {
        Path::Api { .. } => ComputerPathKind::Api,
        Path::Menu(_) => ComputerPathKind::Menu,
        Path::Element { .. } => ComputerPathKind::Element,
        Path::Keys(..) => ComputerPathKind::Keys,
    }
}

pub(crate) fn learned(kind: MemoryPathKind) -> Option<ComputerPathKind> {
    match kind {
        MemoryPathKind::Api => Some(ComputerPathKind::Api),
        MemoryPathKind::Menu => Some(ComputerPathKind::Menu),
        MemoryPathKind::Element => Some(ComputerPathKind::Element),
        MemoryPathKind::Keys => Some(ComputerPathKind::Keys),
        MemoryPathKind::Point | MemoryPathKind::Eris => None,
    }
}

/// Whether a verb needs what it is about: every path does, some do, or none.
pub(crate) fn about(ladder: &Ladder) -> ComputerVerbAbout {
    let uses = |path: &Path| match path {
        Path::Api { args, .. } => args.values().any(|value| value.contains("{}")),
        Path::Keys(_, then) => *then != Then::Nothing,
        Path::Menu(_) | Path::Element { .. } => false,
    };
    if ladder.clone().about(None).paths.is_empty() {
        ComputerVerbAbout::Required
    } else if ladder.paths.iter().any(uses) {
        ComputerVerbAbout::Optional
    } else {
        ComputerVerbAbout::Unused
    }
}
