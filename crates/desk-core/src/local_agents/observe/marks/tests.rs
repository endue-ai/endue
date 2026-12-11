use super::*;
use serde_json::json;

fn heard(agent: LocalAgentId, lines: &[Value]) -> (Heard, Vec<Line>) {
    let mut heard = Heard::default();
    let limit = |t: &str| t.contains("limit");
    let said = lines
        .iter()
        .map(|l| hear(agent, l.to_string().as_bytes(), &mut heard, &limit))
        .collect();
    (heard, said)
}

#[test]
fn claude_codes_question_and_plan_are_open_until_answered() {
    let ask = json!({ "type": "assistant", "timestamp": "2026-11-04T10:00:00.250Z",
        "message": { "content": [{ "type": "tool_use", "id": "t1", "name": "AskUserQuestion",
        "input": { "questions": [{ "question": "Keep the old timeout?" }] } }] } });
    let (h, lines) = heard(LocalAgentId::Claude, &[ask]);
    assert_eq!(lines, [Line::Began(1_793_786_400_250)]);
    assert_eq!(
        h.open,
        [("t1".to_owned(), Open::Ask("Keep the old timeout?".into()))]
    );
    let answer = json!({ "type": "user", "timestamp": "2026-11-04T10:00:05Z",
        "message": { "content": [{ "type": "tool_result", "tool_use_id": "t1" }] } });
    let plan = json!({ "type": "assistant", "timestamp": "2026-11-04T10:00:06Z",
        "message": { "content": [{ "type": "tool_use", "id": "t2", "name": "ExitPlanMode",
        "input": { "plan": "\nMove the retry into the client\n- step" } }] } });
    let (h, _) = heard(
        LocalAgentId::Claude,
        &[json!({ "type": "summary", "summary": "x" }), answer, plan],
    );
    assert_eq!(
        h.open,
        [(
            "t2".to_owned(),
            Open::Approval("Move the retry into the client".into())
        )]
    );
    assert_eq!(h.title.as_deref(), Some("x"));
}

#[test]
fn work_after_a_quiet_minute_past_the_turns_end_begins_again() {
    let at = |t: &str| json!({ "type": "user", "timestamp": t, "message": { "content": "go" } });
    let end = json!({ "type": "system", "subtype": "turn_duration", "timestamp": "2026-11-04T10:00:10Z" });
    let (_, lines) = heard(
        LocalAgentId::Claude,
        &[
            at("2026-11-04T10:00:00Z"),
            end.clone(),
            at("2026-11-04T10:00:30Z"),
        ],
    );
    assert_eq!(lines[2], Line::Work, "within the minute it goes on");
    let (_, lines) = heard(
        LocalAgentId::Claude,
        &[at("2026-11-04T10:00:00Z"), end, at("2026-11-04T10:01:10Z")],
    );
    assert!(matches!(lines[2], Line::Began(_)));
}

#[test]
fn codex_asks_for_permission_with_an_escalated_call_and_errors_name_limits() {
    let call = json!({ "type": "response_item", "timestamp": "2026-11-04T10:00:00Z",
        "payload": { "type": "function_call", "call_id": "c1", "name": "shell",
        "arguments": "{\"command\":[\"rm\",\"-r\",\"build\"],\"sandbox_permissions\":\"require_escalated\",\"justification\":\"Remove the old build?\"}" } });
    let (h, _) = heard(LocalAgentId::Codex, &[call]);
    assert_eq!(
        h.open,
        [(
            "c1".to_owned(),
            Open::Approval("Remove the old build?".into())
        )]
    );
    let error = json!({ "type": "event_msg", "timestamp": "2026-11-04T10:00:01Z",
        "payload": { "type": "error", "message": "You've hit your usage limit." } });
    let (h, _) = heard(LocalAgentId::Codex, &[error]);
    assert!(matches!(h.last, Last::Limit(_)));
    let mut h = Heard::default();
    assert_eq!(
        hear(LocalAgentId::Codex, b"{not json", &mut h, &|_| false),
        Line::Broken
    );
}

#[test]
fn times_keep_their_milliseconds() {
    assert_eq!(millis("2026-11-04T10:00:00.5Z"), Some(1_793_786_400_500));
    assert_eq!(millis("2026-11-04T10:00:00Z"), Some(1_793_786_400_000));
}
