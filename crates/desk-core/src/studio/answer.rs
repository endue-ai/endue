//! An endue AI agent's question in its window (ADR 0729): the card a run stops on, as the bridge
//! carries it (`StudioQuestion`, on a needsInput event and on the message that asked), and the
//! person's answer to it (`studio.chat.answer`). Like a send, an answer comes only from the shell,
//! as the person's own act in the window, so it asks nothing; the run it resumes is followed as
//! `studio.chat.event`.

use desk_bridge::{
    StudioChatAnswerParams, StudioChatAnswerResult, StudioQuestion, StudioQuestionAnswered,
    StudioQuestionKind, StudioQuestionOption, StudioQuestionPlan, StudioQuestionPlanLine,
    StudioQuestionStep, StudioStepAnswer,
};
use desk_platform::{
    ChatConversation, Question, QuestionAnswer, QuestionKind, QuestionOption, StepAnswer,
};

use super::spaces::id_of;
use super::thread::{follow, message_id_of, shell_only};
use crate::core_studio::invalid;
use crate::handler::{Answer, Core, json};

/// The most steps one answer names, and values one choice of several carries.
const MAX_STEPS: usize = 20;
const MAX_VALUES: usize = 50;

fn option(o: QuestionOption) -> StudioQuestionOption {
    StudioQuestionOption {
        value: o.value,
        label: o.label,
        description: o.description,
    }
}

fn step_answer(s: StepAnswer) -> StudioStepAnswer {
    StudioStepAnswer {
        step_id: s.step_id,
        selected: s.selected,
        selected_values: (!s.selected_values.is_empty()).then_some(s.selected_values),
    }
}

/// The card a question shows, as the bridge carries it.
pub(crate) fn question(q: Question) -> StudioQuestion {
    StudioQuestion {
        correlation_id: q.correlation_id,
        kind: match q.kind {
            QuestionKind::Choice => StudioQuestionKind::Choice,
            QuestionKind::Text => StudioQuestionKind::Text,
            QuestionKind::Approval => StudioQuestionKind::Approval,
            QuestionKind::Plan => StudioQuestionKind::Plan,
            QuestionKind::Elsewhere => StudioQuestionKind::Elsewhere,
        },
        text: q.text,
        why: q.why,
        placeholder: q.placeholder,
        options: q.options.into_iter().map(option).collect(),
        recommended: q.recommended,
        multi: q.multi,
        steps: (!q.steps.is_empty()).then(|| {
            q.steps
                .into_iter()
                .map(|s| StudioQuestionStep {
                    id: s.id,
                    text: s.text,
                    options: s.options.into_iter().map(option).collect(),
                    recommended: s.recommended,
                    multi: s.multi,
                })
                .collect()
        }),
        approve: q.approve,
        safe: q.safe,
        always: q.always,
        plan: q.plan.map(|p| StudioQuestionPlan {
            goal: p.goal,
            steps: p
                .steps
                .into_iter()
                .map(|l| StudioQuestionPlanLine {
                    title: l.title,
                    detail: l.detail,
                })
                .collect(),
            note: p.note,
        }),
        answered: q.answered.map(|a| StudioQuestionAnswered {
            selected: a.selected,
            selected_values: (!a.selected_values.is_empty()).then_some(a.selected_values),
            selections: (!a.selections.is_empty())
                .then(|| a.selections.into_iter().map(step_answer).collect()),
            typed: a.typed,
            at: a.at,
        }),
    }
}

fn values(values: Vec<String>) -> Result<Vec<String>, desk_bridge::BridgeError> {
    if values.is_empty()
        || values.len() > MAX_VALUES
        || values
            .iter()
            .any(|v| v.is_empty() || v.chars().count() > 500)
    {
        return Err(invalid("Choose 1 to 50 values of at most 500 characters."));
    }
    Ok(values)
}

fn selected(text: String) -> Result<String, desk_bridge::BridgeError> {
    if text.trim().is_empty() || text.chars().count() > 8000 {
        return Err(invalid("Write an answer of 1 to 8000 characters."));
    }
    Ok(text)
}

/// The answer the platform takes: exactly one of a value, values or steps.
fn answer_of(params: &StudioChatAnswerParams) -> Result<QuestionAnswer, desk_bridge::BridgeError> {
    let correlation = params.correlation_id.clone();
    if !valid_correlation(&correlation) {
        return Err(invalid("Choose the question to answer."));
    }
    let mut answer = QuestionAnswer {
        correlation_id: correlation,
        selected: None,
        selected_values: Vec::new(),
        selections: Vec::new(),
        always: params.always == Some(true),
    };
    match (
        params.selected.clone(),
        params.selected_values.clone(),
        params.selections.clone(),
    ) {
        (Some(text), None, None) => answer.selected = Some(selected(text)?),
        (None, Some(chosen), None) => answer.selected_values = values(chosen)?,
        (None, None, Some(steps)) if (1..=MAX_STEPS).contains(&steps.len()) => {
            for step in steps {
                if step.step_id.is_empty() || step.step_id.chars().count() > 128 {
                    return Err(invalid("Name each step's id."));
                }
                answer
                    .selections
                    .push(match (step.selected, step.selected_values) {
                        (Some(text), None) => StepAnswer {
                            step_id: step.step_id,
                            selected: Some(selected(text)?),
                            selected_values: Vec::new(),
                        },
                        (None, Some(chosen)) => StepAnswer {
                            step_id: step.step_id,
                            selected: None,
                            selected_values: values(chosen)?,
                        },
                        _ => return Err(invalid("Answer each step with a value or values.")),
                    });
            }
        }
        _ => {
            return Err(invalid(
                "Answer with one of selected, selectedValues or selections.",
            ));
        }
    }
    if answer.always && answer.selected.is_none() {
        return Err(invalid("Only an approval's go-ahead can be kept."));
    }
    Ok(answer)
}

/// A correlation id: letters, digits, `_ . : -`, 1 to 128, as endue AI writes them.
fn valid_correlation(id: &str) -> bool {
    id.len() <= 128
        && id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
}

impl Core {
    pub(crate) fn studio_chat_answer(
        &self,
        caller: &str,
        params: StudioChatAnswerParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent_id = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let conversation_id =
            id_of(&params.conversation_id).ok_or_else(|| invalid("Choose a conversation ID."))?;
        let message = message_id_of(&params.message_id)?;
        let answer = answer_of(&params)?;
        let platform = self.platform_for(caller, params.scope)?;
        let conversation = ChatConversation {
            id: conversation_id.clone(),
            agent_id,
        };
        follow(self, caller, conversation, move |conversation, on| {
            let _ = platform.answer_turn(conversation, &answer, &message, on);
        })?;
        json(StudioChatAnswerResult { conversation_id })
    }
}
