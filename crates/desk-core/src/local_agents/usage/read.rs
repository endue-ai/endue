//! Which files the count reads, and reading one from an offset: whole lines only, in chunks, up to
//! the length it had when the pass looked at it, so what a program is still writing waits for the
//! next pass. Every open goes through `open`, which takes only session files of the two programs.

use std::fs::{self, File};
use std::io::{self, Read as _, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentId;

use super::UsageProbe;
use super::parse;
use super::records::{Parser, Record, Stated};
use crate::local_agents::claude::children;
use crate::local_agents::codex::id_of;
use crate::local_agents::{is_session_id, lines};

/// How much one read takes.
const CHUNK: usize = 256 * 1024;
/// The longest line read; a longer one (a pasted file, a large tool result) is skipped.
const LINE_MAX: usize = 16 * 1024 * 1024;

/// A session file as a pass finds it.
#[derive(Debug, Clone)]
pub(crate) struct Found {
    pub(crate) path: PathBuf,
    pub(crate) agent: LocalAgentId,
    /// The session it counts for, when its place says (Claude Code); Codex's says it inside.
    pub(crate) session: Option<String>,
    /// A sub-agent's own file (Claude Code's `<session>/subagents/`).
    pub(crate) side: bool,
    pub(crate) compressed: bool,
    pub(crate) len: u64,
    /// Nanoseconds since the epoch.
    pub(crate) modified: u64,
    pub(crate) ino: u64,
}

impl Found {
    pub(crate) fn modified_secs(&self) -> i64 {
        i64::try_from(self.modified / 1_000_000_000).unwrap_or(i64::MAX)
    }
}

/// What was read of a file: its new records and limit readings, where reading stopped and what its
/// reader knows.
pub(crate) struct Read {
    pub(crate) records: Vec<Record>,
    pub(crate) stated: Stated,
    pub(crate) offset: u64,
    pub(crate) parser: Parser,
    pub(crate) session: Option<String>,
}

/// Every session file of both programs, the most recently changed first.
pub(crate) fn files(claude_home: &Path, codex_home: &Path) -> Vec<Found> {
    let mut found = Vec::new();
    for folder in children(&claude_home.join("projects")) {
        if !folder.is_dir() {
            continue;
        }
        for path in children(&folder) {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default();
            if path.is_dir() && is_session_id(stem) {
                for agent in children(&path.join("subagents")) {
                    if agent.extension().is_some_and(|e| e == "jsonl") {
                        push(&mut found, agent, LocalAgentId::Claude, Some(stem), true);
                    }
                }
            } else if path.extension().is_some_and(|e| e == "jsonl") && is_session_id(stem) {
                push(
                    &mut found,
                    path.clone(),
                    LocalAgentId::Claude,
                    Some(stem),
                    false,
                );
            }
        }
    }
    let mut rollouts = Vec::new();
    walk(&codex_home.join("sessions"), 4, &mut rollouts);
    walk(&codex_home.join("archived_sessions"), 1, &mut rollouts);
    for path in rollouts {
        push(&mut found, path, LocalAgentId::Codex, None, false);
    }
    found.sort_by(|a, b| b.modified.cmp(&a.modified).then(a.path.cmp(&b.path)));
    found
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    for path in children(dir) {
        if path.is_dir() {
            if depth > 1 {
                walk(&path, depth - 1, out);
            }
        } else if id_of(&path).is_some() {
            out.push(path);
        }
    }
}

fn push(
    found: &mut Vec<Found>,
    path: PathBuf,
    agent: LocalAgentId,
    session: Option<&str>,
    side: bool,
) {
    let Ok(meta) = fs::metadata(&path) else {
        return;
    };
    if !meta.is_file() {
        return;
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_nanos()).unwrap_or(u64::MAX));
    found.push(Found {
        compressed: lines::compressed(&path),
        agent,
        session: session.map(str::to_owned),
        side,
        len: meta.len(),
        modified,
        ino: ino(&meta),
        path,
    });
}

#[cfg(unix)]
fn ino(meta: &fs::Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    meta.ino()
}

#[cfg(not(unix))]
fn ino(meta: &fs::Metadata) -> u64 {
    meta.created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_nanos()).unwrap_or(0))
}

/// Whether the count may open `path`: a session file of Claude Code or Codex.
fn allowed(found: &Found) -> bool {
    let name = found
        .path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    match found.agent {
        LocalAgentId::Claude => name.ends_with(".jsonl"),
        LocalAgentId::Codex => id_of(&found.path).is_some(),
    }
}

fn open(found: &Found, probe: &UsageProbe) -> io::Result<File> {
    if !allowed(found) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "not a session file",
        ));
    }
    probe.opened(&found.path);
    File::open(&found.path)
}

/// Read `found` from `from` to the length the pass saw, with what its reader knew at `from`.
pub(crate) fn read(
    found: &Found,
    from: u64,
    parser: Parser,
    probe: &UsageProbe,
) -> io::Result<Read> {
    let mut lines = Lines {
        found,
        parser,
        records: Vec::new(),
        stated: Stated::default(),
    };
    let offset = if found.compressed {
        probe.wait();
        let mut file = open(found, probe)?;
        let mut packed = Vec::new();
        file.read_to_end(&mut packed)?;
        probe.read(wide(packed.len()));
        let mut text = Vec::new();
        lines::decompressed(packed.as_slice())?.read_to_end(&mut text)?;
        for line in text.split(|b| *b == b'\n') {
            lines.line(line);
        }
        found.len
    } else {
        read_plain(found, from, probe, &mut lines)?
    };
    let session = match found.agent {
        LocalAgentId::Claude => found.session.clone(),
        LocalAgentId::Codex => {
            let p = &lines.parser;
            p.parent
                .clone()
                .or_else(|| p.session.clone())
                .or_else(|| id_of(&found.path))
        }
    };
    Ok(Read {
        records: lines.records,
        stated: lines.stated,
        offset,
        parser: lines.parser,
        session,
    })
}

struct Lines<'a> {
    found: &'a Found,
    parser: Parser,
    records: Vec<Record>,
    stated: Stated,
}

impl Lines<'_> {
    fn line(&mut self, line: &[u8]) {
        let record = match self.found.agent {
            LocalAgentId::Claude => parse::claude(line, &mut self.parser, self.found.side),
            LocalAgentId::Codex => parse::codex(line, &mut self.parser, &mut self.stated),
        };
        self.records.extend(record);
    }
}

/// The whole lines between `from` and the file's length; the offset after the last one.
fn read_plain(found: &Found, from: u64, probe: &UsageProbe, lines: &mut Lines) -> io::Result<u64> {
    if found.len <= from {
        return Ok(from);
    }
    let mut file = open(found, probe)?;
    file.seek(SeekFrom::Start(from))?;
    let mut left = found.len - from;
    // `done`: just past the last whole line; `at`: where the next chunk starts.
    let (mut done, mut at) = (from, from);
    let mut pending: Vec<u8> = Vec::new();
    let mut skipping = false;
    let mut chunk = vec![0; CHUNK];
    while left > 0 {
        probe.wait();
        let want = usize::try_from(left).map_or(CHUNK, |l| l.min(CHUNK));
        let got = file.read(&mut chunk[..want])?;
        if got == 0 {
            break;
        }
        probe.read(wide(got));
        left -= wide(got);
        let mut start = 0;
        while let Some(i) = chunk[start..got].iter().position(|b| *b == b'\n') {
            let end = start + i;
            if !skipping {
                pending.extend_from_slice(&chunk[start..end]);
                lines.line(&pending);
            }
            pending.clear();
            skipping = false;
            start = end + 1;
            done = at + wide(start);
        }
        if !skipping {
            pending.extend_from_slice(&chunk[start..got]);
            if pending.len() > LINE_MAX {
                pending.clear();
                skipping = true;
            }
        }
        at += wide(got);
    }
    Ok(done)
}

/// A byte count as a file offset; `usize` never outgrows `u64` on the targets the desk builds for.
fn wide(n: usize) -> u64 {
    u64::try_from(n).unwrap_or(u64::MAX)
}
