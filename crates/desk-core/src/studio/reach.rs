//! How requests reach an agent, changed in its window's Studio inspector (ADR 0747), as endue.ai's
//! Channel and API panels change them: a channel pairing turned on or off
//! (`studio.channels.update`) or removed (`.remove`); a key of the agent's own made
//! (`studio.keys.create`, the shell's alone: its secret crosses the bridge this once) or revoked
//! (`studio.keys.revoke`). Live and MCP go with `studio.agents.update`.

use desk_bridge::{
    StudioApiKey, StudioChannelParams, StudioChannelsRemoveResult, StudioChannelsUpdateParams,
    StudioChannelsUpdateResult, StudioKeysCreateParams, StudioKeysCreateResult,
    StudioKeysRevokeParams, StudioKeysRevokeResult,
};

use super::map;
use super::rows::channel;
use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

fn ids(agent: &str, other: &str, what: &str) -> Result<(String, String), desk_bridge::BridgeError> {
    let agent = id_of(agent).ok_or_else(|| invalid("Choose an agent ID."))?;
    let other = id_of(other).ok_or_else(|| invalid(what))?;
    Ok((agent, other))
}

impl Core {
    pub(crate) fn studio_channels_update(
        &self,
        caller: &str,
        params: StudioChannelsUpdateParams,
    ) -> Answer {
        let (agent, pairing) = ids(&params.agent_id, &params.pairing_id, "Choose a channel.")?;
        let platform = self.platform_for(caller, params.scope)?;
        let set = platform
            .set_channel(&agent, &pairing, params.active)
            .map_err(failed)?;
        let channel = channel(set)
            .ok_or_else(|| invalid("endue AI returned a channel the desk cannot show."))?;
        json(StudioChannelsUpdateResult { channel })
    }

    pub(crate) fn studio_channels_remove(
        &self,
        caller: &str,
        params: StudioChannelParams,
    ) -> Answer {
        let (agent, pairing) = ids(&params.agent_id, &params.pairing_id, "Choose a channel.")?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.remove_channel(&agent, &pairing).map_err(failed)?;
        json(StudioChannelsRemoveResult { removed: true })
    }

    pub(crate) fn studio_keys_create(
        &self,
        caller: &str,
        params: StudioKeysCreateParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let days = params
            .expires_in_days
            .map(|d| u32::try_from(d).unwrap_or(u32::MAX));
        let platform = self.platform_for(caller, params.scope)?;
        let made = platform
            .create_agent_key(&agent, &params.name, days)
            .map_err(failed)?;
        json(StudioKeysCreateResult {
            endpoint: map::api_endpoint(platform.base_url(), &agent),
            key: StudioApiKey {
                name: made.name.unwrap_or_default(),
                expires_at: made.expires_at,
                last_used_at: None,
                created_at: made.created_at,
                id: made.id,
            },
            secret: made.secret,
        })
    }

    pub(crate) fn studio_keys_revoke(
        &self,
        caller: &str,
        params: StudioKeysRevokeParams,
    ) -> Answer {
        let (_, key) = ids(&params.agent_id, &params.key_id, "Choose a key.")?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.revoke_key(&key).map_err(failed)?;
        json(StudioKeysRevokeResult { revoked: true })
    }
}
