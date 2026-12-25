//! Contract: the bridge, app, item, view, connector and init vectors are judged by the JSON Schemas
//! (and, for views and manifests, the rules the schemas cannot say) exactly as their folders say, and
//! every valid vector round-trips through the generated Rust types unchanged.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{
    AccountSettingsGetResult, AccountStatusResult, AgentListResult, AgentRecord,
    AgentSessionFields, AgentsAskResult, AgentsImportResult, AgentsListResult, AgentsRunsResult,
    AgentsSessionsResult, AgentsTranscriptResult, AppBundle, AppContributes, AppListResult,
    AppManifest, AppStatsResult, AppsLock, BrainDesk, BridgeEvent, BridgeRequest, BridgeResponse,
    CatalogGetResult, CmdRecentResult, CmdRedoResult, CmdToolsResult, CmdUndoResult,
    ComputerAxTreeResult, ComputerInputClickResult, ComputerPermissionsStatusResult,
    ComputerScreenshotResult, ConnectorInstance, ConnectorListResult, ConnectorManifest,
    ConnectorStatus, ConnectorSyncResult, DesignSystemPackage, FsHistoryResult, FsReadResult,
    FsRestoreResult, FsStatResult, FsUrlResult, FsWriteResult, InitDocument, InitGetResult,
    InitSettingKey, Item, ItemChange, ItemPage, ItemQuery, KeysFile, MarketEntry, MarketIndex,
    MarketListResult, MemoryEntry, MemoryEpisode, MemoryFact, MemoryFactsFile, MemoryHit,
    MemoryLesson, MemoryScore, MemoryTombstone, NetConnectResult, OfficialBundle, PaletteResults,
    PermQueryResult, PermRequestResult, Permission, ProfileFile, RefusalReason, SettingsListResult,
    ShellOpenResult, StoreGetResult, StudioAgentsCreateResult, StudioAgentsFacetsResult,
    StudioAgentsListResult, StudioAgentsPictureResult, StudioAgentsPromptUpdateResult,
    StudioAgentsRemoveResult, StudioCatalogListResult, StudioCatalogRecommendResult,
    StudioCatalogUseResult, StudioConversationsListResult, StudioSpacesGetResult,
    StudioSpacesListResult, ThemeBundle, ThemeExportResult, ThemeIndex, ThemeMarketFetchResult,
    ThemeMarketListResult, ThemePackage, ThemeTokensResult, ThemeType, ThemeVariant,
    UiSurfaceSnapshotResult, UiSurfaceStateRequest, UiSurfaceStateResult, UniversalData,
    UniversalPage, UniversalSource, UniversalView, View, ViewGetResult, ViewListResult, ViewSource,
    ViewSummary, manifest_problems, view_problems,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

fn specs() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs")
}

fn read_json(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// The app manifest and the specs it references, which reference it back: one set of documents.
fn app_schemas() -> Vec<Value> {
    [
        "app/v0",
        "item/v0",
        "view/v0",
        "connector/v0",
        "memory/v0",
        "agent/v0",
        "market/v0",
    ]
    .iter()
    .flat_map(|folder| schemas(folder))
    .collect()
}

fn schemas(folder: &str) -> Vec<Value> {
    let mut paths: Vec<PathBuf> = fs::read_dir(specs().join(folder))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.to_string_lossy().ends_with(".schema.json"))
        .collect();
    paths.sort();
    paths.iter().map(|path| read_json(path)).collect()
}

struct Vector {
    file: String,
    valid: bool,
    target: String,
    instance: Value,
}

fn vectors(spec: &str) -> Vec<Vector> {
    let mut out = Vec::new();
    for (kind, valid) in [("valid", true), ("invalid", false)] {
        let dir = specs().join(spec).join("v0/vectors").join(kind);
        let mut paths: Vec<PathBuf> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        paths.sort();
        for path in paths {
            let mut doc = read_json(&path);
            out.push(Vector {
                file: format!(
                    "{spec}/{kind}/{}",
                    path.file_name().unwrap().to_string_lossy()
                ),
                valid,
                target: doc["target"].as_str().unwrap().to_owned(),
                instance: doc["instance"].take(),
            });
        }
    }
    out
}

/// The rules a schema cannot say: the names a view or a manifest uses must resolve inside it.
fn names_resolve(target: &str, instance: &Value) -> bool {
    match target {
        "View" => serde_json::from_value::<View>(instance.clone())
            .is_ok_and(|view| view_problems(&view).is_empty()),
        "AppManifest" => serde_json::from_value::<AppManifest>(instance.clone())
            .is_ok_and(|manifest| manifest_problems(&manifest).is_empty()),
        _ => true,
    }
}

/// One registry of `docs`, and a maker of validators for their definitions, by name.
fn validators(docs: &[Value]) -> impl Fn(&str) -> jsonschema::Validator + '_ {
    let registry = jsonschema::Registry::new()
        .extend(
            docs.iter()
                .map(|doc| (doc["$id"].as_str().unwrap().to_owned(), doc.clone())),
        )
        .unwrap()
        .prepare()
        .unwrap();
    move |target: &str| {
        let uri = docs
            .iter()
            .find(|doc| doc["$defs"].get(target).is_some())
            .map(|doc| format!("{}#/$defs/{target}", doc["$id"].as_str().unwrap()))
            .unwrap_or_else(|| panic!("no definition named {target}"));
        jsonschema::options()
            .with_registry(&registry)
            .should_validate_formats(false)
            .build(&json!({ "$ref": uri }))
            .unwrap()
    }
}

/// Validate every vector of `spec` against `docs`; returns the files judged differently.
fn judge(docs: &[Value], spec: &str) -> Vec<String> {
    let validator = validators(docs);
    // One for each definition: making them is nearly all of this test's time.
    let mut made = HashMap::new();
    let mut wrong = Vec::new();
    for vector in vectors(spec) {
        let valid = made
            .entry(vector.target.clone())
            .or_insert_with(|| validator(&vector.target))
            .is_valid(&vector.instance)
            && names_resolve(&vector.target, &vector.instance);
        if valid != vector.valid {
            wrong.push(vector.file);
        }
    }
    wrong
}

#[test]
fn bridge_vectors_are_judged_as_their_folder_says() {
    let mut docs = app_schemas();
    docs.extend(schemas("bridge/v0"));
    assert_eq!(judge(&docs, "bridge"), Vec::<String>::new());
}

#[test]
fn app_vectors_are_judged_as_their_folder_says() {
    assert_eq!(judge(&app_schemas(), "app"), Vec::<String>::new());
}

#[test]
fn init_vectors_are_judged_as_their_folder_says() {
    let mut docs = app_schemas();
    docs.extend(schemas("init/v0"));
    assert_eq!(judge(&docs, "init"), Vec::<String>::new());
}

#[test]
fn item_view_connector_and_memory_vectors_are_judged_as_their_folders_say() {
    let docs = app_schemas();
    for spec in ["item", "view", "connector", "memory", "agent"] {
        let all = vectors(spec);
        let valid = all.iter().filter(|v| v.valid).count();
        assert!(
            valid >= 5 && all.len() - valid >= 5,
            "{spec}: too few vectors"
        );
        assert_eq!(judge(&docs, spec), Vec::<String>::new(), "{spec}");
        for vector in all.iter().filter(|v| v.valid) {
            match vector.target.as_str() {
                "Item" => roundtrip::<Item>(vector),
                "AgentSessionFields" => roundtrip::<AgentSessionFields>(vector),
                "ItemQuery" => roundtrip::<ItemQuery>(vector),
                "ItemPage" => roundtrip::<ItemPage>(vector),
                "ItemChange" => roundtrip::<ItemChange>(vector),
                "View" => roundtrip::<View>(vector),
                "UniversalView" => roundtrip::<UniversalView>(vector),
                "UniversalPage" => roundtrip::<UniversalPage>(vector),
                "UniversalData" => roundtrip::<UniversalData>(vector),
                "ConnectorManifest" => roundtrip::<ConnectorManifest>(vector),
                "ConnectorInstance" => roundtrip::<ConnectorInstance>(vector),
                "ConnectorStatus" => roundtrip::<ConnectorStatus>(vector),
                "ConnectorSyncResult" => roundtrip::<ConnectorSyncResult>(vector),
                "MemoryFact" => roundtrip::<MemoryFact>(vector),
                "MemoryEpisode" => roundtrip::<MemoryEpisode>(vector),
                "MemoryEntry" => roundtrip::<MemoryEntry>(vector),
                "MemoryHit" => roundtrip::<MemoryHit>(vector),
                "MemoryFactsFile" => roundtrip::<MemoryFactsFile>(vector),
                "MemoryLesson" => roundtrip::<MemoryLesson>(vector),
                "MemoryScore" => roundtrip::<MemoryScore>(vector),
                "MemoryTombstone" => roundtrip::<MemoryTombstone>(vector),
                "AgentRecord" => roundtrip::<AgentRecord>(vector),
                other => panic!("{}: no Rust type mapped for {other}", vector.file),
            }
        }
    }
}

#[test]
fn market_vectors_are_judged_as_their_folder_says() {
    let docs = app_schemas();
    let all = vectors("market");
    let valid = all.iter().filter(|v| v.valid).count();
    assert!(
        valid >= 3 && all.len() - valid >= 3,
        "market: too few vectors"
    );
    assert_eq!(judge(&docs, "market"), Vec::<String>::new());
    for vector in all.iter().filter(|v| v.valid) {
        match vector.target.as_str() {
            "MarketIndex" => roundtrip::<MarketIndex>(vector),
            "MarketEntry" => roundtrip::<MarketEntry>(vector),
            "AppBundle" => roundtrip::<AppBundle>(vector),
            "OfficialBundle" => roundtrip::<OfficialBundle>(vector),
            "MarketAppDetail" => roundtrip::<desk_bridge::MarketAppDetail>(vector),
            "MarketSubmission" => roundtrip::<desk_bridge::MarketSubmission>(vector),
            "MarketSubmissionResult" => roundtrip::<desk_bridge::MarketSubmissionResult>(vector),
            other => panic!("{}: no Rust type mapped for {other}", vector.file),
        }
    }
}

#[test]
fn the_rules_beyond_the_schemas_name_what_does_not_resolve() {
    let view: View = serde_json::from_value(json!({
        "id": "example.mail", "version": "0.1.0", "title": "Last {params.days} days",
        "requires": { "calendar": { "kinds": ["event"] } },
        "layout": { "type": "list", "binding": { "sources": ["$calendar", "$mail"] } }
    }))
    .unwrap();
    assert_eq!(
        view_problems(&view),
        [
            "/layout/binding/sources/1: $mail is not one of the view's requires",
            "/title: {params.days} reads a param the view does not declare",
        ]
    );
    let manifest: AppManifest = serde_json::from_value(json!({
        "id": "example.tasks", "version": "0.1.0", "kind": "connector", "entry": "c.wasm",
        "contributes": { "commands": [{ "id": "example.tasks.done", "title": "Done" }] },
        "connector": {
            "binding": "wasm", "auth": { "kind": "none" }, "sync": { "mode": "pull" },
            "resources": [
                { "kind": "task", "actions": ["example.tasks.done", "example.tasks.move"] }
            ]
        }
    }))
    .unwrap();
    assert_eq!(
        manifest_problems(&manifest),
        ["/connector/resources/0/actions/1: example.tasks.move is not in contributes.commands"]
    );
}

#[test]
fn the_rules_beyond_the_schemas_name_what_an_http_block_does_not_resolve() {
    let manifest: AppManifest = serde_json::from_value(json!({
        "id": "example.tracker", "version": "0.1.0", "kind": "connector",
        "connector": {
            "binding": "http", "auth": { "kind": "none" }, "sync": { "mode": "pull" },
            "resources": [{ "kind": "task" }],
            "instanceSettings": { "key": { "kind": "string", "title": "Key" } },
            "http": {
                "baseUrl": "https://tracker.example.com",
                "auth": { "setting": "key" },
                "requests": [{ "path": "/tickets", "items": "", "map": "tickets" }],
                "maps": { "ticket": { "kind": "event", "fields": { "id": "/id" } } }
            }
        }
    }))
    .unwrap();
    assert_eq!(
        manifest_problems(&manifest),
        [
            "/connector/auth/kind: an http block with auth signs in with a token",
            "/connector/http/auth/setting: key is not a secret instance setting",
            "/connector/http/maps/ticket/fields: no title",
            "/connector/http/maps/ticket/kind: \"event\" is not a kind in resources",
            "/connector/http/requests/0/map: tickets is not one of the http block's maps",
        ]
    );
}

#[test]
fn a_universal_source_is_the_one_its_key_names() {
    let source = |value: Value| serde_json::from_value::<UniversalSource>(value).unwrap();
    let data = json!({ "data": { "entries": [{ "title": "One" }] } });
    assert!(matches!(source(data), UniversalSource::UniversalInline(_)));
    let asset = json!({ "asset": "data/board.yaml" });
    assert!(matches!(source(asset), UniversalSource::UniversalAsset(_)));
    let url = json!({ "url": "https://example.com/board.yaml" });
    assert!(matches!(source(url), UniversalSource::UniversalUrl(_)));
    let file = json!({ "file": "~/board.yaml" });
    assert!(matches!(source(file), UniversalSource::UniversalFile(_)));
    let command = json!({ "command": "example.board.data", "args": { "board": "launch" } });
    assert!(matches!(
        source(command),
        UniversalSource::UniversalCommand(_)
    ));
    let items = json!({ "items": { "kinds": ["task"] } });
    assert!(matches!(source(items), UniversalSource::UniversalItems(_)));
    let both = json!({ "url": "https://example.com/a.yaml", "file": "~/a.yaml" });
    assert!(serde_json::from_value::<UniversalSource>(both).is_err());
}

fn roundtrip<T: DeserializeOwned + Serialize>(vector: &Vector) {
    let typed: T = serde_json::from_value(vector.instance.clone())
        .unwrap_or_else(|e| panic!("{} does not deserialize: {e}", vector.file));
    let back = serde_json::to_value(&typed).unwrap();
    assert_eq!(
        back, vector.instance,
        "{} changed in a round trip",
        vector.file
    );
}

#[test]
fn valid_vectors_roundtrip_through_generated_types() {
    for spec in ["bridge", "app", "init"] {
        for vector in vectors(spec).iter().filter(|v| v.valid) {
            match vector.target.as_str() {
                "BridgeRequest" => roundtrip::<BridgeRequest>(vector),
                "BridgeResponse" => roundtrip::<BridgeResponse>(vector),
                "BridgeEvent" => roundtrip::<BridgeEvent>(vector),
                "FsReadResult" => roundtrip::<FsReadResult>(vector),
                "FsUrlResult" => roundtrip::<FsUrlResult>(vector),
                "FsWriteResult" => roundtrip::<FsWriteResult>(vector),
                "FsHistoryResult" => roundtrip::<FsHistoryResult>(vector),
                "FsRestoreResult" => roundtrip::<FsRestoreResult>(vector),
                "FsStatResult" => roundtrip::<FsStatResult>(vector),
                "PermQueryResult" => roundtrip::<PermQueryResult>(vector),
                "PermRequestResult" => roundtrip::<PermRequestResult>(vector),
                "AppListResult" => roundtrip::<AppListResult>(vector),
                "AppSourceResult" => roundtrip::<desk_bridge::AppSourceResult>(vector),
                "AppStatsResult" => roundtrip::<AppStatsResult>(vector),
                "AppProcessesResult" => roundtrip::<desk_bridge::AppProcessesResult>(vector),
                "CmdRecentResult" => roundtrip::<CmdRecentResult>(vector),
                "StoreGetResult" => roundtrip::<StoreGetResult>(vector),
                "SettingsListResult" => roundtrip::<SettingsListResult>(vector),
                "CatalogGetResult" => roundtrip::<CatalogGetResult>(vector),
                "MarketListResult" => roundtrip::<MarketListResult>(vector),
                "AppRemoveResult" => roundtrip::<desk_bridge::AppRemoveResult>(vector),
                "AppExportRequest" => roundtrip::<desk_bridge::AppExportRequest>(vector),
                "AppExportResult" => roundtrip::<desk_bridge::AppExportResult>(vector),
                "AppSubmitRequest" => roundtrip::<desk_bridge::AppSubmitRequest>(vector),
                "AppSubmitResult" => roundtrip::<desk_bridge::AppSubmitResult>(vector),
                "MarketSearchResult" => roundtrip::<desk_bridge::MarketSearchResult>(vector),
                "ConnectorListResult" => roundtrip::<ConnectorListResult>(vector),
                "CmdUndoResult" => roundtrip::<CmdUndoResult>(vector),
                "CmdRedoResult" => roundtrip::<CmdRedoResult>(vector),
                "CmdToolsResult" => roundtrip::<CmdToolsResult>(vector),
                "ShellOpenResult" => roundtrip::<ShellOpenResult>(vector),
                "AccountStatusResult" => roundtrip::<AccountStatusResult>(vector),
                "AccountSettingsGetResult" => roundtrip::<AccountSettingsGetResult>(vector),
                "AgentListResult" => roundtrip::<AgentListResult>(vector),
                "AgentsListResult" => roundtrip::<AgentsListResult>(vector),
                "AgentsSessionsResult" => roundtrip::<AgentsSessionsResult>(vector),
                "AgentsTranscriptResult" => roundtrip::<AgentsTranscriptResult>(vector),
                "AgentsImportResult" => roundtrip::<AgentsImportResult>(vector),
                "AgentsAskResult" => roundtrip::<AgentsAskResult>(vector),
                "AgentsRunsResult" => roundtrip::<AgentsRunsResult>(vector),
                "AgentsAccountsResult" => roundtrip::<desk_bridge::AgentsAccountsResult>(vector),
                "AgentsUsageResult" => roundtrip::<desk_bridge::AgentsUsageResult>(vector),
                "LocalAgentAccount" => roundtrip::<desk_bridge::LocalAgentAccount>(vector),
                "UsageRow" => roundtrip::<desk_bridge::UsageRow>(vector),
                "AgentsLimitsResult" => roundtrip::<desk_bridge::AgentsLimitsResult>(vector),
                "AccountLimits" => roundtrip::<desk_bridge::AccountLimits>(vector),
                "LimitWindow" => roundtrip::<desk_bridge::LimitWindow>(vector),
                "AgentsReporterPlanResult" => {
                    roundtrip::<desk_bridge::AgentsReporterPlanResult>(vector)
                }
                "UiSurfaceStateRequest" => roundtrip::<UiSurfaceStateRequest>(vector),
                "UiSurfaceStateResult" => roundtrip::<UiSurfaceStateResult>(vector),
                "AppManifest" => roundtrip::<AppManifest>(vector),
                "Permission" => roundtrip::<Permission>(vector),
                "InitDocument" => roundtrip::<InitDocument>(vector),
                "InitSettingKey" => roundtrip::<InitSettingKey>(vector),
                "InitGetResult" => roundtrip::<InitGetResult>(vector),
                "ProfileFile" => roundtrip::<ProfileFile>(vector),
                "KeysFile" => roundtrip::<KeysFile>(vector),
                "AppsLock" => roundtrip::<AppsLock>(vector),
                "AppContributes" => roundtrip::<AppContributes>(vector),
                "PaletteResults" => roundtrip::<PaletteResults>(vector),
                "ViewListResult" => roundtrip::<ViewListResult>(vector),
                "ViewGetResult" => roundtrip::<ViewGetResult>(vector),
                "ThemePackage" => roundtrip::<ThemePackage>(vector),
                "DesignSystemPackage" => roundtrip::<DesignSystemPackage>(vector),
                "ThemeVariant" => roundtrip::<ThemeVariant>(vector),
                "ThemeType" => roundtrip::<ThemeType>(vector),
                "ThemeBundle" => roundtrip::<ThemeBundle>(vector),
                "ThemeExportResult" => roundtrip::<ThemeExportResult>(vector),
                "ThemeIndex" => roundtrip::<ThemeIndex>(vector),
                "ThemeMarketListResult" => roundtrip::<ThemeMarketListResult>(vector),
                "ThemeMarketFetchResult" => roundtrip::<ThemeMarketFetchResult>(vector),
                "ThemeTokensResult" => roundtrip::<ThemeTokensResult>(vector),
                "StudioAgentsListResult" => roundtrip::<StudioAgentsListResult>(vector),
                "StudioAgentsCreateResult" => roundtrip::<StudioAgentsCreateResult>(vector),
                "StudioAgentsRemoveResult" => roundtrip::<StudioAgentsRemoveResult>(vector),
                "StudioAgentsFacetsResult" => roundtrip::<StudioAgentsFacetsResult>(vector),
                "StudioAgentsPictureResult" => roundtrip::<StudioAgentsPictureResult>(vector),
                "StudioAgentsPromptUpdateResult" => {
                    roundtrip::<StudioAgentsPromptUpdateResult>(vector)
                }
                "StudioCatalogListResult" => roundtrip::<StudioCatalogListResult>(vector),
                "StudioCatalogRecommendResult" => roundtrip::<StudioCatalogRecommendResult>(vector),
                "StudioCatalogUseResult" => roundtrip::<StudioCatalogUseResult>(vector),
                "StudioConversationsListResult" => {
                    roundtrip::<StudioConversationsListResult>(vector)
                }
                "StudioSpacesListResult" => roundtrip::<StudioSpacesListResult>(vector),
                "StudioSpacesGetResult" => roundtrip::<StudioSpacesGetResult>(vector),
                "ComputerPermissionsStatusResult" => {
                    roundtrip::<ComputerPermissionsStatusResult>(vector)
                }
                "SystemAccessResult" => roundtrip::<desk_bridge::SystemAccessResult>(vector),
                "SystemAccessOpenResult" => {
                    roundtrip::<desk_bridge::SystemAccessOpenResult>(vector)
                }
                "ComputerScreenshotResult" => roundtrip::<ComputerScreenshotResult>(vector),
                "ComputerStepsRunResult" => {
                    roundtrip::<desk_bridge::ComputerStepsRunResult>(vector)
                }
                "ComputerStepsTrailResult" => {
                    roundtrip::<desk_bridge::ComputerStepsTrailResult>(vector)
                }
                "SeenSearchResult" => roundtrip::<desk_bridge::SeenSearchResult>(vector),
                "SeenShowResult" => roundtrip::<desk_bridge::SeenShowResult>(vector),
                "SeenStatusResult" => roundtrip::<desk_bridge::SeenStatusResult>(vector),
                "AudioCaptureStartResult" => {
                    roundtrip::<desk_bridge::AudioCaptureStartResult>(vector)
                }
                "UiSurfaceSnapshotResult" => roundtrip::<UiSurfaceSnapshotResult>(vector),
                "ComputerAxTreeResult" => roundtrip::<ComputerAxTreeResult>(vector),
                "ComputerInputClickResult" => roundtrip::<ComputerInputClickResult>(vector),
                "NetConnectResult" => roundtrip::<NetConnectResult>(vector),
                "DbOpenResult" => roundtrip::<desk_bridge::DbOpenResult>(vector),
                "DbRunResult" => roundtrip::<desk_bridge::DbRunResult>(vector),
                "DbScriptResult" => roundtrip::<desk_bridge::DbScriptResult>(vector),
                "DbDescribeResult" => roundtrip::<desk_bridge::DbDescribeResult>(vector),
                "DbFetchResult" => roundtrip::<desk_bridge::DbFetchResult>(vector),
                "DbCopyResult" => roundtrip::<desk_bridge::DbCopyResult>(vector),
                "DbListResult" => roundtrip::<desk_bridge::DbListResult>(vector),
                "DbPasswordsListResult" => roundtrip::<desk_bridge::DbPasswordsListResult>(vector),
                "WebOpenResult" => roundtrip::<desk_bridge::WebOpenResult>(vector),
                "WebReadResult" => roundtrip::<desk_bridge::WebReadResult>(vector),
                "WebActResult" => roundtrip::<desk_bridge::WebActResult>(vector),
                "DialogOpenResult" => roundtrip::<desk_bridge::DialogOpenResult>(vector),
                "DialogSaveResult" => roundtrip::<desk_bridge::DialogSaveResult>(vector),
                "BrainDesk" => roundtrip::<BrainDesk>(vector),
                "BrainStopResult" => roundtrip::<desk_bridge::BrainStopResult>(vector),
                "BrainHaltResult" => roundtrip::<desk_bridge::BrainHaltResult>(vector),
                "BrainUndoResult" => roundtrip::<desk_bridge::BrainUndoResult>(vector),
                "BrainActsResult" => roundtrip::<desk_bridge::BrainActsResult>(vector),
                "StudioMessagesListResult" => {
                    roundtrip::<desk_bridge::StudioMessagesListResult>(vector)
                }
                "StudioChatAskResult" => roundtrip::<desk_bridge::StudioChatAskResult>(vector),
                "StudioChatSendResult" => roundtrip::<desk_bridge::StudioChatSendResult>(vector),
                "StudioChatAttachResult" => {
                    roundtrip::<desk_bridge::StudioChatAttachResult>(vector)
                }
                "StudioChatStopResult" => roundtrip::<desk_bridge::StudioChatStopResult>(vector),
                "StudioChatAnswerResult" => {
                    roundtrip::<desk_bridge::StudioChatAnswerResult>(vector)
                }
                "StudioAgentsModelsResult" => {
                    roundtrip::<desk_bridge::StudioAgentsModelsResult>(vector)
                }
                "StudioConversationsApprovalResult" => {
                    roundtrip::<desk_bridge::StudioConversationsApprovalResult>(vector)
                }
                "StudioOutputsListResult" => {
                    roundtrip::<desk_bridge::StudioOutputsListResult>(vector)
                }
                "StudioGoalsJobsResult" => roundtrip::<desk_bridge::StudioGoalsJobsResult>(vector),
                "StudioMessagesFindResult" => {
                    roundtrip::<desk_bridge::StudioMessagesFindResult>(vector)
                }
                "StudioMessagesPinsResult" => {
                    roundtrip::<desk_bridge::StudioMessagesPinsResult>(vector)
                }
                "StudioSkillsCommandsResult" => {
                    roundtrip::<desk_bridge::StudioSkillsCommandsResult>(vector)
                }
                "StudioGoalsDefinitionResult" => {
                    roundtrip::<desk_bridge::StudioGoalsDefinitionResult>(vector)
                }
                "StudioRoutinesRunResult" => {
                    roundtrip::<desk_bridge::StudioRoutinesRunResult>(vector)
                }
                "StudioRoutinesUpdateResult" => {
                    roundtrip::<desk_bridge::StudioRoutinesUpdateResult>(vector)
                }
                "StudioTopicsListResult" => {
                    roundtrip::<desk_bridge::StudioTopicsListResult>(vector)
                }
                "StudioRoutinesListResult" => {
                    roundtrip::<desk_bridge::StudioRoutinesListResult>(vector)
                }
                "StudioConversationsReadResult" => {
                    roundtrip::<desk_bridge::StudioConversationsReadResult>(vector)
                }
                "BrainConversationsListResult" => {
                    roundtrip::<desk_bridge::BrainConversationsListResult>(vector)
                }
                "BrainConversationsGetResult" => {
                    roundtrip::<desk_bridge::BrainConversationsGetResult>(vector)
                }
                "BrainDelegationsListResult" => {
                    roundtrip::<desk_bridge::BrainDelegationsListResult>(vector)
                }
                "BrainConnectionsListResult" => {
                    roundtrip::<desk_bridge::BrainConnectionsListResult>(vector)
                }
                "BrainConnectionsCheckResult" => {
                    roundtrip::<desk_bridge::BrainConnectionsCheckResult>(vector)
                }
                "BrainRevertResult" => roundtrip::<desk_bridge::BrainRevertResult>(vector),
                "BrainStatusResult" => roundtrip::<desk_bridge::BrainStatusResult>(vector),
                "BrainForeseeResult" => roundtrip::<desk_bridge::BrainForeseeResult>(vector),
                "MessageCatalog" => roundtrip::<desk_bridge::MessageCatalog>(vector),
                "AccountConnectors" => roundtrip::<desk_bridge::AccountConnectors>(vector),
                "VoiceHearResult" => roundtrip::<desk_bridge::VoiceHearResult>(vector),
                "PhoneStatusResult" => roundtrip::<desk_bridge::PhoneStatusResult>(vector),
                "PhonePairResult" => roundtrip::<desk_bridge::PhonePairResult>(vector),
                "PhoneTellResult" => roundtrip::<desk_bridge::PhoneTellResult>(vector),
                "MessengerStatusResult" => roundtrip::<desk_bridge::MessengerStatusResult>(vector),
                "MessengerSendResult" => roundtrip::<desk_bridge::MessengerSendResult>(vector),
                "FriendsStatusResult" => roundtrip::<desk_bridge::FriendsStatusResult>(vector),
                "FriendsSendResult" => roundtrip::<desk_bridge::FriendsSendResult>(vector),
                "CallCheckResult" => roundtrip::<desk_bridge::CallCheckResult>(vector),
                "AttentionGetResult" => roundtrip::<desk_bridge::AttentionGetResult>(vector),
                "AttentionNotesResult" => roundtrip::<desk_bridge::AttentionNotesResult>(vector),
                "ComputerAxFindResult" => roundtrip::<desk_bridge::ComputerAxFindResult>(vector),
                "ComputerPageResult" => roundtrip::<desk_bridge::ComputerPageResult>(vector),
                "ComputerScreenTextResult" => {
                    roundtrip::<desk_bridge::ComputerScreenTextResult>(vector)
                }
                "ComputerAppsInstalledResult" => {
                    roundtrip::<desk_bridge::ComputerAppsInstalledResult>(vector)
                }
                "ComputerAppsUsageResult" => {
                    roundtrip::<desk_bridge::ComputerAppsUsageResult>(vector)
                }
                "ComputerAppsIconsResult" => {
                    roundtrip::<desk_bridge::ComputerAppsIconsResult>(vector)
                }
                "ComputerCheckResult" => roundtrip::<desk_bridge::ComputerCheckResult>(vector),
                "ComputerChooseResult" => roundtrip::<desk_bridge::ComputerChooseResult>(vector),
                "ComputerDoResult" => roundtrip::<desk_bridge::ComputerDoResult>(vector),
                "SystemActResult" => roundtrip::<desk_bridge::SystemActResult>(vector),
                "WorkGetResult" => roundtrip::<desk_bridge::WorkGetResult>(vector),
                "WorkSetResult" => roundtrip::<desk_bridge::WorkSetResult>(vector),
                "WorkClearResult" => roundtrip::<desk_bridge::WorkClearResult>(vector),
                "WorkStopResult" => roundtrip::<desk_bridge::WorkStopResult>(vector),
                other => panic!("{}: no Rust type mapped for {other}", vector.file),
            }
        }
    }
}

#[test]
fn perm_request_result_says_why_nobody_was_asked() {
    let earlier = PermRequestResult {
        granted: false,
        grant: None,
        reason: Some(RefusalReason::RefusedEarlier),
    };
    assert_eq!(
        serde_json::to_value(&earlier).unwrap(),
        json!({ "granted": false, "reason": "refused-earlier" })
    );
    let asked = PermRequestResult {
        granted: false,
        grant: None,
        reason: None,
    };
    assert_eq!(
        serde_json::to_value(&asked).unwrap(),
        json!({ "granted": false })
    );
}

#[test]
fn generated_init_types_refuse_unknown_keys() {
    assert!(serde_json::from_value::<InitDocument>(json!({ "theme": "dark" })).is_err());
    assert!(serde_json::from_value::<InitDocument>(json!({ "sync": { "on": true } })).is_err());
}

#[test]
fn generated_types_reject_a_request_without_scope() {
    let request = json!({ "id": 1, "method": "fs.read", "params": { "path": "~/a.txt" } });
    assert!(serde_json::from_value::<BridgeRequest>(request).is_err());
    let query = json!({ "id": 2, "method": "data.query", "params": { "query": {} } });
    assert!(serde_json::from_value::<BridgeRequest>(query).is_err());
}

#[test]
fn typed_view_results_say_where_each_view_came_from() {
    let mut docs = app_schemas();
    docs.extend(schemas("bridge/v0"));
    let validator = validators(&docs);
    let summary = |id: &str, source, app: Option<&str>| ViewSummary {
        id: id.to_owned(),
        version: Some("0.1.0".to_owned()),
        r#type: None,
        sections: None,
        title: "Today".to_owned(),
        description: None,
        source,
        app: app.map(str::to_owned),
    };
    let listed = ViewListResult {
        views: vec![
            summary("desk.today", ViewSource::App, Some("desk.today")),
            summary("example.notes", ViewSource::File, None),
        ],
    };
    let listed = serde_json::to_value(&listed).unwrap();
    assert!(validator("ViewListResult").is_valid(&listed), "{listed}");
    assert_eq!(listed["views"][0]["source"], "app");
    assert_eq!(listed["views"][1]["source"], "file");
    assert_eq!(listed["views"][1].get("app"), None);

    let vector = specs().join("bridge/v0/vectors/valid/view-get-result-app.json");
    let view = read_json(&vector)["instance"]["view"].take();
    let unnamed = json!({ "view": view, "source": "app" });
    assert!(!validator("ViewGetResult").is_valid(&unnamed), "{unnamed}");
}

#[test]
fn a_value_that_fell_back_says_where_it_is_and_a_migrated_one_says_its_old_name() {
    let vector = specs().join("bridge/v0/vectors/valid/settings-invalid-event.json");
    let event: BridgeEvent = serde_json::from_value(read_json(&vector)["instance"].take()).unwrap();
    let BridgeEvent::SettingsInvalid(invalid) = event else {
        panic!("settings.invalid is its own event");
    };
    assert_eq!(
        (invalid.data.file.as_deref(), invalid.data.line),
        (Some("~/.desk/init.yaml"), Some(7))
    );

    let vector = specs().join("bridge/v0/vectors/valid/settings-list-result-migrated.json");
    let listed: SettingsListResult =
        serde_json::from_value(read_json(&vector)["instance"].take()).unwrap();
    let migrated: Vec<Option<&str>> = listed
        .settings
        .iter()
        .map(|setting| setting.migrated_from.as_deref())
        .collect();
    assert_eq!(migrated, [None, Some("desk.theme.mode")]);
}
