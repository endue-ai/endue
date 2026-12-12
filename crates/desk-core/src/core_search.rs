//! Search is a core primitive: apps publish their own documents; only granted callers read them.
use crate::handler::{Answer, Core, error, io_error, json};
use crate::perm::Target;
use desk_bridge::{
    AppKind, AppStatus, ErrorCode, Permission, SearchDocument, SearchHit, SearchKind,
    SearchOpenParams, SearchQueryParams, SearchQueryResult, SearchReplaceParams,
    SearchSystemParams,
};
use std::collections::{HashSet, VecDeque};
use std::path::PathBuf;
use std::time::{Duration, Instant};

// Kept in a separate namespace so store.set cannot forge or overwrite search documents.
const INDEX: &str = "\0search";
const MAX_INDEX_BYTES: usize = 4 * 1024 * 1024;

#[derive(Default)]
pub(crate) struct RecentResults {
    next: u64,
    paths: VecDeque<(String, String, PathBuf, Instant)>,
}

impl Core {
    pub(crate) fn search_replace(&self, caller: &str, params: SearchReplaceParams) -> Answer {
        if self.registry().running(caller) != Some(true) {
            return Err(error(
                ErrorCode::PermissionDenied,
                "Only enabled installed apps publish documents".into(),
            ));
        }
        let mut ids = HashSet::new();
        let valid = params.documents.len() <= 500
            && params.documents.iter().all(|d| {
                !d.id.is_empty()
                    && d.id.chars().count() <= 256
                    && ids.insert(&d.id)
                    && !d.title.trim().is_empty()
                    && d.title.chars().count() <= 256
                    && d.detail.as_ref().is_none_or(|s| s.chars().count() <= 1024)
                    && d.text.as_ref().is_none_or(|s| s.chars().count() <= 16384)
                    && d.command
                        .as_ref()
                        .is_none_or(|c| c.starts_with(&format!("{caller}.")))
                    && (d.args.is_none() || d.command.is_some())
            });
        let value = serde_json::to_value(&params.documents)
            .map_err(|e| error(ErrorCode::InvalidParams, e.to_string()))?;
        if !valid || value.to_string().len() > MAX_INDEX_BYTES {
            return Err(error(
                ErrorCode::InvalidParams,
                "Invalid search documents or index exceeds 4 MiB".into(),
            ));
        }
        self.store
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .set_bounded(INDEX, caller, value, MAX_INDEX_BYTES)
            .map_err(|e| error(ErrorCode::IoError, e))?;
        json(serde_json::json!({}))
    }

    pub(crate) fn search_query(&self, caller: &str, params: SearchQueryParams) -> Answer {
        self.check(caller, &Permission::SearchRead(params.scope), &Target::None)?;
        if params.query.chars().count() > 256
            || params.limit.is_some_and(|n| !(1..=100).contains(&n))
        {
            return Err(error(
                ErrorCode::InvalidParams,
                "Invalid query or limit".into(),
            ));
        }
        let query = params.query.trim().to_lowercase();
        let words: Vec<_> = query.split_whitespace().collect();
        let mut ranked = Vec::new();
        let apps = self.apps();
        let store = self.store.lock().unwrap_or_else(|e| e.into_inner());
        for app in apps {
            let Some(manifest) = app.manifest else {
                continue;
            };
            if app.status != AppStatus::Ready
                || manifest.kind != AppKind::Ui
                || app.id == "desk.palette"
            {
                continue;
            }
            let detail = manifest.description.unwrap_or_default();
            let hit = SearchHit {
                id: format!("app:{}", app.id),
                title: manifest.name.unwrap_or_else(|| app.id.clone()),
                detail: Some(detail),
                kind: SearchKind::App,
                app: Some(app.id.clone()),
                command: None,
                args: None,
            };
            if let Some(rank) = rank(&hit, &app.id, &query, &words) {
                ranked.push((rank, hit));
            }
            if !app.enabled {
                continue;
            }
            let docs: Vec<SearchDocument> = store
                .get(INDEX, &app.id)
                .and_then(|v| serde_json::from_value(v).ok())
                .unwrap_or_default();
            for doc in docs {
                let hit = SearchHit {
                    id: format!("document:{}:{}", app.id, doc.id),
                    title: doc.title,
                    detail: doc.detail,
                    kind: SearchKind::Document,
                    app: Some(app.id.clone()),
                    command: doc.command,
                    args: doc.args,
                };
                if let Some(rank) = rank(&hit, doc.text.as_deref().unwrap_or(""), &query, &words) {
                    ranked.push((rank, hit));
                }
            }
        }
        ranked.sort_by(|a, b| {
            a.0.cmp(&b.0)
                .then_with(|| a.1.title.cmp(&b.1.title))
                .then_with(|| a.1.id.cmp(&b.1.id))
        });
        json(SearchQueryResult {
            hits: ranked
                .into_iter()
                .take(params.limit.unwrap_or(40) as usize)
                .map(|(_, h)| h)
                .collect(),
        })
    }

    pub(crate) fn search_system(&self, caller: &str, params: SearchSystemParams) -> Answer {
        self.check(
            caller,
            &Permission::SearchSystem(params.scope),
            &Target::None,
        )?;
        let paths = desk_sys::search::search(&params.query).map_err(io_error)?;
        json(self.system_hits(caller, paths))
    }

    /// The hits of the index's `paths` for `caller`, each kept for its `search.open` as `caller`'s.
    /// An agent's or an MCP server's never holds the desk's own folders, which `fs.*` refuses it
    /// too (`fs_reach`, ADR 0663): only a path and a kind, never what the file holds.
    fn system_hits(&self, caller: &str, paths: Vec<PathBuf>) -> SearchQueryResult {
        let kept_out = not_the_persons(caller);
        let mut recent = self
            .search_results
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let mut seen = HashSet::new();
        let mut hits = Vec::new();
        for path in paths {
            if !seen.insert(path.clone()) || (kept_out && self.private(&path)) {
                continue;
            }
            recent.next += 1;
            let id = format!("os:{}", recent.next);
            let title = path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let application = path
                .extension()
                .is_some_and(|e| e == "app" || e == "exe" || e == "desktop" || e == "lnk");
            hits.push(SearchHit {
                id: id.clone(),
                title,
                detail: Some(path.to_string_lossy().into_owned()),
                kind: if application {
                    SearchKind::Application
                } else {
                    SearchKind::File
                },
                app: None,
                command: None,
                args: None,
            });
            recent
                .paths
                .push_back((id, caller.into(), path, Instant::now()));
        }
        while recent.paths.len() > 512 {
            recent.paths.pop_front();
        }
        SearchQueryResult { hits }
    }

    /// Whether `path` lies in one of the desk's own folders, as written or as the disk resolves it.
    fn private(&self, path: &std::path::Path) -> bool {
        let place = crate::fs_reach::real(path);
        self.private_dirs
            .iter()
            .any(|dir| place.starts_with(dir) || path.starts_with(dir))
    }

    pub(crate) fn search_open(&self, caller: &str, params: SearchOpenParams) -> Answer {
        self.check(
            caller,
            &Permission::SearchSystem(params.scope),
            &Target::None,
        )?;
        let path = self
            .search_results
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .paths
            .iter()
            .find(|(id, owner, _, at)| {
                id == &params.id && owner == caller && at.elapsed() < Duration::from_secs(300)
            })
            .map(|(_, _, path, _)| path.clone())
            .ok_or_else(|| {
                error(
                    ErrorCode::NotFound,
                    "Search again: this result expired".into(),
                )
            })?;
        // An agent's or an MCP server's open only shows the file: the person opens it.
        let how = if not_the_persons(caller) {
            desk_sys::search::Opening::Reveal
        } else {
            desk_sys::search::opening(&path)
        };
        desk_sys::search::open(&path, how).map_err(io_error)?;
        json(serde_json::json!({}))
    }
}

/// An agent or an MCP server: a caller that acts for the person without being their own hand.
fn not_the_persons(caller: &str) -> bool {
    crate::agents::agent_of(caller).is_some() || caller.starts_with("mcp:")
}

fn rank(hit: &SearchHit, text: &str, query: &str, words: &[&str]) -> Option<u8> {
    let title = hit.title.to_lowercase();
    let haystack =
        format!("{} {} {}", title, hit.detail.as_deref().unwrap_or(""), text).to_lowercase();
    if !words.iter().all(|word| haystack.contains(word)) {
        return None;
    }
    Some(if title == query {
        0
    } else if title.starts_with(query) {
        1
    } else if title.contains(query) {
        2
    } else {
        3
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Roots;
    use desk_bridge::SearchSystemPermission;

    #[test]
    fn a_once_search_grant_is_spent_by_the_first_query() {
        let core = Core::new(Roots {
            home: std::env::temp_dir(),
        });
        let scope = desk_bridge::SearchReadPermission {
            permission: Default::default(),
        };
        core.grant_for(
            "palette",
            Permission::SearchRead(scope.clone()),
            desk_bridge::GrantDuration::Once,
        );
        let params = SearchQueryParams {
            query: "notes".into(),
            limit: None,
            scope,
        };
        assert!(core.search_query("palette", params.clone()).is_ok());
        assert_eq!(
            core.search_query("palette", params).unwrap_err().code,
            ErrorCode::PermissionDenied
        );
    }

    #[test]
    fn an_os_result_belongs_to_one_caller_and_expires() {
        let core = Core::new(Roots {
            home: std::env::temp_dir(),
        });
        let scope = SearchSystemPermission {
            permission: Default::default(),
        };
        core.grant("a", Permission::SearchSystem(scope.clone()));
        core.grant("b", Permission::SearchSystem(scope.clone()));
        core.search_results.lock().unwrap().paths.push_back((
            "os:1".into(),
            "a".into(),
            PathBuf::from("/tmp/not-opened"),
            Instant::now(),
        ));
        let params = SearchOpenParams {
            id: "os:1".into(),
            scope,
        };
        assert_eq!(
            core.search_open("b", params.clone()).unwrap_err().code,
            ErrorCode::NotFound
        );
        core.search_results.lock().unwrap().paths[0].3 = Instant::now() - Duration::from_secs(301);
        assert_eq!(
            core.search_open("a", params).unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn an_agents_system_results_never_hold_the_desks_own_folders() {
        let base = std::env::temp_dir().join(format!("desk-search-{}", std::process::id()));
        let (data, docs) = (base.join("data"), base.join("Documents"));
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&docs).unwrap();
        let (own, theirs) = (data.join("passport.json"), docs.join("passport.pdf"));
        std::fs::write(&own, "{}").unwrap();
        std::fs::write(&theirs, "%PDF").unwrap();
        let core = Core::new(Roots { home: base.clone() }).with_private_dirs(vec![data.clone()]);
        let titles = |caller: &str| {
            core.system_hits(caller, vec![own.clone(), theirs.clone(), data.join("x")])
                .hits
                .into_iter()
                .map(|hit| (hit.title, hit.detail.unwrap_or_default(), hit.kind))
                .collect::<Vec<_>>()
        };
        let paper = (
            "passport.pdf".to_owned(),
            theirs.to_string_lossy().into_owned(),
            desk_bridge::SearchKind::File,
        );
        assert_eq!(titles("agent:eris"), vec![paper.clone()]);
        assert_eq!(titles("mcp:tools"), vec![paper]);
        // The palette is the person's own hand: it finds what they search for.
        assert_eq!(titles("palette").len(), 3);
        std::fs::remove_dir_all(&base).unwrap();
    }
}
