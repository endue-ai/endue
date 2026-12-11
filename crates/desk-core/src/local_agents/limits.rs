//! The limit windows the agent programs state (#864), never guessed and never fetched: Codex's
//! from its session files, read by the usage count (`usage`), and Claude Code's from the reports
//! of the desk's reporter, which it runs as its status command once the person installs it
//! (`reporter`). A run that ended on its program's own limit message carries the window it ran
//! into (`phrases`).
//!
//! Like `usage`, this module opens only the files it lists (the programs' settings file, the
//! desk's own files), makes no connection and starts no program: Claude Code runs the reporter.

mod book;
mod phrases;
pub(crate) mod read;
pub(crate) mod reporter;
mod settings;

use std::sync::Arc;

use desk_bridge::{AccountLimits, LimitSource, LocalAgentId, LocalAgentRunLimit};

pub(crate) use book::{Book, Credits, Reading};

use super::LocalAgents;

/// The limit a failed run's message names, if it is its program's limit message.
pub(crate) type RunLimit = Arc<dyn Fn(&str) -> Option<LocalAgentRunLimit> + Send + Sync>;

/// Where a program's windows are read.
fn source(agent: LocalAgentId) -> LimitSource {
    match agent {
        LocalAgentId::Claude => LimitSource::Reporter,
        LocalAgentId::Codex => LimitSource::Session,
    }
}

impl LocalAgents {
    /// Count what changed since the last pass, the reporter's files included.
    pub(crate) fn count(&self) {
        let account = self.account_id(LocalAgentId::Claude);
        if let Some(report) = self.report_path(&account) {
            self.usage.set_reports(vec![(LocalAgentId::Claude, report)]);
        }
        self.usage.refresh();
    }

    /// Each account's windows as of `now` (seconds), Claude Code's first.
    pub(crate) fn limits(&self, now: i64) -> Vec<AccountLimits> {
        self.accounts()
            .into_iter()
            .map(|account| {
                let (book, active) = self.usage.book(account.agent);
                AccountLimits {
                    agent: account.agent,
                    windows: book.windows(source(account.agent), active, now),
                    credits: book.credits(),
                    plan: account.plan,
                    capability: account.capability,
                    account: account.id,
                }
            })
            .collect()
    }

    /// How a run of `agent` tells that it ended on its program's limit, and which window.
    pub(crate) fn run_limit(&self, agent: LocalAgentId) -> RunLimit {
        let usage = self.usage.clone();
        Arc::new(move |said: &str| {
            let hint = phrases::limit_message(agent, said)?;
            let (book, _) = usage.book(agent);
            let (window, resets) = book.hit(hint).map_or((None, None), |(w, r)| (Some(w), r));
            Some(LocalAgentRunLimit {
                window,
                resets_at: resets.map(book::time),
            })
        })
    }
}
