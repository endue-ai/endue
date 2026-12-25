//! agents.accounts, agents.accounts.label and agents.usage (#863): each program's accounts on
//! this computer and the tokens their sessions used, counted by `local_agents::usage`. The first
//! call starts the count; agents.usage.changed tells the holders of agents:manage and the callers
//! that subscribed to it which accounts moved.

use std::collections::HashMap;
use std::sync::Arc;

use desk_bridge::{
    AgentsAccountsLabelParams, AgentsAccountsLabelResult, AgentsAccountsParams,
    AgentsAccountsResult, AgentsUsageChangedData, AgentsUsageChangedEvent, AgentsUsageParams,
    AgentsUsageResult, BridgeEvent, ErrorCode, EventName, LocalAgentId, UsageAccountRef,
    UsageGroupBy, UsageRow,
};

use super::manage;
use crate::handler::{Answer, Core, error, json};
use crate::local_agents::LocalAgents;
use crate::local_agents::usage::{Ask, Kind, span};

impl Core {
    /// Let the count of agents.usage and agents.limits tell who listens when it moves, once the
    /// core is shared.
    pub fn start_local_agents(self: &Arc<Self>) {
        let Some(agents) = &self.local_agents else {
            return;
        };
        let core = Arc::downgrade(self);
        agents.usage.on_change(Arc::new(move |kind, moved| {
            let Some(core) = core.upgrade() else {
                return;
            };
            match kind {
                Kind::Usage => core.agents_usage_changed(&moved),
                Kind::Limits => core.agents_limits_changed(&moved),
            }
        }));
    }

    pub(crate) fn agents_accounts(&self, caller: &str, params: AgentsAccountsParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        agents.count();
        let accounts = agents
            .accounts()
            .into_iter()
            .filter(|a| params.agent.is_none_or(|agent| a.agent == agent))
            .collect();
        json(AgentsAccountsResult { accounts })
    }

    pub(crate) fn agents_accounts_label(
        &self,
        caller: &str,
        params: AgentsAccountsLabelParams,
    ) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let agent = params.agent;
        let known = agents.home_of(agent).is_dir() && agents.account_id(agent) == params.account;
        if !known {
            let why = format!("{} has no account {}", agent_label(agent), params.account);
            return Err(error(ErrorCode::NotFound, why));
        }
        let label = params
            .label
            .map(|l| l.trim().to_owned())
            .filter(|l| !l.is_empty());
        agents
            .set_label(agent, &params.account, label)
            .map_err(|e| error(ErrorCode::Internal, format!("the label was not kept: {e}")))?;
        json(AgentsAccountsLabelResult {
            account: agents.account(agent),
        })
    }

    pub(crate) fn agents_usage(&self, caller: &str, params: AgentsUsageParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let span =
            span(&params.from, &params.to).map_err(|why| error(ErrorCode::InvalidParams, why))?;
        let accounts: Vec<(LocalAgentId, String)> = [LocalAgentId::Claude, LocalAgentId::Codex]
            .into_iter()
            .filter(|a| params.agent.is_none_or(|agent| agent == *a))
            .map(|a| (a, agents.account_id(a)))
            .filter(|(_, id)| params.account.as_ref().is_none_or(|want| want == id))
            .collect();
        agents.count();
        let ask = Ask {
            span,
            group: params.group_by,
            agents: accounts,
        };
        let (mut rows, complete, through) = agents.usage.answer(&ask);
        if params.group_by == UsageGroupBy::Session {
            name_sessions(agents, &mut rows);
        }
        json(AgentsUsageResult {
            rows,
            complete,
            counted_through: through
                .and_then(|t| u64::try_from(t).ok())
                .map(crate::time::rfc3339),
        })
    }

    /// Send agents.usage.changed naming the accounts of `moved`.
    pub(crate) fn agents_usage_changed(&self, moved: &[LocalAgentId]) {
        let Some(agents) = &self.local_agents else {
            return;
        };
        let accounts: Vec<UsageAccountRef> = moved
            .iter()
            .map(|agent| UsageAccountRef {
                agent: *agent,
                account: agents.account_id(*agent),
            })
            .collect();
        if accounts.is_empty() {
            return;
        }
        let to = self.recipients(EventName::AgentsUsageChanged, self.holders(&manage()));
        let event = AgentsUsageChangedEvent {
            event: Default::default(),
            data: AgentsUsageChangedData { accounts },
        };
        self.events()
            .publish_to(to, BridgeEvent::AgentsUsageChanged(event));
    }
}

fn agent_label(agent: LocalAgentId) -> &'static str {
    crate::local_agents::agent_name(agent)
}

/// Give session rows the session's title, folder, branch and last model, as agents.sessions has
/// them.
fn name_sessions(agents: &LocalAgents, rows: &mut [UsageRow]) {
    let mut sessions = HashMap::new();
    for agent in [LocalAgentId::Claude, LocalAgentId::Codex] {
        if !rows.iter().any(|r| r.agent == agent) {
            continue;
        }
        for found in agents.scan(agent) {
            sessions.insert((agent, found.session.id.clone()), found.session);
        }
    }
    for row in rows {
        let Some(id) = &row.session else { continue };
        let Some(session) = sessions.get(&(row.agent, id.clone())) else {
            continue;
        };
        row.title = Some(session.title.clone());
        row.project = session.cwd.clone().filter(|c| !c.is_empty());
        row.branch.clone_from(&session.branch);
        row.model = session.model.clone().filter(|m| !m.is_empty());
    }
}
