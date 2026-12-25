//! What an agent reaches, changed in its window's Studio inspector (ADR 0745), as endue.ai's
//! Connectors and Devices panels change it: a connection on the agent turned on or off
//! (`studio.connectors.update`) or taken off (`.remove`), the person's connections
//! (`studio.connections.list`) and one bound (`studio.connectors.add`); an attached device made the
//! default of its kind (`studio.devices.default`) or detached (`.remove`).

use desk_bridge::{
    StudioConnection, StudioConnectionsListParams, StudioConnectionsListResult,
    StudioConnectorBindingParams, StudioConnectorsAddParams, StudioConnectorsAddResult,
    StudioConnectorsRemoveResult, StudioConnectorsUpdateParams, StudioConnectorsUpdateResult,
    StudioDeviceParams, StudioDevicesDefaultResult, StudioDevicesRemoveResult,
};

use super::map;
use super::rows::device;
use super::spaces::id_of;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

fn ids(agent: &str, other: &str, what: &str) -> Result<(String, String), desk_bridge::BridgeError> {
    let agent = id_of(agent).ok_or_else(|| invalid("Choose an agent ID."))?;
    let other = id_of(other).ok_or_else(|| invalid(what))?;
    Ok((agent, other))
}

impl Core {
    pub(crate) fn studio_connectors_update(
        &self,
        caller: &str,
        params: StudioConnectorsUpdateParams,
    ) -> Answer {
        let (agent, binding) = ids(&params.agent_id, &params.binding_id, "Choose a connector.")?;
        let platform = self.platform_for(caller, params.scope)?;
        let bound = platform
            .set_connector(&agent, &binding, params.enabled)
            .map_err(failed)?;
        json(StudioConnectorsUpdateResult {
            connector: map::connector(bound),
        })
    }

    pub(crate) fn studio_connectors_remove(
        &self,
        caller: &str,
        params: StudioConnectorBindingParams,
    ) -> Answer {
        let (agent, binding) = ids(&params.agent_id, &params.binding_id, "Choose a connector.")?;
        let platform = self.platform_for(caller, params.scope)?;
        platform
            .unbind_connector(&agent, &binding)
            .map_err(failed)?;
        json(StudioConnectorsRemoveResult { removed: true })
    }

    pub(crate) fn studio_connections_list(
        &self,
        caller: &str,
        params: StudioConnectionsListParams,
    ) -> Answer {
        let platform = self.platform_for(caller, params.scope)?;
        let connections = platform
            .connections()
            .map_err(failed)?
            .into_iter()
            .filter(|c| id_of(&c.id).is_some())
            .map(|c| StudioConnection {
                name: c
                    .display_name
                    .filter(|n| !n.trim().is_empty())
                    .or_else(|| c.connection_type_id.clone())
                    .unwrap_or_else(|| c.id.clone()),
                r#type: c.connection_type_id,
                status: c.status,
                id: c.id,
            })
            .collect();
        json(StudioConnectionsListResult { connections })
    }

    pub(crate) fn studio_connectors_add(
        &self,
        caller: &str,
        params: StudioConnectorsAddParams,
    ) -> Answer {
        let (agent, connection) = ids(
            &params.agent_id,
            &params.connection_id,
            "Choose a connection.",
        )?;
        let platform = self.platform_for(caller, params.scope)?;
        let bound = platform
            .bind_connector(&agent, &connection)
            .map_err(failed)?;
        json(StudioConnectorsAddResult {
            connector: map::connector(bound),
        })
    }

    pub(crate) fn studio_devices_default(
        &self,
        caller: &str,
        params: StudioDeviceParams,
    ) -> Answer {
        let (agent, chosen) = ids(&params.agent_id, &params.device_id, "Choose a device.")?;
        let platform = self.platform_for(caller, params.scope)?;
        let made = platform.default_device(&agent, &chosen).map_err(failed)?;
        json(StudioDevicesDefaultResult {
            device: device(made),
        })
    }

    pub(crate) fn studio_devices_remove(&self, caller: &str, params: StudioDeviceParams) -> Answer {
        let (agent, chosen) = ids(&params.agent_id, &params.device_id, "Choose a device.")?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.detach_device(&agent, &chosen).map_err(failed)?;
        json(StudioDevicesRemoveResult { removed: true })
    }
}
