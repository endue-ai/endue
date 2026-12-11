//! What a routine an event starts reads (ADR 0501): a grant for exactly what it watches, made to
//! `routine:<id>` when the routine is set. Items and calendar events are read under `data:read`
//! for their kinds and connectors, a folder under `fs:read` for it (and below it when recursive),
//! a run's end under `data:read` for runs. No read scope covers a program's end.

use desk_bridge::{
    DataReadPermission, FsReadPermission, ItemKind, Permission, RoutineOn, SourceSelector,
};

/// The caller a routine's grant is made to.
pub fn caller(id: &str) -> String {
    format!("routine:{id}")
}

/// The grant routine `on` needs: empty when it reads nothing through a scope.
pub fn reads(on: &RoutineOn) -> Vec<Permission> {
    if let Some(items) = &on.items {
        return vec![data(items.kinds.clone(), items.sources.as_deref())];
    }
    if let Some(calendar) = &on.calendar {
        return vec![data(vec![ItemKind::Event], calendar.sources.as_deref())];
    }
    if let Some(path) = &on.path {
        let folder = path.path.trim_end_matches('/');
        let folder = if folder.is_empty() { "/" } else { folder };
        let paths = if path.recursive == Some(true) {
            vec![format!("{}/**", folder.trim_end_matches('/'))]
        } else {
            vec![
                folder.to_owned(),
                format!("{}/*", folder.trim_end_matches('/')),
            ]
        };
        return vec![Permission::FsRead(FsReadPermission {
            permission: Default::default(),
            paths,
        })];
    }
    match &on.ended {
        Some(ended) if ended.run.is_some() => vec![data(vec![ItemKind::Run], None)],
        _ => Vec::new(),
    }
}

/// `data:read` for `kinds` of the connectors `sources` names (a `connector/instance` selector
/// reads as its connector).
fn data(kinds: Vec<ItemKind>, sources: Option<&[SourceSelector]>) -> Permission {
    let sources = sources.map(|sources| {
        let mut connectors: Vec<String> = sources
            .iter()
            .map(|s| s.split('/').next().unwrap_or(s).to_owned())
            .collect();
        connectors.dedup();
        connectors
    });
    Permission::DataRead(DataReadPermission {
        permission: Default::default(),
        kinds: Some(kinds),
        sources,
    })
}
