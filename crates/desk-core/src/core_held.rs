//! What the desk holds as its own, for the updater (ADR 0864): each app under one of the desk's own
//! names (`endue.`, `desk.`) that the installer carries, with its manifest's permissions, or that
//! passed the official check, with its market record's digest and permissions. A market app, an app
//! from elsewhere and an official app that has not passed are not named. A turned-off app is.

use desk_update::HeldApp;

use crate::apps::Origin;
use crate::handler::Core;
use crate::install_guard::is_own;

impl Core {
    /// The apps the updater carries with the next build when its release lists them.
    pub fn held_own_apps(&self) -> Vec<HeldApp> {
        let own = self.registry().own_ids();
        let mut held = Vec::new();
        for (id, origin) in own.into_iter().filter(|(id, _)| is_own(id)) {
            let app = match origin {
                Origin::Installer => self.held_installed(&id),
                Origin::Official => self.held_official(&id),
                Origin::Elsewhere => None,
            };
            held.extend(app);
        }
        held
    }

    /// The installer's app `id`: what its manifest declares, no digest.
    fn held_installed(&self, id: &str) -> Option<HeldApp> {
        let declared = self.registry().declared(id)?.to_vec();
        Some(HeldApp {
            id: id.to_owned(),
            sha256: None,
            permissions: as_values(&declared),
        })
    }

    /// The official app `id` while it holds its pass: its record's digest and permissions.
    fn held_official(&self, id: &str) -> Option<HeldApp> {
        if !self.passed_official_check(id) {
            return None;
        }
        let record = self.market_record(id).filter(|r| r.official.is_some())?;
        Some(HeldApp {
            id: id.to_owned(),
            permissions: as_values(&record.permissions),
            sha256: Some(record.sha256),
        })
    }
}

/// Each permission as `specs/app/v0` writes it.
fn as_values(permissions: &[desk_bridge::Permission]) -> Vec<serde_json::Value> {
    let value = |p: &desk_bridge::Permission| serde_json::to_value(p).ok();
    permissions.iter().filter_map(value).collect()
}
