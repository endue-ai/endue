//! The rest of Studio's sheet in the agent's window (#1452): the agent's files a page at a time,
//! and its wallpaper set to a built-in one or none, the rest of its theme kept.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, FILES_PAGE, Platform, Tokens};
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
fn an_agents_files_come_a_page_at_a_time_the_newest_first() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let other = fake.state().add_agent("Scout", "Research");
    fake.state()
        .add_file(&other, "theirs.md", "text/markdown", 10);
    for n in 0..=FILES_PAGE {
        fake.state()
            .add_file(&agent, &format!("note-{n}.md"), "text/markdown", 100);
    }
    let first = platform.agent_files(&agent, 1).unwrap();
    assert_eq!(first.files.len(), FILES_PAGE as usize);
    assert!(first.more);
    assert_eq!(first.files[0].filename, format!("note-{FILES_PAGE}.md"));
    assert_eq!(first.files[0].content_type, "text/markdown");
    assert_eq!(first.files[0].size_bytes, Some(100));
    let second = platform.agent_files(&agent, 2).unwrap();
    assert_eq!(second.files.len(), 1);
    assert!(!second.more);
    let seen = &fake.seen_at("GET", "/api/v1/artifacts")[0];
    assert_eq!(seen.query["agent_id"], agent);
    assert_eq!(seen.query["limit"], FILES_PAGE.to_string());
}

#[test]
fn a_built_in_wallpaper_is_set_and_turned_off_keeping_the_accent() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    let path = format!("/api/v1/agents/{agent}/theme");
    fake.state().answer_at(
        &path,
        json!({ "data": { "supported": true, "saved": true,
            "theme": { "v": 1, "accent": "#7fb3d5", "wallpaper": null } } }),
    );
    let set = platform.set_wallpaper(&agent, Some("nebula")).unwrap();
    assert_eq!(set.wallpaper().unwrap().id, "nebula");
    let sent = &fake.seen_at("PUT", &path)[0].body;
    assert_eq!(sent["accent"], "#7fb3d5");
    assert_eq!(
        sent["wallpaper"]["source"],
        json!({ "kind": "builtin", "id": "nebula" })
    );
    assert_eq!(
        sent["wallpaper"]["manifest"]["layers"][0]["engine"],
        "nebula"
    );
    fake.state().answers.remove(&path);
    let off = platform.set_wallpaper(&agent, None).unwrap();
    assert_eq!(off.wallpaper(), None);
    assert_eq!(fake.seen_at("PUT", &path)[1].body["wallpaper"], json!(null));
    assert_eq!(
        platform
            .set_wallpaper(&agent, Some("aurora"))
            .unwrap_err()
            .kind,
        ErrorKind::Invalid
    );
}

#[test]
fn a_platform_without_themes_keeps_no_wallpaper() {
    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Token)).unwrap();
    let agent = fake.state().add_agent("Miso", "Mail");
    fake.state().answer_at(
        &format!("/api/v1/agents/{agent}/theme"),
        json!({ "data": { "supported": false, "saved": false, "theme": {} } }),
    );
    let refused = platform.set_wallpaper(&agent, Some("flow")).unwrap_err();
    assert_eq!(refused.kind, ErrorKind::Failed);
    assert!(
        fake.seen_at("PUT", &format!("/api/v1/agents/{agent}/theme"))
            .is_empty()
    );
}
