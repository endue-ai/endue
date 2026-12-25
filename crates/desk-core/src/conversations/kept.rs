//! The conversations' files in their folder: whether `index.json` reads as an index (the core keeps
//! one that does not as `index.json.broken`, ADR 0061), what the index holds of each line, the list
//! read back from the conversations' own lines when there is no index, and every file of theirs
//! removed when the person forgets them all.

use std::fs;
use std::path::Path;

use desk_bridge::{BrainConversationLine, BrainConversationLineKind as Kind};

use super::{Entry, INDEX, Index, title};

/// Whether `bytes` are an index.
pub(crate) fn readable(bytes: &[u8]) -> bool {
    crate::state_file::json_as::<Index>(bytes)
}

impl Entry {
    /// Count `line`, kept at `now` (seconds since the epoch): what a list shows after it.
    pub(super) fn note(&mut self, line: &BrainConversationLine, now: u64) {
        if self.title.is_empty() && line.kind == Kind::Person {
            self.title = title(line.text.as_deref().unwrap_or_default());
        }
        self.lines += 1;
        self.updated_at = line.at.clone();
        self.updated_secs = now;
        match line.kind {
            Kind::Person => self.turns += 1,
            Kind::Step => {
                self.steps += 1;
                if let Some(command) = &line.command {
                    *self.tools.entry(command.clone()).or_default() += 1;
                }
            }
            Kind::Eris | Kind::Error => {
                if line.brain.is_some() {
                    self.brain = line.brain;
                }
            }
        }
    }
}

/// The id of the conversation whose lines `path` holds (`<id>.jsonl`).
fn id_of(path: &Path) -> Option<String> {
    let id = path.file_name()?.to_str()?.strip_suffix(".jsonl")?;
    (!id.is_empty()).then(|| id.to_owned())
}

/// What a list needs of each conversation whose lines are in `dir`, read back from the lines alone,
/// oldest first. A line that does not read is not counted, as when its conversation is shown, and a
/// file with no line that reads is no conversation. None is the current one, and none remembers its
/// brain session or the folder it worked in: the next line starts a new conversation, and a resumed
/// one goes on from its summary, in no folder.
pub(super) fn recovered(dir: &Path) -> Vec<Entry> {
    let files = fs::read_dir(dir).into_iter().flatten().flatten();
    let mut entries: Vec<Entry> = files.filter_map(|file| entry_of(&file.path())).collect();
    entries.sort_by(|a, b| (a.updated_secs, &a.id).cmp(&(b.updated_secs, &b.id)));
    entries
}

fn entry_of(path: &Path) -> Option<Entry> {
    let mut entry = Entry {
        id: id_of(path)?,
        ..Entry::default()
    };
    let bytes = fs::read(path).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let read = |line| serde_json::from_str::<BrainConversationLine>(line).ok();
    for line in text.lines().filter_map(read) {
        if entry.lines == 0 {
            entry.started_at = line.at.clone();
        }
        let at = crate::time::parse_rfc3339(&line.at).and_then(|secs| u64::try_from(secs).ok());
        entry.note(&line, at.unwrap_or(entry.updated_secs));
    }
    if entry.updated_secs == 0 {
        // No line says when: the file does, or the retention would take it as older than any.
        entry.updated_secs = written(path).unwrap_or_default();
    }
    (entry.lines > 0).then_some(entry)
}

/// When `path` was last written, in seconds since the epoch.
fn written(path: &Path) -> Option<u64> {
    let at = fs::metadata(path).ok()?.modified().ok()?;
    Some(at.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs())
}

/// Remove what is left of the conversations in `dir` once the index names none: the lines of each
/// it did not name (`<id>.jsonl`; their ids are returned), and an index kept broken or half
/// written, which may still name them and what they were about.
pub(super) fn sweep(dir: &Path) -> Vec<String> {
    crate::state_file::forget_beside(&dir.join(INDEX));
    let files = fs::read_dir(dir).into_iter().flatten().flatten();
    files
        .filter_map(|file| {
            let id = id_of(&file.path())?;
            fs::remove_file(file.path()).ok().map(|()| id)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::super::Conversations;
    use super::*;

    /// The holder alone, as when the core could not move an unreadable index aside.
    #[test]
    fn an_index_that_does_not_read_and_is_still_there_gives_way_to_the_lines() {
        let dir = tempfile::tempdir().unwrap();
        let said = r#"{"at":"2026-12-24T23:59:59Z","kind":"person","text":"눈 오는 날 일정"}"#;
        fs::write(dir.path().join("c-1.jsonl"), format!("{said}\n{said}\n\n")).unwrap();
        fs::write(dir.path().join("c-2.jsonl"), "not a line\n").unwrap();
        fs::write(dir.path().join(".jsonl"), format!("{said}\n")).unwrap();
        fs::write(dir.path().join(INDEX), "{ \"entries\": [").unwrap();

        let store = Conversations::open(dir.path().to_owned());

        let listed = store.list(None);
        assert_eq!(listed.len(), 1, "a file with no line that reads is none");
        let (entry, _) = &listed[0];
        assert_eq!(
            (entry.id.as_str(), entry.title.as_str()),
            ("c-1", "눈 오는 날 일정")
        );
        assert_eq!((entry.lines, entry.turns, entry.steps), (2, 2, 0));
        assert_eq!(
            entry.updated_secs, 1_798_156_799,
            "when its last line was said"
        );
        assert_eq!(store.current(), None);
        let index = fs::read(dir.path().join(INDEX)).unwrap();
        assert!(readable(&index), "the list is kept again");
    }
}
