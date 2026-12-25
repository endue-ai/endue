//! `desk app export <app> <id> <file> [--yes]` (ADR 0961): the runtime's `desk.apps.export` tries
//! the page of an app made on the desk and the core packs it as `id`. The CLI prints what looks
//! private in it and writes the bundle only when nothing does or `--yes` says to, never over a file
//! that is there, then says in one line what the file is for. With `--json` it prints one object:
//! the file, its sha256 and size, the private list and the trial's picture, never the bundle.

use std::fs::OpenOptions;
use std::io::Write as _;
use std::path::Path;
use std::process::ExitCode;

use serde_json::{Map, Value, json};

use super::{Problem, Session, fail, out, text};
use crate::shown::shown;

/// The runtime's export command.
const EXPORT: &str = "desk.apps.export";
/// What the file is for, said once it is written.
const FOR: &str = "A .desk-app for a market's review: no desk installs it directly. To run the app yourself, open its folder with DESK_DEV_APPS.";

impl Session {
    pub(super) fn app_export(
        &mut self,
        app: &str,
        id: &str,
        file: &Path,
        yes: bool,
    ) -> Result<ExitCode, Problem> {
        if file.exists() {
            let why = format!("{} is there already: name a new file", file.display());
            return Ok(fail(self.json, "already_exists", &why));
        }
        let mut args = Map::new();
        args.insert("app".to_owned(), json!(app));
        args.insert("id".to_owned(), json!(id));
        let reply = self.invoke_and_wait(EXPORT, Some(args))?;
        let exported = match &reply.result {
            Ok(exported) => exported.clone(),
            Err(_) => return Ok(self.report(reply, |_| Vec::new())),
        };
        let private = exported["private"].as_array().cloned().unwrap_or_default();
        if !private.is_empty() && !yes {
            let why = format!(
                "nothing written: look at what looks private in {app}, then run again with --yes to write {}",
                file.display()
            );
            if self.json {
                let line = json!({ "ok": false, "error": { "code": "private", "message": why },
                    "private": private });
                out(&line.to_string());
            } else {
                private
                    .iter()
                    .for_each(|found| eprintln!("{}", shown(&looks(found))));
                eprintln!("{}: {why}", crate::name());
            }
            return Ok(ExitCode::from(1));
        }
        let bundle = text(&exported, "bundle");
        let written = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(file)
            .and_then(|mut opened| opened.write_all(bundle.as_bytes()));
        if let Err(why) = written {
            let why = format!("cannot write {}: {why}", file.display());
            return Ok(fail(self.json, "io_error", &why));
        }
        let shown = file.display().to_string();
        if self.json {
            let mut line = json!({ "ok": true, "file": shown, "id": exported["id"],
                "sha256": exported["sha256"], "size": exported["size"], "private": private });
            if let Some(picture) = exported["picture"].as_str() {
                line["picture"] = json!(picture);
            }
            out(&line.to_string());
            return Ok(ExitCode::SUCCESS);
        }
        private.iter().for_each(|found| out(&looks(found)));
        let size = exported["size"].as_u64().unwrap_or_default();
        out(&format!(
            "{shown}\t{}\t{size} bytes",
            text(&exported, "sha256")
        ));
        if let Some(picture) = exported["picture"].as_str() {
            out(&format!("picture of its trial: {picture}"));
        }
        out(FOR);
        Ok(ExitCode::SUCCESS)
    }
}

/// `<file>:<line>  <kind>  <text>` for one thing that looks private.
pub(super) fn looks(found: &Value) -> String {
    let line = found["line"].as_u64().unwrap_or_default();
    format!(
        "{}:{line}\t{}\t{}",
        text(found, "file"),
        text(found, "kind"),
        text(found, "text")
    )
}
