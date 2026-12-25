//! What the official apps score for one line (ADR 0867, #1850): the scoring, the rival and the
//! cut a turn's candidates come from (`best_missing`), and `Core::official_scores`, which answers
//! the same for any line without a turn, so a test can measure the candidates on a desk and read
//! their scores, the rival and ties. Part of `official_tools.rs`.
//!
//! An app beats the installed agent commands when it scores more than the best of them on the
//! line. On a tie the words that tell no app apart do not decide (#1929): the app wins when it
//! earns more than every installed command on the line's rare words, those fewer than `COMMON`
//! apps name whole, the installed ones and the catalog's together. "Show me where the planets are"
//! ties a planetarium with a command that shows where something is on the screen, on "show" and
//! "where"; "planet" is the planetarium's alone.

use std::collections::{BTreeSet, HashMap};

use super::{Catalog, INSTALL, LEAST, MOST, SEARCH, own_of};
use crate::handler::Core;
use crate::tool_rank::{Said, terms};

/// How many apps naming a word whole make it common: it no longer decides a tie.
const COMMON: usize = 3;
/// What a word earns where a command names it whole (`NAMED × WHOLE`).
const WHOLE_NAME: u32 = 6;

/// What a person's turn saying a line works out of the official apps on this desk.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct OfficialScores {
    /// Every catalog app the desk does not hold that the line bears on (a score above 0), by id
    /// with its score: the best first, a tie to the one that earns more on the line's rare words,
    /// then in the catalog's order.
    pub apps: Vec<(String, u32)>,
    /// The best score of an installed agent command, the market's two left out; 0 when none
    /// bears on the line.
    pub rival: u32,
    /// For each of `apps`, in its order, what it earns on the line's rare words.
    pub rare: Vec<u32>,
    /// The best an installed agent command earns on the line's rare words.
    pub rare_rival: u32,
    /// The ids the turn would offer: of `apps`, those at the least a candidate scores and above
    /// `rival` (or level with it and above `rare_rival` on the rare words), at most as many as a
    /// turn offers; none on a desk without an official source or without the runtime's
    /// `desk.market.install`.
    pub candidates: Vec<String>,
}

/// The installed agent commands a line is weighed against, and the line's rare words.
struct Rivals {
    /// Each command's words, and what it earned for a like line before.
    commands: Vec<(Said, u32)>,
    /// The words of the line fewer than `COMMON` apps name whole.
    rare: Vec<String>,
}

/// An app scored for a line: its score, what it earns on the rare words, its place in the catalog.
type Weighed = (u32, u32, usize);

impl Core {
    /// What a person's turn saying `line` works out of the official apps on this desk, from the
    /// person's own words in it (what follows its last blank line), as `official_candidates` does
    /// for the turn. It keeps nothing, changes nothing and asks no one: for the measurement of the
    /// candidates (`tests/errands/measure.rs`).
    pub fn official_scores(&self, line: &str) -> OfficialScores {
        let Some(own) = own_of(line) else {
            return OfficialScores::default();
        };
        // Asked to make an app or to look in the market, the turn offers none (ADR 0907).
        if super::order::asked(&own).is_some() {
            return OfficialScores::default();
        }
        let catalog = self.official_tools.catalog();
        let asked = terms(&own);
        let scored = self.missing(&catalog, &asked, 1);
        let rivals = self.rivals(&catalog, &own, &asked);
        let weighed = rivals.weigh(&catalog, &scored);
        let (rival, rare_rival) = (rivals.best(&asked), rivals.best(&rivals.rare));
        let candidates = if self.offers_market() {
            cut(&weighed, rival, rare_rival)
        } else {
            Vec::new()
        };
        let id = |n: &usize| catalog.apps.get(*n).map(|app| app.id.clone());
        let apps = weighed
            .iter()
            .filter_map(|(score, _, n)| Some((id(n)?, *score)));
        OfficialScores {
            apps: apps.collect(),
            rival,
            rare: weighed.iter().map(|(_, rare, _)| *rare).collect(),
            rare_rival,
            candidates: candidates.iter().filter_map(id).collect(),
        }
    }

    /// Whether a turn on this desk may offer official apps at all: it has an official source and
    /// the runtime's `desk.market.install`.
    pub(super) fn offers_market(&self) -> bool {
        self.market.official.is_some() && self.offers_install()
    }

    /// The catalog's apps not installed that `asked` (the terms of `own`) bears on enough and
    /// more than on any installed agent command (a tie decided on the rare words): at most
    /// `MOST`, the best first.
    pub(super) fn best_missing(
        &self,
        catalog: &Catalog,
        own: &str,
        asked: &[String],
    ) -> Vec<usize> {
        let scored = self.missing(catalog, asked, LEAST);
        if scored.is_empty() {
            return Vec::new();
        }
        // Only now the installed commands: a turn pays for weighing them only here.
        let rivals = self.rivals(catalog, own, asked);
        let weighed = rivals.weigh(catalog, &scored);
        cut(&weighed, rivals.best(asked), rivals.best(&rivals.rare))
    }

    /// The catalog's apps the desk does not hold that score at least `least` for `asked`, by
    /// their place in the catalog: the best first, a tie in the catalog's order (`Rivals::weigh`
    /// puts the one that earns more on the rare words first).
    fn missing(&self, catalog: &Catalog, asked: &[String], least: u32) -> Vec<(u32, usize)> {
        if asked.is_empty() {
            return Vec::new();
        }
        let mut scored: Vec<(u32, usize)> = (catalog.apps.iter().enumerate())
            .map(|(n, app)| (app.score(asked), n, app))
            .filter(|(score, _, app)| *score >= least.max(1) && !self.holds_app(&app.id))
            .map(|(score, n, _)| (score, n))
            .collect();
        scored.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
        scored
    }

    /// The installed agent commands for `own`, the runtime's two market commands left out (the
    /// way to an app is never a rival to it), nor a folder's own command (ADR 0892: it opens no
    /// service); and the words of `asked` fewer than `COMMON` apps name whole, counting the
    /// installed ones by provider and the catalog's apps the desk does not hold.
    fn rivals(&self, catalog: &Catalog, own: &str, asked: &[String]) -> Rivals {
        let mut installed = self.agent_commands();
        installed.retain(|c| c.id != INSTALL && c.id != SEARCH && !crate::work::is_work_command(c));
        let words = self.registry().words();
        let worked = self.worked_for(own, asked);
        let mut namers: HashMap<&String, BTreeSet<&str>> = HashMap::new();
        let mut name = |term, said: u32, who| {
            if said >= WHOLE_NAME {
                namers.entry(term).or_default().insert(who);
            }
        };
        let mut commands = Vec::with_capacity(installed.len());
        for info in &installed {
            let said = Said::of(info, words.of(&info.id));
            for term in asked {
                name(
                    term,
                    said.score(std::slice::from_ref(term)),
                    info.provider.as_str(),
                );
            }
            commands.push((said, worked.get(info.id.as_str()).copied().unwrap_or(0)));
        }
        for app in catalog.apps.iter().filter(|app| !self.holds_app(&app.id)) {
            for term in asked {
                name(term, app.score(std::slice::from_ref(term)), app.id.as_str());
            }
        }
        let common = |term: &String| namers.get(term).is_some_and(|n| n.len() >= COMMON);
        let rare = asked.iter().filter(|t| !common(t)).cloned().collect();
        Rivals { commands, rare }
    }
}

impl Rivals {
    /// The best an installed command earns on `asked`, with what worked for a like line before.
    fn best(&self, asked: &[String]) -> u32 {
        let scores = (self.commands.iter()).map(|(said, worked)| said.score(asked) + worked);
        scores.max().unwrap_or(0)
    }

    /// `scored` (score and place, the best first) with what each app earns on the rare words, a
    /// tie in score to the one that earns more on them, then in the catalog's order.
    fn weigh(&self, catalog: &Catalog, scored: &[(u32, usize)]) -> Vec<Weighed> {
        let rare = |n: usize| catalog.apps.get(n).map_or(0, |app| app.score(&self.rare));
        let mut weighed: Vec<Weighed> = (scored.iter())
            .map(|(score, n)| (*score, rare(*n), *n))
            .collect();
        weighed.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then(a.2.cmp(&b.2)));
        weighed
    }
}

/// Of `weighed` (the best first), the candidates: at least `LEAST`, above `rival`, or level with
/// it and above `rare_rival` on the rare words; at most `MOST`.
fn cut(weighed: &[Weighed], rival: u32, rare_rival: u32) -> Vec<usize> {
    let beats =
        |(score, rare, _): &&Weighed| *score > rival || (*score == rival && *rare > rare_rival);
    let kept = weighed.iter().filter(|w| w.0 >= LEAST).filter(beats);
    kept.take(MOST).map(|(_, _, n)| *n).collect()
}
