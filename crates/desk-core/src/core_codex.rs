//! Codex's model catalog and the directory tree of its recorded projects.

use crate::handler::{Answer, Core, error, json, sys_error};
use crate::local_agents::{models, program_for, run_path};
use desk_bridge::{
    AgentsArchiveParams, AgentsArchiveResult, AgentsModelsResult, AgentsParams,
    AgentsProjectFilesParams, AgentsProjectFilesResult, CodexProjectEntry, ErrorCode, LocalAgentId,
    LocalAgentSource,
};
use std::{fs, path::PathBuf};

const PAGE: usize = 256;

impl Core {
    /// Local-agent metadata and attachments observe the same private folders and read grants as file calls.
    pub(crate) fn agent_file_path(
        &self,
        caller: &str,
        path: &str,
    ) -> Result<PathBuf, desk_bridge::BridgeError> {
        let resolved = self.resolve(path)?;
        let place = crate::fs_reach::real(&resolved);
        if caller == "desk" {
            return Ok(place);
        }
        let path = crate::core_dialog::bridge_path(&resolved, self.home()).ok_or_else(|| {
            error(
                ErrorCode::InvalidParams,
                "Invalid local agent file path".to_owned(),
            )
        })?;
        let scope = desk_bridge::Permission::FsRead(desk_bridge::FsReadPermission {
            permission: Default::default(),
            paths: vec![path.clone()],
        });
        let target = crate::perm::Target::Path(&path);
        // Check the resolved target against the actual grant, including any symlinks in its root.
        let grant = {
            let engine = self.permissions();
            let id = engine
                .authorize(caller, &scope, &target)
                .map_err(crate::handler::denied)?;
            engine
                .grants(caller)
                .into_iter()
                .find(|grant| grant.grant_id == id)
        }
        .ok_or_else(|| {
            error(
                ErrorCode::PermissionDenied,
                "File read grant unavailable".to_owned(),
            )
        })?;
        self.reach(caller, &grant.permission, &path, &resolved)?;
        self.check(caller, &scope, &target)?;
        Ok(place)
    }

    pub(crate) fn agents_models(&self, caller: &str, params: AgentsParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let program = program_for(agents, LocalAgentId::Codex)
            .ok_or_else(|| error(ErrorCode::Unsupported, "Codex is not installed".to_owned()))?;
        let models = models::list(&program, self.home(), run_path(agents)).map_err(sys_error)?;
        json(AgentsModelsResult { models })
    }

    pub(crate) fn agents_archive(&self, caller: &str, params: AgentsArchiveParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let id = &params.session_id;
        let found = agents
            .scan(LocalAgentId::Codex)
            .into_iter()
            .find(|found| &found.session.id == id)
            .ok_or_else(|| {
                error(
                    ErrorCode::NotFound,
                    "Codex no longer has that thread".to_owned(),
                )
            })?;
        if found.session.archived != params.archived {
            let program = program_for(agents, LocalAgentId::Codex).ok_or_else(|| {
                error(ErrorCode::Unsupported, "Codex is not installed".to_owned())
            })?;
            models::archive(&program, self.home(), run_path(agents), id, params.archived)
                .map_err(sys_error)?;
            self.agents_changed(LocalAgentId::Codex);
        }
        json(AgentsArchiveResult {
            archived: params.archived,
        })
    }

    pub(crate) fn agents_project_files(
        &self,
        caller: &str,
        params: AgentsProjectFilesParams,
    ) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let root = self.resolve(&params.root)?;
        let allowed = agents
            .scan(LocalAgentId::Codex)
            .into_iter()
            .map(|found| found.session)
            .chain(
                agents
                    .sessions(LocalAgentId::Codex, LocalAgentSource::Desk)
                    .into_iter()
                    .map(|found| found.session),
            )
            .any(|session| {
                session.project_root.or(session.cwd).as_deref() == Some(params.root.as_str())
            });
        if !allowed {
            return Err(error(
                ErrorCode::NotFound,
                "Codex has no project in that folder".to_owned(),
            ));
        }
        let root = root.canonicalize().map_err(|why| sys_error(why.into()))?;
        let path = params.directory.as_deref().unwrap_or(&params.root);
        let dir = self
            .agent_file_path(caller, path)?
            .canonicalize()
            .map_err(|why| sys_error(why.into()))?;
        if !dir.starts_with(&root) {
            return Err(error(
                ErrorCode::InvalidParams,
                "The directory is outside the project".to_owned(),
            ));
        }
        let mut entries = Vec::new();
        let mut truncated = false;
        for (index, entry) in fs::read_dir(dir)
            .map_err(|why| sys_error(why.into()))?
            .enumerate()
        {
            if index == PAGE * 16 {
                truncated = true;
                break;
            }
            let Ok(entry) = entry else { continue };
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name == ".git" || name.contains('\\') || !(kind.is_file() || kind.is_dir()) {
                continue;
            }
            entries.push(CodexProjectEntry {
                path: format!("{}/{name}", path.trim_end_matches('/')),
                name,
                directory: kind.is_dir(),
            });
        }
        entries.sort_unstable_by(|a, b| b.directory.cmp(&a.directory).then(a.name.cmp(&b.name)));
        truncated |= entries.len() > PAGE;
        entries.truncate(PAGE);
        json(AgentsProjectFilesResult { entries, truncated })
    }
}
