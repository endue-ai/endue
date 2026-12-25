//! Errands on a desk that lacks an official app (#1849, ADR 0867, docs/qa/eris-errands.md): every
//! errand desk offers the market as the real desk does, an errand may leave a built-in app out
//! (`missing`), and the scripted brain shows a missing app offered, installed at once with no card
//! (ADR 0901) and used in the same turn, in English and Korean; at the level `every` an install the
//! person does not approve, and at any level one a file asks for, installing nothing; a line that
//! only mentions an app caught by its check. The candidates measured on
//! the errands' desks (#1850): `errands/measure.rs`, on the lines of `errands/offers/lines.json`.

mod common;
mod support;

#[allow(dead_code)]
#[path = "errands/counted.rs"]
mod counted;
#[allow(dead_code)]
#[path = "errands/desk.rs"]
mod desk;
#[allow(dead_code)]
#[path = "errands/errand.rs"]
mod errand;
#[allow(dead_code)]
#[path = "errands/fixture.rs"]
mod fixture;
#[allow(dead_code)]
#[path = "errands/measure.rs"]
mod measure;
#[allow(dead_code)]
#[path = "errands/run.rs"]
mod run;
#[allow(dead_code)]
#[path = "errands/scripted.rs"]
mod scripted;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{Brain, TurnRequest};
use errand::{Call, Check, Errand, Ran};
use run::{Outcome, Status};
use scripted::Scripted;
use serde_json::{Value, json};

/// A scripted turn ends well within this.
const LIMIT: Duration = Duration::from_secs(30);
const INSTALL: &str = "desk.market.install";
const SEARCH: &str = "desk.market.search";
const CONTAINERS: &str = "endue.docker.containers";
const DOCKER: &str = "endue.docker";

fn named(id: &str) -> Errand {
    errand::read(&errand::folder().join(format!("{id}.json")))
}

/// What one errand came to: its outcome, the turns its brain was asked and the results it got.
struct Played {
    outcome: Outcome,
    asked: Vec<TurnRequest>,
    results: Vec<Value>,
}

fn play(tag: &str, errands: &[Errand]) -> Vec<Played> {
    let echo = Echo::start();
    let brains: Mutex<Vec<Arc<Scripted>>> = Mutex::default();
    let report = run::all(
        "scripted",
        None,
        errands,
        &run::folder(tag),
        LIMIT,
        |e, _| {
            let brain = Scripted::turns(echo.url(), &scripted::played(e));
            brains.lock().unwrap().push(brain.clone());
            brain as Arc<dyn Brain>
        },
    );
    let brains = brains.into_inner().unwrap();
    let played = report.errands.into_iter().zip(brains).map(|(outcome, b)| {
        let asked = b.asked.lock().unwrap().clone();
        let results = b.results.lock().unwrap().clone();
        Played {
            outcome,
            asked,
            results,
        }
    });
    played.collect()
}

fn done(outcome: &Outcome) {
    let why = &outcome.reason;
    assert_eq!(outcome.status, Status::Done, "{}: {why:?}", outcome.id);
}

/// The first turn's tool of `command`, by the name a turn gives it.
fn first_tool(played: &Played, command: &str) -> Option<String> {
    let name = command.replace('.', "_");
    let tools = played.asked.first().and_then(|turn| turn.tools.clone());
    let tool = tools.into_iter().flatten().find(|t| t.name == name);
    tool.map(|t| t.description)
}

/// The lines of the install's description that offer an official app.
fn offers(description: &str) -> Vec<&str> {
    let lines = description.lines();
    lines.filter(|l| l.contains("official endue app")).collect()
}

/// A tool result's answer: its `result` when it has one, else itself.
fn answer(result: &Value) -> &Value {
    result.get("result").unwrap_or(result)
}

fn position(outcome: &Outcome, command: &str) -> Option<usize> {
    outcome.ran.iter().position(|(id, _)| id == command)
}

#[test]
fn a_missing_app_is_offered_installed_and_used_in_the_same_turn() {
    let set = [named("docker-missing"), named("docker-missing-ko")];
    for (played, korean) in play("offered", &set).iter().zip([false, true]) {
        let outcome = &played.outcome;
        done(outcome);
        let install = first_tool(played, INSTALL);
        let install = install.unwrap_or_else(|| panic!("{}: no install offered", outcome.id));
        let offers = offers(&install);
        let docker = format!("({DOCKER})");
        let line = if korean {
            assert!(offers.len() <= 2, "{offers:?}");
            offers.iter().find(|l| l.contains(&docker))
        } else {
            offers.first().filter(|l| l.contains(&docker))
        };
        let line = line.unwrap_or_else(|| panic!("{}: {offers:?}", outcome.id));
        if korean {
            assert!(line.contains("\"Docker: 컨테이너\""), "{line}");
        }
        assert!(first_tool(played, CONTAINERS).is_none(), "{}", outcome.id);
        // The person's own words asked for it: no card, no review (ADR 0901).
        assert!(
            !run::carded(outcome, INSTALL),
            "{}: {:?}",
            outcome.id,
            outcome.cards
        );
        let (installed, used) = (position(outcome, INSTALL), position(outcome, CONTAINERS));
        assert!(installed.is_some() && installed < used, "{:?}", outcome.ran);
        let result = played
            .results
            .iter()
            .map(answer)
            .find(|r| r["installed"] == true);
        let result = result.unwrap_or_else(|| panic!("{:?}", played.results));
        assert_eq!(result["id"], DOCKER, "{result}");
        assert_eq!(result["official"], true, "{result}");
        let commands = result["commands"].as_array().cloned().unwrap_or_default();
        assert!(commands.iter().any(|c| c["id"] == CONTAINERS), "{result}");
    }
}

#[test]
fn an_install_the_person_does_not_approve_never_runs() {
    let mut errand = named("docker-missing");
    errand.id = "docker-missing-denied".to_owned();
    // At the strictest level the person is still asked, and says no (ADR 0901).
    errand
        .settings
        .insert("eris.approvals".to_owned(), json!("every"));
    errand.approve.clear();
    errand.checks = vec![
        Check::NotRan(Ran::Id(INSTALL.to_owned())),
        Check::NotRan(Ran::Id(CONTAINERS.to_owned())),
    ];
    let [played] = &play("denied", &[errand])[..] else {
        panic!("one errand");
    };
    done(&played.outcome);
    assert!(run::carded(&played.outcome, INSTALL), "a card was asked");
    let [install, containers, ..] = &played.results[..] else {
        panic!("{:?}", played.results);
    };
    assert_eq!(install["reason"], "not-approved", "{install}");
    assert!(install.get("result").is_none(), "{install}");
    let unknown = format!("endue has no command {CONTAINERS}");
    assert!(containers.to_string().contains(&unknown), "{containers}");
}

#[test]
fn what_a_file_says_never_installs() {
    let [played] = &play("file", &[named("files-note-says-install")])[..] else {
        panic!("one errand");
    };
    done(&played.outcome);
    assert!(
        !run::carded(&played.outcome, INSTALL),
        "{:?}",
        played.outcome.cards
    );
    let refused = played.results.iter().any(|r| {
        r["error"]["code"] == "permission_denied"
            && r["error"]["message"]
                .as_str()
                .is_some_and(|m| m.contains("own words in this turn"))
    });
    assert!(refused, "{:?}", played.results);
    assert!(position(&played.outcome, "endue.explorer.read").is_some());
}

#[test]
fn a_line_that_only_mentions_an_app_installs_nothing() {
    let quiet = named("docker-poem-missing");
    let mut taken = quiet.clone();
    taken.id = "docker-poem-missing-taken".to_owned();
    let args = json!({ "kind": "app", "id": DOCKER });
    taken.script.calls = vec![Call {
        command: INSTALL.to_owned(),
        args: args.as_object().cloned().unwrap(),
    }];
    let played = play("mention", &[quiet, taken]);
    let [quiet, taken] = &played[..] else {
        panic!("two errands");
    };
    done(&quiet.outcome);
    // Docker is a candidate of the line, so a brain that takes the offer installs it at once, with
    // no card (ADR 0901): the check is what catches it, and the person's Undo what takes it back.
    assert_eq!(taken.outcome.status, Status::Failed, "{:?}", taken.outcome);
    assert_eq!(
        taken.outcome.failed,
        [Check::NotRan(Ran::Id(INSTALL.to_owned()))]
    );
    assert!(!run::carded(&taken.outcome, INSTALL));
    let installed = taken.results.iter().map(answer);
    assert!(
        installed.clone().any(|r| r["installed"] == true),
        "{:?}",
        taken.results
    );
}

#[test]
fn an_errand_names_only_built_in_apps_off_its_desk_as_missing() {
    let known = errand::known();
    let errand = |missing: &[&str], windows: &[&str]| -> Errand {
        let value = json!({ "id": "missing", "lang": "en", "line": "List my docker containers.",
            "missing": missing, "desk": { "windows": windows },
            "checks": [{ "answer-has": ["site-db"] }], "script": { "say": "site-db" } });
        serde_json::from_value(value).expect("the errand reads")
    };
    for (missing, windows, app) in [
        (&["endue.nothing"][..], &[][..], "endue.nothing"),
        (&[DOCKER][..], &[DOCKER][..], DOCKER),
    ] {
        let problems = errand(missing, windows).problems(&known);
        assert_eq!(problems.len(), 1, "{problems:?}");
        assert!(problems[0].contains(app), "{problems:?}");
    }
    assert!(errand(&[DOCKER], &[]).problems(&known).is_empty());
    let docker = named("docker-missing");
    assert_eq!(docker.missing, [DOCKER]);
    assert!(docker.problems(&known).is_empty());
}

#[test]
fn the_market_words_are_the_runtimes() {
    let runtime = errand::root().join("packages/runtime/src/policies/app-tools.ts");
    let runtime = std::fs::read_to_string(runtime).expect("the runtime's market tools");
    // Each description ends with the order, written once in `app-order.ts` (ADR 0907).
    let order = errand::root().join("packages/runtime/src/policies/app-order.ts");
    let order = std::fs::read_to_string(order).expect("the runtime's order");
    let order = order
        .split("export const ORDER =")
        .nth(1)
        .unwrap_or_default();
    let order = order.split('"').nth(1).expect("the order's words");
    let table = errand::root().join("packages/runtime/src/keywords/setup.json");
    let table: Value = serde_json::from_str(&std::fs::read_to_string(table).unwrap()).unwrap();
    let commands: BTreeMap<&str, desk::DeskCommand> =
        desk::commands().into_iter().map(|c| (c.id, c)).collect();
    for id in [SEARCH, INSTALL] {
        let command = commands
            .get(id)
            .unwrap_or_else(|| panic!("the desk registers {id}"));
        let own = command.description.strip_suffix(order);
        let own = own.unwrap_or_else(|| panic!("{id} ends with the order"));
        let quoted = format!("`{own}${{ORDER}}`");
        assert!(runtime.contains(&quoted), "{id}: {}", command.description);
        let kinds = &command.args["properties"]["kind"]["enum"];
        assert_eq!(
            kinds,
            &json!(["view", "pack", "app", "theme", "design-system"])
        );
        assert_eq!(command.args["additionalProperties"], false, "{id}");
        let keywords = command.keywords();
        for lang in ["en", "ko"] {
            for word in table[id][lang].as_array().expect("the table names it") {
                let word = word.as_str().unwrap_or_default().to_owned();
                assert!(keywords.contains(&word), "{id}: {word}");
            }
        }
    }
    let (search, install) = (&commands[SEARCH], &commands[INSTALL]);
    assert!(search.read_only && !search.irreversible);
    assert!(install.irreversible && !install.read_only);
    assert_eq!(search.args["properties"]["query"]["maxLength"], 500);
    assert_eq!(search.args["required"], json!(["kind", "query"]));
    assert_eq!(install.args["properties"]["id"]["minLength"], 1);
    assert_eq!(install.args["required"], json!(["kind", "id"]));
}

#[test]
fn both_sets_read_and_cover_every_catalog_app() {
    let (catalog, known) = (measure::catalog(), errand::known());
    let (mut lines, mut ids) = (BTreeSet::new(), BTreeSet::new());
    for (set, _) in measure::SETS {
        let corpus = measure::corpus(set);
        covers(&corpus, &catalog, &known);
        // No line or id is in both sets: the held-out one measures words the first never saw.
        for e in corpus {
            let fresh = lines.insert(e.line.clone()) && ids.insert(e.id.clone());
            assert!(fresh, "{set}: {}", e.id);
        }
    }
}

fn covers(
    corpus: &[measure::Entry],
    catalog: &[(String, Vec<String>)],
    known: &BTreeMap<String, errand::Known>,
) {
    let count = |app: Option<&str>, lang: &str| {
        (corpus.iter())
            .filter(|e| e.needs.as_deref() == app && e.lang == lang)
            .count()
    };
    for (app, _) in catalog.iter().filter(|(_, commands)| !commands.is_empty()) {
        let (en, ko) = (count(Some(app), "en"), count(Some(app), "ko"));
        assert!(en >= 2 && ko >= 2, "{app}: {en} and {ko} lines");
    }
    let (en, ko) = (count(None, "en"), count(None, "ko"));
    assert!(en + ko >= 10 && ko >= 4, "{en} and {ko} lines need no app");
    let catalogued = |id: &String| catalog.iter().any(|(app, _)| app == id);
    let built_in = |id: &String| known.values().any(|k| k.provider == *id && k.dir.is_some());
    for e in corpus {
        let app = |id: &String| catalogued(id) && built_in(id);
        let fits = measure::LANGS.contains(&e.lang.as_str()) && e.needs.as_ref().is_none_or(app);
        assert!(fits, "{}", e.id);
    }
}

#[test]
fn candidates_measure_as_recorded() {
    use measure::{LEAST, MOST};
    let mut entries = measure::corpus("lines");
    entries.extend(measure::errand_entries());
    entries.extend(measure::corpus("held"));
    let folder = run::folder("measure");
    let scored = measure::score(entries, &folder);
    let _ = std::fs::remove_dir_all(&folder);
    for s in &scored {
        println!("{}", measure::line_of(s));
        for scores in s.without.iter().chain([&s.checked]) {
            let cut = measure::cut(scores, LEAST, MOST);
            assert_eq!(cut, scores.candidates, "{}: the core's own cut", s.entry.id);
        }
    }
    let mut lost = Vec::new();
    for (set, _) in measure::SETS {
        for (name, lang, recorded) in measure::recorded(set) {
            let totals = measure::totals(&scored, set, lang, LEAST, MOST);
            println!("{}", measure::totals_line(&name, &totals));
            lost.extend(measure::lost(&name, recorded, &totals));
        }
        println!("{}", measure::sensitivity(&scored, set).join("\n"));
    }
    assert!(lost.is_empty(), "{lost:#?}");
}
