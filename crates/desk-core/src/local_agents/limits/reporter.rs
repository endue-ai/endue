//! The reporter (#864) for the program that states its limits only to a status command it runs:
//! Claude Code, through `statusLine.command` in its settings file (`<home>/settings.json`). A plan
//! shows the file before and after and writes nothing; installing is the person's yes to it, and
//! remove is its exact inverse (`settings`). The script (`reporter.sh`) is written to
//! `<data>/reporter/`, its reports go to `<data>/limits/<account>.json`, and what the install
//! replaced is kept in `<data>/reporter/claude.json`. Unix only: the script is POSIX sh. The core
//! writes the settings file itself, keeping the bytes it replaces (ADR 0076).

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentId;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::settings::{self, Original};
use crate::local_agents::LocalAgents;

/// The script, as the desk ships it.
const SCRIPT: &str = include_str!("reporter.sh");
/// The largest settings file shown or changed.
pub(crate) const SETTINGS_MAX: u64 = 1024 * 1024;

/// Why a reporter call is refused.
#[derive(Debug)]
pub(crate) enum Refusal {
    Unsupported(String),
    NotFound(String),
    /// The file is not what the person reviewed.
    Changed,
    /// The file cannot be shown or changed as it is.
    Unreadable(String),
    Io(io::Error),
}

impl From<io::Error> for Refusal {
    fn from(why: io::Error) -> Self {
        Self::Io(why)
    }
}

/// The settings file now, and as the plan would leave it.
pub(crate) struct Plan {
    pub(crate) installed: bool,
    pub(crate) path: PathBuf,
    pub(crate) exists: bool,
    pub(crate) before: String,
    pub(crate) after: String,
}

/// What install or remove writes: `after` over `path`, or, for None, the file taken away.
pub(crate) struct Change {
    pub(crate) path: PathBuf,
    pub(crate) after: Option<String>,
    record: Option<Record>,
}

#[derive(Serialize, Deserialize)]
struct Record {
    account: String,
    /// SHA-256 of what the install wrote.
    wrote: String,
    original: Original,
}

/// A word for sh: single-quoted.
fn quote(word: &str) -> String {
    format!("'{}'", word.replace('\'', "'\\''"))
}

fn sha(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

impl LocalAgents {
    /// Whether the desk can run the reporter for `agent` here.
    pub(crate) fn reporter_supported(&self, agent: LocalAgentId) -> bool {
        agent == LocalAgentId::Claude && cfg!(unix) && self.options.data.is_some()
    }

    fn reporter_dir(&self) -> Option<PathBuf> {
        self.options.data.as_ref().map(|d| d.join("reporter"))
    }

    /// Where the reporter of `account` writes.
    pub(crate) fn report_path(&self, account: &str) -> Option<PathBuf> {
        let data = self.options.data.as_ref()?;
        Some(data.join("limits").join(format!("{account}.json")))
    }

    fn settings_path(&self) -> PathBuf {
        self.options.claude_home.join("settings.json")
    }

    /// The status command that runs the reporter for `account`, then `old`.
    fn wrapper(&self, account: &str, old: Option<&str>) -> Option<String> {
        let script = self.reporter_dir()?.join("claude-status.sh");
        let report = self.report_path(account)?;
        let mut command = format!(
            "sh {} {}",
            quote(&script.to_string_lossy()),
            quote(&report.to_string_lossy())
        );
        if let Some(old) = old {
            command.push(' ');
            command.push_str(&quote(old));
        }
        Some(command)
    }

    fn ours(&self, account: &str, command: &str) -> bool {
        self.wrapper(account, None)
            .is_some_and(|prefix| command == prefix || command.starts_with(&format!("{prefix} ")))
    }

    fn check(&self, agent: LocalAgentId, account: &str) -> Result<(), Refusal> {
        if !self.reporter_supported(agent) {
            let why = match agent {
                LocalAgentId::Codex => "Codex writes its limits in its session files",
                LocalAgentId::Claude => "the reporter cannot run on this desk",
            };
            return Err(Refusal::Unsupported(why.to_owned()));
        }
        if self.account_id(agent) != account {
            return Err(Refusal::NotFound(format!(
                "Claude Code has no account {account}"
            )));
        }
        Ok(())
    }

    /// The settings text, or "" when the file is not there.
    fn read_settings(&self, path: &Path) -> Result<Option<String>, Refusal> {
        let meta = match fs::metadata(path) {
            Ok(meta) => meta,
            Err(why) if why.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(why) => return Err(why.into()),
        };
        if meta.len() > SETTINGS_MAX {
            return Err(Refusal::Unreadable(
                "the settings file is larger than 1 MiB".to_owned(),
            ));
        }
        self.usage.probe().opened(path);
        let mut text = String::new();
        fs::File::open(path)?
            .take(SETTINGS_MAX)
            .read_to_string(&mut text)
            .map_err(|_| Refusal::Unreadable("the settings file is not text".to_owned()))?;
        if !settings::readable(&text) {
            return Err(Refusal::Unreadable(
                "the settings file is not a JSON object".to_owned(),
            ));
        }
        Ok(Some(text))
    }

    fn installed_text(&self, account: &str, text: &str) -> Option<(String, Original)> {
        settings::install(text, |old| self.wrapper(account, old).unwrap_or_default())
    }

    /// The plan for `account`: the file now and after the install, or, once installed, after
    /// remove.
    pub(crate) fn reporter_plan(
        &self,
        agent: LocalAgentId,
        account: &str,
    ) -> Result<Plan, Refusal> {
        self.check(agent, account)?;
        let path = self.settings_path();
        let current = self.read_settings(&path)?;
        let before = current.clone().unwrap_or_default();
        let installed = settings::command(&before).is_some_and(|c| self.ours(account, &c));
        let after = if installed {
            self.removal(account, &before)
                .map(|c| c.after.unwrap_or_default())
                .unwrap_or_else(|| before.clone())
        } else {
            self.installed_text(account, &before)
                .map(|(after, _)| after)
                .ok_or_else(|| {
                    Refusal::Unreadable("the settings file is not a JSON object".to_owned())
                })?
        };
        Ok(Plan {
            installed,
            path,
            exists: current.is_some(),
            before,
            after,
        })
    }

    /// The install the person said yes to, while the file holds `before`. None when it is installed
    /// already.
    pub(crate) fn reporter_install(
        &self,
        agent: LocalAgentId,
        account: &str,
        before: &str,
    ) -> Result<Option<Change>, Refusal> {
        self.check(agent, account)?;
        let path = self.settings_path();
        let current = self.read_settings(&path)?.unwrap_or_default();
        if current != before {
            return Err(Refusal::Changed);
        }
        if settings::command(&current).is_some_and(|c| self.ours(account, &c)) {
            return Ok(None);
        }
        let (after, original) = self.installed_text(account, &current).ok_or_else(|| {
            Refusal::Unreadable("the settings file is not a JSON object".to_owned())
        })?;
        let record = Record {
            account: account.to_owned(),
            wrote: sha(&after),
            original,
        };
        Ok(Some(Change {
            path,
            after: Some(after),
            record: Some(record),
        }))
    }

    /// What remove writes for `account`; None when the reporter is not in the file.
    pub(crate) fn reporter_remove(
        &self,
        agent: LocalAgentId,
        account: &str,
    ) -> Result<Option<Change>, Refusal> {
        self.check(agent, account)?;
        let current = self
            .read_settings(&self.settings_path())?
            .unwrap_or_default();
        if !settings::command(&current).is_some_and(|c| self.ours(account, &c)) {
            return Ok(None);
        }
        let why = "the reporter's part of the settings file was changed by hand: take it out there";
        self.removal(account, &current)
            .map(Some)
            .ok_or_else(|| Refusal::Unreadable(why.to_owned()))
    }

    fn removal(&self, account: &str, current: &str) -> Option<Change> {
        let record = self.read_record()?;
        let path = self.settings_path();
        if let Original::Missing { .. } = record.original
            && sha(current) == record.wrote
        {
            return Some(Change {
                path,
                after: None,
                record: None,
            });
        }
        let after = settings::remove(current, &record.original, |c| self.ours(account, c))?;
        Some(Change {
            path,
            after: Some(after),
            record: None,
        })
    }

    fn record_path(&self) -> Option<PathBuf> {
        self.reporter_dir().map(|d| d.join("claude.json"))
    }

    fn read_record(&self) -> Option<Record> {
        let path = self.record_path()?;
        self.usage.probe().opened(&path);
        serde_json::from_slice(&fs::read(path).ok()?).ok()
    }

    /// Before the settings change is written: the script, the reports' folder and the record of
    /// what the install replaces.
    pub(crate) fn reporter_prepare(&self, change: &Change) -> io::Result<()> {
        let (Some(dir), Some(record)) = (self.reporter_dir(), &change.record) else {
            return Ok(());
        };
        fs::create_dir_all(&dir)?;
        fs::write(dir.join("claude-status.sh"), SCRIPT)?;
        if let Some(report) = self.report_path(&record.account)
            && let Some(folder) = report.parent()
        {
            fs::create_dir_all(folder)?;
        }
        let path = dir.join("claude.json");
        fs::write(path, serde_json::to_vec(record).map_err(io::Error::other)?)
    }

    /// After remove: the script and the record go; the reports stay, as readings.
    pub(crate) fn reporter_forget(&self) {
        if let Some(dir) = self.reporter_dir() {
            let _ = fs::remove_file(dir.join("claude-status.sh"));
            let _ = fs::remove_file(dir.join("claude.json"));
        }
    }
}
