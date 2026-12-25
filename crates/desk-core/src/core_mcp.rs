//! mcp.* (ADR 0423, ADR 0560): the local MCP servers, managed live. `mcp.list`, `mcp.save`,
//! `mcp.setEnabled` and `mcp.remove` take `connector:manage` and are the person's own: an `agent:` or
//! `mcp:` caller is refused whatever it holds. Definitions come from init.yaml (`mcp.servers`, read
//! only) and from the device file (`mcp_local`); every change reaches the `connector:manage` holders
//! as `mcp.changed`. The supervisor that runs the servers (desk-mcp-client) reads what should run with
//! [`Core::mcp_desired`], hears of changes on [`Core::mcp_watch`] and reports each server's state
//! with [`Core::mcp_report`]; the state lives for the running desk only.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, Sender};

use desk_bridge::{
    BridgeError, BridgeEvent, ConnectorManagePermission, ErrorCode, McpChangedData,
    McpChangedEvent, McpListParams, McpListResult, McpRemoveParams, McpRemoveResult, McpSaveParams,
    McpSaveResult, McpServer, McpSetEnabledParams, McpSetEnabledResult, McpSource, McpState,
    McpTool, Permission,
};

use crate::agents::agent_of;
use crate::cmd_ids::{mcp_caller, mcp_server_of};
use crate::core_connectors::connector_manage;
use crate::handler::{Answer, Core, error, json};
use crate::mcp_local::{DeviceServer, LocalMcp, mcp_loopback};
use crate::perm::Target;
use crate::sync::lock;

/// One server that should be known to the supervisor, on or off.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct McpDesired {
    pub id: String,
    /// The program to run; empty for a local web service.
    pub command: String,
    /// The local web service to connect to, in place of a command (ADR 0562).
    pub url: Option<String>,
    pub args: Vec<String>,
    /// Names of variables to pass from the desk's environment.
    pub env: Vec<String>,
    pub enabled: bool,
    /// The tools the person turned off, by wire name (ADR 0563).
    pub tools_off: Vec<String>,
    /// The names of its secrets in the OS keychain, read with `Core::mcp_secret` (ADR 0564).
    pub secrets: Vec<String>,
    /// Changes with each new secret value, so a server is reconnected with it.
    pub secret_stamp: u64,
}

/// What the supervisor last said of a server.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Observed {
    state: McpState,
    tools: Option<u64>,
    error: Option<String>,
}

/// The device file, the servers' states and who waits to hear of a change.
#[derive(Default)]
pub(crate) struct McpSeat {
    pub(crate) local: Mutex<LocalMcp>,
    observed: Mutex<BTreeMap<String, Observed>>,
    /// The tools each server listed at its latest connection.
    pub(crate) inventory: Mutex<BTreeMap<String, Vec<McpTool>>>,
    /// Where servers' secrets are kept; None keeps none (ADR 0564).
    pub(crate) keychain: Mutex<Option<std::sync::Arc<dyn desk_sys::keychain::Keychain>>>,
    /// How each ready server's resources and prompts are reached (ADR 0566).
    pub(crate) readers: Mutex<BTreeMap<String, std::sync::Arc<dyn crate::McpReader>>>,
    watchers: Mutex<Vec<Sender<()>>>,
}

/// The names of server `id`'s secrets.
pub(crate) fn secrets_of(file: &crate::mcp_local::DeviceFile, id: &str) -> Vec<String> {
    file.secrets
        .get(id)
        .map(|names| names.iter().cloned().collect())
        .unwrap_or_default()
}

/// The tools turned off for server `id`.
fn off_of(file: &crate::mcp_local::DeviceFile, id: &str) -> Vec<String> {
    file.tools_off
        .get(id)
        .map(|off| off.iter().cloned().collect())
        .unwrap_or_default()
}

pub(crate) fn refuse_agents(caller: &str) -> Result<(), BridgeError> {
    if agent_of(caller).is_some() || mcp_server_of(caller).is_some() {
        let why = format!("only the person manages MCP servers, not {caller}");
        return Err(error(ErrorCode::PermissionDenied, why));
    }
    Ok(())
}

fn valid_id(id: &str) -> Result<(), BridgeError> {
    if mcp_caller(id).is_none() {
        let why = format!("{id:?} is not a server id: a lowercase letter, then a-z, 0-9 or -");
        return Err(error(ErrorCode::InvalidValue, why));
    }
    Ok(())
}

impl Core {
    /// Keep the device's MCP servers in `path` (`mcp-local.json` in the data folder).
    pub fn with_mcp_file(self, path: PathBuf) -> Self {
        self.screen_state(&path, crate::mcp_local::readable);
        *lock(&self.mcp.local) = LocalMcp::open(path);
        self
    }

    /// Every server init.yaml or this device defines, with whether it should run.
    pub fn mcp_desired(&self) -> Vec<McpDesired> {
        let local = lock(&self.mcp.local);
        let init = self.init().mcp.into_iter().map(|(id, server)| McpDesired {
            enabled: !local.file.off.contains(&id),
            command: server.command,
            url: None,
            args: server.args.unwrap_or_default(),
            env: server.env.unwrap_or_default(),
            tools_off: off_of(&local.file, &id),
            secrets: secrets_of(&local.file, &id),
            secret_stamp: local.file.secret_stamps.get(&id).copied().unwrap_or(0),
            id,
        });
        let mut desired: Vec<_> = init.collect();
        for (id, server) in &local.file.servers {
            if desired.iter().all(|d| &d.id != id) {
                desired.push(McpDesired {
                    id: id.clone(),
                    command: server.command.clone(),
                    url: server.url.clone(),
                    args: server.args.clone(),
                    env: server.env.clone(),
                    enabled: server.enabled,
                    tools_off: off_of(&local.file, id),
                    secrets: secrets_of(&local.file, id),
                    secret_stamp: local.file.secret_stamps.get(id).copied().unwrap_or(0),
                });
            }
        }
        desired.sort_by(|a, b| a.id.cmp(&b.id));
        desired
    }

    /// A channel that hears `()` each time what should run changes.
    pub fn mcp_watch(&self) -> Receiver<()> {
        let (tell, heard) = mpsc::channel();
        lock(&self.mcp.watchers).push(tell);
        heard
    }

    /// The supervisor's word on server `id`: its state, how many tools it registered, and why it is
    /// off or failed. A change reaches the holders of `connector:manage` as `mcp.changed`.
    pub fn mcp_report(&self, id: &str, state: McpState, tools: Option<u64>, why: Option<String>) {
        let observed = Observed {
            state,
            tools,
            error: why,
        };
        let changed = lock(&self.mcp.observed).insert(id.to_owned(), observed.clone());
        if changed.as_ref() != Some(&observed) {
            self.mcp_changed(id, false);
        }
    }

    /// Tell the holders, and the supervisor when what should run changed.
    pub(crate) fn mcp_changed(&self, id: &str, desired: bool) {
        if desired {
            lock(&self.mcp.watchers).retain(|tell| tell.send(()).is_ok());
        }
        let revision = lock(&self.mcp.local).file.revision;
        let data = McpChangedData {
            id: id.to_owned(),
            revision,
        };
        let event = BridgeEvent::McpChanged(McpChangedEvent {
            event: Default::default(),
            data,
        });
        self.events()
            .publish_to(self.holders(&connector_manage()), event);
    }

    pub(crate) fn mcp_check(
        &self,
        caller: &str,
        scope: ConnectorManagePermission,
    ) -> Result<(), BridgeError> {
        refuse_agents(caller)?;
        self.check(caller, &Permission::ConnectorManage(scope), &Target::None)
    }

    pub(crate) fn mcp_list(&self, caller: &str, params: McpListParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let init = self.init().mcp;
        let local = lock(&self.mcp.local);
        let observed = lock(&self.mcp.observed);
        let entry = |id: &str, source, label, launch: &DeviceServer, enabled: bool| {
            let seen = observed.get(id).filter(|_| enabled);
            let state = seen.map_or(
                if enabled {
                    McpState::Connecting
                } else {
                    McpState::Off
                },
                |seen| seen.state,
            );
            McpServer {
                id: id.to_owned(),
                source,
                label,
                command: (!launch.command.is_empty()).then(|| launch.command.clone()),
                url: launch.url.clone(),
                args: launch.args.clone(),
                env: launch.env.clone(),
                secrets: Some(secrets_of(&local.file, id)).filter(|names| !names.is_empty()),
                enabled,
                state,
                tools: seen.and_then(|s| s.tools),
                error: observed.get(id).and_then(|s| s.error.clone()),
            }
        };
        let mut servers = Vec::new();
        for (id, server) in &init {
            let launch = DeviceServer {
                label: None,
                url: None,
                command: server.command.clone(),
                args: server.args.clone().unwrap_or_default(),
                env: server.env.clone().unwrap_or_default(),
                enabled: true,
            };
            let enabled = !local.file.off.contains(id);
            servers.push(entry(id, McpSource::Init, None, &launch, enabled));
        }
        for (id, server) in local
            .file
            .servers
            .iter()
            .filter(|(id, _)| !init.contains_key(*id))
        {
            let label = server.label.clone();
            servers.push(entry(id, McpSource::Device, label, server, server.enabled));
        }
        servers.sort_by(|a, b| a.id.cmp(&b.id));
        let revision = local.file.revision;
        json(McpListResult { revision, servers })
    }

    pub(crate) fn mcp_save(&self, caller: &str, params: McpSaveParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        valid_id(&params.id)?;
        if self.init().mcp.contains_key(&params.id) {
            let why = format!("init.yaml defines {}: edit it there", params.id);
            return Err(error(ErrorCode::InvalidValue, why));
        }
        let command = params.command.unwrap_or_default();
        let url = params.url.filter(|url| !url.trim().is_empty());
        if command.trim().is_empty() == url.is_none() {
            let why = "a server needs a command or a local url, not both".to_owned();
            return Err(error(ErrorCode::InvalidValue, why));
        }
        if url
            .as_deref()
            .is_some_and(|url| mcp_loopback(url).is_none())
        {
            let why =
                "a url is plain http on 127.0.0.1 or localhost, without credentials".to_owned();
            return Err(error(ErrorCode::InvalidValue, why));
        }
        let mut local = lock(&self.mcp.local);
        if params.revision.is_some_and(|r| r != local.file.revision) {
            let why = "the servers changed since they were listed; list them again".to_owned();
            return Err(error(ErrorCode::InvalidValue, why));
        }
        let before = local.file.servers.get(&params.id).cloned();
        let server = DeviceServer {
            label: params.label.filter(|l| !l.trim().is_empty()),
            command,
            url,
            args: params.args.unwrap_or_default(),
            env: params.env.unwrap_or_default(),
            enabled: before.as_ref().is_some_and(|b| b.enabled),
        };
        if before.as_ref() == Some(&server) {
            return json(McpSaveResult {
                revision: local.file.revision,
            });
        }
        let relaunch = before.is_none_or(|b| !b.same_launch(&server));
        // A status belongs to one launch. Keep it for a rename, but never show
        // the old command's tools or approval outcome for its replacement.
        if relaunch {
            lock(&self.mcp.observed).remove(&params.id);
        }
        local.file.servers.insert(params.id.clone(), server);
        local.commit();
        let revision = local.file.revision;
        drop(local);
        self.mcp_changed(&params.id, relaunch);
        json(McpSaveResult { revision })
    }

    pub(crate) fn mcp_set_enabled(&self, caller: &str, params: McpSetEnabledParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let McpSetEnabledParams { id, enabled, .. } = params;
        let in_init = self.init().mcp.contains_key(&id);
        let mut local = lock(&self.mcp.local);
        let changed = if in_init {
            if enabled {
                local.file.off.remove(&id)
            } else {
                local.file.off.insert(id.clone())
            }
        } else {
            let Some(server) = local.file.servers.get_mut(&id) else {
                return Err(error(ErrorCode::NotFound, format!("no MCP server {id}")));
            };
            let changed = server.enabled != enabled;
            server.enabled = enabled;
            changed
        };
        if changed {
            local.commit();
        }
        let revision = local.file.revision;
        drop(local);
        if changed {
            if !enabled {
                lock(&self.mcp.observed).remove(&id);
            }
            self.mcp_changed(&id, true);
        }
        json(McpSetEnabledResult { revision })
    }

    pub(crate) fn mcp_remove(&self, caller: &str, params: McpRemoveParams) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let id = params.id;
        if self.init().mcp.contains_key(&id) {
            let why = format!("init.yaml defines {id}: turn it off here, or edit init.yaml");
            return Err(error(ErrorCode::InvalidValue, why));
        }
        let mut local = lock(&self.mcp.local);
        if local.file.servers.remove(&id).is_none() {
            return Err(error(ErrorCode::NotFound, format!("no MCP server {id}")));
        }
        local.file.tools_off.remove(&id);
        local.file.secret_stamps.remove(&id);
        let secrets = local.file.secrets.remove(&id).unwrap_or_default();
        local.commit();
        let revision = local.file.revision;
        drop(local);
        lock(&self.mcp.observed).remove(&id);
        self.mcp_forget_secrets(&id, &secrets);
        self.mcp_changed(&id, true);
        json(McpRemoveResult { revision })
    }
}
