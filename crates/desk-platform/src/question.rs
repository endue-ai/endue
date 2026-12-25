//! The question a run stops on for the person, as endue.ai's card shows it (specs/platform/v0
//! `InteractionPayload`), and the person's answer to it (`InteractionResponse`). Only what the
//! card shows is read: the question, why it is asked, its options' words, its steps, the
//! approval's two values and whether it may be kept for the agent, and a plan's lines. A device, a
//! tool's name or arguments, a judgement's reasons and every other field stay unread. A question
//! endue.ai draws in its own way (connect an app, a sign-in, a change to settings or a space, a
//! delegation, a proposal, a skill, a rank order) is `Elsewhere`: the person answers it there.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The longest question, reason or placeholder kept.
const MAX_TEXT: usize = 2_000;
/// The longest option label or description kept.
const MAX_LABEL: usize = 500;
/// The most options of one question or step, and the most steps.
const MAX_OPTIONS: usize = 50;
const MAX_STEPS: usize = 20;
/// The keys that make a card endue.ai draws in its own way.
const ELSEWHERE: [&str; 11] = [
    "connect",
    "skills",
    "browser_login",
    "vault_login",
    "self_config",
    "space_change",
    "delegation",
    "secretary_notice",
    "agent_proposal",
    "agent_confirm",
    "skill_import",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum QuestionKind {
    Choice,
    Text,
    Approval,
    Plan,
    /// endue.ai draws this card in its own way; the desk sends the person there.
    Elsewhere,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionOption {
    pub value: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionStep {
    pub id: String,
    pub text: String,
    pub options: Vec<QuestionOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended: Option<String>,
    #[serde(default)]
    pub multi: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanLine {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionPlan {
    pub goal: String,
    pub steps: Vec<PlanLine>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// One step's answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StepAnswer {
    pub step_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selected_values: Vec<String>,
}

/// What the person answered, and when; `typed` when they answered in the composer instead.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Answered {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selected_values: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selections: Vec<StepAnswer>,
    #[serde(default)]
    pub typed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Question {
    pub correlation_id: String,
    pub kind: QuestionKind,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(default)]
    pub options: Vec<QuestionOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended: Option<String>,
    #[serde(default)]
    pub multi: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<QuestionStep>,
    /// An approval's go-ahead and safe values.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub approve: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub safe: Option<String>,
    /// The approval may be kept for the agent ("Always allow").
    #[serde(default)]
    pub always: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<QuestionPlan>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answered: Option<Answered>,
}

/// The person's answer to one question: exactly one of a value, values or steps.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuestionAnswer {
    pub correlation_id: String,
    pub selected: Option<String>,
    pub selected_values: Vec<String>,
    pub selections: Vec<StepAnswer>,
    /// Keep an approval for the agent.
    pub always: bool,
}

impl QuestionAnswer {
    /// The `interaction_response` endue.ai's run endpoint takes.
    pub fn body(&self) -> Value {
        let mut body = json!({ "correlation_id": self.correlation_id });
        if let Some(selected) = &self.selected {
            body["selected"] = json!(selected);
        } else if !self.selected_values.is_empty() {
            body["selected_values"] = json!(self.selected_values);
        } else {
            body["selections"] = Value::Array(
                self.selections
                    .iter()
                    .map(|s| {
                        let mut step = json!({ "step_id": s.step_id });
                        if let Some(selected) = &s.selected {
                            step["selected"] = json!(selected);
                        } else {
                            step["selected_values"] = json!(s.selected_values);
                        }
                        step
                    })
                    .collect(),
            );
        }
        if self.always {
            body["remember"] = json!("agent");
        }
        body
    }
}

fn clip(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

fn words(value: &Value, max: usize) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| clip(s, max))
}

fn options(value: &Value) -> Vec<QuestionOption> {
    value
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|o| {
            Some(QuestionOption {
                value: clip(o["value"].as_str()?, MAX_LABEL),
                label: words(&o["label"], MAX_LABEL)?,
                description: words(&o["description"], MAX_LABEL),
            })
        })
        .take(MAX_OPTIONS)
        .collect()
}

fn step(value: &Value) -> Option<QuestionStep> {
    let options = options(&value["options"]);
    if options.is_empty() || value["select_type"] == "rank" {
        return None;
    }
    Some(QuestionStep {
        id: clip(value["id"].as_str().filter(|s| !s.is_empty())?, 128),
        text: words(&value["message"], MAX_TEXT)?,
        options,
        recommended: words(&value["default_selected"], MAX_LABEL),
        multi: value["select_type"] == "multi",
    })
}

fn plan(value: &Value) -> Option<QuestionPlan> {
    let steps: Vec<PlanLine> = value["steps"]
        .as_array()?
        .iter()
        .filter_map(|s| {
            Some(PlanLine {
                title: words(&s["title"], MAX_LABEL)?,
                detail: words(&s["detail"], MAX_LABEL),
            })
        })
        .take(MAX_OPTIONS)
        .collect();
    Some(QuestionPlan {
        goal: words(&value["goal"], MAX_TEXT)?,
        steps,
        note: words(&value["note"], MAX_TEXT),
    })
}

fn answered(value: &Value) -> Option<Answered> {
    if !value.is_object() {
        return None;
    }
    let strings = |v: &Value| -> Vec<String> {
        v.as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .filter_map(|s| s.as_str().map(|s| clip(s, MAX_LABEL)))
            .take(MAX_OPTIONS)
            .collect()
    };
    Some(Answered {
        selected: value["selected"].as_str().map(|s| clip(s, MAX_TEXT)),
        selected_values: strings(&value["selected_values"]),
        selections: value["selections"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
            .iter()
            .filter_map(|s| {
                Some(StepAnswer {
                    step_id: clip(s["step_id"].as_str()?, 128),
                    selected: s["selected"].as_str().map(|v| clip(v, MAX_TEXT)),
                    selected_values: strings(&s["selected_values"]),
                })
            })
            .take(MAX_STEPS)
            .collect(),
        typed: value["typed"] == true,
        at: value["answered_at"].as_str().map(|s| clip(s, 64)),
    })
}

/// A correlation id endue AI's answers can carry back: letters, digits, `_ . : -`, 1 to 128.
pub(crate) fn valid_correlation(id: &str) -> bool {
    id.len() <= 128
        && id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
}

/// The question of an `interaction` event, or of a message row's `interaction`; `None` when it has
/// no usable id or words.
pub fn question(
    correlation_id: &str,
    kind: &Value,
    payload: &Value,
    done: &Value,
) -> Option<Question> {
    if !valid_correlation(correlation_id) {
        return None;
    }
    let text = words(&payload["message"], MAX_TEXT)
        .or_else(|| words(&payload["question"], MAX_TEXT))
        .or_else(|| words(&payload["prompt"], MAX_TEXT))?;
    let options = options(&payload["options"]);
    let steps: Vec<QuestionStep> = payload["steps"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(step)
        .take(MAX_STEPS)
        .collect();
    let approval = &payload["approval"];
    let approve = words(&approval["approve_value"], MAX_LABEL);
    let safe = words(&approval["safe_value"], MAX_LABEL);
    let plan = plan(&payload["plan"]);
    let text_kind = kind == "text" || payload["type"] == "text";
    let elsewhere = ELSEWHERE.iter().any(|key| !payload[*key].is_null())
        || (payload["select_type"] == "rank" && steps.len() < 2)
        || (!text_kind && options.is_empty() && steps.len() < 2);
    let kind = if elsewhere {
        QuestionKind::Elsewhere
    } else if text_kind {
        QuestionKind::Text
    } else if approve.is_some() && safe.is_some() {
        QuestionKind::Approval
    } else if plan.is_some() {
        QuestionKind::Plan
    } else {
        QuestionKind::Choice
    };
    let always = kind == QuestionKind::Approval
        && approval["remember_scopes"]
            .as_array()
            .is_some_and(|s| s.iter().any(|v| v == "agent"));
    Some(Question {
        correlation_id: correlation_id.to_owned(),
        kind,
        text,
        why: words(&payload["why"], MAX_TEXT),
        placeholder: words(&payload["placeholder"], MAX_LABEL),
        multi: payload["select_type"] == "multi",
        recommended: words(&payload["default_selected"], MAX_LABEL),
        options,
        steps: if steps.len() >= 2 { steps } else { Vec::new() },
        approve: approve.filter(|_| kind == QuestionKind::Approval),
        safe: safe.filter(|_| kind == QuestionKind::Approval),
        always,
        plan: plan.filter(|_| kind == QuestionKind::Plan),
        answered: answered(done),
    })
}
