//! The rest of an agent's Studio sheet in its window (ADR 0748), as endue.ai's Outputs and
//! Wallpaper panels read and change it: a page of the files the agent made (`studio.outputs.list`,
//! the shell's alone: a file's name and description are the person's), and its wallpaper set to
//! one endue.ai ships, or none (`studio.agents.wallpaper`).

use desk_bridge::{
    StudioAgentsWallpaperParams, StudioAgentsWallpaperResult, StudioBuiltinWallpaper, StudioOutput,
    StudioOutputsListParams, StudioOutputsListResult,
};
use desk_platform::AgentFile;

use super::map::cut;
use super::rows;
use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

/// A file as the bridge carries it; one without an id or a time when it changed is left out.
fn output(f: AgentFile) -> Option<StudioOutput> {
    let id = cut(f.id.trim(), 128);
    let updated_at = f.updated_at.trim().to_owned();
    if id.is_empty() || updated_at.is_empty() {
        return None;
    }
    let text = |s: String, max: usize| Some(cut(s.trim(), max)).filter(|s| !s.is_empty());
    let name = text(f.filename, 500)
        .or_else(|| {
            f.path
                .rsplit('/')
                .next()
                .and_then(|n| text(n.to_owned(), 500))
        })
        .unwrap_or_else(|| id.clone());
    Some(StudioOutput {
        id,
        name,
        path: text(f.path, 2000),
        content_type: text(f.content_type, 255),
        size_bytes: f.size_bytes,
        description: f.description.and_then(|d| text(d, 2000)),
        created_at: f.created_at.filter(|at| !at.trim().is_empty()),
        updated_at,
    })
}

const fn engine(w: StudioBuiltinWallpaper) -> &'static str {
    match w {
        StudioBuiltinWallpaper::Glyphs => "glyphs",
        StudioBuiltinWallpaper::Constellation => "constellation",
        StudioBuiltinWallpaper::Flow => "flow",
        StudioBuiltinWallpaper::Ripple => "ripple",
        StudioBuiltinWallpaper::Nebula => "nebula",
    }
}

impl Core {
    pub(crate) fn studio_outputs_list(
        &self,
        caller: &str,
        params: StudioOutputsListParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let page = params
            .page
            .map_or(1, |p| u32::try_from(p).unwrap_or(u32::MAX));
        let platform = self.platform_for(caller, params.scope)?;
        let read = platform.agent_files(&agent, page).map_err(failed)?;
        json(StudioOutputsListResult {
            outputs: read.files.into_iter().filter_map(output).collect(),
            more: read.more,
        })
    }

    pub(crate) fn studio_agents_wallpaper(
        &self,
        caller: &str,
        params: StudioAgentsWallpaperParams,
    ) -> Answer {
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let kept = platform
            .set_wallpaper(&agent, params.wallpaper.map(engine))
            .map_err(failed)?;
        json(StudioAgentsWallpaperResult {
            theme: rows::theme(kept),
        })
    }
}
