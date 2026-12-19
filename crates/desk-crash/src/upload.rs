//! Sending reports to endue (ADR 0826), only once the person allowed it. The card that shows a
//! report asks; `crashes/.upload` keeps the answer (`on <from>` or `off`; no file: never asked).
//! From then on every report at or after `<from>`, the report that card showed, goes to endue's
//! platform with the install's id (`crashes/.install`, random, made once), and `crashes/.sent` names
//! the ones that are done. A report the platform refuses is done too; one that could not go (no
//! network, the platform busy or down) waits for the next try. The crate makes no call itself: the
//! app hands [`Crashes::send_all`] what posts one body.

use std::collections::BTreeSet;
use std::fs;
use std::io;

use serde_json::{Value, json};

use super::{Crashes, SEEN, id, order};

/// Where the platform takes reports, under its base URL (`specs/crash/v0`).
pub const ENDPOINT: &str = "/api/v1/crash-reports";
const UPLOAD: &str = ".upload";
const SENT: &str = ".sent";
const INSTALL: &str = ".install";

/// Whether reports go to endue.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Upload {
    /// The person was never asked: nothing is sent.
    Unasked,
    /// Reports whose file is `from` or newer are sent; an empty `from` is every report.
    On { from: String },
    /// The person said no, or stopped it: nothing is sent.
    Off,
}

impl Upload {
    pub fn is_on(&self) -> bool {
        matches!(self, Self::On { .. })
    }
}

/// What became of one report the app tried to send.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    /// The platform has it (a 2xx, also for one it already had).
    Sent,
    /// The platform will never take it (a 4xx other than 404, 408, 425 and 429): not tried again.
    Refused,
    /// It could not go now (no answer, a 5xx, 408, 425, 429, or a 404 from a platform that does not
    /// take reports yet): tried again the next time.
    Later,
}

impl Outcome {
    /// What a post's answer, its status or why there was none, means for the report.
    pub fn of(answer: &Result<u16, String>) -> Self {
        match answer {
            Ok(200..=299) => Self::Sent,
            Ok(404 | 408 | 425 | 429) => Self::Later,
            Ok(400..=499) => Self::Refused,
            _ => Self::Later,
        }
    }
}

/// How one round of sending went.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Sent {
    pub sent: usize,
    pub refused: usize,
    /// Left for the next round: the one that could not go and those after it.
    pub waiting: usize,
}

impl Crashes {
    /// What the person said about sending reports.
    pub fn upload(&self) -> Upload {
        let text = fs::read_to_string(self.dir.join(UPLOAD)).unwrap_or_default();
        let mut words = text.split_whitespace();
        match words.next() {
            Some("on") => Upload::On {
                from: words.next().unwrap_or_default().to_owned(),
            },
            Some("off") => Upload::Off,
            _ => Upload::Unasked,
        }
    }

    /// Turn sending on or off. On sends the report the card showed last (`.seen`) and every newer
    /// one, never an older one the person did not see; with none shown, the newest and after.
    pub fn allow(&self, on: bool) -> io::Result<Upload> {
        fs::create_dir_all(&self.dir)?;
        if !on {
            fs::write(self.dir.join(UPLOAD), "off\n")?;
            return Ok(Upload::Off);
        }
        if let Upload::On { from } = self.upload() {
            return Ok(Upload::On { from });
        }
        let seen = fs::read_to_string(self.dir.join(SEEN)).unwrap_or_default();
        let from = match seen.trim() {
            "" => self.names().pop().unwrap_or_default(),
            seen => seen.to_owned(),
        };
        fs::write(self.dir.join(UPLOAD), format!("on {from}\n"))?;
        Ok(Upload::On { from })
    }

    /// This install's id, made the first time it is asked for.
    pub fn install(&self) -> io::Result<String> {
        let path = self.dir.join(INSTALL);
        let kept = fs::read_to_string(&path).unwrap_or_default();
        if id::is_id(kept.trim()) {
            return Ok(kept.trim().to_owned());
        }
        fs::create_dir_all(&self.dir)?;
        let made = id::random();
        fs::write(&path, format!("{made}\n"))?;
        Ok(made)
    }

    /// The reports to send now, oldest first, by file name: none unless sending is on.
    pub fn outbox(&self) -> Vec<String> {
        let Upload::On { from } = self.upload() else {
            return Vec::new();
        };
        let done = self.done();
        let from = order(&from);
        self.names()
            .into_iter()
            .filter(|name| order(name) >= from && !done.contains(name))
            .collect()
    }

    /// The body that sends the report `name` (`specs/crash/v0`, `Upload`): the install's id and the
    /// report as it is on disk, with an id if it was written before reports had one.
    pub fn body(&self, install: &str, name: &str) -> Option<Value> {
        let text = fs::read_to_string(self.dir.join(name)).ok()?;
        let mut report: Value = serde_json::from_str(&text).ok()?;
        let has_id = report["id"].as_str().is_some_and(id::is_id);
        if !has_id {
            report["id"] = json!(id::derived(install, name));
        }
        Some(json!({ "install": install, "report": report }))
    }

    /// Send every report in the outbox through `post`, which answers the platform's status or why
    /// it could not reach it. Stops at the first that has to wait: the next ones would too.
    pub fn send_all(&self, mut post: impl FnMut(&Value) -> Result<u16, String>) -> Sent {
        let mut round = Sent::default();
        let outbox = self.outbox();
        if outbox.is_empty() {
            return round;
        }
        let Ok(install) = self.install() else {
            round.waiting = outbox.len();
            return round;
        };
        for (n, name) in outbox.iter().enumerate() {
            let Some(body) = self.body(&install, name) else {
                // Unreadable or gone: nothing to send, ever.
                let _ = self.settle(name);
                round.refused += 1;
                continue;
            };
            match Outcome::of(&post(&body)) {
                Outcome::Sent => round.sent += 1,
                Outcome::Refused => round.refused += 1,
                Outcome::Later => {
                    round.waiting = outbox.len() - n;
                    return round;
                }
            }
            if self.settle(name).is_err() {
                round.waiting = outbox.len() - n - 1;
                return round;
            }
        }
        round
    }

    /// Mark `name` done, keeping in `.sent` only the reports still kept.
    pub fn settle(&self, name: &str) -> io::Result<()> {
        let kept: BTreeSet<String> = self.names().into_iter().collect();
        let mut done = self.done();
        done.insert(name.to_owned());
        let lines: Vec<&str> = done
            .iter()
            .filter(|n| kept.contains(*n))
            .map(String::as_str)
            .collect();
        fs::write(self.dir.join(SENT), lines.join("\n") + "\n")
    }

    fn done(&self) -> BTreeSet<String> {
        let text = fs::read_to_string(self.dir.join(SENT)).unwrap_or_default();
        text.lines()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_owned)
            .collect()
    }
}
