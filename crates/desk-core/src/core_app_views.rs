//! The view apps' views (ADR 0032, ADR 0103), beside the person's files in `core_views`. An
//! enabled, ready app of kind `view` provides its inline `view` and its `views` files, universal
//! views and pages of them (each with its id) or item views, read through the registry (the folder
//! check `desk-app-surface://` uses, never a grant) when it is installed, turned on or reloaded,
//! and kept until its next change. They pass the same checks as the person's files, but a file's
//! name need not match its id; one that fails is left out and reported, and the app stays ready. A
//! view's id is the app's own, its id or one under it (ADR 0937); one under another id is left out
//! the same way. An id goes to the first app in `app.list` order that provides it, and a person's
//! file of the id shadows them all. After an app changes, each id whose view.get answer it touched
//! is a `view.changed`.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::MutexGuard;

use desk_bridge::{AnyView, AppInfo, AppKind, AppStatus, ViewChange};

use crate::core_views::shown;
use crate::core_views_check::{check_any_view, id_of, parse_any_view};
use crate::handler::Core;

/// What each view app provides, by app id, as last read.
#[derive(Default)]
pub(crate) struct ProvidedViews(BTreeMap<String, Provided>);

/// One app's views: the valid ones in manifest order, each with where it is (`app.json` or
/// its file), and what is wrong with the others.
#[derive(Default)]
struct Provided {
    views: Vec<(String, AnyView, String)>,
    problems: Vec<String>,
}

/// The app views that count, by view id: the app that provides it, and the view.
pub(crate) type AppViews = BTreeMap<String, (String, AnyView)>;

impl Core {
    /// Read again the views of the app `info` describes, then announce each id whose view.get
    /// answer changed with it: `saved` for the ids it provides now, and for those it stopped
    /// providing, `saved` when another app takes one over and `removed` otherwise. Ids a
    /// person's file shadows are left alone.
    pub(crate) fn app_views_changed(&self, info: &AppInfo) {
        let before = self.app_views();
        let provided = self.read_app_views(info);
        self.provided().0.insert(info.id.clone(), provided);
        let after = self.app_views();
        let owner = |views: &AppViews, id: &str| views.get(id).map(|(app, _)| app.clone());
        let mut changes = Vec::new();
        let ids: BTreeSet<&String> = before.keys().chain(after.keys()).collect();
        for id in ids {
            let now = owner(&after, id);
            let change = if now.as_ref() == Some(&info.id) {
                ViewChange::Saved
            } else if owner(&before, id).as_ref() == Some(&info.id) {
                shown(now.is_some())
            } else {
                continue;
            };
            changes.push((id.clone(), change));
        }
        if changes.is_empty() {
            return;
        }
        let shadowed: BTreeSet<String> = self.view_files().into_iter().map(|(id, _)| id).collect();
        for (id, change) in changes {
            if !shadowed.contains(&id) {
                self.view_changed(&id, change);
            }
        }
    }

    /// The app views that count now, by id.
    pub(crate) fn app_views(&self) -> AppViews {
        self.resolve_app_views().0
    }

    /// The app view of `id` that counts, with its app.
    pub(crate) fn app_view(&self, id: &str) -> Option<(String, AnyView)> {
        self.app_views().remove(id)
    }

    /// What is wrong with the view apps' views, in `app.list` order, then the views left
    /// out because an earlier app (or an earlier file of the same one) has their id.
    pub(crate) fn app_view_problems(&self) -> Vec<String> {
        let order = self.app_order();
        let mut problems: Vec<String> = {
            let provided = self.provided();
            let of = |app: &String| provided.0.get(app).map(|p| p.problems.clone());
            order.iter().filter_map(of).flatten().collect()
        };
        problems.extend(self.resolve_app_views().1);
        problems
    }

    /// The views that count, by id, and the problems of those left out for an id already taken.
    fn resolve_app_views(&self) -> (AppViews, Vec<String>) {
        let order = self.app_order();
        let provided = self.provided();
        let mut views = AppViews::new();
        let mut taken = Vec::new();
        for app in order {
            let Some(provided) = provided.0.get(&app) else {
                continue;
            };
            for (place, view, id) in &provided.views {
                if let Some((first, _)) = views.get(id) {
                    taken.push(format!(
                        "{app}: {place}: view {id} is left out: app {first} provides it first"
                    ));
                } else {
                    views.insert(id.clone(), (app.clone(), view.clone()));
                }
            }
        }
        (views, taken)
    }

    /// The views the app provides as it is now: none unless it is an enabled, ready view
    /// app. Each problem starts with the app id, then the file (`app.json` for the inline
    /// view) and where in it.
    fn read_app_views(&self, info: &AppInfo) -> Provided {
        let mut provided = Provided::default();
        let counts = info.enabled && info.status == AppStatus::Ready;
        let manifest = info
            .manifest
            .as_ref()
            .filter(|m| m.kind == AppKind::View || m.kind == AppKind::Pack);
        let Some(manifest) = manifest.filter(|_| counts) else {
            return provided;
        };
        let mut found = Vec::new();
        if let Some(view) = &manifest.view {
            let value = serde_json::to_value(view).unwrap_or_default();
            let name = "app.json/view";
            found.push(("app.json".to_owned(), name, check_any_view(name, value)));
        }
        for path in manifest.views.iter().flatten() {
            let checked = match self.app_file(&info.id, path) {
                Ok(bytes) => parse_any_view(path, bytes, path.ends_with(".json")).map(|(v, _)| v),
                Err(e) => Err(format!("{path}: cannot be read: {e}")),
            };
            found.push((path.clone(), path, checked));
        }
        for (place, name, checked) in found {
            // A universal view or page needs its id here as in the person's folder, and the id is
            // the app's own: its id or one under it, as its commands are (ADR 0937).
            let checked = checked.and_then(|view| match id_of(&view).map(str::to_owned) {
                Some(id) if own_view(&info.id, &id) => Ok((view, id)),
                Some(id) => {
                    let app = &info.id;
                    let own = format!("{app} supplies views under its own id ({app} or {app}.*)");
                    Err(format!("{name}: view {id} is left out: {own}"))
                }
                None => Err(format!("{name}: an app's universal view needs its id")),
            });
            match checked {
                Ok((view, id)) => provided.views.push((place, view, id)),
                Err(problem) => provided.problems.push(format!("{}: {problem}", info.id)),
            }
        }
        provided
    }

    /// The installed apps' ids in `app.list` order.
    fn app_order(&self) -> Vec<String> {
        self.app_folders().into_iter().map(|(id, _)| id).collect()
    }

    fn provided(&self) -> MutexGuard<'_, ProvidedViews> {
        self.provided_views
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// Whether `id` is `app`'s own view id: the app's id itself or one under it (ADR 0937).
fn own_view(app: &str, id: &str) -> bool {
    id.strip_prefix(app)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
}
