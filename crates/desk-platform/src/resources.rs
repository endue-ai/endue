//! What an agent reaches, changed in its window's Studio inspector (ADR 0745), as endue.ai's
//! Connectors and Devices panels change it: one of the person's connections bound to the agent,
//! turned on or off or taken off; the person's connections; an attached device made the default of
//! its kind or detached. Connecting a service and attaching a device happen on endue.ai.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::json;

use crate::agents::agent_path;
use crate::http::{encode, with_query};
use crate::wire::ConnectorBinding;
use crate::wire_board::OsDevice;
use crate::{Platform, Result};

/// The most connections endue asks for at once.
pub const MAX_CONNECTIONS: u32 = 200;

/// One of the person's connections to a service.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Connection {
    pub id: String,
    #[serde(default)]
    pub connection_type_id: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Deserialize)]
struct Connections {
    #[serde(default)]
    items: Vec<Connection>,
}

#[derive(Deserialize)]
struct DeviceAnswer {
    device: OsDevice,
}

impl Platform {
    /// The person's connections to services, at most 200.
    pub fn connections(&self) -> Result<Vec<Connection>> {
        let path = with_query(
            "/api/v1/connections",
            &[("limit", Some(MAX_CONNECTIONS.to_string()))],
        );
        let list: Connections = self.read(Method::Get, &path, None, "the connections")?;
        Ok(list.items)
    }

    /// Bind one of the person's connections to the agent.
    pub fn bind_connector(&self, id: &str, connection_id: &str) -> Result<ConnectorBinding> {
        self.read(
            Method::Post,
            &format!("{}/connectors", agent_path(id)),
            Some(&json!({ "connection_id": connection_id })),
            "the connector",
        )
    }

    /// Turn a connection bound to the agent on or off.
    pub fn set_connector(
        &self,
        id: &str,
        binding: &str,
        enabled: bool,
    ) -> Result<ConnectorBinding> {
        self.read(
            Method::Patch,
            &format!("{}/connectors/{}", agent_path(id), encode(binding)),
            Some(&json!({ "enabled": enabled })),
            "the connector",
        )
    }

    /// Take a connection off the agent; the person keeps it.
    pub fn unbind_connector(&self, id: &str, binding: &str) -> Result<()> {
        let path = format!("{}/connectors/{}", agent_path(id), encode(binding));
        self.send(Method::Delete, &path, None)
    }

    /// Make an attached device the one the agent uses for its kind.
    pub fn default_device(&self, id: &str, device: &str) -> Result<OsDevice> {
        let answer: DeviceAnswer = self.read(
            Method::Put,
            &format!("{}/os-devices/{}", agent_path(id), encode(device)),
            Some(&json!({ "is_default": true })),
            "the device",
        )?;
        Ok(answer.device)
    }

    /// Detach a device from the agent; endue OS keeps it.
    pub fn detach_device(&self, id: &str, device: &str) -> Result<()> {
        let path = format!("{}/os-devices/{}", agent_path(id), encode(device));
        self.send(Method::Delete, &path, None)
    }
}
