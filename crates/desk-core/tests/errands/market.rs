//! The market on an errand's desk (#1849, ADR 0867), as a release desk has it but with no network:
//! an official source with a fixed key and version whose transport refuses every request, and a
//! stand-in for the runtime behind `desk.market.install`. Once the call reaches the desk (at once
//! for an official app the person asked for, ADR 0901; after the person's card otherwise), the
//! stand-in installs a built-in app the desk does not hold from its folder under `apps/`, as the
//! desk installs its apps, and answers what the runtime answers: `{ id, installed: true, commands }`,
//! with `official: true` when the core marked the call `officialAsked`. Part of `fixture.rs`.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_core::Core;
use desk_update::{Transport, UpdateError};
use serde_json::{Value, json};

use super::super::errand;
use super::{Fixture, turn_on};

/// The command the stand-in answers.
pub const INSTALL: &str = "desk.market.install";
/// The official source's key and version: never used to verify anything, since nothing is fetched.
const KEY: &str = "RWErrandsOfficialSourceNeverFetched";
const VERSION: &str = "0.0.0-errands";
const ORIGIN: &str = "https://official.errands.test";

/// A transport that refuses every request, and keeps what it was asked.
#[derive(Default)]
pub struct Offline {
    asked: Mutex<Vec<String>>,
}

impl Offline {
    /// Every address the desk asked for: an errand's run asks for none.
    pub fn asked(&self) -> Vec<String> {
        self.asked.lock().unwrap().clone()
    }

    fn refuse(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.asked.lock().unwrap().push(url.to_owned());
        Err(UpdateError::Network(format!(
            "{url}: an errand's desk has no network"
        )))
    }
}

impl Transport for Offline {
    fn get(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.refuse(url)
    }

    fn download(
        &self,
        url: &str,
        _progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        self.refuse(url)
    }
}

/// `core` with the official source, and the transport it reads through.
pub fn source(core: Core) -> (Core, Arc<Offline>) {
    let offline = Arc::new(Offline::default());
    let transport: Arc<dyn Transport> = offline.clone();
    (
        core.with_official_apps(KEY, VERSION, ORIGIN, transport),
        offline,
    )
}

/// The built-in apps with agent commands under `apps/` that are not in `installed`.
pub fn shelf(installed: &BTreeMap<String, PathBuf>) -> BTreeMap<String, PathBuf> {
    let known = errand::known().into_values();
    let built_in = known.filter_map(|k| k.dir.map(|dir| (k.provider, dir)));
    built_in
        .filter(|(app, _)| !installed.contains_key(app))
        .collect()
}

/// The runtime's install, at once when the core marked it `asked` and else after a review the
/// person approved: an app of the shelf installed and its new commands, else the line that the
/// market has no such app.
pub fn install(desk: &Fixture, args: &Value, asked: bool) -> Result<Value, String> {
    let id = args["id"].as_str().unwrap_or_default();
    let taken = (args["kind"] == "app")
        .then(|| desk.shelf.lock().unwrap().remove(id))
        .flatten();
    let Some(dir) = taken else {
        let kind = args["kind"].as_str().unwrap_or_default();
        return Err(format!("The market has no {kind} {id} to install"));
    };
    let commands = turn_on(&desk.core, id, &dir);
    let commands: Vec<Value> = commands
        .into_iter()
        .map(|(id, title)| json!({ "id": id, "title": title }))
        .collect();
    let mut answer = json!({ "id": id, "installed": true, "commands": commands });
    if asked {
        answer["official"] = json!(true);
    }
    Ok(answer)
}
