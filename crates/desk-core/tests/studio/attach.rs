//! Files that go with a line to an endue AI agent (ADR 0740): a send with a file by path and one as
//! bytes uploads both before the line leaves and sends their ids; a missing path, a folder and
//! another caller's path are refused, and nothing starts.

use std::fs;

use super::*;

const STUDIO: &str = "studio:manage";

fn shell(tag: &str, fake: &FakePlatform) -> Core {
    let core = desk(tag, fake);
    grant(&core, "desk", json!({"permission": STUDIO}));
    core
}

fn send(
    core: &Core,
    caller: &str,
    agent: &str,
    attachments: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    call(
        core,
        caller,
        "studio.chat.send",
        json!({"agentId": agent, "text": "Sum these", "messageId": "desk_0123456789ab",
               "attachments": attachments, "scope": {"permission": STUDIO}}),
    )
}

#[test]
fn a_path_and_bytes_are_uploaded_and_go_with_the_line() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-attach-send", &fake);
    let dir = std::env::temp_dir().join(format!("desk-attach-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("quote-a.pdf");
    fs::write(&file, b"%PDF-1.7 quote").unwrap();
    let events = core.events().subscribe_addressed();
    let sent = send(
        &core,
        "desk",
        &agent,
        json!([
            { "path": file.to_string_lossy() },
            { "name": "pasted.png", "mediaType": "image/png", "data": "iVBORw0KGgo=" }
        ]),
    )
    .unwrap();
    let conversation = sent["conversationId"].as_str().unwrap().to_owned();
    wait_for(&events, "studio.chat.event");
    let uploads = fake.seen_at("POST", "/api/v1/media");
    assert_eq!(uploads.len(), 2);
    assert_eq!(uploads[0].raw, b"%PDF-1.7 quote");
    assert_eq!(uploads[0].headers["x-filename"], "quote-a.pdf");
    assert_eq!(uploads[0].headers["content-type"], "application/pdf");
    assert_eq!(uploads[1].headers["content-type"], "image/png");
    assert_eq!(uploads[1].headers["x-agent-id"], agent);
    let runs = format!("/api/v1/ai/conversations/{conversation}/runs");
    assert_eq!(
        fake.seen_at("POST", &runs)[0].body["attachments"],
        json!(["med_desk_1", "med_desk_2"])
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_bad_path_or_another_callers_path_starts_nothing() {
    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let core = shell("studio-attach-refused", &fake);
    grant(&core, AGENTS, json!({"permission": STUDIO}));
    let missing = send(
        &core,
        "desk",
        &agent,
        json!([{ "path": "/no/such/file.pdf" }]),
    )
    .unwrap_err();
    assert_eq!(missing.code, ErrorCode::InvalidParams);
    let folder = send(
        &core,
        "desk",
        &agent,
        json!([{ "path": std::env::temp_dir().to_string_lossy() }]),
    )
    .unwrap_err();
    assert_eq!(folder.code, ErrorCode::InvalidParams);
    let other = send(&core, AGENTS, &agent, json!([{ "path": "/etc/hosts" }])).unwrap_err();
    assert_eq!(other.code, ErrorCode::PermissionDenied);
    assert!(fake.seen_at("POST", "/api/v1/media").is_empty());
    assert!(fake.seen_at("POST", "/api/v1/ai/conversations").is_empty());
}
