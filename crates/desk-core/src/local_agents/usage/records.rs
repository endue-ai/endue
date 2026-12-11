//! What the count keeps: per session file, how far it was read, what its reader had learnt by then
//! and its counts per quarter hour (UTC), model and project; per program, the ids of the records
//! already counted, so a record a resumed, compacted or forked session writes again adds nothing,
//! and the limit windows it stated (#864).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentId;
use serde::{Deserialize, Serialize};

use super::read::{Found, Read};
use crate::local_agents::limits::{Book, Credits, Reading};

/// A quarter hour, in seconds.
pub(super) const QUARTER: i64 = 900;

/// One turn as the program recorded it.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Record {
    pub(super) id: u64,
    pub(super) at: i64,
    pub(super) model: String,
    pub(super) project: String,
    pub(super) input: u64,
    pub(super) output: u64,
    pub(super) cache_read: u64,
    pub(super) cache_write: u64,
    pub(super) reasoning: Option<u64>,
    pub(super) side: bool,
}

/// The limits a file's lines stated.
#[derive(Debug, Default)]
pub(crate) struct Stated {
    pub(crate) readings: Vec<Reading>,
    pub(crate) credits: Vec<Credits>,
}

/// What a reader has learnt of a file by its offset: the session it belongs to, the model and
/// folder in force, the last running total (Codex) and the plan it last named.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub(super) struct Parser {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) session: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) parent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) cwd: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) total: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) plan: Option<(i64, String)>,
}

/// The counts of one quarter hour, model and project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub(super) struct Bucket {
    pub(super) quarter: i64,
    pub(super) model: String,
    pub(super) project: String,
    pub(super) input: u64,
    pub(super) output: u64,
    pub(super) cache_read: u64,
    pub(super) cache_write: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) reasoning: Option<u64>,
    pub(super) turns: u64,
    pub(super) side: u64,
    pub(super) first: i64,
    pub(super) last: i64,
}

impl Bucket {
    fn of(record: &Record) -> Self {
        Self {
            quarter: record.at - record.at.rem_euclid(QUARTER),
            model: record.model.clone(),
            project: record.project.clone(),
            input: 0,
            output: 0,
            cache_read: 0,
            cache_write: 0,
            reasoning: None,
            turns: 0,
            side: 0,
            first: record.at,
            last: record.at,
        }
    }

    fn holds(&self, record: &Record) -> bool {
        self.quarter == record.at - record.at.rem_euclid(QUARTER)
            && self.model == record.model
            && self.project == record.project
    }

    fn add(&mut self, record: &Record) {
        self.input += record.input;
        self.output += record.output;
        self.cache_read += record.cache_read;
        self.cache_write += record.cache_write;
        if let Some(r) = record.reasoning {
            self.reasoning = Some(self.reasoning.unwrap_or(0) + r);
        }
        self.turns += 1;
        self.side += u64::from(record.side);
        self.first = self.first.min(record.at);
        self.last = self.last.max(record.at);
    }
}

/// One session file's count.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct FileCount {
    pub(super) agent: LocalAgentId,
    pub(super) session: String,
    pub(super) len: u64,
    pub(super) modified: u64,
    pub(super) ino: u64,
    pub(super) offset: u64,
    pub(super) parser: Parser,
    pub(super) owned: Vec<u64>,
    pub(super) buckets: Vec<Bucket>,
}

impl FileCount {
    pub(super) fn new(found: &Found) -> Self {
        Self {
            agent: found.agent,
            session: found.session.clone().unwrap_or_default(),
            len: 0,
            modified: 0,
            ino: found.ino,
            offset: 0,
            parser: Parser::default(),
            owned: Vec::new(),
            buckets: Vec::new(),
        }
    }

    /// Unchanged since it was counted.
    pub(super) fn same(&self, found: &Found) -> bool {
        self.ino == found.ino && self.len == found.len && self.modified == found.modified
    }

    /// The same file, grown or touched: counted on from the offset. A compressed one never grows.
    pub(super) fn continues(&self, found: &Found) -> bool {
        self.ino == found.ino && found.len >= self.offset && !found.compressed
    }

    pub(super) fn stamp(&mut self, found: &Found) {
        self.len = found.len;
        self.modified = found.modified;
        self.ino = found.ino;
    }
}

/// Every file's count, the records counted per program, and how far the first count came.
#[derive(Default)]
pub(super) struct State {
    pub(super) loaded: bool,
    pub(super) done: bool,
    /// While the first count goes on: every file changed at or after this (seconds) is counted.
    pub(super) through: Option<i64>,
    pub(super) files: HashMap<PathBuf, FileCount>,
    seen: [HashSet<u64>; 2],
    /// Each program's limit windows, by `slot`.
    pub(super) limits: [Book; 2],
}

pub(super) fn slot(agent: LocalAgentId) -> usize {
    match agent {
        LocalAgentId::Claude => 0,
        LocalAgentId::Codex => 1,
    }
}

impl State {
    /// Take in a loaded file's count, its records as already counted.
    pub(super) fn keep(&mut self, path: PathBuf, file: FileCount) {
        self.seen[slot(file.agent)].extend(file.owned.iter().copied());
        self.files.insert(path, file);
    }

    /// Drop a file's count, to count it afresh; whether it held any.
    pub(super) fn forget(&mut self, path: &Path) -> bool {
        let Some(file) = self.files.remove(path) else {
            return false;
        };
        let seen = &mut self.seen[slot(file.agent)];
        for id in &file.owned {
            seen.remove(id);
        }
        !file.buckets.is_empty()
    }

    /// Count what was read of a file: whether a record was new, and whether a limit window moved.
    pub(super) fn add(&mut self, path: &Path, read: Read) -> (bool, bool) {
        let Some(file) = self.files.get_mut(path) else {
            return (false, false);
        };
        let book = &mut self.limits[slot(file.agent)];
        let mut limits = false;
        for reading in read.stated.readings {
            limits |= book.take(reading);
        }
        for credits in read.stated.credits {
            limits |= book.take_credits(credits);
        }
        let seen = &mut self.seen[slot(file.agent)];
        let mut added = false;
        for record in &read.records {
            if !seen.insert(record.id) {
                continue;
            }
            added = true;
            file.owned.push(record.id);
            match file.buckets.iter_mut().rev().find(|b| b.holds(record)) {
                Some(bucket) => bucket.add(record),
                None => {
                    let mut bucket = Bucket::of(record);
                    bucket.add(record);
                    file.buckets.push(bucket);
                }
            }
        }
        file.offset = read.offset;
        if let Some(session) = read.session {
            file.session = session;
        }
        file.parser = read.parser;
        (added, limits)
    }

    /// When the program's newest counted turn was, in seconds.
    pub(super) fn last_turn(&self, agent: LocalAgentId) -> Option<i64> {
        self.files
            .values()
            .filter(|f| f.agent == agent)
            .flat_map(|f| f.buckets.iter().map(|b| b.last))
            .max()
    }

    /// The plan the program last named, from the newest record that named one.
    pub(super) fn plan(&self, agent: LocalAgentId) -> Option<String> {
        self.files
            .values()
            .filter(|f| f.agent == agent)
            .filter_map(|f| f.parser.plan.as_ref())
            .max_by_key(|(at, _)| *at)
            .map(|(_, plan)| plan.clone())
    }
}
