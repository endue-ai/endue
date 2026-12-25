//! The official apps Eris may offer to install (ADR 0867): the catalog every build carries
//! (`packages/runtime/src/official/catalog.generated.json`, #1806), embedded at compile time and
//! prepared once, each catalog command's words made as `Said::of` makes an installed command's.
//! On a turn the person started with their own words, on a desk with an official source whose
//! runtime registers `desk.market.install`, an official app that is not installed is a candidate
//! when its best command scores at least one whole named word (`NAMED × WHOLE`) on those words and
//! more than any installed agent command earns for them through `ranked` (the market's own two
//! commands left out), a tie decided on the line's rare words (#1929); at most `MOST` a turn, the
//! best first, a tie to the app that earns more on the rare words, then in the catalog's order. The
//! turn keeps them by its id until it ends (`Tools::ended`): `offer.rs` writes them into the
//! install tool, `gate.rs` refuses any other install of an `endue.` or `desk.` id, and `asked.rs`
//! lets Eris's install of a candidate run with no card and marks it `officialAsked` (ADR 0901).
//! `scores.rs` holds the scoring, the rival and the cut, and answers them for any line
//! (`Core::official_scores`). `order.rs` holds the person's words that override the order (ADR
//! 0907): asked to make an app or to look in the market, the turn offers no official app, and in a
//! market turn the gate lets an official install through to the person's review.

mod asked;
mod gate;
mod offer;
mod order;
mod scores;

pub(crate) use gate::bare;
pub(crate) use offer::plain;

pub use scores::OfficialScores;

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use desk_bridge::CommandInfo;
use serde::Deserialize;
use serde_json::Value;

use crate::handler::Core;
use crate::tool_rank::{Said, terms};

/// The least an app scores to be a candidate: one word met whole where it names a command.
const LEAST: u32 = 6;
/// The most candidates one turn has.
const MOST: usize = 2;
/// The runtime's market commands: the way to an app, never a rival to it.
pub(crate) const INSTALL: &str = "desk.market.install";
const SEARCH: &str = "desk.market.search";
/// The provider of the runtime's own commands.
const DESK: &str = "desk";

/// The catalog the build carries, read once, the first time a turn needs it.
static SHIPPED: LazyLock<Arc<Catalog>> = LazyLock::new(|| {
    let text = include_str!("../../../packages/runtime/src/official/catalog.generated.json");
    Arc::new(serde_json::from_str(text).map_or_else(|_| Catalog::default(), Catalog::of))
});

thread_local! {
    /// The person's own words of the turn this thread runs: what they said or typed, nothing
    /// else. Set by the conversation's worker before tools can be offered (`person_turn`).
    static OWN_WORDS: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// Mark the turn this thread runs as the person's (`person`), with the line `said` as brain.say
/// got it, which holds their own words; a turn that is not theirs has none.
pub(crate) fn person_turn(person: bool, said: Option<&str>) {
    crate::core_files_gesture::PERSON_TURN.set(person);
    let own = said.filter(|_| person).and_then(own_of);
    OWN_WORDS.with(|words| *words.borrow_mut() = own);
}

/// The person's own words in `said`: what follows its last blank line. The desk puts what a sweep
/// handed her (window titles, ADR 0296) before the line with a blank line between, so nothing
/// before one counts, and a line that ends in one holds no words of theirs.
fn own_of(said: &str) -> Option<String> {
    let lines: Vec<&str> = said.split('\n').collect();
    let inner = lines.len().saturating_sub(1);
    let blank = (lines.iter().take(inner)).rposition(|line| line.trim().is_empty());
    let own = lines.get(blank.map_or(0, |at| at + 1)..)?.join("\n");
    Some(own.trim().to_owned()).filter(|own| !own.is_empty())
}

pub(crate) fn own_words() -> Option<String> {
    OWN_WORDS.with(|words| words.borrow().clone())
}

/// The catalog as the build writes it; anything it does not read is left out.
#[derive(Deserialize, Default)]
struct Written {
    #[serde(default)]
    apps: Vec<WrittenApp>,
}

#[derive(Deserialize)]
struct WrittenApp {
    id: String,
    #[serde(default)]
    names: BTreeMap<String, String>,
    #[serde(default)]
    commands: Vec<WrittenCommand>,
}

#[derive(Deserialize)]
struct WrittenCommand {
    id: String,
    #[serde(default)]
    titles: BTreeMap<String, String>,
    #[serde(default)]
    keywords: Vec<String>,
    #[serde(default)]
    description: Option<String>,
}

/// The catalog, prepared: each app's names and its commands' titles and words.
#[derive(Default)]
pub(crate) struct Catalog {
    apps: Vec<App>,
}

pub(crate) struct App {
    pub id: String,
    names: BTreeMap<String, String>,
    commands: Vec<Command>,
}

struct Command {
    titles: BTreeMap<String, String>,
    said: Said,
}

impl Catalog {
    fn of(written: Written) -> Self {
        let apps = written.apps.into_iter().filter(|app| plain_id(&app.id));
        Self {
            apps: apps.map(App::of).collect(),
        }
    }

    /// The catalog's app `id`, when it holds it.
    pub(crate) fn app(&self, id: &str) -> Option<&App> {
        self.apps.iter().find(|app| app.id == id)
    }

    /// `catalog`, or an empty one when it is not of the build's shape.
    fn from_value(catalog: Value) -> Self {
        serde_json::from_value(catalog).map_or_else(|_| Self::default(), Self::of)
    }
}

impl App {
    fn of(app: WrittenApp) -> Self {
        let commands = app.commands.into_iter().filter(|c| plain_id(&c.id));
        let names: Vec<String> = app.names.values().cloned().collect();
        let commands = commands
            .map(|command| {
                let english = command.titles.get("en").cloned();
                let title = english.or_else(|| command.titles.values().next().cloned());
                let mut words: Vec<String> = command.titles.values().cloned().collect();
                words.extend(names.iter().cloned());
                // The id without its `endue.` segment: the word "endue" bears on no one app.
                let id = command.id.split_once('.').map_or("", |(_, rest)| rest);
                let id = id.to_owned();
                let info = catalog_info(&id, title.unwrap_or_default(), command);
                Command {
                    titles: info.1,
                    said: Said::of(&info.0, &words),
                }
            })
            .collect();
        Self {
            id: app.id,
            names: app.names,
            commands,
        }
    }

    /// The app's name in `language`, English when the catalog has none, else its id.
    /// Its names in every language the catalog gives.
    pub(crate) fn names(&self) -> impl Iterator<Item = &str> {
        self.names.values().map(String::as_str)
    }

    pub(crate) fn name(&self, language: &str) -> &str {
        let named = self.names.get(language).or_else(|| self.names.get("en"));
        named.map_or(self.id.as_str(), String::as_str)
    }

    /// The best score of the app's commands for `asked`.
    pub(crate) fn score(&self, asked: &[String]) -> u32 {
        let scores = self.commands.iter().map(|c| c.said.score(asked));
        scores.max().unwrap_or(0)
    }

    /// The titles in `language` (English where the catalog has none) of up to `most` commands
    /// that bear most on `asked`, the best first.
    pub(crate) fn titles(&self, asked: &[String], language: &str, most: usize) -> Vec<&str> {
        let mut scored: Vec<(u32, usize)> = (self.commands.iter().enumerate())
            .map(|(n, c)| (c.said.score(asked), n))
            .filter(|(score, _)| *score > 0)
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        let titles = scored.into_iter().filter_map(|(_, n)| {
            let titles = &self.commands.get(n)?.titles;
            titles.get(language).or_else(|| titles.get("en"))
        });
        titles.take(most).map(String::as_str).collect()
    }
}

/// A catalog command as the ranking reads an installed one, and its titles.
fn catalog_info(
    id: &str,
    title: String,
    command: WrittenCommand,
) -> (CommandInfo, BTreeMap<String, String>) {
    let info = CommandInfo {
        id: id.to_owned(),
        title,
        description: command.description,
        keywords: Some(command.keywords),
        args_schema: None,
        result_schema: None,
        undo: None,
        agent: None,
        read_only: None,
        irreversible: None,
        risk: None,
        when: None,
        provider: String::new(),
    };
    (info, command.titles)
}

/// An official id: `endue.` and then lowercase letters, digits, dots and hyphens.
fn plain_id(id: &str) -> bool {
    let allowed = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-';
    id.strip_prefix("endue.")
        .is_some_and(|rest| !rest.is_empty() && rest.chars().all(allowed))
}

/// The candidates of one turn: the apps, best first, with the words they were met on.
#[derive(Clone)]
pub(crate) struct Candidates {
    catalog: Arc<Catalog>,
    /// The apps by their place in the catalog.
    apps: Vec<usize>,
    asked: Vec<String>,
}

impl Candidates {
    pub(crate) fn apps(&self) -> impl Iterator<Item = &App> {
        self.apps.iter().filter_map(|n| self.catalog.apps.get(*n))
    }

    pub(crate) fn asked(&self) -> &[String] {
        &self.asked
    }
}

/// The desk's catalog (the build's unless a test gave one), each turn's candidates, the turns
/// whose person asked to look in the market (ADR 0907), and what each turn's person asked of their
/// apps (ADR 0929).
#[derive(Default)]
pub(crate) struct OfficialTools {
    given: Option<Arc<Catalog>>,
    kept: Mutex<HashMap<String, Vec<String>>>,
    market: Mutex<HashSet<String>>,
    pub(crate) apps: crate::apps_asked::AppsAsked,
}

impl OfficialTools {
    fn kept(&self) -> MutexGuard<'_, HashMap<String, Vec<String>>> {
        self.kept
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn catalog(&self) -> Arc<Catalog> {
        self.given.clone().unwrap_or_else(|| Arc::clone(&SHIPPED))
    }

    /// Keep `ids` as turn `turn`'s candidates.
    pub(crate) fn keep(&self, turn: &str, ids: Vec<String>) {
        self.kept().insert(turn.to_owned(), ids);
    }

    /// Whether `id` is a candidate of turn `turn`.
    pub(crate) fn holds(&self, turn: &str, id: &str) -> bool {
        self.kept()
            .get(turn)
            .is_some_and(|ids| ids.iter().any(|i| i == id))
    }

    /// Whether turn `turn` worked its candidates out already.
    fn worked_out(&self, turn: &str) -> Option<Vec<String>> {
        self.kept().get(turn).cloned()
    }

    fn marketed(&self) -> MutexGuard<'_, HashSet<String>> {
        self.market
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Turn `turn`'s person asked to look in the market.
    fn market(&self, turn: &str) {
        self.marketed().insert(turn.to_owned());
    }

    /// Whether turn `turn`'s person asked to look in the market.
    pub(crate) fn asked_for_market(&self, turn: &str) -> bool {
        self.marketed().contains(turn)
    }

    /// The turn ended: its candidates go, and what its person asked for.
    pub(crate) fn ended(&self, turn: &str) {
        self.kept().remove(turn);
        self.marketed().remove(turn);
        self.apps.ended(turn);
    }
}

impl Core {
    /// Score the official apps that are not installed against `catalog` in place of the one the
    /// build carries, of the same shape. For tests.
    pub fn with_official_catalog(mut self, catalog: Value) -> Self {
        self.official_tools.given = Some(Arc::new(Catalog::from_value(catalog)));
        self
    }

    /// Turn `turn`'s candidates, worked out the first time its tools are offered: none on a turn
    /// the person did not start, on a desk without an official source or without the runtime's
    /// `desk.market.install`, or when every app the words bear on is installed.
    pub(crate) fn official_candidates(&self, turn: &str) -> Option<Candidates> {
        let own = own_words()?;
        if !self.offers_market() {
            return None;
        }
        // The person's words that override the order (ADR 0907): no official app this turn.
        if let Some(asked) = order::asked(&own) {
            self.official_tools.keep(turn, Vec::new());
            if asked == order::Asked::Market {
                self.official_tools.market(turn);
            }
            return None;
        }
        let catalog = self.official_tools.catalog();
        let asked = terms(&own);
        // A second offer of the same turn (another brain answering) keeps what the first found.
        let kept = self.official_tools.worked_out(turn).map(|ids| {
            let place = |id: &String| catalog.apps.iter().position(|app| app.id == *id);
            ids.iter().filter_map(place).collect()
        });
        let found = kept.is_some();
        let apps = kept.unwrap_or_else(|| self.best_missing(&catalog, &own, &asked));
        let candidates = Candidates {
            catalog,
            apps,
            asked,
        };
        if !found {
            let ids = candidates.apps().map(|app| app.id.clone()).collect();
            self.official_tools.keep(turn, ids);
        }
        Some(candidates)
    }

    /// Whether the desk holds app `id`, whatever its origin, on or off, or the official check
    /// left it out or keeps it waiting this run (Settings › Market says why).
    fn holds_app(&self, id: &str) -> bool {
        self.registry().holder(id).is_some() || self.official_kept_out(id)
    }

    /// Whether the runtime's `desk.market.install` is one of the desk's agent commands.
    pub(crate) fn offers_install(&self) -> bool {
        self.command(INSTALL)
            .is_some_and(|c| c.provider == DESK && c.agent == Some(true))
    }
}

#[cfg(test)]
#[path = "official_tools/tests.rs"]
mod tests;
