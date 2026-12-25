//! Filter and sort local sessions before returning a page and its project counts.
use crate::handler::{Answer, Core, json};
use desk_bridge::{
    AgentsSessionsParams, AgentsSessionsResult, LocalAgentId, LocalAgentProject, LocalAgentSession,
    LocalAgentSessionSort, LocalAgentSortDirection, LocalAgentSource,
};
use std::collections::BTreeMap;
fn project_of(session: &LocalAgentSession) -> Option<&str> {
    session
        .project_root
        .as_deref()
        .or(session.cwd.as_deref())
        .filter(|p| !p.is_empty())
}

impl Core {
    pub(crate) fn agents_sessions(&self, caller: &str, params: AgentsSessionsParams) -> Answer {
        let agents = self.agents_for(caller, params.scope)?;
        let from = params.from.unwrap_or(LocalAgentSource::Local);
        if from != LocalAgentSource::Desk {
            Self::found_agent(agents, params.agent)?;
        }
        let query = params.query.unwrap_or_default().to_lowercase();
        let words: Vec<&str> = query.split_whitespace().collect();
        let mut matching: Vec<_> = agents
            .sessions(params.agent, from)
            .into_iter()
            .map(|f| f.session)
            .filter(|s| {
                if params.hide_reviews == Some(true)
                    && s.agent == LocalAgentId::Codex
                    && s.model.as_deref() == Some("codex-auto-review")
                {
                    return false;
                }
                if params
                    .project
                    .as_deref()
                    .is_some_and(|p| project_of(s) != Some(p))
                {
                    return false;
                }
                let text = [
                    Some(&s.title),
                    s.cwd.as_ref(),
                    s.branch.as_ref(),
                    s.origin_cwd.as_ref(),
                    s.project_root.as_ref(),
                ]
                .into_iter()
                .flatten()
                .map(|t| t.to_lowercase())
                .collect::<Vec<_>>()
                .join(" ");
                words.iter().all(|w| text.contains(w))
            })
            .collect();
        let projects =
            (params.agent == LocalAgentId::Codex && params.project.is_none()).then(|| {
                let mut counts = BTreeMap::<String, u64>::new();
                for root in matching.iter().filter_map(project_of) {
                    *counts.entry(root.to_owned()).or_default() += 1;
                }
                counts
                    .into_iter()
                    .map(|(root, count)| LocalAgentProject { root, count })
                    .collect()
            });
        if params.sort_by.is_some() || params.direction.is_some() {
            let sort = params.sort_by.unwrap_or(LocalAgentSessionSort::Updated);
            matching.sort_by_cached_key(|s| {
                let key = match sort {
                    LocalAgentSessionSort::Updated => s.updated_at.clone(),
                    LocalAgentSessionSort::Created => {
                        s.started_at.as_ref().unwrap_or(&s.updated_at).clone()
                    }
                    LocalAgentSessionSort::Title => {
                        let title = s.title.trim();
                        if title.is_empty() {
                            s.id.chars().take(8).collect::<String>().to_lowercase()
                        } else {
                            title.to_lowercase()
                        }
                    }
                };
                (key, s.id.clone())
            });
            if params.direction != Some(LocalAgentSortDirection::Asc) {
                matching.reverse();
            }
        }
        let total = matching.len() as u64;
        let offset = usize::try_from(params.offset.unwrap_or(0)).unwrap_or(usize::MAX);
        let limit = usize::try_from(params.limit.unwrap_or(50).clamp(1, 200)).unwrap_or(50);
        let sessions = matching.into_iter().skip(offset).take(limit).collect();
        json(AgentsSessionsResult {
            sessions,
            total,
            projects,
        })
    }
}
