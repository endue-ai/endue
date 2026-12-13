//! The question a run stops on, read as endue.ai's card shows it, and the person's answer sent as
//! endue.ai sends it (#1422).

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{
    ChatConversation, ChatEvent, ChatState, Platform, QuestionAnswer, QuestionKind, StepAnswer,
    Tokens,
};
use serde_json::{Value, json};

struct Token;

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some("token-1".into())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

fn frame(event: &str, data: Value) -> String {
    format!("event: {event}\ndata: {data}\n\n")
}

fn conversation(fake: &FakePlatform) -> (Platform, ChatConversation) {
    let agent = fake.state().add_agent("Fixture", "Plan the week");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let conversation = platform.new_agent_conversation(&agent).unwrap();
    (platform, conversation)
}

/// The question the run asks when its stream carries `payload`.
fn asked(payload: Value, kind: &str) -> Option<desk_platform::Question> {
    let fake = FakePlatform::start();
    let (platform, conversation) = conversation(&fake);
    fake.state().chat_stream = [
        frame("run_created", json!({ "run_id": "run_1" })),
        frame(
            "interaction",
            json!({ "run_id": "run_1", "correlation_id": "call_ask_1",
                    "interaction_type": kind, "payload": payload }),
        ),
        frame(
            "done",
            json!({ "run_id": "run_1", "stop_reason": "awaiting_choice",
                    "message": { "role": "assistant", "content": null } }),
        ),
    ]
    .concat();
    let mut seen = None;
    let turn = platform
        .stream_turn(&conversation, "Plan it", "desk_m1", &mut |e| {
            if let ChatEvent::NeedsInput { question, .. } = e {
                seen = question.map(|q| *q);
            }
        })
        .unwrap();
    assert_eq!(turn.state, ChatState::NeedsInput);
    assert_eq!(turn.question, seen);
    seen
}

#[test]
fn a_choice_carries_its_options_and_the_recommended_one() {
    let q = asked(
        json!({ "type": "choice", "message": "Which time?", "why": "So I can book it.",
                "default_selected": "14",
                "options": [{ "value": "14", "label": "2 pm", "description": "Everyone is free" },
                            { "value": "16", "label": "4 pm" }, { "label": "no value" }] }),
        "choice",
    )
    .unwrap();
    assert_eq!(q.kind, QuestionKind::Choice);
    assert_eq!(q.correlation_id, "call_ask_1");
    assert_eq!(q.text, "Which time?");
    assert_eq!(q.why.as_deref(), Some("So I can book it."));
    assert_eq!(q.options.len(), 2, "an option without a value is dropped");
    assert_eq!(
        q.options[0].description.as_deref(),
        Some("Everyone is free")
    );
    assert_eq!(q.recommended.as_deref(), Some("14"));
    assert!(!q.multi);
}

#[test]
fn an_approval_names_its_two_values_and_may_be_kept_for_the_agent() {
    let payload = json!({ "type": "choice", "message": "Send the invitation?",
        "options": [{ "value": "approve", "label": "Send" }, { "value": "cancel", "label": "Cancel" }],
        "approval": { "risk": "send", "approve_value": "approve", "safe_value": "cancel",
                      "remember_scopes": ["agent", "web"],
                      "device": { "station_id": "stn_SECRET", "device_id": "res_SECRET", "alias": "Laptop" },
                      "decision": { "reason": "REASON-SECRET" } } });
    let q = asked(payload.clone(), "choice").unwrap();
    assert_eq!(q.kind, QuestionKind::Approval);
    assert_eq!(
        (q.approve.as_deref(), q.safe.as_deref()),
        (Some("approve"), Some("cancel"))
    );
    assert!(q.always);
    let shown = format!("{q:?}");
    assert!(
        !shown.contains("SECRET"),
        "no device or judgement is read: {shown}"
    );
    let mut once = payload;
    once["approval"]["remember_scopes"] = json!(["web"]);
    assert!(!asked(once, "choice").unwrap().always);
}

#[test]
fn steps_text_and_plans_are_read_and_special_cards_go_elsewhere() {
    let steps = asked(
        json!({ "message": "How should it look?", "options": [{ "value": "a", "label": "A" }],
                "steps": [
                    { "id": "length", "message": "How long?", "default_selected": "short",
                      "options": [{ "value": "short", "label": "Short" }, { "value": "long", "label": "Long" }] },
                    { "id": "parts", "message": "Which parts?", "select_type": "multi",
                      "options": [{ "value": "sales", "label": "Sales" }] } ] }),
        "choice",
    )
    .unwrap();
    assert_eq!(steps.kind, QuestionKind::Choice);
    assert_eq!(steps.steps.len(), 2);
    assert!(steps.steps[1].multi);
    assert_eq!(steps.steps[0].recommended.as_deref(), Some("short"));

    let text = asked(
        json!({ "type": "text", "message": "What is it called?", "placeholder": "A name" }),
        "text",
    )
    .unwrap();
    assert_eq!(text.kind, QuestionKind::Text);
    assert_eq!(text.placeholder.as_deref(), Some("A name"));

    let plan = asked(
        json!({ "message": "Go ahead?", "options": [{ "value": "approve", "label": "Go" }, { "value": "reject", "label": "No" }],
                "plan": { "goal": "Tidy the folder", "note": "Nothing is deleted.",
                          "steps": [{ "title": "List the files", "tool": "drive__list" }] } }),
        "choice",
    )
    .unwrap();
    assert_eq!(plan.kind, QuestionKind::Plan);
    let lines = plan.plan.unwrap();
    assert_eq!(
        (lines.goal.as_str(), lines.steps.len()),
        ("Tidy the folder", 1)
    );

    for special in [
        json!({ "message": "Connect Notion?", "options": [{ "value": "connected", "label": "Done" }],
                "connect": { "target_kind": "connector", "provider": "notion" } }),
        json!({ "message": "Rank these", "select_type": "rank",
                "options": [{ "value": "a", "label": "A" }] }),
        json!({ "message": "Nothing to pick" }),
    ] {
        assert_eq!(
            asked(special, "choice").unwrap().kind,
            QuestionKind::Elsewhere
        );
    }
    assert!(
        asked(json!({ "options": [] }), "choice").is_none(),
        "no words, no card"
    );
}

#[test]
fn an_answer_is_sent_as_endue_ais_card_sends_it_and_the_run_goes_on() {
    let fake = FakePlatform::start();
    let (platform, conversation) = conversation(&fake);
    fake.state().chat_stream = [
        frame("run_created", json!({ "run_id": "run_2" })),
        frame(
            "done",
            json!({ "run_id": "run_2", "stop_reason": "final",
                    "message": { "role": "assistant", "content": "Booked for 2 pm." } }),
        ),
    ]
    .concat();
    let answers = [
        (
            QuestionAnswer {
                correlation_id: "call_ask_1".into(),
                selected: Some("approve".into()),
                selected_values: vec![],
                selections: vec![],
                always: true,
            },
            json!({ "correlation_id": "call_ask_1", "selected": "approve", "remember": "agent" }),
        ),
        (
            QuestionAnswer {
                correlation_id: "call_ask_1".into(),
                selected: None,
                selected_values: vec![],
                selections: vec![
                    StepAnswer {
                        step_id: "length".into(),
                        selected: Some("short".into()),
                        selected_values: vec![],
                    },
                    StepAnswer {
                        step_id: "parts".into(),
                        selected: None,
                        selected_values: vec!["sales".into(), "costs".into()],
                    },
                ],
                always: false,
            },
            json!({ "correlation_id": "call_ask_1", "selections": [
                { "step_id": "length", "selected": "short" },
                { "step_id": "parts", "selected_values": ["sales", "costs"] } ] }),
        ),
    ];
    let path = format!("/api/v1/ai/conversations/{}/runs", conversation.id);
    for (i, (answer, sent)) in answers.iter().enumerate() {
        let mut events = Vec::new();
        let turn = platform
            .answer_turn(&conversation, answer, "desk_answer_1", &mut |e| {
                events.push(e)
            })
            .unwrap();
        assert_eq!(turn.text.as_deref(), Some("Booked for 2 pm."));
        assert!(matches!(events.last(), Some(ChatEvent::Completed { .. })));
        let body = &fake.seen_at("POST", &path)[i].body;
        assert_eq!(
            body,
            &json!({ "agent_id": conversation.agent_id, "interaction_response": sent,
                     "stream": true, "client_message_id": "desk_answer_1" })
        );
    }
}

#[test]
fn a_message_carries_its_question_answered_or_waiting() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let id = {
        let mut state = fake.state();
        let agent = state.add_agent("Fixture", "Plan");
        let id = state.add_conversation(&agent, "Plan", Some("awaiting_input"), false);
        state.add_message(
            &id,
            json!({ "role": "assistant", "run_id": "run_1", "content": null,
                    "interaction": { "correlation_id": "call_1", "interaction_type": "choice",
                        "payload": { "message": "Which time?", "options": [{ "value": "14", "label": "2 pm" }] },
                        "answered": { "selected": "14", "answered_at": "2026-12-13T09:01:00Z" } } }),
        );
        state.add_message(
            &id,
            json!({ "role": "assistant", "run_id": "run_2", "content": "One more thing.",
                    "interaction": { "correlation_id": "call_2", "interaction_type": "text",
                        "payload": { "type": "text", "message": "Who should I invite?" } } }),
        );
        id
    };
    let page = platform.messages(&id, None, 20).unwrap();
    assert_eq!(page.messages.len(), 2, "a row with only a question is kept");
    let first = page.messages[0].question.as_ref().unwrap();
    assert_eq!(page.messages[0].role, desk_platform::ChatRole::Assistant);
    assert_eq!(page.messages[0].text, "");
    let answered = first.answered.as_ref().unwrap();
    assert_eq!(answered.selected.as_deref(), Some("14"));
    assert_eq!(answered.at.as_deref(), Some("2026-12-13T09:01:00Z"));
    let second = page.messages[1].question.as_ref().unwrap();
    assert_eq!(second.kind, QuestionKind::Text);
    assert!(second.answered.is_none());
}
