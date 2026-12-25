//! The apps a line may call by name (ADR 0472, ADR 0977): those running, each by the name it runs
//! under, which is what a command is told, and those installed (ADR 0984), by the names the system
//! knows them by; and both by those their connectors know them by, so "크롬" is Google Chrome
//! whatever language the computer speaks. The desk's own apps are called by name too, and all of
//! them by what people call them besides: "포토샵" is Adobe Photoshop 2026 (ADR 0989).

use desk_computer::apps::{App as Running, Installed};
use desk_computer::{Computer, Error};
use desk_spoken::{App, nicknamed};

use crate::handler::Core;

/// The names the connector of the app `bundle` in `known` knows it by.
fn also<'a>(known: &'a [App], bundle: &'a str) -> impl Iterator<Item = String> + 'a {
    let its = known.iter();
    its.filter(move |known| known.bundle.eq_ignore_ascii_case(bundle))
        .flat_map(|known| known.names.iter().cloned())
}

impl Core {
    /// The apps that have a connector, by the names it gives them.
    fn apps_known(&self) -> Vec<App> {
        let all = self.verb_connectors().map(|all| all.apps());
        all.unwrap_or_default()
    }

    /// The ordinary apps running, as a line may call them: the name each runs under comes first.
    pub(crate) fn apps_called(&self) -> Vec<App> {
        let known = self.apps_known();
        let called = |app: Running| {
            let bundle = app.bundle_id.unwrap_or_default();
            let names = [app.name].into_iter().chain(also(&known, &bundle));
            App {
                names: names.collect(),
                bundle,
            }
        };
        let mut apps: Vec<App> = self.apps_running().into_iter().map(called).collect();
        nicknamed(apps.iter_mut().map(|app| &mut app.names));
        apps
    }

    /// The desk's own apps, and those the person added to it, as a line may call them.
    pub(crate) fn apps_ours(&self) -> [Vec<App>; 2] {
        let mut registry = self.registry();
        [true, false].map(|own| {
            let mut apps = registry.windowed(own);
            nicknamed(apps.iter_mut().map(|app| &mut app.names));
            apps
        })
    }

    /// The apps installed on `computer`, running or not, by every name a person may call them.
    pub(crate) fn apps_installed(&self, computer: &dyn Computer) -> Result<Vec<Installed>, Error> {
        let installed = computer.installed()?;
        let known = self.apps_known();
        let called = |app: Installed| {
            let bundle = app.bundle_id.clone();
            also(&known, &bundle).fold(app, Installed::also)
        };
        let mut apps: Vec<Installed> = installed.into_iter().map(called).collect();
        nicknamed(apps.iter_mut().map(|app| &mut app.names));
        Ok(apps)
    }

    fn apps_running(&self) -> Vec<Running> {
        let Ok(computer) = self.computer.computer() else {
            return Vec::new();
        };
        let apps = computer.apps().unwrap_or_default().into_iter();
        apps.filter(|app| app.regular && !app.name.trim().is_empty())
            .collect()
    }
}
