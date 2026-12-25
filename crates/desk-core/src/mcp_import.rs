//! mcp.previewImport (ADR 0561): the MCP servers another tool already lists in its own user
//! configuration (Claude Desktop, Claude Code, VS Code, Cursor, Codex), turned into drafts the person
//! picks from. It reads one known file per tool, launches and writes nothing, and never answers a
//! variable's value: only its name. Importing is `mcp.save` of the drafts picked, so an imported
//! server is added off and asks for approval like one typed in.

mod jsonc;
mod read;

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{
    ErrorCode, McpImportDraft, McpImportSource, McpImportStatus, McpPreviewImportParams,
    McpPreviewImportResult,
};

use crate::cmd_ids::mcp_caller;
use crate::handler::{Answer, Core, error, json};
use crate::local_agents::LocalAgentsOptions;
use crate::mcp_local::DeviceServer;
use crate::sync::lock;
use read::Found;

/// The largest file read.
const FILE_MAX: u64 = 4 * 1024 * 1024;
/// The most drafts answered.
const DRAFTS_MAX: usize = 64;

impl Core {
    pub(crate) fn mcp_preview_import(
        &self,
        caller: &str,
        params: McpPreviewImportParams,
    ) -> Answer {
        self.mcp_check(caller, params.scope)?;
        let places = match &self.local_agents {
            Some(agents) => agents.options.clone(),
            None => LocalAgentsOptions::new(self.home(), None),
        };
        let path = file_of(params.source, &places);
        let file = shown(&path, &places.home);
        let (found, mut servers) = match read_file(params.source, &path) {
            Ok(Some(servers)) => (true, servers),
            Ok(None) => (false, Vec::new()),
            Err(why) => return Err(error(ErrorCode::InvalidValue, format!("{file}: {why}"))),
        };
        servers.sort_by(|a, b| a.name.cmp(&b.name));
        servers.truncate(DRAFTS_MAX);
        let held = self.mcp_held();
        let mut taken: BTreeSet<String> = held.iter().map(|(id, _)| id.clone()).collect();
        let drafts = servers
            .into_iter()
            .map(|found| draft(found, &held, &mut taken))
            .collect();
        let revision = lock(&self.mcp.local).file.revision;
        json(McpPreviewImportResult {
            found,
            file,
            revision,
            drafts,
        })
    }

    /// Every server init.yaml and this device define, by id, with its launch.
    fn mcp_held(&self) -> Vec<(String, DeviceServer)> {
        let mut held: Vec<_> = self
            .init()
            .mcp
            .into_iter()
            .map(|(id, server)| {
                let launch = DeviceServer {
                    label: None,
                    url: None,
                    command: server.command,
                    args: server.args.unwrap_or_default(),
                    env: server.env.unwrap_or_default(),
                    enabled: true,
                };
                (id, launch)
            })
            .collect();
        let local = lock(&self.mcp.local);
        for (id, server) in &local.file.servers {
            if held.iter().all(|(h, _)| h != id) {
                held.push((id.clone(), server.clone()));
            }
        }
        held
    }
}

/// The file `source` keeps its user servers in.
fn file_of(source: McpImportSource, places: &LocalAgentsOptions) -> PathBuf {
    let home = &places.home;
    let app_data = places
        .app_data
        .clone()
        .unwrap_or_else(|| home.join(".config"));
    match source {
        McpImportSource::ClaudeDesktop => {
            app_data.join("Claude").join("claude_desktop_config.json")
        }
        McpImportSource::ClaudeCode => {
            let inside = places.claude_home.join(".claude.json");
            if inside.is_file() || places.claude_home != home.join(".claude") {
                inside
            } else {
                home.join(".claude.json")
            }
        }
        McpImportSource::Vscode => app_data.join("Code").join("User").join("mcp.json"),
        McpImportSource::Cursor => home.join(".cursor").join("mcp.json"),
        McpImportSource::Codex => places.codex_home.join("config.toml"),
    }
}

/// `path` with `~` for the home folder.
fn shown(path: &Path, home: &Path) -> String {
    match path.strip_prefix(home) {
        Ok(rest) => format!("~/{}", rest.to_string_lossy().replace('\\', "/")),
        Err(_) => path.to_string_lossy().into_owned(),
    }
}

/// The servers the file lists; None when there is no file.
fn read_file(source: McpImportSource, path: &Path) -> Result<Option<Vec<Found>>, String> {
    let Ok(meta) = fs::metadata(path) else {
        return Ok(None);
    };
    if !meta.is_file() {
        return Ok(None);
    }
    if meta.len() > FILE_MAX {
        return Err("the file is larger than the desk reads (4 MB)".to_owned());
    }
    let text = fs::read_to_string(path).map_err(|e| format!("could not be read ({e})"))?;
    let servers = match source {
        McpImportSource::Codex => {
            let table: toml::Table = toml::from_str(&text)
                .map_err(|e| format!("is not valid TOML ({})", e.message()))?;
            read::codex_servers(&table)
        }
        McpImportSource::Vscode => {
            read::json_servers(&parse_json(&jsonc::plain(&text))?, "servers")
        }
        _ => read::json_servers(&parse_json(&text)?, "mcpServers"),
    };
    Ok(Some(servers))
}

fn parse_json(text: &str) -> Result<serde_json::Value, String> {
    serde_json::from_str(text).map_err(|e| format!("is not valid JSON (line {})", e.line()))
}

/// What importing `found` would do, judged against the servers `held` and the ids `taken`.
fn draft(
    found: Found,
    held: &[(String, DeviceServer)],
    taken: &mut BTreeSet<String>,
) -> McpImportDraft {
    let env: Vec<String> = found.env.keys().cloned().collect();
    let values = found
        .env
        .iter()
        .filter(|(_, written)| **written)
        .map(|(name, _)| name.clone())
        .collect();
    let mut draft = McpImportDraft {
        id: None,
        status: McpImportStatus::Unsupported,
        command: found.command.clone(),
        url: found.url.clone(),
        args: found.args.clone(),
        env: env.clone(),
        values,
        reason: found.reason.clone(),
        name: found.name.chars().take(200).collect(),
    };
    if found.reason.is_some() {
        return draft;
    }
    let launch = DeviceServer {
        label: None,
        command: found.command.unwrap_or_default(),
        url: found.url,
        args: found.args,
        env,
        enabled: false,
    };
    if let Some((id, _)) = held.iter().find(|(_, server)| server.same_launch(&launch)) {
        draft.id = Some(id.clone());
        draft.status = McpImportStatus::Same;
        return draft;
    }
    let id = free_id(&slug(&found.name), taken);
    taken.insert(id.clone());
    draft.id = Some(id);
    draft.status = McpImportStatus::New;
    draft
}

/// `name` as a server id: lowercase letters, digits and `-`, starting with a letter, at most 32.
fn slug(name: &str) -> String {
    let mut id = String::new();
    for c in name.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            id.push(c);
        } else if !id.ends_with('-') {
            id.push('-');
        }
    }
    let mut id = id.trim_matches('-').to_owned();
    if !id.starts_with(|c: char| c.is_ascii_lowercase()) {
        id = format!("mcp-{id}").trim_end_matches('-').to_owned();
    }
    cut(&id, 32)
}

/// `base`, or `base-2`, `base-3`, … the first that nothing holds.
fn free_id(base: &str, taken: &BTreeSet<String>) -> String {
    if !taken.contains(base) {
        return base.to_owned();
    }
    (2..)
        .map(|n| {
            let suffix = format!("-{n}");
            format!("{}{suffix}", cut(base, 32 - suffix.len()))
        })
        .find(|id| !taken.contains(id) && mcp_caller(id).is_some())
        .unwrap_or_else(|| base.to_owned())
}

fn cut(id: &str, max: usize) -> String {
    id.chars()
        .take(max)
        .collect::<String>()
        .trim_end_matches('-')
        .to_owned()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::{free_id, slug};

    #[test]
    fn names_become_ids() {
        assert_eq!(slug("My Server"), "my-server");
        assert_eq!(slug("@scope/pkg_name"), "scope-pkg-name");
        assert_eq!(slug("7zip"), "mcp-7zip");
        assert_eq!(slug("!!!"), "mcp");
        assert_eq!(slug(&"a".repeat(40)).len(), 32);
        let taken: BTreeSet<String> = ["notes".into(), "notes-2".into()].into();
        assert_eq!(free_id("notes", &taken), "notes-3");
        assert_eq!(free_id("fresh", &taken), "fresh");
    }
}
