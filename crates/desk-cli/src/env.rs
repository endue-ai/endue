//! `desk env [--all]`: the environment variables endue reads (`desk-env`'s table) and what each is
//! set to where this runs: those a person may set, or all of them. A line each, a tab between the
//! name, what it takes, its default, its value and what it does; `--json` prints `{ ok, variables }`.
//! A secret shows as `(set)`.

use std::io::{self, Write as _};
use std::process::ExitCode;

use desk_env::{Var, Who};
use serde_json::{Value, json};

pub fn run(all: bool, json: bool) -> ExitCode {
    let listed: Vec<&Var> = desk_env::table()
        .filter(|var| all || var.who == Who::Person)
        .collect();
    for var in &listed {
        var.check();
    }
    let text = if json {
        let variables: Vec<Value> = listed.into_iter().map(object).collect();
        format!("{}\n", json!({ "ok": true, "variables": variables }))
    } else {
        listed.into_iter().map(line).collect()
    };
    let _ = io::stdout().lock().write_all(text.as_bytes());
    ExitCode::SUCCESS
}

fn line(var: &Var) -> String {
    let value = var.shown().map_or("(unset)".to_owned(), |value| {
        crate::shown::shown(&value.replace('\n', "\\n").replace('\t', "\\t"))
    });
    let (name, takes, default, what) = (var.name, var.takes(), var.default, var.what);
    format!("{name}\t{takes}\t{default}\t{value}\t{what}\n")
}

fn object(var: &Var) -> Value {
    let mut object = json!({
        "name": var.name,
        "kind": var.kind.name(),
        "default": var.default,
        "value": var.shown(),
        "for": var.who.name(),
        "what": var.what,
    });
    if !var.words.is_empty() {
        object["words"] = json!(var.words);
    }
    object
}
