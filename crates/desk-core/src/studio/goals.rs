//! An agent drafted from a goal (ADR 0749), for the Agents app's New agent, as endue.ai's Create
//! page drafts one: whether endue AI offers goal drafts and the person's recent ones
//! (`studio.goals.jobs`), a draft queued (`.draft`), followed (`.job`), canceled (`.cancel`) or
//! marked shown (`.ack`), and the drafted agent read (`.definition`) and approved, which makes it,
//! or declined (`.decide`). A draft or an agent endue AI answers in a shape the bridge cannot carry
//! is refused rather than passed on.

use desk_bridge::{
    StudioGoalAutonomy, StudioGoalConnection, StudioGoalDefinition, StudioGoalDefinitionParams,
    StudioGoalDefinitionStatus, StudioGoalFailure, StudioGoalJob, StudioGoalJobError,
    StudioGoalJobParams, StudioGoalJobResult, StudioGoalJobStatus, StudioGoalLanguage,
    StudioGoalRefusal, StudioGoalSkill, StudioGoalsDecideParams, StudioGoalsDefinitionResult,
    StudioGoalsDraftParams, StudioGoalsDraftResult, StudioGoalsJobsParams, StudioGoalsJobsResult,
};
use desk_platform::{GoalDefinition, GoalDraft, GoalJob};

use super::map::cut;
use super::spaces::id_of;
use crate::core_studio::{failed, invalid, words};
use crate::handler::{Answer, Core, json};

const fn status(s: &str) -> Option<StudioGoalJobStatus> {
    Some(match s.as_bytes() {
        b"queued" => StudioGoalJobStatus::Queued,
        b"working" => StudioGoalJobStatus::Working,
        b"done" => StudioGoalJobStatus::Done,
        b"failed" => StudioGoalJobStatus::Failed,
        b"canceled" => StudioGoalJobStatus::Canceled,
        _ => return None,
    })
}

fn failure(code: &str) -> StudioGoalFailure {
    match code {
        "limit" => StudioGoalFailure::Limit,
        "invalid" => StudioGoalFailure::Invalid,
        "expired" => StudioGoalFailure::Expired,
        _ => StudioGoalFailure::Unavailable,
    }
}

/// A draft as the bridge carries it; None for one it cannot.
pub(crate) fn job(j: GoalJob) -> Option<StudioGoalJob> {
    let id = id_of(&j.job_id)?;
    let status = status(&j.status)?;
    Some(StudioGoalJob {
        id,
        goal: cut(&j.goal, 2000),
        step: j
            .step
            .filter(|s| (1..=3).contains(s) && status == StudioGoalJobStatus::Working)
            .map(u64::from),
        status,
        ahead: u64::from(j.ahead),
        definition_id: j.goal_definition_id.as_deref().and_then(id_of),
        error: j.error.map(|e| StudioGoalJobError {
            code: failure(&e.code),
            resets_at: e.resets_at.filter(|at| !at.is_empty()),
        }),
        retry_of: j.retry_of.as_deref().and_then(id_of),
        created_at: Some(j.created_at).filter(|at| !at.is_empty()),
        seen: j.seen,
    })
}

fn definition(d: GoalDefinition) -> Option<StudioGoalDefinition> {
    let id = id_of(&d.goal_definition_id)?;
    let status = match d.status.as_str() {
        "draft" => StudioGoalDefinitionStatus::Draft,
        "approved" => StudioGoalDefinitionStatus::Approved,
        "declined" => StudioGoalDefinitionStatus::Declined,
        _ => return None,
    };
    let text = |s: &str, max: usize| Some(cut(s.trim(), max)).filter(|s| !s.is_empty());
    let spec = d.spec;
    Some(StudioGoalDefinition {
        id,
        goal: cut(&d.goal, 2000),
        status,
        agent_id: d.agent_id.as_deref().and_then(id_of),
        expires_at: d.expires_at.filter(|at| !at.is_empty()),
        name: cut(spec.name.trim(), 100),
        description: text(&spec.description, 2000),
        role: cut(spec.role.trim(), 2000),
        instructions: cut(&spec.instructions, 20_000),
        language: match spec.language.as_str() {
            "ko" => Some(StudioGoalLanguage::Ko),
            "en" => Some(StudioGoalLanguage::En),
            _ => None,
        },
        tool_groups: spec
            .tool_groups
            .iter()
            .filter_map(|g| text(g, 64))
            .take(32)
            .collect(),
        skills: d
            .skills
            .into_iter()
            .filter_map(|s| {
                Some(StudioGoalSkill {
                    name: text(&s.name, 200)?,
                    description: text(&s.description, 2000),
                    version: text(&s.version, 64),
                })
            })
            .take(64)
            .collect(),
        connections: d
            .connections
            .into_iter()
            .filter_map(|c| {
                Some(StudioGoalConnection {
                    id: text(&c.id, 128)?,
                    name: cut(c.name.trim(), 200),
                    r#type: text(&c.kind, 64),
                })
            })
            .take(64)
            .collect(),
        autonomy: spec.autonomy.map(|a| StudioGoalAutonomy {
            objective: text(&a.objective, 2000),
            max_children: u64::from(a.max_children),
            minimum_interval_minutes: u64::from(a.minimum_interval_minutes),
        }),
    })
}

fn unshown() -> desk_bridge::BridgeError {
    invalid("endue AI answered a goal draft the desk cannot show.")
}

impl Core {
    pub(crate) fn studio_goals_jobs(&self, caller: &str, params: StudioGoalsJobsParams) -> Answer {
        let platform = self.platform_for(caller, params.scope)?;
        let read = platform.goal_jobs().map_err(failed)?;
        json(StudioGoalsJobsResult {
            offered: read.is_some(),
            jobs: read
                .unwrap_or_default()
                .into_iter()
                .filter_map(job)
                .take(50)
                .collect(),
        })
    }

    pub(crate) fn studio_goals_draft(
        &self,
        caller: &str,
        params: StudioGoalsDraftParams,
    ) -> Answer {
        let goal = words(&params.goal, "goal", 2000)?;
        let locale = match params.language {
            StudioGoalLanguage::Ko => "ko",
            StudioGoalLanguage::En => "en",
        };
        let retry = match params.retry_of.as_deref() {
            Some(of) => Some(id_of(of).ok_or_else(|| invalid("Choose a draft."))?),
            None => None,
        };
        let platform = self.platform_for(caller, params.scope)?;
        let drafted = platform
            .draft_goal(&goal, locale, retry.as_deref())
            .map_err(failed)?;
        json(match drafted {
            GoalDraft::Queued(j) => StudioGoalsDraftResult {
                job: Some(job(j).ok_or_else(unshown)?),
                refused: None,
            },
            GoalDraft::QueueFull => StudioGoalsDraftResult {
                job: None,
                refused: Some(StudioGoalRefusal::QueueFull),
            },
            GoalDraft::RateLimited => StudioGoalsDraftResult {
                job: None,
                refused: Some(StudioGoalRefusal::RateLimited),
            },
        })
    }

    /// Read, cancel or mark shown one draft.
    pub(crate) fn studio_goals_job(
        &self,
        caller: &str,
        params: StudioGoalJobParams,
        act: GoalAct,
    ) -> Answer {
        let id = id_of(&params.job_id).ok_or_else(|| invalid("Choose a draft."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let read = match act {
            GoalAct::Read => platform.goal_job(&id),
            GoalAct::Cancel => platform.cancel_goal_job(&id),
            GoalAct::Ack => platform.ack_goal_job(&id),
        }
        .map_err(failed)?;
        json(StudioGoalJobResult {
            job: job(read).ok_or_else(unshown)?,
        })
    }

    pub(crate) fn studio_goals_definition(
        &self,
        caller: &str,
        params: StudioGoalDefinitionParams,
    ) -> Answer {
        let id = id_of(&params.definition_id).ok_or_else(|| invalid("Choose a draft."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let read = platform.goal_definition(&id).map_err(failed)?;
        json(StudioGoalsDefinitionResult {
            definition: definition(read).ok_or_else(unshown)?,
        })
    }

    pub(crate) fn studio_goals_decide(
        &self,
        caller: &str,
        params: StudioGoalsDecideParams,
    ) -> Answer {
        let id = id_of(&params.definition_id).ok_or_else(|| invalid("Choose a draft."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let decided = platform.decide_goal(&id, params.approve).map_err(failed)?;
        json(StudioGoalsDefinitionResult {
            definition: definition(decided).ok_or_else(unshown)?,
        })
    }
}

/// What `studio_goals_job` does with the draft.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GoalAct {
    Read,
    Cancel,
    Ack,
}
