//! Claude desktop metadata for CLI-backed sessions. Desktop lineage refers to local_* IDs, while
//! transcripts and the Desk bridge use CLI IDs.
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use desk_bridge::LocalAgentSession;
use serde_json::Value;

use super::claude::children;
use super::lines::text;
use super::{LocalAgents, is_session_id, title_of};

#[derive(Clone)]
pub(super) struct Desktop {
    cli_id: String,
    app_id: Option<String>,
    parent_id: Option<String>,
    archived: bool,
    title: Option<String>,
    cwd: Option<String>,
    origin_cwd: Option<String>,
    branch: Option<String>,
    model: Option<String>,
    created_at: Option<String>,
    active_at: Option<String>,
}

impl Desktop {
    pub(super) fn apply(&self, session: &mut LocalAgentSession) {
        session.archived = self.archived;
        if let Some(title) = &self.title {
            session.title = title_of(title);
        }
        session.origin_cwd.clone_from(&self.origin_cwd);
        session.parent_session_id.clone_from(&self.parent_id);
        if session.cwd.is_none() {
            session.cwd.clone_from(&self.cwd);
        }
        if session.branch.is_none() {
            session.branch.clone_from(&self.branch);
        }
        if session.model.is_none() {
            session.model.clone_from(&self.model);
        }
        if self.created_at.is_some() {
            session.started_at.clone_from(&self.created_at);
        }
        if let Some(at) = &self.active_at
            && at > &session.updated_at
        {
            session.updated_at.clone_from(at);
        }
    }
}

type Stamp = (u64, Option<SystemTime>);
pub(super) type DesktopCache = HashMap<PathBuf, (Stamp, Option<Desktop>)>;

pub(super) fn read(agents: &LocalAgents) -> HashMap<String, Desktop> {
    let Some(app_data) = &agents.options.app_data else {
        return HashMap::new();
    };
    let root = app_data.join("Claude").join("claude-code-sessions");
    let mut cache = crate::sync::lock(&agents.desktop);
    let mut sessions = HashMap::new();
    for account in children(&root).into_iter().filter(|p| p.is_dir()) {
        for org in children(&account).into_iter().filter(|p| p.is_dir()) {
            let entries: Vec<_> = children(&org)
                .iter()
                .filter_map(|path| cached_entry(&mut cache, path))
                .collect();
            let ids: HashMap<_, _> = entries
                .iter()
                .filter_map(|entry| Some((entry.app_id.as_deref()?, entry.cli_id.as_str())))
                .collect();
            for entry in &entries {
                let mut metadata = entry.clone();
                metadata.parent_id = entry
                    .parent_id
                    .as_deref()
                    .and_then(|parent| ids.get(parent).copied())
                    .filter(|parent| *parent != entry.cli_id)
                    .map(str::to_owned);
                sessions.insert(entry.cli_id.clone(), metadata);
            }
        }
    }
    sessions
}

fn cached_entry(cache: &mut DesktopCache, file: &Path) -> Option<Desktop> {
    let name = file.file_name()?.to_str()?;
    if !(name.starts_with("local_") && name.ends_with(".json")) {
        return None;
    }
    let metadata = fs::metadata(file).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let stamp = (metadata.len(), metadata.modified().ok());
    if let Some((prior, entry)) = cache.get(file)
        && *prior == stamp
    {
        return entry.clone();
    }
    let entry = read_entry(file);
    cache.insert(file.to_owned(), (stamp, entry.clone()));
    entry
}

fn read_entry(file: &Path) -> Option<Desktop> {
    let value: Value = serde_json::from_slice(&fs::read(file).ok()?).ok()?;
    let cli_id = text(&value, &["cliSessionId"]).filter(|id| is_session_id(id))?;
    let at = |key: &str| {
        let seconds = value[key].as_u64()? / 1000;
        // The bridge uses four-digit years.
        (seconds < 253_402_300_800).then(|| crate::time::rfc3339(seconds))
    };
    let parent_id = (value["lineageDetached"] != true)
        .then(|| {
            text(&value, &["forkedFromSessionId"])
                .or_else(|| text(&value, &["spawnedFrom", "sessionId"]))
        })
        .flatten()
        .map(str::to_owned);
    Some(Desktop {
        cli_id: cli_id.to_owned(),
        app_id: text(&value, &["sessionId"]).map(str::to_owned),
        parent_id,
        archived: value["isArchived"] == true,
        title: text(&value, &["title"]).map(str::to_owned),
        cwd: text(&value, &["cwd"]).map(str::to_owned),
        origin_cwd: text(&value, &["originCwd"])
            .filter(|path| path.chars().count() <= 4096)
            .map(str::to_owned),
        branch: text(&value, &["branch"])
            .filter(|branch| *branch != "HEAD" && branch.chars().count() <= 256)
            .map(str::to_owned),
        model: text(&value, &["model"]).map(str::to_owned),
        created_at: at("createdAt"),
        active_at: at("lastActivityAt"),
    })
}
