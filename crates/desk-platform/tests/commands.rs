//! The / palette (#1460): the agent's skills made into commands named as endue AI names their
//! tools, a line sent naming one, and a conversation renamed.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{Conditions, ErrorKind, Platform, Tokens};
use serde_json::json;

struct Token;

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some("token-1".into())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

#[test]
fn skills_become_commands_named_as_endue_ai_names_their_tools() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state().resolve_skills(
        &agent,
        json!([
            { "binding_id": "sb_1", "skill_slug": "mail-triage", "skill_name": "Mail triage",
              "description": "Sorts mail",
              "commands": [{ "name": "sort", "description": "Sort the inbox" }, { "name": "draft" }] },
            { "binding_id": "sb_2", "skill_slug": "tone", "skill_name": "Tone", "commands": [] },
            { "binding_id": "sb_3", "skill_slug": "news", "description": "Sums up the news",
              "commands": [{ "name": "digest", "requires_confirmation": true }] },
            { "binding_id": "sb_4", "skill_slug": "Mail Triage", "commands": [{ "name": "sort" }] }
        ]),
    );
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let commands = platform.skill_commands(&agent).unwrap();
    let seen: Vec<(&str, Option<&str>)> = commands
        .iter()
        .map(|c| (c.label.as_str(), c.tool.as_deref()))
        .collect();
    assert_eq!(
        seen,
        [
            ("/mail-triage sort", Some("mail-triage__sort")),
            ("/mail-triage draft", Some("mail-triage__draft")),
            ("/tone", None),
            ("/news", Some("news__digest")),
            ("/Mail Triage", Some("mail_triage__sort")),
        ]
    );
    assert_eq!(commands[0].description.as_deref(), Some("Sort the inbox"));
    assert_eq!(commands[1].description.as_deref(), Some("Sorts mail"));
    assert_eq!(commands[2].skill, "Tone");
    assert!(commands[3].confirms);
}

#[test]
fn a_line_names_its_command_and_a_conversation_is_renamed() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let conversation = platform.start_conversation(&agent, None, None).unwrap();
    let conditions = Conditions {
        invoked_tool: Some("news__digest".into()),
        ..Conditions::default()
    };
    platform
        .stream_turn_with(
            &conversation,
            "/news today",
            "desk_m1",
            &conditions,
            &mut |_| {},
        )
        .unwrap();
    let path = format!("/api/v1/ai/conversations/{}/runs", conversation.id);
    assert_eq!(
        fake.seen_at("POST", &path)[0].body["invoked_tool"],
        "news__digest"
    );
    let kept = fake
        .state()
        .add_conversation(&agent, "Chat", Some("completed"), false);
    platform
        .rename_conversation(&kept, " Weekly review ")
        .unwrap();
    let patch = format!("/api/v1/ai/conversations/{kept}");
    assert_eq!(
        fake.seen_at("PATCH", &patch)[0].body,
        json!({ "title": "Weekly review" })
    );
    assert_eq!(
        platform
            .rename_conversation(&conversation.id, " ")
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
}
