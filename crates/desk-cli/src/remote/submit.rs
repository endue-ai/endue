//! `desk app submit <app> <id> [--market <url>] [--yes]` (ADR 0967): the runtime's
//! `desk.apps.submit` tries and packs an app made on the desk as `id`, as `app export` does, and
//! sends it to a market on this computer: the one `--market` names, or else `desk.market.submit`.
//! While something in it looks private the CLI prints the list and sends nothing without `--yes`.
//! Then it prints the market's answer: listed, held for its review, or refused with the market's
//! reasons, which exits 1. With `--json` it prints one object, `ok` false for a refusal.

use std::process::ExitCode;

use serde_json::{Map, Value, json};

use super::export::looks;
use super::{Problem, Session, out, text};
use crate::shown::shown;

/// The runtime's submit command.
const SUBMIT: &str = "desk.apps.submit";

impl Session {
    pub(super) fn app_submit(
        &mut self,
        app: &str,
        id: &str,
        market: Option<&str>,
        yes: bool,
    ) -> Result<ExitCode, Problem> {
        let mut args = Map::new();
        args.insert("app".to_owned(), json!(app));
        args.insert("id".to_owned(), json!(id));
        if let Some(market) = market {
            args.insert("market".to_owned(), json!(market));
        }
        if yes {
            args.insert("yes".to_owned(), json!(true));
        }
        let reply = self.invoke_and_wait(SUBMIT, Some(args))?;
        let answer = match &reply.result {
            Ok(answer) => answer.clone(),
            Err(_) => return Ok(self.report(reply, |_| Vec::new())),
        };
        if answer["sent"] == json!(false) {
            return Ok(self.held(app, &answer));
        }
        let state = text(&answer, "state");
        let refused = state == "refused";
        if self.json {
            let mut line = answer.clone();
            if let Some(fields) = line.as_object_mut() {
                fields.remove("sent");
                fields.insert("ok".to_owned(), json!(!refused));
            }
            out(&line.to_string());
            return Ok(if refused {
                ExitCode::from(1)
            } else {
                ExitCode::SUCCESS
            });
        }
        let posted = text(&answer, "posted");
        if refused {
            let reasons = answer["reasons"].as_array().into_iter().flatten();
            for reason in reasons.filter_map(Value::as_str) {
                eprintln!("{}", shown(reason));
            }
            eprintln!("{}: {posted} refused {id}", crate::name());
            return Ok(ExitCode::from(1));
        }
        let version = text(&answer, "version");
        let size = answer["size"].as_u64().unwrap_or_default();
        out(&format!(
            "{id} {version}\t{state}\t{}\t{size} bytes",
            text(&answer, "sha256")
        ));
        out(&if state == "held" {
            format!("Sent to {posted}: it waits for the market's review.")
        } else {
            format!(
                "Sent to {posted}: another desk installs it from that market once its signature checks."
            )
        });
        Ok(ExitCode::SUCCESS)
    }

    /// Nothing sent: what looks private, for the person to look at before `--yes`.
    fn held(&self, app: &str, answer: &Value) -> ExitCode {
        let private = answer["private"].as_array().cloned().unwrap_or_default();
        let why = format!(
            "nothing sent: look at what looks private in {app}, then run again with --yes to send it"
        );
        if self.json {
            let line = json!({ "ok": false, "error": { "code": "private", "message": why },
                "private": private });
            out(&line.to_string());
        } else {
            for found in &private {
                eprintln!("{}", shown(&looks(found)));
            }
            eprintln!("{}: {why}", crate::name());
        }
        ExitCode::from(1)
    }
}
