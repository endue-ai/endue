//! `desk perm log [--agent <id>]` (ADR 0072): the `perm` channel of the desk's log, one line per
//! entry: the gate's decisions, and what became of each call an agent made (ADR 0463).

use std::process::ExitCode;

use serde_json::{Value, json};

use super::{Problem, Session, out, text};

impl Session {
    /// The latest 1000 entries of the `perm` channel, or `agent:<agent>`'s among them: one line each,
    /// `at  caller  decision  permission  target-or-scope  [reason or approval]` for the gate, and
    /// `at  caller  outcome  command  duration  [error]` for what became of an agent's call (ADR
    /// 0463), or with `--json` each entry as one JSON line.
    pub(super) fn perm_log(&mut self, agent: Option<&str>) -> Result<ExitCode, Problem> {
        let params =
            json!({ "channel": "perm", "count": 1000, "scope": { "permission": "log:read" } });
        let reply = self.call("log.tail", params)?;
        let caller = agent.map(|agent| format!("agent:{agent}"));
        let entries = match &reply.result {
            Ok(result) => result["entries"].as_array().cloned().unwrap_or_default(),
            Err(_) => return Ok(self.report(reply, |_| Vec::new())),
        };
        for entry in entries {
            let fields = &entry["fields"];
            if caller
                .as_deref()
                .is_some_and(|caller| fields["caller"] != caller)
            {
                continue;
            }
            if self.json {
                out(&entry.to_string());
                continue;
            }
            if let Some(outcome) = fields["outcome"].as_str() {
                out(&outcome_line(&entry, outcome));
                continue;
            }
            let target = match fields["target"].as_str() {
                Some(target) => target.to_owned(),
                None => fields["scope"].to_string(),
            };
            let mut line = format!(
                "{}\t{}\t{}\t{}\t{target}",
                text(&entry, "at"),
                text(fields, "caller"),
                text(fields, "decision"),
                text(fields, "permission")
            );
            // Why a call was refused, or how an approval was given (ADR 0078).
            let how = fields["reason"].as_str().or(fields["approval"].as_str());
            if let Some(how) = how {
                line.push_str(&format!("\t{how}"));
            }
            out(&line);
        }
        Ok(ExitCode::SUCCESS)
    }
}

/// A `perm` line saying what became of an agent's call: done, failed or cancelled, how long it ran
/// and, when it did not work, why.
fn outcome_line(entry: &Value, outcome: &str) -> String {
    let fields = &entry["fields"];
    let took = fields["durationMs"].as_u64().unwrap_or_default();
    let mut line = format!(
        "{}\t{}\t{outcome}\t{}\t{took} ms",
        text(entry, "at"),
        text(fields, "caller"),
        text(fields, "command")
    );
    if let Some(error) = fields["error"].as_str() {
        line.push_str(&format!("\t{error}"));
    }
    line
}
