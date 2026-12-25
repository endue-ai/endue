//! An agent drafted from a goal (ADR 0749), as endue.ai's Create page drafts one: a draft queued
//! for a goal in Korean or English, followed until Eris has made it, canceled, or marked as shown;
//! the drafted agent read for review, then approved (which makes the agent) or declined. Every path
//! answers 404 GOAL_DEFINITION_DISABLED while endue AI has goal drafts off: `goal_jobs` reads that
//! as none offered.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::http::encode;
use crate::wire::nullable;
use crate::{ErrorKind, Platform, PlatformError, Result};

const BASE: &str = "/api/v1/ai/goal-definitions";
/// The code endue AI answers every goal path with while goal drafts are off.
const OFF: &str = "GOAL_DEFINITION_DISABLED";
/// The longest goal endue AI drafts for, in characters.
pub const GOAL_MAX: usize = 2000;

/// Why a draft failed.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GoalJobError {
    pub code: String,
    #[serde(default)]
    pub resets_at: Option<String>,
}

/// One draft of an agent for a goal, and how it stands.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GoalJob {
    pub job_id: String,
    #[serde(default, deserialize_with = "nullable")]
    pub goal: String,
    pub status: String,
    #[serde(default)]
    pub step: Option<u8>,
    #[serde(default)]
    pub ahead: u32,
    #[serde(default)]
    pub goal_definition_id: Option<String>,
    #[serde(default)]
    pub error: Option<GoalJobError>,
    #[serde(default)]
    pub retry_of: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub created_at: String,
    #[serde(default)]
    pub seen: bool,
}

/// What asking for a draft came to: the draft, or why endue AI would not queue another now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GoalDraft {
    Queued(GoalJob),
    /// Three drafts already wait or run.
    QueueFull,
    /// Too many drafts in a short time.
    RateLimited,
}

/// How often the drafted agent may act on its own.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct Autonomy {
    #[serde(default, deserialize_with = "nullable")]
    pub objective: String,
    #[serde(default)]
    pub max_children: u32,
    #[serde(default)]
    pub minimum_interval_minutes: u32,
}

/// The agent a draft proposes.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GoalSpec {
    #[serde(default, deserialize_with = "nullable")]
    pub name: String,
    #[serde(default, deserialize_with = "nullable")]
    pub description: String,
    #[serde(default, deserialize_with = "nullable")]
    pub role: String,
    #[serde(default, deserialize_with = "nullable")]
    pub instructions: String,
    #[serde(default, deserialize_with = "nullable")]
    pub language: String,
    #[serde(default, deserialize_with = "nullable")]
    pub tool_groups: Vec<String>,
    #[serde(default)]
    pub autonomy: Option<Autonomy>,
}

/// A skill or a connection a draft names.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GoalPart {
    #[serde(default, deserialize_with = "nullable")]
    pub id: String,
    #[serde(default, deserialize_with = "nullable")]
    pub name: String,
    #[serde(default, deserialize_with = "nullable")]
    pub description: String,
    #[serde(default, rename = "type", deserialize_with = "nullable")]
    pub kind: String,
    #[serde(default, deserialize_with = "nullable")]
    pub version: String,
}

/// An agent drafted for a goal.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GoalDefinition {
    pub goal_definition_id: String,
    #[serde(default, deserialize_with = "nullable")]
    pub goal: String,
    pub status: String,
    #[serde(default)]
    pub agent_id: Option<String>,
    #[serde(default)]
    pub expires_at: Option<String>,
    pub spec: GoalSpec,
    #[serde(default, deserialize_with = "nullable")]
    pub skills: Vec<GoalPart>,
    #[serde(default, deserialize_with = "nullable")]
    pub connections: Vec<GoalPart>,
}

fn job(id: &str, action: Option<&str>) -> String {
    let path = format!("{BASE}/jobs/{}", encode(id));
    action.map_or(path.clone(), |a| format!("{path}/{a}"))
}

impl Platform {
    /// The person's recent drafts, or None while endue AI has goal drafts off.
    pub fn goal_jobs(&self) -> Result<Option<Vec<GoalJob>>> {
        match self.read(Method::Get, &format!("{BASE}/jobs"), None, "goal drafts") {
            Ok(jobs) => Ok(Some(jobs)),
            Err(e) if e.code.as_deref() == Some(OFF) => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Queue a draft of an agent for `goal`, in `locale` (ko or en), retrying `retry_of`.
    pub fn draft_goal(
        &self,
        goal: &str,
        locale: &str,
        retry_of: Option<&str>,
    ) -> Result<GoalDraft> {
        let goal = goal.trim();
        if goal.is_empty() || goal.chars().count() > GOAL_MAX {
            let why = format!("A goal has 1 to {GOAL_MAX} characters");
            return Err(PlatformError::new(ErrorKind::Invalid, why));
        }
        let locale = if locale == "ko" { "ko" } else { "en" };
        let mut body = json!({ "goal": goal, "locale": locale });
        if let Some(of) = retry_of {
            body["retry_of"] = json!(of);
        }
        match self.read(
            Method::Post,
            &format!("{BASE}/jobs"),
            Some(&body),
            "the draft",
        ) {
            Ok(job) => Ok(GoalDraft::Queued(job)),
            Err(e) if e.code.as_deref() == Some("GOAL_DRAFT_QUEUE_FULL") => {
                Ok(GoalDraft::QueueFull)
            }
            Err(e) if e.code.as_deref() == Some("GOAL_DRAFT_RATE_LIMITED") => {
                Ok(GoalDraft::RateLimited)
            }
            Err(e) => Err(e),
        }
    }

    /// How draft `id` stands.
    pub fn goal_job(&self, id: &str) -> Result<GoalJob> {
        self.read(Method::Get, &job(id, None), None, "the draft")
    }

    /// Cancel draft `id`; what it made is dropped.
    pub fn cancel_goal_job(&self, id: &str) -> Result<GoalJob> {
        self.read(
            Method::Post,
            &job(id, Some("cancel")),
            Some(&json!({})),
            "the draft",
        )
    }

    /// Say draft `id`'s result was shown.
    pub fn ack_goal_job(&self, id: &str) -> Result<GoalJob> {
        self.read(
            Method::Post,
            &job(id, Some("ack")),
            Some(&json!({})),
            "the draft",
        )
    }

    /// The agent drafted as definition `id`.
    pub fn goal_definition(&self, id: &str) -> Result<GoalDefinition> {
        let path = format!("{BASE}/{}", encode(id));
        self.read(Method::Get, &path, None, "the drafted agent")
    }

    /// Approve definition `id`, which makes the agent, or decline it.
    pub fn decide_goal(&self, id: &str, approve: bool) -> Result<GoalDefinition> {
        let action = if approve { "approve" } else { "decline" };
        let path = format!("{BASE}/{}/{action}", encode(id));
        let body: Value = json!({});
        self.read(Method::Post, &path, Some(&body), "the drafted agent")
    }
}
