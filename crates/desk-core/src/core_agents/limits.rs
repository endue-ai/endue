//! agents.limits and the reporter's calls (#864): each account's limit windows from
//! `local_agents::limits`, stale or not on the core's clock, and the reporter planned, installed
//! and removed. The settings file is written through the core's own write, which keeps the bytes it
//! replaces (ADR 0076). agents.limits.changed tells the holders of agents:manage and the callers
//! that subscribed to it which accounts' windows moved.

use std::time::UNIX_EPOCH;

use desk_bridge::{
    AgentsLimitsChangedData, AgentsLimitsChangedEvent, AgentsLimitsParams, AgentsLimitsResult,
    AgentsReporterInstallParams, AgentsReporterInstallResult, AgentsReporterParams,
    AgentsReporterPlanResult, AgentsReporterRemoveResult, BridgeError, BridgeEvent, ErrorCode,
    EventName, LocalAgentId, UsageAccountRef,
};

use super::manage;
use crate::handler::{Answer, Core, error, io_error, json};
use crate::local_agents::limits::reporter::Refusal;

fn refusal(why: Refusal) -> BridgeError {
    match why {
        Refusal::Unsupported(why) => error(ErrorCode::Unsupported, why),
        Refusal::NotFound(why) => error(ErrorCode::NotFound, why),
        Refusal::Changed => error(
            ErrorCode::InvalidParams,
            "the settings file is not what was reviewed: ask for the plan again".to_owned(),
        ),
        Refusal::Unreadable(why) => error(ErrorCode::InvalidValue, why),
        Refusal::Io(why) => io_error(why),
    }
}

impl Core {
    /// The core's clock in seconds.
    fn now_secs(&self) -> i64 {
        let since = self
            .clock
            .now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default();
        i64::try_from(since.as_secs()).unwrap_or(i64::MAX)
    }

    pub(crate) fn agents_limits(&self, caller: &str, params: AgentsLimitsParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        agents.count();
        agents.usage.read_reports();
        let limits = agents
            .limits(self.now_secs())
            .into_iter()
            .filter(|a| params.agent.is_none_or(|agent| a.agent == agent))
            .filter(|a| params.account.as_ref().is_none_or(|id| &a.account == id))
            .collect();
        json(AgentsLimitsResult { limits })
    }

    pub(crate) fn agents_reporter_plan(
        &self,
        caller: &str,
        params: AgentsReporterParams,
    ) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let unsupported = AgentsReporterPlanResult {
            supported: false,
            installed: false,
            path: None,
            exists: None,
            before: None,
            after: None,
        };
        let plan = match agents.reporter_plan(params.agent, &params.account) {
            Ok(plan) => plan,
            Err(Refusal::Unsupported(_)) => return json(unsupported),
            Err(why) => return Err(refusal(why)),
        };
        json(AgentsReporterPlanResult {
            supported: true,
            installed: plan.installed,
            path: Some(plan.path.to_string_lossy().into_owned()),
            exists: Some(plan.exists),
            before: Some(plan.before),
            after: Some(plan.after),
        })
    }

    pub(crate) fn agents_reporter_install(
        &self,
        caller: &str,
        params: AgentsReporterInstallParams,
    ) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let change = agents
            .reporter_install(params.agent, &params.account, &params.before)
            .map_err(refusal)?;
        let Some(change) = change else {
            let plan = agents
                .reporter_plan(params.agent, &params.account)
                .map_err(refusal)?;
            return json(AgentsReporterInstallResult {
                installed: true,
                path: plan.path.to_string_lossy().into_owned(),
                version: None,
            });
        };
        agents.reporter_prepare(&change).map_err(io_error)?;
        let after = change.after.clone().unwrap_or_default();
        let (_, version) = self.write_keeping(caller, &change.path, after.as_bytes(), true)?;
        agents.count();
        json(AgentsReporterInstallResult {
            installed: true,
            path: change.path.to_string_lossy().into_owned(),
            version,
        })
    }

    pub(crate) fn agents_reporter_remove(
        &self,
        caller: &str,
        params: AgentsReporterParams,
    ) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let change = agents
            .reporter_remove(params.agent, &params.account)
            .map_err(refusal)?;
        let Some(change) = change else {
            return json(AgentsReporterRemoveResult {
                installed: false,
                path: None,
            });
        };
        match &change.after {
            Some(after) => {
                self.write_keeping(caller, &change.path, after.as_bytes(), false)?;
            }
            None => std::fs::remove_file(&change.path).map_err(io_error)?,
        }
        agents.reporter_forget();
        json(AgentsReporterRemoveResult {
            installed: false,
            path: Some(change.path.to_string_lossy().into_owned()),
        })
    }

    /// Send agents.limits.changed naming the accounts of `moved`.
    pub(crate) fn agents_limits_changed(&self, moved: &[LocalAgentId]) {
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
        let to = self.recipients(EventName::AgentsLimitsChanged, self.holders(&manage()));
        let event = AgentsLimitsChangedEvent {
            event: Default::default(),
            data: AgentsLimitsChangedData { accounts },
        };
        self.events()
            .publish_to(to, BridgeEvent::AgentsLimitsChanged(event));
    }
}
