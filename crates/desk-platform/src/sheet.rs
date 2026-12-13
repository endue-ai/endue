//! The rest of Studio's sheet in the agent's window (ADR 0748), as endue.ai's Outputs and Wallpaper
//! panels read and change it: the agent's files (artifact-service) a page at a time, the most
//! recently changed first, and its wallpaper set to one of endue.ai's five built-in ones or none.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::agents::agent_path;
use crate::http::with_query;
use crate::wire::nullable;
use crate::wire_board::ThemeState;
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The wallpapers endue.ai ships, by their engine.
pub const BUILTIN_WALLPAPERS: [&str; 5] = ["glyphs", "constellation", "flow", "ripple", "nebula"];
/// The files read at a time.
pub const FILES_PAGE: u32 = 30;

/// One file an agent made.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct AgentFile {
    pub id: String,
    #[serde(default, deserialize_with = "nullable")]
    pub filename: String,
    #[serde(default, deserialize_with = "nullable")]
    pub path: String,
    #[serde(default, deserialize_with = "nullable")]
    pub content_type: String,
    #[serde(default)]
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    pub updated_at: String,
}

/// A page of an agent's files, and whether more follow.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FilePage {
    pub files: Vec<AgentFile>,
    pub more: bool,
}

#[derive(Debug, Default, Deserialize)]
struct Pagination {
    #[serde(default)]
    has_next_page: Option<bool>,
}

#[derive(Debug, Default, Deserialize)]
struct Meta {
    #[serde(default)]
    pagination: Option<Pagination>,
}

#[derive(Debug, Deserialize)]
struct Envelope {
    #[serde(default, deserialize_with = "nullable")]
    data: Vec<AgentFile>,
    #[serde(default)]
    meta: Option<Meta>,
}

/// The manifest endue.ai gives a built-in wallpaper: its one layer, the agent's colours, the
/// pointer and a click answered, and a light grain and vignette.
fn builtin(engine: &str) -> Value {
    json!({
        "manifest": {
            "v": 1,
            "layers": [{ "engine": engine, "params": {}, "opacity": 1, "blend": "normal" }],
            "palette": { "accent": "agent", "accent2": "auto", "accent3": "auto" },
            "interaction": { "pointer": true, "reach": 0.5, "click": true },
            "finish": { "grain": 0.5, "vignette": 0.5 },
        },
        "source": { "kind": "builtin", "id": engine },
    })
}

impl Platform {
    /// Page `page` (from 1) of agent `id`'s files, the most recently changed first.
    pub fn agent_files(&self, id: &str, page: u32) -> Result<FilePage> {
        let query = [
            ("agent_id", Some(id.to_owned())),
            ("page", Some(page.max(1).to_string())),
            ("limit", Some(FILES_PAGE.to_string())),
        ];
        let path = with_query("/api/v1/artifacts", &query);
        let page: Envelope = self.read_whole(Method::Get, &path, "artifacts")?;
        let more = page
            .meta
            .and_then(|m| m.pagination)
            .and_then(|p| p.has_next_page)
            .unwrap_or(false);
        Ok(FilePage {
            files: page.data,
            more,
        })
    }

    /// Set agent `id`'s wallpaper to a built-in one, or none; the rest of its theme stays as read.
    pub fn set_wallpaper(&self, id: &str, wallpaper: Option<&str>) -> Result<ThemeState> {
        if wallpaper.is_some_and(|w| !BUILTIN_WALLPAPERS.contains(&w)) {
            let why = "A wallpaper set from the desk is one endue.ai ships";
            return Err(PlatformError::new(ErrorKind::Invalid, why));
        }
        let path = format!("{}/theme", agent_path(id));
        let state: Value = self.read(Method::Get, &path, None, "theme")?;
        if state.get("supported") == Some(&Value::Bool(false)) {
            let why = "endue AI keeps no themes yet";
            return Err(PlatformError::new(ErrorKind::Failed, why));
        }
        let accent = state
            .pointer("/theme/accent")
            .and_then(Value::as_str)
            .filter(|a| !a.is_empty())
            .unwrap_or("agent");
        let doc = json!({ "v": 1, "accent": accent, "wallpaper": wallpaper.map(builtin) });
        self.read(Method::Put, &path, Some(&doc), "theme")
    }
}
