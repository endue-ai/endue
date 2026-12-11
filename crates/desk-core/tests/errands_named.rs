//! How often a turn names the command an errand needs (ADR 0495): each errand of the set
//! (docs/qa/eris-errands.md) on a desk with every built-in app, played by the scripted brain; an
//! errand counts when every command its checks say ran is a tool of the first turn by name. Run by
//! hand, before and after a change to what a turn names:
//! `cargo test -p desk-core --test errands_named -- --ignored --nocapture`.

#![allow(dead_code)]

mod common;
mod support;

#[path = "errands/counted.rs"]
mod counted;
#[path = "errands/desk.rs"]
mod desk;
#[path = "errands/errand.rs"]
mod errand;
#[path = "errands/fixture.rs"]
mod fixture;
#[path = "errands/run.rs"]
mod run;
#[path = "errands/scripted.rs"]
mod scripted;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

use common::Echo;
use errand::Check;

#[test]
#[ignore = "a measurement: run by hand and copy the share into the ADR"]
fn report_how_many_errands_name_their_command_first() {
    let echo = Echo::start();
    let known = errand::known();
    let mut apps: BTreeMap<String, PathBuf> = BTreeMap::new();
    for command in known.values() {
        if let Some(dir) = &command.dir {
            apps.insert(command.provider.clone(), dir.clone());
        }
    }
    let folder = run::folder("named");
    let (mut counted, mut named) = (0, 0);
    for errand in errand::set() {
        let needed: Vec<String> = errand
            .checks
            .iter()
            .filter_map(|check| match check {
                Check::Ran(ran) => Some(ran.command().replace('.', "_")),
                _ => None,
            })
            .collect();
        if needed.is_empty() {
            continue;
        }
        let brain = scripted::Scripted::new(echo.url(), errand.script.clone());
        let home = folder.join(&errand.id);
        run::one(
            &errand,
            brain.clone(),
            &home,
            &apps,
            Duration::from_secs(30),
        );
        let asked = brain.asked.lock().unwrap();
        let first = asked
            .first()
            .and_then(|turn| turn.tools.clone())
            .unwrap_or_default();
        let names: Vec<&str> = first.iter().map(|tool| tool.name.as_str()).collect();
        let missing: Vec<&String> = needed
            .iter()
            .filter(|n| !names.contains(&n.as_str()))
            .collect();
        counted += 1;
        if missing.is_empty() {
            named += 1;
        }
        println!(
            "{:<28} {} {missing:?}",
            errand.id,
            if missing.is_empty() {
                "named"
            } else {
                "missing"
            }
        );
    }
    let share = named * 100 / counted.max(1);
    println!(
        "{named} of {counted} errands ({share} %) name every command they need in the first turn, on {} apps",
        apps.len()
    );
    let _ = std::fs::remove_dir_all(&folder);
}
