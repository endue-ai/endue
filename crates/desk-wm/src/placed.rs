//! Which apps a window shows and a layout places (`placedApps` in
//! `packages/runtime/src/surface/placed.ts`, `resolveView` in `surface/views.ts`). The apps the
//! windows of the desktop in front place wake (ADR 0070): an app that started asleep has no
//! surface until its first use, and a window showing nothing but apps the runtime does not hold
//! is not drawn. Waking them as the layout changes is the host's (#81); this says which.

use crate::types::Placement;

/// The prefix of a view that shows an app's surface: `"app:endue.mail"`.
pub const APP_VIEW: &str = "app:";

/// The view a tab shows. A tab named after its window whose app the runtime handed over
/// (`adopted`) shows that app's surface, so a profile that places `endue.calendar` gets the
/// app, not a sample.
pub fn resolve_view(p: &Placement, view: &str, adopted: impl Fn(&str) -> bool) -> String {
    if view == p.id && adopted(&p.app) {
        format!("{APP_VIEW}{}", p.app)
    } else {
        view.to_string()
    }
}

/// The apps `p`'s tabs show, first tab first (an app in two tabs, twice).
pub fn shown_apps(p: &Placement, adopted: impl Fn(&str) -> bool) -> Vec<String> {
    p.tabs()
        .iter()
        .filter_map(|tab| {
            resolve_view(p, &tab.view, &adopted)
                .strip_prefix(APP_VIEW)
                .map(String::from)
        })
        .collect()
}

/// The apps a desktop's layout places, each once, in order: each window's own app, then those
/// its tabs name.
pub fn placed_apps(layout: &[Placement]) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for p in layout {
        let tabs = p.tabs();
        let named = tabs
            .iter()
            .filter_map(|tab| tab.view.strip_prefix(APP_VIEW));
        for id in std::iter::once(p.app.as_str()).chain(named) {
            if !ids.iter().any(|known| known == id) {
                ids.push(id.to_string());
            }
        }
    }
    ids
}
