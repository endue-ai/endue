//! Whose an installed app is (ADR 0862): the installer's, the official check's (an official app of
//! the desk's own release that passed ADR 0861's check), or from anywhere else. The first two are
//! the desk's own, which app.list says as `builtIn`; only `install_as`, which only the official
//! check calls, registers an app as the official check's. One id has one holder: the installer's
//! app gives way only to the installer's, the official check's to the installer's or to the check
//! again, and an app from anywhere else to any app.

use std::path::PathBuf;

use super::AppRegistry;

/// Where an installed app came from. Private to the core: the bridge sees only `builtIn`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Origin {
    /// Installed built in: the apps the desk carries.
    Installer,
    /// Registered by the official check, as the manifest it read from the signed bundle.
    Official,
    /// Any other folder: a market's, a development folder, a saved or a temporary app.
    Elsewhere,
}

impl Origin {
    /// The origin of `install(dir, built_in)`.
    pub(super) fn of(built_in: bool) -> Self {
        if built_in {
            Self::Installer
        } else {
            Self::Elsewhere
        }
    }

    /// Whether the app is the desk's own: what app.list says as `builtIn`.
    pub(crate) fn own(self) -> bool {
        self != Self::Elsewhere
    }

    /// Whether an app from `by` may take the place of one from `self` under the same id.
    pub(super) fn gives_way_to(self, by: Self) -> bool {
        match self {
            Self::Installer => by == Self::Installer,
            Self::Official => by != Self::Elsewhere,
            Self::Elsewhere => true,
        }
    }
}

impl AppRegistry {
    /// Whose the app holding `id` is, and whether it is on; None when no app holds it.
    pub(crate) fn holder(&self, id: &str) -> Option<(Origin, bool)> {
        let entry = self.entries.iter().find(|e| e.id == id)?;
        Some((entry.origin, self.enabled(entry)))
    }

    /// Whether the installer's app holds `id`.
    pub(crate) fn installer_holds(&self, id: &str) -> bool {
        self.holder(id)
            .is_some_and(|(origin, _)| origin == Origin::Installer)
    }

    /// The ids of the apps the desk holds as its own (the installer's and the official check's),
    /// on or off, with whose each is.
    pub(crate) fn own_ids(&self) -> Vec<(String, Origin)> {
        let own = self.entries.iter().filter(|e| e.origin.own());
        own.map(|e| (e.id.clone(), e.origin)).collect()
    }

    /// The folder of the app holding `id` when the official check registered it.
    pub(crate) fn official_folder(&self, id: &str) -> Option<PathBuf> {
        let entry = self.entries.iter().find(|e| e.id == id)?;
        (entry.origin == Origin::Official).then(|| entry.dir.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::Origin::{Elsewhere, Installer, Official};

    #[test]
    fn each_holder_gives_way_only_to_whom_it_should() {
        let all = [Installer, Official, Elsewhere];
        let gives = |held: super::Origin| all.map(|by| held.gives_way_to(by));
        assert_eq!(gives(Installer), [true, false, false]);
        assert_eq!(gives(Official), [true, true, false]);
        assert_eq!(gives(Elsewhere), [true, true, true]);
        assert_eq!(all.map(super::Origin::own), [true, true, false]);
    }
}
