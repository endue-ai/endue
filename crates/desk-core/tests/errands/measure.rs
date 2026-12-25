//! The measurement of the official apps Eris offers (#1850, ADR 0867 "Measured"), with no brain and
//! no turn: each line of the two sets, `offers/lines.json` and the held-out `offers/lines-held.json`
//! (#1929, written before the catalog's words were tuned), and each errand whose checks need a
//! catalog app's command, scored by `Core::official_scores` on errand desks as `fixture::desk`
//! builds them. A line
//! that needs app A is scored on the set's union less A (where A stands) and on the union with A
//! (any candidate is a false offer); a line that needs none, on the union. Every desk serves both
//! languages: the scores read every language's words whatever the desk speaks.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_core::OfficialScores;
use serde::Deserialize;
use serde_json::Value;

use super::errand::{self, Check, Errand};
use super::fixture::{self, market};

/// `official_tools.rs`'s threshold and limit, which the measurement checks it agrees with.
pub const LEAST: u32 = 6;
pub const MOST: usize = 2;
/// The settings the sensitivity table prints.
const LEASTS: [u32; 4] = [3, 6, 9, 12];
const MOSTS: [usize; 3] = [1, 2, 3];
pub const LANGS: [&str; 2] = ["en", "ko"];

/// The two sets of lines, by name: the first, which the errands' lines join, and the held-out one,
/// written from what each app is for before the catalog's words were tuned against the first.
pub const SETS: [(&str, &str); 2] = [
    ("lines", "offers/lines.json"),
    ("held", "offers/lines-held.json"),
];

/// One line a person says, and the catalog app it needs, if any; `set` names its set.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub id: String,
    pub line: String,
    pub lang: String,
    pub needs: Option<String>,
    #[serde(skip)]
    pub set: &'static str,
}

/// The lines of set `name` (`SETS`).
pub fn corpus(name: &str) -> Vec<Entry> {
    let (set, file) = SETS
        .into_iter()
        .find(|(set, _)| *set == name)
        .expect("a set");
    let text = fs::read_to_string(errand::folder().join(file)).expect(file);
    let entries: Vec<Entry> =
        serde_json::from_str(&text).unwrap_or_else(|why| panic!("{file}: {why}"));
    entries
        .into_iter()
        .map(|entry| Entry { set, ..entry })
        .collect()
}

/// The catalog the core embeds: each app's id and its commands' ids.
pub fn catalog() -> Vec<(String, Vec<String>)> {
    let file = errand::root().join("packages/runtime/src/official/catalog.generated.json");
    let catalog: Value = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
    let apps = catalog["apps"].as_array().cloned().unwrap_or_default();
    let id = |v: &Value| v["id"].as_str().unwrap_or_default().to_owned();
    let commands = |app: &Value| -> Vec<String> {
        app["commands"]
            .as_array()
            .into_iter()
            .flatten()
            .map(id)
            .collect()
    };
    apps.iter().map(|app| (id(app), commands(app))).collect()
}

/// The errands whose `ran` checks need a catalog app's command, as entries with their own lines.
pub fn errand_entries() -> Vec<Entry> {
    let catalog = catalog();
    let app_of = |ran: &str| catalog.iter().find(|(_, cs)| cs.iter().any(|c| c == ran));
    let needs = |errand: &Errand| {
        let ran = errand.checks.iter().filter_map(|check| match check {
            Check::Ran(ran) => (ran.commands().into_iter())
                .find_map(app_of)
                .map(|(app, _)| app.clone()),
            _ => None,
        });
        ran.into_iter().next()
    };
    let entries = errand::set().into_iter().map(|errand| Entry {
        id: format!("errand:{}", errand.id),
        lang: format!("{:?}", errand.lang).to_lowercase(),
        needs: needs(&errand),
        line: errand.line,
        set: SETS[0].0,
    });
    entries.filter(|entry| entry.needs.is_some()).collect()
}

/// Where the app a line needs stands among the candidates of the desk without it: first; first
/// tied with another app at the same score; second; past the limit, above the threshold and the
/// rival; beaten, at the threshold or above but not above the rival; absent, under the threshold.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stand {
    First,
    Tied,
    Second,
    Past,
    Beaten,
    Absent,
}

/// One entry, scored: on the desk without the app it needs, and where a candidate is false.
pub struct Scored {
    pub entry: Entry,
    pub without: Option<OfficialScores>,
    pub checked: OfficialScores,
}

/// The candidates of `scores` at `least` and `most`: at least `least`, above the rival, or level
/// with it and above it on the rare words.
pub fn cut(scores: &OfficialScores, least: u32, most: usize) -> Vec<&str> {
    let kept = (scores.apps.iter().zip(&scores.rare))
        .filter(|((_, s), rare)| *s >= least && beats(scores, *s, **rare));
    kept.take(most).map(|((id, _), _)| id.as_str()).collect()
}

/// Whether an app scoring `score`, and `rare` on the rare words, beats the installed commands.
fn beats(scores: &OfficialScores, score: u32, rare: u32) -> bool {
    score > scores.rival || (score == scores.rival && rare > scores.rare_rival)
}

/// What `app` scores, and what it earns on the rare words.
fn score_of(scores: &OfficialScores, app: &str) -> (u32, u32) {
    let found = scores
        .apps
        .iter()
        .zip(&scores.rare)
        .find(|((id, _), _)| id == app);
    found.map_or((0, 0), |((_, s), rare)| (*s, *rare))
}

impl Scored {
    /// Where the app it needs stands at `least` and `most`, and the first candidate when not it.
    pub fn stand(&self, least: u32, most: usize) -> Option<(Stand, Option<&str>)> {
        let (app, scores) = (self.entry.needs.as_deref()?, self.without.as_ref()?);
        let candidates = cut(scores, least, most);
        let (score, rare) = score_of(scores, app);
        let tied = scores.apps.iter().any(|(id, s)| id != app && *s == score);
        let stand = match candidates.iter().position(|id| *id == app) {
            Some(0) if tied => Stand::Tied,
            Some(0) => Stand::First,
            Some(_) => Stand::Second,
            None if score < least => Stand::Absent,
            None if !beats(scores, score, rare) => Stand::Beaten,
            None => Stand::Past,
        };
        let wrong = candidates.first().copied().filter(|id| *id != app);
        Some((stand, wrong))
    }

    /// Whether the desk where no candidate belongs offers one at `least`.
    pub fn false_offer(&self, least: u32) -> bool {
        !cut(&self.checked, least, MOST.max(1)).is_empty()
    }
}

/// Totals over a set's entries in a language (all when `lang` is none) at one setting.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Totals {
    pub needing: usize,
    pub first: usize,
    pub within: usize,
    pub tied: usize,
    pub wrong: usize,
    pub beaten: usize,
    pub absent: usize,
    pub measured: usize,
    pub false_offers: usize,
}

pub fn totals(scored: &[Scored], set: &str, lang: Option<&str>, least: u32, most: usize) -> Totals {
    let mut t = Totals::default();
    let theirs = scored
        .iter()
        .filter(|s| s.entry.set == set && lang.is_none_or(|l| s.entry.lang == l));
    for s in theirs {
        t.measured += 1;
        t.false_offers += usize::from(s.false_offer(least));
        let Some((stand, wrong)) = s.stand(least, most) else {
            continue;
        };
        t.needing += 1;
        t.first += usize::from(matches!(stand, Stand::First | Stand::Tied));
        t.within += usize::from(matches!(stand, Stand::First | Stand::Tied | Stand::Second));
        t.tied += usize::from(stand == Stand::Tied);
        t.wrong += usize::from(wrong.is_some());
        t.beaten += usize::from(stand == Stand::Beaten);
        t.absent += usize::from(stand == Stand::Absent);
    }
    t
}

/// Score `entries` on errand desks in `run`, one desk per set of apps, built once.
pub fn score(entries: Vec<Entry>, run: &Path) -> Vec<Scored> {
    let union = fixture::apps(&errand::set(), &errand::known());
    let shelf = market::shelf(&union);
    // A brain no one asks: nothing here starts a turn.
    let brain = HttpBrain::new("http://127.0.0.1:9").expect("an address");
    let brain: Arc<dyn Brain> = Arc::new(brain);
    let mut desks: BTreeMap<Vec<String>, fixture::Fixture> = BTreeMap::new();
    let mut scores = |apps: BTreeMap<String, PathBuf>, line: &str| {
        let key: Vec<String> = apps.keys().cloned().collect();
        let home = run.join(format!("desk-{}", desks.len()));
        let desk = (desks.entry(key)).or_insert_with(|| fixture::desk(brain.clone(), &home, &apps));
        desk.core.official_scores(line)
    };
    let less = |app: &str| {
        (union.clone().into_iter())
            .filter(|(id, _)| id != app)
            .collect()
    };
    let more = |app: Option<&str>| {
        let mut apps = union.clone();
        let shelved = app.and_then(|app| shelf.get_key_value(app));
        apps.extend(shelved.map(|(app, dir)| (app.clone(), dir.clone())));
        apps
    };
    let scored = entries.into_iter().map(|entry| {
        let needs = entry.needs.as_deref();
        let without = needs.map(|app| scores(less(app), &entry.line));
        let checked = scores(more(needs), &entry.line);
        Scored {
            entry,
            without,
            checked,
        }
    });
    scored.collect()
}

/// One line per entry: its id, language, the app it needs, where it stands with its score, the
/// first candidate's and the rival, and a false offer.
pub fn line_of(s: &Scored) -> String {
    let needs = s.entry.needs.as_deref().unwrap_or("-");
    let mut said = format!("{:<26} {} {needs:<24}", s.entry.id, s.entry.lang);
    if let (Some((stand, _)), Some(without)) = (s.stand(LEAST, MOST), &s.without) {
        let first = cut(without, LEAST, MOST).first().copied().unwrap_or("none");
        let ((own, rare), rival) = (score_of(without, needs), without.rival);
        let stand = format!("{stand:?} {own}/{rare}");
        let (first_score, first_rare) = score_of(without, first);
        let rare_rival = without.rare_rival;
        let first = format!("first {first} {first_score}/{first_rare}, rival {rival}/{rare_rival}");
        said.push_str(&format!(" {stand:<10} {first}"));
    }
    let offered = cut(&s.checked, LEAST, MOST);
    if !offered.is_empty() {
        said.push_str(&format!(" FALSE OFFER {}", offered.join(", ")));
    }
    said
}

/// "n of m".
pub fn of(n: usize, m: usize) -> String {
    format!("{n} of {m}")
}

/// A totals line: first, within two, ties, wrong first, beaten, absent, false offers.
pub fn totals_line(name: &str, t: &Totals) -> String {
    let (first, within) = (of(t.first, t.needing), of(t.within, t.needing));
    let (tied, wrong, beaten, absent) = (t.tied, t.wrong, t.beaten, t.absent);
    let offers = of(t.false_offers, t.measured);
    let hits = format!("{name:<3} first {first}, within two {within}, tied {tied}");
    format!("{hits}, wrong first {wrong}, beaten {beaten}, absent {absent}, false offers {offers}")
}

/// The sensitivity table of `set`: first, within the limit and false offers per language at each
/// setting.
pub fn sensitivity(scored: &[Scored], set: &str) -> Vec<String> {
    let mut rows =
        vec!["LEAST MOST | en first, within MOST, false | ko first, within MOST, false".to_owned()];
    for least in LEASTS {
        for most in MOSTS {
            let cell = |lang: &str| {
                let t = totals(scored, set, Some(lang), least, most);
                let (first, within) = (of(t.first, t.needing), of(t.within, t.needing));
                format!("{first}, {within}, {}", of(t.false_offers, t.measured))
            };
            let (en, ko) = (cell("en"), cell("ko"));
            rows.push(format!("{least:>5} {most:>4} | {en} | {ko}"));
        }
    }
    rows
}

/// What the shipped constants measure, per set and language: the entries that need an app, those
/// where it is first, those where it is within two; the entries measured for a false offer, and
/// the false offers.
pub const RECORDED: [(&str, &str, [usize; 5]); 4] = [
    ("lines", "en", [42, 40, 40, 49, 1]),
    ("lines", "ko", [42, 38, 39, 49, 1]),
    ("held", "en", [40, 33, 35, 47, 5]),
    ("held", "ko", [40, 32, 33, 47, 4]),
];

/// The record of `set` per language, then of both together ("All"), each with the name of its row
/// in ADR 0867's tables: the language for the first set, "held" and the language for the other.
pub fn recorded(set: &str) -> Vec<(String, Option<&'static str>, [usize; 5])> {
    let row = |lang: &str| match set {
        "lines" => lang.to_owned(),
        _ => format!("{set} {lang}"),
    };
    let mut all = [0; 5];
    let mut rows = Vec::new();
    for (_, lang, counts) in RECORDED.into_iter().filter(|(s, _, _)| *s == set) {
        all.iter_mut().zip(counts).for_each(|(sum, n)| *sum += n);
        rows.push((row(lang), Some(lang), counts));
    }
    rows.push((row("All"), None, all));
    rows
}

/// What `totals` lost against the record of `name`: another set of entries, fewer hits, more false
/// offers, or a row of ADR 0867's "Measured" table that does not write the record.
pub fn lost(name: &str, recorded: [usize; 5], t: &Totals) -> Vec<String> {
    let [needing, first, within, measured, false_offers] = recorded;
    let mut lost = Vec::new();
    let now = [t.needing, t.first, t.within, t.measured, t.false_offers];
    let worse = t.first < first || t.within < within || t.false_offers > false_offers;
    if (t.needing, t.measured) != (needing, measured) || worse {
        lost.push(format!("{name}: {now:?}, recorded {recorded:?}"));
    }
    let row = adr_row(name).unwrap_or_default();
    let cells = [(2, of(first, needing)), (3, of(within, needing))];
    for (cell, written) in cells.into_iter().chain([(8, of(false_offers, measured))]) {
        if row.get(cell) != Some(&written) {
            lost.push(format!("ADR 0867, {name}: not {written} in {row:?}"));
        }
    }
    lost
}

/// The row of `name` in ADR 0867's "Measured" table, by cell.
fn adr_row(name: &str) -> Option<Vec<String>> {
    let adrs = fs::read_dir(errand::root().join("docs/adr")).ok()?;
    let adrs = adrs.flatten().map(|e| e.path());
    let adr = adrs
        .into_iter()
        .find(|p| p.to_string_lossy().contains("/0867-"))?;
    let text = fs::read_to_string(adr).ok()?;
    let measured = text.split("### Measured").nth(1)?.split("\n## ").next()?;
    let name = format!("| {name} |");
    let row = measured.lines().find(|l| l.starts_with(&name))?;
    Some(row.split('|').map(|cell| cell.trim().to_owned()).collect())
}
