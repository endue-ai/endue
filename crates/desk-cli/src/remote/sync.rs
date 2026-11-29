//! `desk app sync` (ADR 0079): turn every installed app on or off as `~/.desk/apps.lock` says,
//! through app.setEnabled only where the state differs. Apps the lock does not name are left
//! alone; a version that differs is noted, not changed; an app the lock names that is not installed
//! is reported and makes the exit code 1 (installing it is the market's, later). One line each:
//! `disabled|enabled <id>`, `version <id> <locked> <installed>`, `missing <id>`, tab-separated.

use std::process::ExitCode;

use desk_bridge::AppInfo;
use serde_json::json;

use super::{Problem, Session, out};

impl Session {
    pub(super) fn sync(&mut self) -> Result<ExitCode, Problem> {
        let (_, lock) = crate::lock::read().map_err(Problem::Request)?;
        let scope = json!({ "permission": "app:manage" });
        let listed = self.call("app.list", json!({ "scope": scope }))?;
        let listed = listed
            .result
            .map_err(|(code, message)| Problem::Request(format!("app.list: {code}: {message}")))?;
        let apps: Vec<AppInfo> = serde_json::from_value(listed["apps"].clone())
            .map_err(|e| Problem::Request(format!("app.list answered {e}")))?;
        let plan = desk_core::lock::plan(&lock, &apps);
        let mut failed = false;
        let turns = plan.disable.iter().map(|id| (id, false));
        for (id, enabled) in turns.chain(plan.enable.iter().map(|id| (id, true))) {
            let params = json!({ "app": id, "enabled": enabled, "scope": scope });
            match self.call("app.setEnabled", params)?.result {
                Ok(_) => out(&format!(
                    "{}\t{id}",
                    if enabled { "enabled" } else { "disabled" }
                )),
                Err((code, message)) => {
                    eprintln!("{}: {id}: {code}: {message}", crate::name());
                    failed = true;
                }
            }
        }
        for (id, locked, installed) in &plan.versions {
            out(&format!("version\t{id}\t{locked}\t{installed}"));
        }
        for id in &plan.missing {
            out(&format!("missing\t{id}"));
        }
        let ok = !failed && plan.missing.is_empty();
        Ok(if ok {
            ExitCode::SUCCESS
        } else {
            ExitCode::from(1)
        })
    }
}
