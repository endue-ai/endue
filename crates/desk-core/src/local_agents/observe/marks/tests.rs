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

#[test]
fn a_rollout_codex_ran_for_itself_is_spawned_and_a_persons_is_not() {
    let meta = |source: Value| {
        json!({ "type": "session_meta", "timestamp": "2026-11-04T10:00:00Z",
        "payload": { "id": "s", "cwd": "/work/api", "source": source } })
    };
    for own in [
        json!({ "subagent": { "other": "guardian" } }),
        json!({ "subagent": "review" }),
        json!({ "subagent": { "thread_spawn": { "parent_thread_id": "p", "depth": 1 } } }),
        json!("subagent"),
    ] {
        let (h, _) = heard(LocalAgentId::Codex, &[meta(own.clone())]);
        assert!(h.spawned, "{own}");
    }
    for person in [
        json!("cli"),
        json!("vscode"),
        json!("exec"),
        Value::Null,
        json!({}),
    ] {
        let (h, _) = heard(LocalAgentId::Codex, &[meta(person.clone())]);
        assert!(!h.spawned, "{person}");
        assert_eq!(h.cwd.as_deref(), Some("/work/api"));
    }
}

#[test]
fn what_codex_wrote_in_the_persons_place_is_not_what_they_asked() {
    let user = |t: &str, words: &str| {
        json!({ "type": "event_msg", "timestamp": t,
        "payload": { "type": "user_message", "message": words } })
    };
    let item = |t: &str, words: &str| {
        json!({ "type": "response_item", "timestamp": t,
        "payload": { "type": "message", "role": "user",
        "content": [{ "type": "input_text", "text": words }] } })
    };
    let (h, lines) = heard(
        LocalAgentId::Codex,
        &[
            item(
                "2026-11-04T10:00:00Z",
                "# AGENTS.md instructions for /work/api\n\n<INSTRUCTIONS>x",
            ),
            item(
                "2026-11-04T10:00:00Z",
                "<environment_context>\n  <cwd>/work/api</cwd>\n</environment_context>",
            ),
            user(
                "2026-11-04T10:00:01Z",
                "The following is the Codex agent history added since your last approval assessment.",
            ),
        ],
    );
    assert_eq!(h.asked, None, "no line the person wrote");
    assert_eq!(
        lines[..2],
        [Line::Quiet, Line::Quiet],
        "Codex's own lines are no step"
    );
    assert!(matches!(lines[2], Line::Began(_)));
    let (h, _) = heard(
        LocalAgentId::Codex,
        &[
            item(
                "2026-11-04T10:00:00Z",
                "<environment_context><cwd>/w</cwd></environment_context>",
            ),
            user(
                "2026-11-04T10:00:01Z",
                "로그인 버튼이 사파리에서 안 눌려요\n고쳐 주세요",
            ),
        ],
    );
    assert_eq!(
        h.asked.as_deref(),
        Some("로그인 버튼이 사파리에서 안 눌려요")
    );
}

#[test]
fn work_heard_after_the_watch_stopped_its_run_begins_again() {
    let user = |t: &str, words: &str| {
        json!({ "type": "event_msg", "timestamp": t,
        "payload": { "type": "user_message", "message": words } })
    };
    let think = |t: &str| {
        json!({ "type": "response_item", "timestamp": t,
        "payload": { "type": "reasoning" } })
    };
    let mut h = Heard::default();
    let no = |_: &str| false;
    let line =
        |h: &mut Heard, v: Value| hear(LocalAgentId::Codex, v.to_string().as_bytes(), h, &no);
    line(&mut h, user("2026-11-04T10:00:00Z", "Fix the flaky test"));
    h.last = Last::Stopped;
    h.open.clear();
    // The same work, heard again hours later, is a new run that keeps what was asked.
    assert!(matches!(
        line(&mut h, think("2026-11-04T17:00:00Z")),
        Line::Began(_)
    ));
    assert_eq!(h.asked.as_deref(), Some("Fix the flaky test"));
    assert_eq!(h.last, Last::Work);
    // A second line of that run goes on; a new request after a stop names the run it begins.
    assert_eq!(line(&mut h, think("2026-11-04T17:00:01Z")), Line::Work);
    h.last = Last::Stopped;
    assert!(matches!(
        line(
            &mut h,
            user("2026-11-05T09:00:00Z", "Now the release notes")
        ),
        Line::Began(_)
    ));
    assert_eq!(h.asked.as_deref(), Some("Now the release notes"));
}
