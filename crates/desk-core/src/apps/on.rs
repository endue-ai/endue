//! Whether an app is on: what the person chose, what holds it off for this run, and what its manifest
//! leaves to the desk.

use desk_bridge::AppKind;

use super::{AppRegistry, Entry, is_look};

impl AppRegistry {
    /// Whether the desk turns the app on by itself once it is needed: nobody chose on or off.
    pub(super) fn auto_start(&self, entry: &Entry) -> bool {
        entry.error.is_none()
            && autoload(entry)
            && !library(entry)
            && !self.held_off.contains_key(&entry.id)
            && !self.store.enabled.contains_key(&entry.id)
    }

    pub(super) fn enabled(&self, entry: &Entry) -> bool {
        !self.held_off.contains_key(&entry.id) && self.saved_enabled(entry)
    }

    pub(super) fn saved_enabled(&self, entry: &Entry) -> bool {
        library(entry)
            || self
                .store
                .enabled
                .get(&entry.id)
                .copied()
                .unwrap_or_else(|| !autoload(entry) || self.store.automatic.contains(&entry.id))
    }
}

/// Whether the app is always on: a library (files other apps import), a theme or a design system
/// (values desk.theme.active and desk.design.active pick, not the enabled flag). None runs code, so none
/// is turned off.
pub(super) fn library(entry: &Entry) -> bool {
    entry
        .manifest
        .as_ref()
        .is_some_and(|manifest| manifest.kind == AppKind::Library || is_look(manifest.kind))
}

/// Whether an app's manifest asks to stay off until the desk needs it.
fn autoload(entry: &Entry) -> bool {
    entry
        .manifest
        .as_ref()
        .and_then(|manifest| manifest.autoload)
        .unwrap_or(false)
}
