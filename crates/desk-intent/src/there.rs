//! What a line may mean of what is there (ADR 0988): the apps that run, those that do not and that it
//! names, and the site it names. Code reads the names off the line; the decision model is told of what
//! they name, and says what the line asks of it.

use desk_spoken::{App, Lang, SiteNamed, apps_named, site_named};

/// What the questions about a line tell of.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct There {
    /// The apps it names that do not run, by the name the person sees.
    pub closed: Vec<String>,
    /// The apps that run, by the name each runs under.
    pub running: Vec<String>,
    /// The site it names, and the apps it names besides.
    pub site: Option<SiteNamed>,
}

impl There {
    /// What `line`, in the language `lang`, may mean of the apps `running` and `closed`.
    pub fn of((line, lang): (&str, &str), running: &[App], closed: &[App]) -> Self {
        let shown = |app: &App| {
            app.names
                .first()
                .filter(|name| !name.trim().is_empty())
                .cloned()
        };
        let running_names: Vec<String> = running.iter().filter_map(shown).collect();
        let Some(lang) = Lang::from_code(lang) else {
            return Self {
                running: running_names,
                ..Self::default()
            };
        };
        let all = || running.iter().chain(closed);
        let mut named: Vec<String> = Vec::new();
        for app in apps_named(line, lang, all()) {
            let Some(name) = shown(app) else { continue };
            // One of two that go by a name says no more than the name.
            if !running_names.contains(&name) && !named.contains(&name) {
                named.push(name);
            }
        }
        Self {
            closed: named,
            running: running_names,
            site: site_named(line, lang, all()),
        }
    }

    /// The first page of the site.
    pub(crate) fn page(&self) -> Option<&str> {
        self.site.as_ref().map(|site| site.visit.url.as_str())
    }

    /// Every app, in the order of the keys of the question about them, and whether it runs.
    pub(crate) fn apps(&self) -> impl Iterator<Item = (&str, bool)> {
        let closed = self.closed.iter().map(|app| (app.as_str(), false));
        closed.chain(self.running.iter().map(|app| (app.as_str(), true)))
    }
}
