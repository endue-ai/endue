//! How requests reach an agent, changed in its window's Studio inspector (ADR 0747), as endue.ai's
//! Channel and API panels change them: a channel pairing turned on or off or removed, and a key of
//! the agent's own made (its secret in this answer alone) or revoked. Live and MCP go with
//! `update_settings`.

use std::fmt;

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::json;

use crate::agents::agent_path;
use crate::http::encode;
use crate::wire_board::ChannelPairing;
use crate::{ErrorKind, Platform, PlatformError, Result};

/// What an agent's own key may do: read and run that agent, as endue.ai's API panel issues it.
pub const AGENT_KEY_SCOPES: [&str; 2] = ["agents:read", "agents:invoke"];
/// How long an agent's key may last, in days; none is for good.
pub const KEY_EXPIRIES: [u32; 3] = [30, 90, 365];

/// A key just made for an agent, with its secret this once. Its `Debug` leaves the secret out.
#[derive(Clone, PartialEq, Eq, Deserialize)]
pub struct AgentKey {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    pub secret: String,
    #[serde(default)]
    pub expires_at: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
}

impl fmt::Debug for AgentKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AgentKey")
            .field("id", &self.id)
            .field("name", &self.name)
            .finish_non_exhaustive()
    }
}

impl Platform {
    /// Turn a channel pairing on or off.
    pub fn set_channel(&self, id: &str, pairing: &str, active: bool) -> Result<ChannelPairing> {
        self.read(
            Method::Patch,
            &format!("{}/channel-pairings/{}", agent_path(id), encode(pairing)),
            Some(&json!({ "status": if active { "active" } else { "inactive" } })),
            "the channel",
        )
    }

    /// Remove a channel pairing; the agent no longer answers there.
    pub fn remove_channel(&self, id: &str, pairing: &str) -> Result<()> {
        let path = format!("{}/channel-pairings/{}", agent_path(id), encode(pairing));
        self.send(Method::Delete, &path, None)
    }

    /// Make a key that may read and run this agent alone, for `days` or for good.
    pub fn create_agent_key(&self, id: &str, name: &str, days: Option<u32>) -> Result<AgentKey> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 80 {
            return Err(PlatformError::new(
                ErrorKind::Invalid,
                "A key's name has 1 to 80 characters",
            ));
        }
        let mut body = json!({ "name": name, "agent_id": id, "scopes": AGENT_KEY_SCOPES });
        if let Some(days) = days {
            if !KEY_EXPIRIES.contains(&days) {
                return Err(PlatformError::new(
                    ErrorKind::Invalid,
                    "A key lasts 30, 90 or 365 days",
                ));
            }
            body["expires_in_days"] = json!(days);
        }
        self.read(Method::Post, "/api/v1/me/api-keys", Some(&body), "the key")
    }
}
