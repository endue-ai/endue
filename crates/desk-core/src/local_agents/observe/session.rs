//! One followed session file (#869): read from its kept offset in bounded chunks, whole lines only
//! (a line still being written waits in memory, so no byte is read twice), what its lines said,
//! and the run it is now. The first look reads its last 64 KiB (and a Codex rollout's first line,
//! which names whose session it is); a file replaced or cut short is looked at again the same way.

use std::fs::{self, File};
use std::io::{self, Read as _, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentId;

use super::Shown;
use super::marks::{Heard, Last, Open, QUIET_MS};
use crate::local_agents::UsageProbe;
use crate::local_agents::codex::id_of;

/// How much of a file its first look reads, from its end.
pub(crate) const FIRST_LOOK: u64 = 64 * 1024;
/// How much one read takes.
const CHUNK: u64 = 64 * 1024;
/// The longest line read; a longer one is skipped and counted.
const LINE_MAX: usize = 4 * 1024 * 1024;
/// The most room a session keeps for its next line between reads.
const KEPT_ROOM: usize = 64 * 1024;

/// Where a session's run stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Standing {
    Running,
    /// Its agent asked the person this.
    Answer(String),
    /// Its agent asks the person to let it go on with this.
    Approval(String),
    Done,
    /// Ended on an error, the program's limit message when `limit`.
    Failed {
        why: String,
        limit: bool,
    },
    /// Ended mid-work: its program went away, or it was silent too long (`follow::stale`).
    Stopped,
}

impl Standing {
    pub(crate) fn ended(&self) -> bool {
        matches!(self, Self::Done | Self::Failed { .. } | Self::Stopped)
    }
}

/// Which run the session's work is now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Current {
    /// None yet: the work it holds ended before the watch began.
    None,
    /// A run of the desk's own (agents.ask) does this work.
    Desk,
    /// Its `n`th observed run, ended or not.
    Run { n: u32, ended: bool },
}

/// One session file the watch follows.
pub(crate) struct Followed {
    pub(crate) agent: LocalAgentId,
    pub(crate) path: PathBuf,
    pub(crate) session: String,
    ino: Option<u64>,
    offset: u64,
    carry: Vec<u8>,
    /// Bytes up to the first newline are the end of a line the first look cut.
    cut: bool,
    overlong: bool,
    pub(crate) heard: Heard,
    pub(crate) current: Current,
    /// The run as the board last showed it, and when (milliseconds).
    pub(crate) shown: Option<(Shown, i64)>,
}

impl Followed {
    /// The session `path` holds, when it is a session file of `agent` the watch reads.
    pub(crate) fn of(agent: LocalAgentId, path: &Path) -> Option<Self> {
        let session = session_of(agent, path)?;
        Some(Self {
            agent,
            path: path.to_path_buf(),
            session,
            ino: None,
            offset: 0,
            carry: Vec::new(),
            cut: false,
            overlong: false,
            heard: Heard::default(),
            current: Current::None,
            shown: None,
        })
    }

    /// Read what was written past the offset, each whole line to `each`; how many lines were too
    /// long to read. The first read, and one of a file replaced or cut, starts `FIRST_LOOK` from
    /// the end.
    pub(crate) fn read(
        &mut self,
        probe: &UsageProbe,
        each: &mut dyn FnMut(&mut Self, &[u8]),
    ) -> io::Result<u64> {
        let meta = fs::metadata(&self.path)?;
        let (len, ino) = (meta.len(), ino(&meta));
        if self.ino != Some(ino) || len < self.offset {
            self.ino = Some(ino);
            self.offset = len.saturating_sub(FIRST_LOOK);
            self.cut = self.offset > 0;
            self.carry.clear();
            self.overlong = false;
            // A Codex rollout says whose it is in its first line (`session_meta`): a first look
            // that starts past it reads it too, so a guardian's long rollout is still known.
            if self.cut
                && self.agent == LocalAgentId::Codex
                && let Some(first) = first_line(&self.path)?
            {
                each(self, &first);
            }
        }
        if len <= self.offset {
            return Ok(0);
        }
        probe.opened(&self.path);
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(self.offset))?;
        let mut left = len - self.offset;
        let mut chunk = vec![0; usize::try_from(left.min(CHUNK)).unwrap_or(0)];
        let mut overlong = 0;
        while left > 0 {
            let want = usize::try_from(left.min(CHUNK)).unwrap_or(chunk.len());
            let got = file.read(&mut chunk[..want])?;
            if got == 0 {
                break;
            }
            let wide = u64::try_from(got).unwrap_or(u64::MAX);
            probe.read(wide);
            left -= wide;
            self.offset += wide;
            let mut start = 0;
            while let Some(i) = chunk[start..got].iter().position(|b| *b == b'\n') {
                let end = start + i;
                if self.cut {
                    self.cut = false;
                } else if self.overlong {
                    overlong += 1;
                } else {
                    let mut line = std::mem::take(&mut self.carry);
                    line.extend_from_slice(&chunk[start..end]);
                    each(self, &line);
                    // A long line's room goes with it: kept, each followed session would hold the
                    // longest line it ever read (a tool's output, a picture), up to `LINE_MAX`.
                    if line.capacity() <= KEPT_ROOM {
                        line.clear();
                        self.carry = line;
                    }
                }
                self.overlong = false;
                start = end + 1;
            }
            if !self.cut && !self.overlong {
                self.carry.extend_from_slice(&chunk[start..got]);
                if self.carry.len() > LINE_MAX {
                    self.carry = Vec::new();
                    self.overlong = true;
                }
            }
        }
        Ok(overlong)
    }

    /// Where the work stands at `now` (milliseconds); none before any step was heard.
    pub(crate) fn standing(&self, now: i64) -> Option<Standing> {
        let heard = &self.heard;
        if heard.spawned {
            return None;
        }
        let last_at = heard.last_at?;
        match &heard.last {
            Last::Limit(why) => return Some(failed(why, true)),
            Last::Error(why) => return Some(failed(why, false)),
            Last::Stopped => return Some(Standing::Stopped),
            Last::Work | Last::TurnEnd => {}
        }
        let asked = heard.open.iter().find_map(|(_, open)| match open {
            Open::Ask(q) => Some(Standing::Answer(q.clone())),
            _ => None,
        });
        let approval = heard.open.iter().find_map(|(_, open)| match open {
            Open::Approval(what) => Some(Standing::Approval(what.clone())),
            _ => None,
        });
        if let Some(waiting) = asked.or(approval) {
            return Some(waiting);
        }
        let quiet = now - last_at >= QUIET_MS;
        let done = heard.last == Last::TurnEnd && heard.open.is_empty() && quiet;
        Some(if done {
            Standing::Done
        } else {
            Standing::Running
        })
    }

    /// The open run's number.
    pub(crate) fn open_run(&self) -> Option<u32> {
        match self.current {
            Current::Run { n, ended: false } => Some(n),
            _ => None,
        }
    }
}

fn failed(why: &str, limit: bool) -> Standing {
    Standing::Failed {
        why: why.to_owned(),
        limit,
    }
}

/// The first line of `path`, when it is whole and not longer than `LINE_MAX`. It may run past where
/// the first look starts: the read from there skips the rest of the line it lands in.
fn first_line(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let most = u64::try_from(LINE_MAX).unwrap_or(u64::MAX);
    let mut line = Vec::new();
    io::BufRead::read_until(
        &mut io::BufReader::new(File::open(path)?.take(most)),
        b'\n',
        &mut line,
    )?;
    Ok((line.pop() == Some(b'\n')).then_some(line))
}

/// The session a file holds: Claude Code's `<projects>/<folder>/<session>.jsonl`, Codex's rollout
/// (never a compressed one).
pub(crate) fn session_of(agent: LocalAgentId, path: &Path) -> Option<String> {
    match agent {
        LocalAgentId::Claude => {
            if path.extension().is_none_or(|e| e != "jsonl") {
                return None;
            }
            let stem = path.file_stem()?.to_str()?;
            crate::local_agents::is_session_id(stem).then(|| stem.to_owned())
        }
        LocalAgentId::Codex => {
            let name = path.file_name()?.to_str()?;
            (name.ends_with(".jsonl")).then(|| id_of(path)).flatten()
        }
    }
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;

    #[test]
    fn a_line_still_being_written_waits_and_no_byte_is_read_twice() {
        let dir = std::env::temp_dir().join(format!("observe-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e.jsonl");
        fs::write(&path, b"{\"a\":1}\n{\"b\":").unwrap();
        let mut f = Followed::of(LocalAgentId::Claude, &path).unwrap();
        let reads = std::sync::Arc::new(std::sync::Mutex::new(
            crate::local_agents::UsageReads::default(),
        ));
        let probe = UsageProbe {
            reads: Some(reads.clone()),
            ..UsageProbe::default()
        };
        let mut lines = Vec::new();
        f.read(&probe, &mut |_, l| {
            lines.push(String::from_utf8_lossy(l).into_owned())
        })
        .unwrap();
        fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap()
            .write_all(b"2}\n")
            .unwrap();
        f.read(&probe, &mut |_, l| {
            lines.push(String::from_utf8_lossy(l).into_owned())
        })
        .unwrap();
        assert_eq!(lines, ["{\"a\":1}", "{\"b\":2}"]);
        assert_eq!(reads.lock().unwrap().bytes, 16);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_long_line_leaves_no_room_behind() {
        let dir = std::env::temp_dir().join(format!("observe-room-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e.jsonl");
        fs::write(&path, b"").unwrap();
        let mut f = Followed::of(LocalAgentId::Claude, &path).unwrap();
        let probe = UsageProbe::default();
        let mut longest = 0;
        f.read(&probe, &mut |_, _| {}).unwrap();
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        file.write_all(&[b'x'; 1024 * 1024]).unwrap();
        file.write_all(b"\n{\"a\":1}\n").unwrap();
        f.read(&probe, &mut |_, l| longest = longest.max(l.len()))
            .unwrap();
        assert_eq!(longest, 1024 * 1024);
        assert!(
            f.carry.capacity() <= KEPT_ROOM,
            "a read of a 1 MiB line kept {} bytes",
            f.carry.capacity()
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_session_files_hold_sessions() {
        let id = "5b1c2d3e-0f1a-4b2c-9d3e-4f5a6b7c8d9e";
        let claude = PathBuf::from(format!("/h/.claude/projects/-w/{id}.jsonl"));
        assert_eq!(
            session_of(LocalAgentId::Claude, &claude).as_deref(),
            Some(id)
        );
        assert_eq!(
            session_of(LocalAgentId::Claude, Path::new("/h/p/-notes.jsonl")),
            None
        );
        assert_eq!(
            session_of(LocalAgentId::Claude, Path::new("/h/p/notes.txt")),
            None
        );
        let codex = format!("/h/.codex/sessions/2026/11/04/rollout-2026-11-04T10-00-00-{id}");
        assert!(session_of(LocalAgentId::Codex, Path::new(&format!("{codex}.jsonl"))).is_some());
        assert!(
            session_of(
                LocalAgentId::Codex,
                Path::new(&format!("{codex}.jsonl.zst"))
            )
            .is_none()
        );
    }
}
