//! A line that only asks for a web page opens it with no model (ADR 0987): "유튜브 열어 줘", "크롬에서
//! 네이버 들어가", "search YouTube for cats". desk-spoken reads the page out of the line; here is what
//! the words alone do not say. An app that goes by the site's name comes before its page. A page opens
//! in the browser the line names, else in the one the person is looking at; while they are at the desk
//! it opens in the desk's own, as a link there does; else in the computer's default one. What is
//! pointed at ("유튜브에서 이거 검색해 줘") is her brain's to see. A line that asks for a site in other
//! words ("심심한데 유튜브나 좀 볼까") opens it the same way once the decision model says that it does
//! (ADR 0988).

use desk_intent::{Pick, Reason, SITE};
use desk_spoken::{App, AppRef, Lang, Visit, visit};
use serde_json::{Map, Value, json};

use crate::agent_tools::invoke;
use crate::core_doing::{Doing, Went};
use crate::core_quick_open::{OPEN_OURS, Openable, named_after_a_thing};
use crate::core_quick_run::PERSON;
use crate::core_words::words_in;
use crate::eris_front::{at_desk, in_front};
use crate::eris_point::points;
use crate::handler::Core;
use crate::language::Language;
use crate::seen::kept_out::{browser, is_browser};

/// The desk's own browser, and the command that takes it to a page.
const BROWSER: &str = "endue.browser";
pub(crate) const GO: &str = "endue.browser.go";

/// Where a page opens.
enum Place {
    /// In the computer's browser of this bundle id, or in its default one.
    Theirs(Option<String>),
    /// In the desk's own.
    Ours,
}

/// The browsers among `apps` that a line may name: those running first, by the name each runs under.
pub(crate) fn browsers(apps: &Openable<'_>) -> Vec<App> {
    let installed = apps.installed().unwrap_or_default();
    let all = apps.running.iter().chain(installed);
    all.filter(|app| is_browser(&app.bundle)).cloned().collect()
}

impl Core {
    /// The page that `line` asks for, `desk` being the language the desk speaks.
    pub(crate) fn page_wish(&self, line: &str, desk: Lang, apps: &Openable<'_>) -> Option<Visit> {
        let said = visit(line, desk, &|| browsers(apps))?;
        let pointed = said.words.as_deref().is_some_and(points);
        (!pointed).then_some(said)
    }

    /// The page of the site that the decision model says `line`, in `lang`, asks for. The line says
    /// which site, and in which browser.
    pub(crate) fn site_page(
        &self,
        (line, lang): (&str, &str),
        apps: &Openable<'_>,
    ) -> Result<Visit, Reason> {
        let named = apps.there(line, lang).site;
        let named = named.ok_or(Reason::Missing("site"))?;
        let mut besides = named.apps;
        // One that does not run has nothing to do with a page, unless it shows pages.
        besides.retain(|app| {
            let runs = apps.running.contains(app) && !named_after_a_thing(&app.bundle);
            runs || is_browser(&app.bundle)
        });
        let browser = match besides.as_slice() {
            [] => None,
            [app] if is_browser(&app.bundle) => Some(AppRef {
                bundle: app.bundle.clone(),
                name: app.names.first().unwrap_or(&app.bundle).clone(),
            }),
            // Which of two is meant, or what another app has to do with it, the line does not say.
            _ => return Err(Reason::Ambiguous),
        };
        Ok(Visit {
            browser,
            ..named.visit
        })
    }

    /// Open the page `said`: what came of it, or why the line is her brain's.
    pub(crate) fn open_page(
        &self,
        doing: &mut Doing<'_>,
        said: &Visit,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let pick = self.page_pick(said, apps)?;
        self.run_pick(doing, &pick, said.lang.code())
    }

    /// What opens the page `said`, or the app that goes by its name.
    pub(crate) fn page_pick(&self, said: &Visit, apps: &Openable<'_>) -> Result<Pick, Reason> {
        let lang = said.lang.code();
        if !said.names.is_empty() {
            if let Some(pick) = self.app_called(&said.names, said.lang, apps)? {
                return Ok(pick);
            }
            // Where the system does not say what is installed, an app of that name may well be.
            apps.installed().ok_or(Reason::Ambiguous)?;
        }
        let row = self.quick.catalogue().row(SITE);
        let row = row.ok_or(Reason::Missing("command"))?;
        let mut args = Map::from_iter([("url".to_owned(), json!(said.url))]);
        let command = match self.page_place(&row.command, said.browser.as_ref(), said.tab) {
            Place::Theirs(browser) => {
                args.extend(browser.map(|id| ("app".to_owned(), json!(id))));
                row.command.as_str()
            }
            Place::Ours => {
                args.insert("wait".to_owned(), json!(false));
                GO
            }
        };
        self.command(command).ok_or(Reason::Missing("command"))?;
        let (key, said) = match &said.words {
            Some(_) => {
                let language = Language::of(lang).unwrap_or_default();
                let searched = words_in(language, "core.page.searched", &[]);
                ("web.search", searched)
            }
            None => (SITE, row.said(lang).to_owned()),
        };
        Ok(Pick {
            key: key.to_owned(),
            command: command.to_owned(),
            args,
            said,
        })
    }

    /// Where a page opens that the line says no more of than the browser it names and whether it wants
    /// a new `tab`; `open` hands one to a browser of the computer's.
    fn page_place(&self, open: &str, named: Option<&AppRef>, tab: bool) -> Place {
        if let Some(browser) = named {
            return Place::Theirs(Some(browser.bundle.clone()));
        }
        let Ok(computer) = self.computer.computer() else {
            return Place::Ours;
        };
        let front = in_front(computer.as_ref());
        let at_desk = at_desk(front.as_ref());
        // The desk's browser has no tabs.
        let ours = self.command(GO).is_some();
        if ours && at_desk && !tab {
            return Place::Ours;
        }
        // Not every system hands a page over.
        let theirs = self.command(open).is_some() && computer.browser(None).is_ok();
        if ours && !theirs {
            return Place::Ours;
        }
        let its = front.filter(|(app, _)| browser(app) && (tab || !at_desk));
        Place::Theirs(its.and_then(|(app, _)| app.bundle_id))
    }

    /// Bring the desk's own browser up: one that is open stays where it is when it is told where to go.
    pub(crate) fn show_browser(&self, turn: &str) {
        let app = Map::from_iter([("app".to_owned(), Value::from(BROWSER))]);
        if let Ok(request) = invoke(OPEN_OURS, app) {
            // Where it cannot be shown, going to the page says why.
            self.invoke_for(turn, PERSON, request);
        }
    }
}
