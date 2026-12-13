//! The side of an agent's window as endue.ai's sidebar (#1436): each section read with endue.ai's
//! filters, where a conversation came in from, a topic made by its name, a conversation pinned and
//! put away.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::wire_catalog::{ConversationQuery, ConversationSource};
use desk_platform::{ErrorKind, Platform, Tokens};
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

fn ids(platform: &Platform, query: ConversationQuery) -> Vec<String> {
    platform
        .conversations(&query)
        .unwrap()
        .items
        .into_iter()
        .map(|c| c.id)
        .collect()
}

#[test]
fn each_section_is_read_with_endue_ais_filters() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let (agent, plain, pinned, archived, slack, mcp, routine) = {
        let mut state = fake.state();
        let agent = state.add_agent("Miso", "Mail");
        let plain = state.add_conversation(&agent, "Plain", None, false);
        let pinned = state.add_conversation(&agent, "Pinned", None, false);
        let archived = state.add_conversation(&agent, "Old", None, false);
        let slack = state.add_conversation(&agent, "#sales", None, false);
        let mcp = state.add_conversation(&agent, "From an app", None, false);
        let routine = state.add_conversation(&agent, "Morning brief", None, false);
        for row in state.conversations.iter_mut() {
            match row["id"].as_str().unwrap_or_default() {
                id if id == pinned => row["pinned_at"] = json!("2026-12-13T09:00:00Z"),
                id if id == archived => row["status"] = json!("archived"),
                id if id == slack => {
                    row["metadata"] =
                        json!({ "channel": { "provider": "slack", "name": "#sales" } });
                }
                id if id == mcp => row["metadata"] = json!({ "source": "api", "via": "mcp" }),
                id if id == routine => row["metadata"] = json!({ "routine_id": "rtn_1" }),
                _ => {}
            }
        }
        (agent, plain, pinned, archived, slack, mcp, routine)
    };
    let mine = || ConversationQuery {
        agent_id: Some(agent.clone()),
        ..ConversationQuery::default()
    };
    assert_eq!(
        ids(
            &platform,
            ConversationQuery {
                pinned: Some(true),
                ..mine()
            }
        ),
        [pinned]
    );
    assert_eq!(
        ids(
            &platform,
            ConversationQuery {
                archived: Some(true),
                ..mine()
            }
        ),
        [archived]
    );
    let recent = ids(
        &platform,
        ConversationQuery {
            outside_topics: Some(true),
            without_routines: Some(true),
            ..mine()
        },
    );
    assert!(recent.contains(&plain) && !recent.contains(&routine));
    let channels = platform
        .conversations(&ConversationQuery {
            source: Some("channel".into()),
            ..mine()
        })
        .unwrap();
    assert_eq!(channels.items.len(), 1);
    assert_eq!(channels.items[0].id, slack);
    assert_eq!(channels.items[0].source(), ConversationSource::Channel);
    assert_eq!(
        channels.items[0].channel(),
        Some(("slack".to_owned(), "#sales".to_owned()))
    );
    let over_mcp = platform
        .conversations(&ConversationQuery {
            source: Some("api".into()),
            via: Some("mcp".into()),
            ..mine()
        })
        .unwrap();
    assert_eq!(over_mcp.items[0].id, mcp);
    assert_eq!(over_mcp.items[0].source(), ConversationSource::Mcp);
    let seen = fake.seen_at("GET", "/api/v1/ai/conversations");
    let recent_query = &seen[2].query;
    assert_eq!(recent_query.get("topic").map(String::as_str), Some("none"));
    assert_eq!(
        recent_query.get("exclude_origin").map(String::as_str),
        Some("routine")
    );
    assert_eq!(
        seen[1].query.get("status").map(String::as_str),
        Some("archived")
    );
}

#[test]
fn a_topic_is_made_by_its_name() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let topic = platform.create_topic(&agent, "  Launch ").unwrap();
    assert_eq!(topic.name, "Launch");
    assert_eq!(topic.thread_count, 0);
    assert!(topic.main_conversation_id.is_some());
    let path = format!("/api/v1/ai/agents/{agent}/topics");
    assert_eq!(
        fake.seen_at("POST", &path)[0].body,
        json!({ "name": "Launch" })
    );
    let refused = platform.create_topic(&agent, " ").unwrap_err();
    assert_eq!(refused.kind, ErrorKind::Invalid);
}

#[test]
fn a_conversation_is_pinned_and_put_away() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let conversation = fake.state().add_conversation(&agent, "Plan", None, false);
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    platform.pin_conversation(&conversation, true).unwrap();
    platform.archive_conversation(&conversation, true).unwrap();
    let path = format!("/api/v1/ai/conversations/{conversation}");
    let sent: Vec<_> = fake
        .seen_at("PATCH", &path)
        .into_iter()
        .map(|s| s.body)
        .collect();
    assert_eq!(
        sent,
        [json!({ "pinned": true }), json!({ "status": "archived" })]
    );
    let row = fake
        .state()
        .conversations
        .iter()
        .find(|c| c["id"] == conversation.as_str())
        .cloned()
        .unwrap();
    assert!(row["pinned_at"].is_string());
    assert_eq!(row["status"], "archived");
    platform.archive_conversation(&conversation, false).unwrap();
    assert_eq!(
        fake.seen_at("PATCH", &path)[2].body,
        json!({ "status": "active" })
    );
}
