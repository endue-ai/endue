//! The conversations with Eris the desk keeps (ADR 0506): one JSON-lines file per conversation in
//! `conversations/` in the data folder, appended at each line, and `index.json` beside them with
//! what a list needs and which conversation `brain.say` goes on in. Lines are masked before they
//! are kept. Without a folder they live as long as the core. The index is written whole, and a
//! folder without one lists its conversations again from their lines (`kept`).

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::path::PathBuf;

use desk_bridge::{
    BrainConversation, BrainConversationLine, BrainConversationLineKind as Kind, BrainName,
};
use serde::{Deserialize, Serialize};

mod kept;

pub(crate) use kept::readable;

/// The index file's name in the folder.
pub(crate) const INDEX: &str = "index.json";
/// The longest title, in characters.
const TITLE: usize = 80;
/// The longest search match shown, in characters.
const MATCH: usize = 200;
/// The lines a summary is made of, newest last, and the characters each keeps.
const SUMMARY_LINES: usize = 20;
const SUMMARY_LINE: usize = 300;

/// What a list needs of one conversation.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Entry {
    pub id: String,
    pub title: String,
    pub started_at: String,
    pub updated_at: String,
    /// Seconds since the epoch of `updated_at`, for the retention.
    pub updated_secs: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brain: Option<BrainName>,
    pub lines: u64,
    pub turns: u64,
    pub steps: u64,
    #[serde(default)]
    pub tools: BTreeMap<String, u64>,
    /// The brain session it went on in, and the brain that held it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_brain: Option<BrainName>,
    /// The folder it works in (ADR 0892, `conversations_work`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub work: Option<crate::conversations_work::Work>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Index {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    current: Option<String>,
    #[serde(default)]
    entries: Vec<Entry>,
}

#[derive(Default)]
pub(crate) struct Conversations {
    dir: Option<PathBuf>,
    index: Index,
    /// The lines of every conversation, when there is no folder.
    held: HashMap<String, Vec<BrainConversationLine>>,
    /// Said first in the next turn: the summary of a resumed conversation whose session is gone.
    pub primer: Option<String>,
    /// What Eris said last since the desk started, and in which conversation.
    last: Option<(String, String)>,
}

impl Conversations {
    /// The conversations kept in `dir`. A folder with no index that reads, because it was lost or
    /// the core kept it broken (ADR 0061), lists the conversations whose lines are there.
    pub(crate) fn open(dir: PathBuf) -> Self {
        let read = fs::read(dir.join(INDEX)).ok();
        let index: Option<Index> = read.and_then(|bytes| serde_json::from_slice(&bytes).ok());
        let lost = index.is_none();
        let mut store = Self {
            index: index.unwrap_or_default(),
            ..Self::default()
        };
        if lost {
            store.index.entries = kept::recovered(&dir);
        }
        store.dir = Some(dir);
        if lost && !store.index.entries.is_empty() {
            store.save();
        }
        store
    }

    pub(crate) fn current(&self) -> Option<&str> {
        self.index.current.as_deref()
    }

    pub(crate) fn entry(&self, id: &str) -> Option<&Entry> {
        self.index.entries.iter().find(|e| e.id == id)
    }

    /// What Eris said last in the conversation that goes on, since the desk started.
    pub(crate) fn said_last(&self) -> Option<&str> {
        let (id, text) = self.last.as_ref()?;
        (self.current() == Some(id)).then_some(text)
    }

    /// The conversation `brain.say` goes on in, started when there is none.
    pub(crate) fn current_or_new(&mut self, now: u64) -> String {
        match self.current().filter(|id| self.entry(id).is_some()) {
            Some(id) => id.to_owned(),
            None => self.start(now).id,
        }
    }

    /// A new, empty conversation that `brain.say` goes on in from now.
    pub(crate) fn start(&mut self, now: u64) -> Entry {
        let at = crate::time::rfc3339(now);
        let n = self.index.entries.len();
        let id = format!("c-{}-{n:x}{:x}", at[..10].replace('-', ""), unique());
        let entry = Entry {
            id: id.clone(),
            started_at: at.clone(),
            updated_at: at,
            updated_secs: now,
            ..Entry::default()
        };
        self.index.entries.push(entry.clone());
        self.index.current = Some(id);
        self.primer = None;
        self.save();
        entry
    }

    /// Go on in `id` from now; false when there is no such conversation.
    pub(crate) fn make_current(&mut self, id: &str) -> bool {
        if self.entry(id).is_none() {
            return false;
        }
        self.index.current = Some(id.to_owned());
        self.save();
        true
    }

    /// Add `line` to `id`, masked, and update what a list shows.
    pub(crate) fn append(&mut self, id: &str, mut line: BrainConversationLine, now: u64) {
        line.text = line.text.map(|text| desk_sessions::redact(&text));
        let Some(entry) = self.index.entries.iter_mut().find(|e| e.id == id) else {
            return;
        };
        entry.note(&line, now);
        if matches!(line.kind, Kind::Eris | Kind::Error) {
            self.last = Some((id.to_owned(), line.text.clone().unwrap_or_default()));
        }
        match &self.dir {
            Some(dir) => {
                let _ = fs::create_dir_all(dir);
                if let (Ok(mut file), Ok(text)) = (
                    OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(dir.join(format!("{id}.jsonl"))),
                    serde_json::to_string(&line),
                ) {
                    let _ = writeln!(file, "{text}");
                }
            }
            None => self.held.entry(id.to_owned()).or_default().push(line),
        }
        self.save();
    }

    /// Remember the brain session `id` went on in.
    pub(crate) fn went_on_in(
        &mut self,
        id: &str,
        brain: Option<BrainName>,
        session: Option<String>,
    ) {
        self.change(id, |entry| {
            let same = entry.session == session && entry.session_brain == brain;
            entry.session = session;
            entry.session_brain = brain;
            !same
        });
    }

    /// Change `id`'s entry, and keep it when `change` says it did.
    pub(crate) fn change(&mut self, id: &str, change: impl FnOnce(&mut Entry) -> bool) -> bool {
        let entry = self.index.entries.iter_mut().find(|e| e.id == id);
        let changed = entry.is_some_and(change);
        if changed {
            self.save();
        }
        changed
    }

    /// The lines of `id`, oldest first.
    pub(crate) fn lines(&self, id: &str) -> Option<Vec<BrainConversationLine>> {
        self.entry(id)?;
        let Some(dir) = &self.dir else {
            return Some(self.held.get(id).cloned().unwrap_or_default());
        };
        // Read as bytes: a quit in the middle of a line may leave half a character at the end.
        let bytes = fs::read(dir.join(format!("{id}.jsonl"))).unwrap_or_default();
        let text = String::from_utf8_lossy(&bytes);
        Some(
            text.lines()
                .filter_map(|line| serde_json::from_str(line).ok())
                .collect(),
        )
    }

    /// Newest first; with `query`, only those whose title or a line holds it, with that line.
    pub(crate) fn list(&self, query: Option<&str>) -> Vec<(Entry, Option<String>)> {
        let mut entries: Vec<&Entry> = self.index.entries.iter().collect();
        entries.sort_by(|a, b| {
            (b.updated_secs, &b.updated_at, &b.id).cmp(&(a.updated_secs, &a.updated_at, &a.id))
        });
        let Some(query) = query.map(str::to_lowercase) else {
            return entries.into_iter().map(|e| (e.clone(), None)).collect();
        };
        entries
            .into_iter()
            .filter_map(|entry| {
                if entry.title.to_lowercase().contains(&query) {
                    return Some((entry.clone(), Some(clip(&entry.title, MATCH))));
                }
                let lines = self.lines(&entry.id).unwrap_or_default();
                let found = lines
                    .iter()
                    .filter_map(|l| l.text.as_deref())
                    .find(|text| text.to_lowercase().contains(&query));
                found.map(|text| (entry.clone(), Some(clip(text, MATCH))))
            })
            .collect()
    }

    /// Remove `id`: its file and its entry, together. Whether it was there.
    pub(crate) fn delete(&mut self, id: &str) -> bool {
        let before = self.index.entries.len();
        self.index.entries.retain(|e| e.id != id);
        if self.index.entries.len() == before {
            return false;
        }
        if self.index.current.as_deref() == Some(id) {
            self.index.current = None;
        }
        self.held.remove(id);
        if let Some(dir) = &self.dir {
            let _ = fs::remove_file(dir.join(format!("{id}.jsonl")));
        }
        self.save();
        true
    }

    /// Remove every conversation; the ids removed. Nothing of them stays in the folder: the lines
    /// of one the index did not name go too, and so does an index kept broken.
    pub(crate) fn clear(&mut self) -> Vec<String> {
        let mut ids: Vec<String> = self.index.entries.iter().map(|e| e.id.clone()).collect();
        for id in &ids {
            self.delete(id);
        }
        if let Some(dir) = &self.dir {
            ids.extend(kept::sweep(dir));
        }
        ids
    }

    /// Remove the conversations not changed in `days` days (none when `days` is 0); their ids.
    pub(crate) fn prune(&mut self, days: u64, now: u64) -> Vec<String> {
        if days == 0 {
            return Vec::new();
        }
        let cutoff = now.saturating_sub(days.saturating_mul(86_400));
        let old: Vec<String> = (self.index.entries.iter())
            .filter(|e| e.updated_secs < cutoff)
            .map(|e| e.id.clone())
            .collect();
        for id in &old {
            self.delete(id);
        }
        old
    }

    /// What a new session is told of `id` before the next line: its last lines, oldest first.
    pub(crate) fn summary(&self, id: &str) -> Option<String> {
        let lines = self.lines(id)?;
        let said: Vec<String> = lines
            .iter()
            .filter_map(|line| {
                let who = match line.kind {
                    Kind::Person => "The person",
                    Kind::Eris => "You",
                    Kind::Step | Kind::Error => return None,
                };
                Some(format!(
                    "- {who}: {}",
                    clip(line.text.as_deref()?, SUMMARY_LINE)
                ))
            })
            .collect();
        let start = said.len().saturating_sub(SUMMARY_LINES);
        let title = self.entry(id).map(|e| e.title.as_str()).unwrap_or_default();
        Some(format!(
            "(This conversation, \"{title}\", goes on from an earlier session. What was said, \
             oldest first:\n{})",
            said[start..].join("\n")
        ))
    }

    /// What a turn that runs beside another reads first (ADR 0727): the conversation so far, and
    /// that the work of the turns still running goes on without it.
    pub(crate) fn beside(&self, id: &str) -> Option<String> {
        let summary = self.summary(id)?;
        let lines = summary.split_once('\n').map_or("", |(_, lines)| lines);
        let lines = lines.strip_suffix(')').unwrap_or(lines);
        Some(format!(
            "(You are answering this line in a session of its own, while an earlier request of the \
             person's still runs in another. Do not do that request again; it finishes on its own. \
             What was said in the conversation, oldest first:\n{lines})"
        ))
    }

    /// The list's shape of `entry`.
    pub(crate) fn described(&self, entry: &Entry, found: Option<String>) -> BrainConversation {
        BrainConversation {
            conversation_id: entry.id.clone(),
            title: entry.title.clone(),
            started_at: entry.started_at.clone(),
            updated_at: entry.updated_at.clone(),
            brain: entry.brain,
            lines: entry.lines,
            current: (self.current() == Some(entry.id.as_str())).then_some(true),
            r#match: found,
        }
    }

    /// The file a conversation is kept in, for its index item's link.
    pub(crate) fn file(&self, id: &str) -> Option<PathBuf> {
        self.dir.as_ref().map(|dir| dir.join(format!("{id}.jsonl")))
    }

    fn save(&self) {
        if let Some(dir) = &self.dir {
            let _ = crate::state_file::write_json(&dir.join(INDEX), &self.index);
        }
    }
}

/// The first line of `text` with words in it, as a title.
fn title(text: &str) -> String {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty());
    clip(line.unwrap_or_default(), TITLE)
}

pub(crate) fn clip(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        None => text.to_owned(),
        Some((at, _)) => format!("{}…", text[..at].trim_end()),
    }
}

/// A few hex digits that differ between two conversations started in the same second.
fn unique() -> u32 {
    use std::hash::BuildHasher as _;
    let hash =
        std::collections::hash_map::RandomState::new().hash_one(std::time::SystemTime::now());
    u32::try_from(hash & 0xffff).unwrap_or_default()
}
