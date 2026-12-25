//! An endue AI agent's question in its window (ADR 0729): a run that stops on a question carries its
//! card to the shell; the person's answer from the shell resumes the run, which the shell follows;
//! no other caller may answer; the messages carry the question that stopped a run.

use super::*;

fn frame(event: &str, data: Value) -> String {
    format!("event: {event}\ndata: {data}\n\n")
}

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": "studio:manage"}));
    core
}

/// The run's steps the shell hears, up to its end or the question it stops on.
fn steps(events: &std::sync::mpsc::Receiver<desk_core::Delivery>) -> Vec<Value> {
    let mut out = Vec::new();
    loop {
        let step = wait_for(events, "studio.chat.event");
        assert!(step.is_for("desk") && !step.is_for(AGENTS), "{:?}", step.to);
        let kind = step.data()["kind"].as_str().unwrap_or_default().to_owned();
        out.push(step.data().clone());
        if matches!(
            kind.as_str(),
            "completed" | "failed" | "cancelled" | "needsInput"
        ) {
            return out;
        }
    }
}

fn answer(
    core: &Core,
    caller: &str,
    agent: &str,
    conversation: &str,
    more: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({
        "agentId": agent, "conversationId": conversation, "correlationId": "call_ask_1",
        "messageId": "desk_answer_0001", "scope": {"permission": "studio:manage"}
    });
    for (key, value) in more.as_object().unwrap() {
        params[key] = value.clone();
    }
    call(core, caller, "studio.chat.answer", params)
}

#[test]
fn a_question_reaches_the_shell_with_its_card() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-answer-card", &fake);
    let events = core.events().subscribe_addressed();
    fake.state().chat_stream = [
        frame("run_created", json!({ "run_id": "run_1" })),
        frame(
            "interaction",
            json!({ "run_id": "run_1", "correlation_id": "call_ask_1", "interaction_type": "choice",
                "payload": { "message": "Send the invitation?",
                    "options": [{ "value": "approve", "label": "Send" }, { "value": "cancel", "label": "Cancel" }],
                    "approval": { "approve_value": "approve", "safe_value": "cancel", "remember_scopes": ["agent"],
                                  "device": { "device_id": "res_SECRET" } } } }),
        ),
    ]
    .concat();
    call(
        &core,
        "desk",
        "studio.chat.send",
        json!({"agentId": agent, "text": "Invite the team", "messageId": "desk_0123456789ab",
               "scope": {"permission": "studio:manage"}}),
    )
    .unwrap();
    let steps = steps(&events);
    let asked = steps.last().unwrap();
    assert_eq!(asked["kind"], "needsInput");
    assert_eq!(asked["question"]["kind"], "approval");
    assert_eq!(asked["question"]["correlationId"], "call_ask_1");
    assert_eq!(asked["question"]["approve"], "approve");
    assert_eq!(asked["question"]["always"], true);
    assert!(!asked.to_string().contains("SECRET"), "no device crosses");
}

#[test]
fn an_answer_from_the_shell_resumes_the_run() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation =
        fake.state()
            .add_conversation(&agent, "Invite", Some("awaiting_input"), false);
    let core = shell("studio-answer-resume", &fake);
    let events = core.events().subscribe_addressed();
    let answered = answer(
        &core,
        "desk",
        &agent,
        &conversation,
        json!({"selected": "approve", "always": true}),
    )
    .unwrap();
    assert_eq!(answered["conversationId"], conversation);
    let steps = steps(&events);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    let runs = format!("/api/v1/ai/conversations/{conversation}/runs");
    let sent = &fake.seen_at("POST", &runs)[0].body;
    assert_eq!(
        sent["interaction_response"],
        json!({ "correlation_id": "call_ask_1", "selected": "approve", "remember": "agent" })
    );
    assert!(sent.get("content").is_none());
    assert!(
        named(&events, "perm.approval").is_empty(),
        "the person's own act asks nothing"
    );
}

#[test]
fn only_the_shell_answers_and_an_answer_is_one_thing() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation =
        fake.state()
            .add_conversation(&agent, "Invite", Some("awaiting_input"), false);
    let core = shell("studio-answer-refused", &fake);
    for caller in [AGENTS, "agent:eris"] {
        let refused = answer(
            &core,
            caller,
            &agent,
            &conversation,
            json!({"selected": "approve"}),
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
    for wrong in [
        json!({}),
        json!({"selected": "a", "selectedValues": ["a"]}),
        json!({"selectedValues": ["a"], "always": true}),
        json!({"selected": "a", "correlationId": "bad id"}),
    ] {
        let refused = answer(&core, "desk", &agent, &conversation, wrong.clone()).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{wrong}");
    }
    assert!(fake.seen().is_empty());
}

#[test]
fn the_messages_carry_the_question_that_stopped_a_run() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation =
        fake.state()
            .add_conversation(&agent, "Invite", Some("awaiting_input"), false);
    fake.state().add_message(
        &conversation,
        json!({ "role": "assistant", "run_id": "run_1", "content": null,
                "interaction": { "correlation_id": "call_ask_1", "interaction_type": "text",
                    "payload": { "type": "text", "message": "Who should I invite?" } } }),
    );
    let core = shell("studio-answer-messages", &fake);
    let page = call(
        &core,
        "desk",
        "studio.messages.list",
        json!({"conversationId": conversation, "scope": {"permission": "studio:manage"}}),
    )
    .unwrap();
    let message = &page["messages"][0];
    assert_eq!(message["text"], "");
    assert_eq!(message["question"]["kind"], "text");
    assert_eq!(message["question"]["text"], "Who should I invite?");
}
