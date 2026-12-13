//! An agent's routines changed from the side of its window, as endue.ai's routine list changes them
//! (ADR 0753): one turned on or paused, run once now, and deleted. Only the shell changes them, as
//! the person's own act; a routine's prompt, schedule and webhook are made and edited on endue.ai.

use desk_bridge::{
    ErrorCode, StudioRoutineRunRefusal, StudioRoutinesRemoveParams, StudioRoutinesRemoveResult,
    StudioRoutinesRunParams, StudioRoutinesRunResult, StudioRoutinesUpdateParams,
    StudioRoutinesUpdateResult,
};
use desk_platform::RoutineRun;

use super::side::routine;
use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, error, json};

fn routine_id(id: &str) -> Result<String, desk_bridge::BridgeError> {
    id_of(id).ok_or_else(|| invalid("Choose a routine ID."))
}

impl Core {
    pub(crate) fn studio_routines_update(
        &self,
        caller: &str,
        params: StudioRoutinesUpdateParams,
    ) -> Answer {
        shell_only(caller)?;
        let id = routine_id(&params.routine_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let changed = platform.set_routine(&id, params.enabled).map_err(failed)?;
        // A routine endue AI kept no name for is not one the side can show.
        let routine = routine(changed)
            .ok_or_else(|| error(ErrorCode::IoError, "endue AI sent back no routine.".into()))?;
        json(StudioRoutinesUpdateResult { routine })
    }

    pub(crate) fn studio_routines_run(
        &self,
        caller: &str,
        params: StudioRoutinesRunParams,
    ) -> Answer {
        shell_only(caller)?;
        let id = routine_id(&params.routine_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let refused = |why| StudioRoutinesRunResult {
            started_at: None,
            refused: Some(why),
        };
        json(match platform.run_routine(&id).map_err(failed)? {
            RoutineRun::Started(at) => StudioRoutinesRunResult {
                started_at: Some(at).filter(|at| !at.is_empty()),
                refused: None,
            },
            RoutineRun::OneTime => refused(StudioRoutineRunRefusal::OneTime),
            RoutineRun::Overlap => refused(StudioRoutineRunRefusal::Overlap),
            RoutineRun::TooSoon => refused(StudioRoutineRunRefusal::Soon),
        })
    }

    pub(crate) fn studio_routines_remove(
        &self,
        caller: &str,
        params: StudioRoutinesRemoveParams,
    ) -> Answer {
        shell_only(caller)?;
        let id = routine_id(&params.routine_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.delete_routine(&id).map_err(failed)?;
        json(StudioRoutinesRemoveResult { removed: true })
    }
}
