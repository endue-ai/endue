use super::spaces::id_of;
use crate::{
    core_studio::{failed, invalid, words},
    handler::{Answer, Core, json},
};
use desk_bridge::{
    StudioLobbyPostParams, StudioLobbyReadParams, StudioLobbyViewParams, StudioWallListParams,
    StudioWallModerateParams, StudioWallPostParams, StudioWallRemoveParams, StudioWallVisibility,
};
use desk_platform::space_community::WallVisibility;

impl Core {
    pub(crate) fn lobby_view(&self, caller: &str, p: StudioLobbyViewParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, p.before.as_deref())?;
        json(
            api.lobby(&p.space_id, p.before.as_deref())
                .map_err(failed)?,
        )
    }
    pub(crate) fn lobby_post(&self, caller: &str, p: StudioLobbyPostParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        if id_of(&p.client_key).is_none() {
            return Err(invalid("Choose a valid message key."));
        }
        let body = words(&p.body, "message", 4000)?;
        json(
            api.lobby_post(&p.space_id, &body, &p.client_key)
                .map_err(failed)?,
        )
    }
    pub(crate) fn lobby_read(&self, caller: &str, p: StudioLobbyReadParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, Some(&p.message_id))?;
        json(api.lobby_read(&p.space_id, &p.message_id).map_err(failed)?)
    }
    pub(crate) fn wall_list(&self, caller: &str, p: StudioWallListParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        json(api.wall(&p.space_id).map_err(failed)?)
    }
    pub(crate) fn wall_post(&self, caller: &str, p: StudioWallPostParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        let body = words(&p.body, "note", 500)?;
        json(api.wall_post(&p.space_id, &body).map_err(failed)?)
    }
    pub(crate) fn wall_moderate(&self, caller: &str, p: StudioWallModerateParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        if p.number == 0 || p.expected_revision == 0 {
            return Err(invalid("Choose a note and its reviewed revision."));
        }
        let status = match p.status {
            StudioWallVisibility::Visible => WallVisibility::Visible,
            StudioWallVisibility::Hidden => WallVisibility::Hidden,
        };
        json(
            api.wall_moderate(&p.space_id, p.number, status, p.expected_revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn wall_remove(&self, caller: &str, p: StudioWallRemoveParams) -> Answer {
        let api = self.private_space(caller, p.scope, &p.space_id, None)?;
        if p.number == 0 {
            return Err(invalid("Choose a note."));
        }
        json(api.wall_remove(&p.space_id, p.number).map_err(failed)?)
    }
}
