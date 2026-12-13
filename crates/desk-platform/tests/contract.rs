//! Contract: the platform subset's vectors (specs/platform/v0) are judged by its component schemas as
//! their folders say, every valid answer reads into the client's types, and the bodies the client
//! sends are ones the contract accepts.

use std::fs;
use std::path::{Path, PathBuf};

use desk_platform::wire::{
    AgentPage, AgentPatch, ConnectorBinding, Identity, Nature, NatureRole, NewAgent, Personality,
    Profile, PromptRevision, Settings, SettingsPatch, SkillBinding,
};
use desk_platform::wire_account::{
    Channel, NotificationUpdate, Notifications, Preferences, PreferencesPatch, User, UserPatch,
};
use desk_platform::wire_catalog::{CatalogAgent, ConversationPage, Recommended, Used};
use desk_platform::wire_chat::{
    ConversationRead, MessageList, MessageRow, RunCreatedEvent, RunDeltaEvent, RunErrorEvent,
    RunInteractionEvent, RunPresentationEvent, RunStepEvent, ToolRow,
};
use desk_platform::wire_connectors::{
    ConnectorSummary, ConnectorTool, Items, KeyCreated, KeyScope, NewKey, ToolArguments, ToolCall,
};
use desk_platform::wire_side::{RoutineRow, Rows, TopicRow};
use desk_platform::wire_spaces::{Room, Space, SpaceOverview};
use desk_platform::{ChatDone, ErrorKind, PlatformError};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

const ID: &str = "https://endue.ai/specs/platform/v0/platform.schema.json";

fn spec() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs/platform/v0")
}

/// The OpenAPI document's component schemas as one JSON Schema document, as spec-lint builds it.
fn bundle() -> Value {
    let text = fs::read_to_string(spec().join("openapi.yaml")).unwrap();
    let openapi: Value = yaml_serde::from_str(&text).unwrap();
    let defs = openapi["components"]["schemas"].to_string();
    let defs: Value =
        serde_json::from_str(&defs.replace("#/components/schemas/", "#/$defs/")).unwrap();
    json!({ "$schema": "https://json-schema.org/draft/2020-12/schema", "$id": ID, "$defs": defs })
}

struct Vector {
    file: String,
    valid: bool,
    target: String,
    instance: Value,
}

fn vectors() -> Vec<Vector> {
    let mut out = Vec::new();
    for (kind, valid) in [("valid", true), ("invalid", false)] {
        let dir = spec().join("vectors").join(kind);
        let mut files: Vec<PathBuf> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .collect();
        files.sort();
        for file in files {
            let vector: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
            out.push(Vector {
                file: format!("{kind}/{}", file.file_name().unwrap().to_string_lossy()),
                valid,
                target: vector["target"].as_str().unwrap().to_owned(),
                instance: vector["instance"].clone(),
            });
        }
    }
    out
}

fn validator(target: &str) -> jsonschema::Validator {
    let registry = jsonschema::Registry::new()
        .add(ID, bundle())
        .unwrap()
        .prepare()
        .unwrap();
    jsonschema::options()
        .with_registry(&registry)
        .should_validate_formats(false)
        .build(&json!({ "$ref": format!("{ID}#/$defs/{target}") }))
        .unwrap()
}

#[test]
fn platform_vectors_are_judged_as_their_folder_says() {
    let all = vectors();
    assert!(all.iter().filter(|v| v.valid).count() >= 5);
    assert!(all.iter().filter(|v| !v.valid).count() >= 5);
    let wrong: Vec<&str> = all
        .iter()
        .filter(|v| validator(&v.target).is_valid(&v.instance) != v.valid)
        .map(|v| v.file.as_str())
        .collect();
    assert_eq!(wrong, Vec::<&str>::new());
}

#[derive(Deserialize)]
#[allow(dead_code)]
struct Envelope<T> {
    data: T,
}

#[derive(Deserialize)]
#[allow(dead_code)]
struct PromptAnswer {
    prompt: Option<PromptRevision>,
}

fn reads<T: DeserializeOwned>(vector: &Vector) {
    if let Err(e) = serde_json::from_value::<T>(vector.instance.clone()) {
        panic!("{} does not read into the client's type: {e}", vector.file);
    }
}

/// Every row of a page reads into the client's row type (a page's rows are read one at a time).
fn every_row<T: DeserializeOwned>(vector: &Vector) {
    let page: Envelope<Rows> = serde_json::from_value(vector.instance.clone()).unwrap();
    let read = page.data.read::<T>().len();
    assert_eq!(
        read,
        page.data.items.len(),
        "{}: a row does not read",
        vector.file
    );
}

#[test]
fn valid_answers_read_into_the_client_types() {
    for vector in vectors().iter().filter(|v| v.valid) {
        match vector.target.as_str() {
            "AgentGetListResponse" => reads::<AgentPage>(vector),
            "IdentityResponse" => reads::<Identity>(vector),
            "AgentSettingsEnvelope" => reads::<Envelope<Settings>>(vector),
            "AgentPromptResponse" => reads::<PromptAnswer>(vector),
            "PromptRevision" => reads::<PromptRevision>(vector),
            "AgentSkillBinding" => reads::<SkillBinding>(vector),
            "AgentConnectorBinding" => reads::<ConnectorBinding>(vector),
            "CatalogListEnvelope" => reads::<Envelope<Vec<CatalogAgent>>>(vector),
            "RecommendEnvelope" => reads::<Envelope<Recommended>>(vector),
            "UseCatalogEnvelope" => reads::<Envelope<Used>>(vector),
            "ConversationListEnvelope" => reads::<Envelope<ConversationPage>>(vector),
            "TopicListEnvelope" => every_row::<TopicRow>(vector),
            "RoutineListEnvelope" => every_row::<RoutineRow>(vector),
            "AgentConversationDone" => reads::<ChatDone>(vector),
            // The outgoing POST is checked in workspace_creation_sends_a_documented_body.
            "SpaceCreateRequest" | "SpaceProfilePatch" => {}
            "SpaceListResponse" => reads::<Vec<Space>>(vector),
            "SpaceOverviewEnvelope" => reads::<Envelope<SpaceOverview>>(vector),
            "SpaceRoomListEnvelope" => reads::<Envelope<Vec<Room>>>(vector),
            "UserGetResponse" => reads::<User>(vector),
            "UserPreferenceResponse" => reads::<Preferences>(vector),
            "NotificationPreferencesEnvelope" => reads::<Envelope<Notifications>>(vector),
            "ErrorEnvelope" => {
                let bytes = serde_json::to_vec(&vector.instance).unwrap();
                let error = PlatformError::from_response(404, &bytes);
                assert_eq!(error.kind, ErrorKind::NotFound);
                assert_eq!(
                    error.code.as_deref(),
                    vector.instance["error"]["code"].as_str()
                );
            }
            // The desk's key and the connector API: `connector_vectors_read_into_the_clients_types`.
            "ConnectorListEnvelope"
            | "ConnectorToolListEnvelope"
            | "ConnectorToolCallEnvelope"
            | "ApiKeyCreated"
            | "ApiKeyCreateRequest"
            | "ConnectorToolCallRequest" => {}
            // A conversation's messages and its run's events: `chat_vectors_read_into_the_clients_types`.
            "MessageListEnvelope"
            | "ConversationEnvelope"
            | "RunCreatedEvent"
            | "RunDeltaEvent"
            | "RunStepEvent"
            | "RunPresentationEvent"
            | "RunInteractionEvent"
            | "RunErrorEvent" => {}
            // Requests: the client's own bodies are checked below.
            // An agent's models are read field by field (`conditions.rs`): checked in `tests/conditions.rs`.
            "AgentModels" => {}
            // An upload's answer is read for its id (`media.rs`): checked in `tests/media.rs`.
            "MediaEnvelope" => {}
            // A new topic is read for its row (`topics.rs`): checked in `tests/side_lists.rs`.
            "TopicCreatedEnvelope" => {}
            "MemoryEnvelope" => reads::<Envelope<desk_platform::MemoryRow>>(vector),
            // The client's memory bodies are checked in `tests/memories.rs`.
            "MemoryCreateRequest" | "MemoryUpdateRequest" => {}
            "SkillInstallationListEnvelope" => {
                reads::<Envelope<Vec<serde_json::Value>>>(vector);
            }
            "ConnectionList" => reads::<Items<desk_platform::Connection>>(vector),
            "KnowledgeDocumentListEnvelope" => {
                reads::<Envelope<Vec<desk_platform::KnowledgeDocument>>>(vector);
            }
            "ArtifactListEnvelope" => reads::<Envelope<Vec<desk_platform::AgentFile>>>(vector),
            "ConversationSearchEnvelope" => reads::<Envelope<desk_platform::Found>>(vector),
            "MessagePinListEnvelope" => every_row::<desk_platform::PinnedMessage>(vector),
            // A pin's and a rewind's answers and body: read in `find.rs`, checked in `tests/find.rs`.
            "MessagePinEnvelope" | "RewindEnvelope" | "RewindRequest" => {}
            // The / palette: the skills are read in `commands.rs`, checked in `tests/commands.rs`.
            "ResolvedAgentSkill" => {}
            "GoalDraftJobEnvelope" => reads::<Envelope<desk_platform::GoalJob>>(vector),
            "GoalDraftJobListEnvelope" => reads::<Envelope<Vec<desk_platform::GoalJob>>>(vector),
            "GoalDefinitionEnvelope" => reads::<Envelope<desk_platform::GoalDefinition>>(vector),
            // A goal's draft: the client's body is checked below.
            "GoalDraftJobRequest" => {}
            // A routine's switch and run now: sent and read in `routines.rs`, checked in
            // `tests/routines_change.rs`.
            "RoutineStatusPatch" | "RoutineRunEnvelope" => {}
            // A wallpaper set from the desk: the client's bodies are checked below.
            "AgentThemeDoc" => {}
            // An agent's documents: the client's bodies are checked in `tests/knowledge.rs`.
            "KnowledgeTextRequest" | "KnowledgeDocumentPatch" => {}
            // What an agent reaches: its bodies are checked in `tests/resources.rs`.
            "AgentConnectorBindRequest" | "AgentOsDeviceAttachRequest" => {}
            // What an agent can do: its bodies and answers are checked in `tests/abilities.rs`.
            "AgentTraitUpsertRequest"
            | "AgentSkillRegisterRequest"
            | "AgentSkillUpdateRequest"
            | "AgentSettingsUpdateRequest" => {}
            "CreateAgentRequest"
            | "AgentConversationInput"
            | "ConversationPatch"
            | "TopicCreateRequest"
            | "AgentConversationTurn"
            | "InteractionResponse"
            | "CancelRunRequest"
            | "UpdateAgentRequest"
            | "UserUpdateRequest"
            | "UserPreferenceUpdateRequest"
            | "NotificationPreferencesUpdateRequest" => {}
            other => panic!("{}: no client type mapped for {other}", vector.file),
        }
    }
}

#[test]
fn the_bodies_the_client_sends_are_the_contracts() {
    let created = NewAgent {
        nature: Nature {
            role: Some(NatureRole::of("Keeps my calendar")),
            personality: Some(Personality::default()),
            languages: Some(vec!["en".to_owned()]),
        },
        profile: Profile {
            name: Some("Miso".to_owned()),
            ..Profile::default()
        },
    };
    let patch = AgentPatch {
        nature: None,
        profile: Some(Profile {
            description: Some("Mail".to_owned()),
            ..Profile::default()
        }),
    };
    let settings = SettingsPatch {
        visibility: Some("unlisted".to_owned()),
        model: Some(None),
        live_enabled: Some(true),
        mcp_enabled: Some(false),
        ..SettingsPatch::default()
    };
    let bodies = [
        (
            "CreateAgentRequest",
            serde_json::to_value(&created).unwrap(),
        ),
        ("UpdateAgentRequest", serde_json::to_value(&patch).unwrap()),
        ("AgentSettingsUpdateRequest", settings.body()),
        (
            "UserUpdateRequest",
            serde_json::to_value(UserPatch {
                display_name: Some("Ada".to_owned()),
                avatar_url: Some(String::new()),
            })
            .unwrap(),
        ),
        (
            "UserPreferenceUpdateRequest",
            serde_json::to_value(PreferencesPatch {
                locale: Some("fr-FR".to_owned()),
                timezone: Some("Etc/GMT+5".to_owned()),
            })
            .unwrap(),
        ),
        (
            "NotificationPreferencesUpdateRequest",
            json!({ "updates": [NotificationUpdate {
                notification_type: "agent_notice".to_owned(),
                channel: Channel::InApp,
                enabled: true,
            }] }),
        ),
    ];
    for (target, body) in bodies {
        assert!(validator(target).is_valid(&body), "{target}: {body}");
    }
}

#[test]
fn connector_vectors_read_into_the_clients_types() {
    let mut seen = Vec::new();
    for vector in vectors().iter().filter(|v| v.valid) {
        match vector.target.as_str() {
            "ConnectorListEnvelope" => reads::<Envelope<Items<ConnectorSummary>>>(vector),
            "ConnectorToolListEnvelope" => reads::<Envelope<Items<ConnectorTool>>>(vector),
            "ConnectorToolCallEnvelope" => reads::<Envelope<ToolCall>>(vector),
            "ApiKeyCreated" => reads::<KeyCreated>(vector),
            _ => continue,
        }
        seen.push(vector.target.clone());
    }
    for target in [
        "ConnectorListEnvelope",
        "ConnectorToolListEnvelope",
        "ConnectorToolCallEnvelope",
        "ApiKeyCreated",
    ] {
        assert!(
            seen.iter().any(|t| t == target),
            "no valid vector of {target}"
        );
    }
    let key = NewKey {
        name: "endue Desk on ada-mac".to_owned(),
        scopes: vec![KeyScope::Read, KeyScope::Send, KeyScope::Delete],
    };
    let mut arguments = serde_json::Map::new();
    arguments.insert("operation".to_owned(), json!("posts"));
    let bodies = [
        ("ApiKeyCreateRequest", serde_json::to_value(key).unwrap()),
        (
            "ConnectorToolCallRequest",
            serde_json::to_value(ToolArguments { arguments }).unwrap(),
        ),
    ];
    for (target, body) in bodies {
        assert!(validator(target).is_valid(&body), "{target}: {body}");
    }
}

#[test]
fn chat_vectors_read_into_the_clients_types() {
    let mut seen = Vec::new();
    for vector in vectors().iter().filter(|v| v.valid) {
        match vector.target.as_str() {
            "MessageListEnvelope" => {
                let list: Envelope<MessageList> =
                    serde_json::from_value(vector.instance.clone()).unwrap();
                for row in &list.data.items {
                    let read = if row["role"] == "tool" {
                        serde_json::from_value::<ToolRow>(row.clone()).is_ok()
                    } else {
                        serde_json::from_value::<MessageRow>(row.clone()).is_ok()
                    };
                    assert!(read, "{}: {row} does not read", vector.file);
                }
            }
            "ConversationEnvelope" => reads::<Envelope<ConversationRead>>(vector),
            "RunCreatedEvent" => reads::<RunCreatedEvent>(vector),
            "RunDeltaEvent" => reads::<RunDeltaEvent>(vector),
            "RunStepEvent" => reads::<RunStepEvent>(vector),
            "RunPresentationEvent" => reads::<RunPresentationEvent>(vector),
            "RunInteractionEvent" => reads::<RunInteractionEvent>(vector),
            "RunErrorEvent" => reads::<RunErrorEvent>(vector),
            _ => continue,
        }
        seen.push(vector.target.clone());
    }
    for target in [
        "MessageListEnvelope",
        "ConversationEnvelope",
        "RunCreatedEvent",
        "RunDeltaEvent",
        "RunStepEvent",
        "RunPresentationEvent",
        "RunInteractionEvent",
        "RunErrorEvent",
    ] {
        assert!(
            seen.iter().any(|t| t == target),
            "no valid vector of {target}"
        );
    }
    // The bodies the client sends: a new conversation of the person's own, a reviewed question's,
    // a read, a cancel, a text turn and an answer (crates/desk-platform/src/{chat.rs,messages.rs}).
    let answer = desk_platform::QuestionAnswer {
        correlation_id: "call_ask_1".to_owned(),
        selected: Some("approve".to_owned()),
        selected_values: vec![],
        selections: vec![],
        always: true,
    };
    let bodies = [
        ("AgentConversationInput", json!({ "agent_id": "ag_1" })),
        (
            "AgentConversationInput",
            json!({ "agent_id": "ag_1", "topic_id": "top_1" }),
        ),
        (
            "AgentConversationInput",
            json!({ "agent_id": "ag_1", "title": "From Desk", "approval_level": "ask" }),
        ),
        ("EmptyRequest", json!({})),
        ("CancelRunRequest", json!({ "run_id": "run_1" })),
        (
            "AgentConversationTurn",
            json!({ "agent_id": "ag_1", "content": "Hi", "stream": true, "client_message_id": "m_1" }),
        ),
        (
            "AgentConversationTurn",
            json!({ "agent_id": "ag_1", "stream": true, "client_message_id": "m_1",
                    "interaction_response": answer.body() }),
        ),
        (
            "AgentConversationTurn",
            json!({ "agent_id": "ag_1", "content": "Hi", "stream": true, "client_message_id": "m_1",
                    "model": "openai/gpt-5.1", "environment": "chrome", "device_id": "res_1",
                    "output_format": "presentation" }),
        ),
        (
            "AgentConversationInput",
            json!({ "agent_id": "ag_1", "approval_level": "allow_all" }),
        ),
        ("ConversationPatch", json!({ "approval_level": "ask" })),
        ("ConversationPatch", json!({ "pinned": false })),
        ("ConversationPatch", json!({ "status": "archived" })),
        ("TopicCreateRequest", json!({ "name": "Launch" })),
        (
            "AgentConversationTurn",
            json!({ "agent_id": "ag_1", "content": "Sum these", "stream": true,
                    "client_message_id": "m_1", "attachments": ["med_1", "med_2"] }),
        ),
    ];
    for (target, body) in bodies {
        assert!(validator(target).is_valid(&body), "{target}: {body}");
    }
}

#[test]
fn workspace_creation_sends_a_documented_body() {
    use desk_platform::{Platform, Tokens, fake::FakePlatform};
    use std::sync::Arc;

    struct Session;
    impl Tokens for Session {
        fn token(&self) -> Option<String> {
            Some("token-1".into())
        }
        fn refresh(&self, _: &str) -> Option<String> {
            None
        }
    }

    let fake = FakePlatform::start();
    let front = fake.state().add_agent("Front", "Coordinate");
    let participant = fake.state().add_agent("Scout", "Research");
    let platform = Platform::new(fake.url(), Arc::new(Session)).unwrap();
    platform
        .create_space("Planning", None, &front, &[])
        .unwrap();
    platform
        .create_space("Delivery", Some("Ship"), &front, &[participant])
        .unwrap();
    let schema = validator("SpaceCreateRequest");
    let posts = fake.seen_at("POST", "/api/v1/spaces");
    assert_eq!(posts.len(), 2);
    for post in posts {
        assert!(schema.is_valid(&post.body), "{}", post.body);
    }
}

#[test]
fn a_wallpaper_set_sends_a_documented_theme() {
    use desk_platform::{Platform, Tokens, fake::FakePlatform};
    use std::sync::Arc;

    struct Session;
    impl Tokens for Session {
        fn token(&self) -> Option<String> {
            Some("token-1".into())
        }
        fn refresh(&self, _: &str) -> Option<String> {
            None
        }
    }

    let fake = FakePlatform::start();
    let agent = fake.state().add_agent("Miso", "Mail");
    let platform = Platform::new(fake.url(), Arc::new(Session)).unwrap();
    for wallpaper in desk_platform::BUILTIN_WALLPAPERS
        .map(Some)
        .into_iter()
        .chain([None])
    {
        platform.set_wallpaper(&agent, wallpaper).unwrap();
    }
    let schema = validator("AgentThemeDoc");
    let puts = fake.seen_at("PUT", &format!("/api/v1/agents/{agent}/theme"));
    assert_eq!(puts.len(), 6);
    for put in puts {
        assert!(schema.is_valid(&put.body), "{}", put.body);
    }
}

#[test]
fn a_goal_draft_sends_a_documented_body() {
    use desk_platform::{Platform, Tokens, fake::FakePlatform};
    use std::sync::Arc;

    struct Session;
    impl Tokens for Session {
        fn token(&self) -> Option<String> {
            Some("token-1".into())
        }
        fn refresh(&self, _: &str) -> Option<String> {
            None
        }
    }

    let fake = FakePlatform::start();
    let platform = Platform::new(fake.url(), Arc::new(Session)).unwrap();
    platform.draft_goal("Plan my week", "ko", None).unwrap();
    platform
        .draft_goal("Plan my week", "fr", Some("gdj_0001"))
        .unwrap();
    let schema = validator("GoalDraftJobRequest");
    let posts = fake.seen_at("POST", "/api/v1/ai/goal-definitions/jobs");
    assert_eq!(posts.len(), 2);
    for post in posts {
        assert!(schema.is_valid(&post.body), "{}", post.body);
    }
}
