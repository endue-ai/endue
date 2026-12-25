//! What an entry means (ADR 0994), so that a line finds it when the two share no word. What tells the
//! meaning is given: desk-meaning's small model in the app, a made-up one in tests. The vector of
//! each entry is kept in the index (`vectors.rs`), never in the files that are synced, and is made
//! away from any turn (`read_along`). Without a model, or before it has read an entry, recall goes by
//! words alone.

use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::{Arc, OnceLock, PoisonError, Weak};
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::{MemoryEpisode, MemoryKind};

use crate::vectors::{NEWEST, Vector, mark};
use crate::{Memory, MemoryError, State, hers, ids, kind_name};

/// The entries read before the store is asked again what is new, or whether the desk has ended.
const AT_ONCE: usize = 4;
/// How close in meaning to a line an earlier turn is at least, to be told with it. The turns of a day
/// are of all sorts, so this is higher than a fact's (ADR 0994 has the numbers).
const TURN_LEAST: f32 = 0.3;
/// The closest turns those to be told are picked of: many may have been asked in the same words.
const TURNS_LOOKED_AT: usize = 32;

/// Tells what a text means, as a vector at unit length: the smaller the angle between two, the
/// closer they are in meaning.
pub trait Meaning: Send + Sync {
    /// Bring the model into memory when it is on this computer and turned on, which may take a
    /// second; false when there is none.
    fn load(&self) -> bool;
    /// The version of the model in memory, at once; none when it is not there. Vectors of two
    /// versions are never compared.
    fn version(&self) -> Option<String>;
    fn vector(&self, text: &str) -> Result<Vec<f32>, String>;
}

/// The last line whose meaning was asked for: a turn asks for facts, then for earlier turns.
pub(crate) struct Line {
    model: String,
    text: String,
    vector: Vec<f32>,
}

/// Tells the thread that reads along that there may be something to read.
#[derive(Default)]
pub(crate) struct News(OnceLock<SyncSender<()>>);

impl News {
    /// Never waits: one that is not heard yet says as much as two.
    pub fn say(&self) {
        if let Some(news) = self.0.get() {
            let _ = news.try_send(());
        }
    }
}

impl Memory {
    /// Find entries by what they mean too, told by `meaning`. Once: a second one is not taken.
    pub fn understand(&self, meaning: Arc<dyn Meaning>) {
        let _ = self.meaning.set(meaning);
    }

    /// Read what is kept `after` a while, then what is new as it comes, on a thread of its own that
    /// ends with the memory. The model is brought into memory only once there are more than `facts`
    /// facts or `turns` turns: a line carries those few whatever it says.
    pub fn read_along(self: &Arc<Self>, after: Duration, facts: usize, turns: usize) {
        let (news, came) = mpsc::sync_channel(1);
        if self.news.0.set(news).is_err() {
            return;
        }
        let memory = Arc::downgrade(self);
        let spawned = thread::Builder::new()
            .name("desk-memory-meaning".to_owned())
            .spawn(move || along(&memory, &came, after, facts, turns));
        drop(spawned);
    }

    /// Bring the model into memory when there is something to read, and read a little of it.
    fn read_some(&self, facts: usize, turns: usize) -> Result<usize, MemoryError> {
        let worth = {
            let state = self.fresh()?;
            state.facts.len() > facts || hers(&state).count() > turns
        };
        let ready = worth && self.meaning.get().is_some_and(|meaning| meaning.load());
        if ready {
            self.read_meanings(AT_ONCE)
        } else {
            Ok(0)
        }
    }

    /// Read the meaning of up to `count` entries that have none from the model in memory yet, facts
    /// first and the newest first; how many were read, 0 when none is left or there is no model.
    pub fn read_meanings(&self, count: usize) -> Result<usize, MemoryError> {
        let Some(meaning) = self.meaning.get() else {
            return Ok(0);
        };
        let Some(model) = meaning.version() else {
            return Ok(0);
        };
        let unread = unread(&*self.fresh()?, &model, count)?;
        for (kind, id, text) in &unread {
            // Read with the store free for a turn.
            let numbers = meaning.vector(text).map_err(MemoryError::Io)?;
            let state = self.fresh()?;
            // Forgotten or written anew meanwhile: nothing of the old text is kept.
            if said(&state, id).as_ref() == Some(text) {
                state.index.keep(&Vector {
                    id,
                    kind,
                    model: &model,
                    mark: mark(text),
                    numbers: &numbers,
                })?;
            }
        }
        Ok(unread.len())
    }

    /// Up to `limit` earlier turns that bear on `line`, the newest first, besides those a turn
    /// carries anyway. What was asked in the same words more than once is told once, as it went last.
    /// None while no model is in memory.
    pub fn earlier(
        &self,
        line: &str,
        besides: &[&str],
        limit: usize,
    ) -> Result<Vec<MemoryEpisode>, MemoryError> {
        let kind = Some(MemoryKind::Episode);
        let near = self.near(line, kind, TURN_LEAST, TURNS_LOOKED_AT)?;
        let state = self.fresh()?;
        let turn = |id: &str| state.episodes.iter().find(|turn| turn.id == id);
        let newer = |a: &MemoryEpisode, b: &MemoryEpisode| ids::order(&a.id) > ids::order(&b.id);
        let carried: Vec<_> = besides.iter().filter_map(|id| turn(id)).collect();
        let mut earlier: Vec<&MemoryEpisode> = Vec::new();
        for near in near.iter().filter_map(|id| turn(id)) {
            if carried.iter().any(|other| same_words(other, near)) {
                continue;
            }
            let again = earlier.iter().position(|other| same_words(other, near));
            match again {
                Some(at) if newer(near, earlier[at]) => earlier[at] = near,
                None if earlier.len() < limit => earlier.push(near),
                _ => {}
            }
        }
        earlier.sort_by(|a, b| ids::order(&b.id).cmp(ids::order(&a.id)));
        Ok(earlier.into_iter().cloned().collect())
    }

    /// The ids of the entries closest to `line` in meaning, the closest first: at least as close as
    /// `least`, at most `limit`. None while no model is in memory.
    pub(crate) fn near(
        &self,
        line: &str,
        kind: Option<MemoryKind>,
        least: f32,
        limit: usize,
    ) -> Result<Vec<String>, MemoryError> {
        let Some((model, line)) = self.meaning_of(line) else {
            return Ok(Vec::new());
        };
        let state = self.fresh()?;
        let mut held = state.index.near(&line, &model, kind_name(kind))?;
        held.retain(|near| near.closeness >= least);
        held.sort_by(|a, b| b.closeness.total_cmp(&a.closeness));
        // The vector of what an entry said before it was written anew tells nothing of it now.
        let now = held
            .into_iter()
            .filter(|near| said(&state, &near.id).is_some_and(|text| mark(&text) == near.mark));
        Ok(now.take(limit).map(|near| near.id).collect())
    }

    /// The model in memory and what it makes of `line`; none without one, or when it fails.
    fn meaning_of(&self, line: &str) -> Option<(String, Vec<f32>)> {
        let meaning = self.meaning.get()?;
        let text = line.trim();
        if text.is_empty() {
            return None;
        }
        let Some(model) = meaning.version() else {
            // It may have come since: this line goes by its words, the next may have it.
            self.news.say();
            return None;
        };
        let mut last = self.line.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(held) = last.as_ref().filter(|l| l.model == model && l.text == text) {
            return Some((model, held.vector.clone()));
        }
        let vector = meaning.vector(text).ok()?;
        *last = Some(Line {
            model: model.clone(),
            text: text.to_owned(),
            vector: vector.clone(),
        });
        Some((model, vector))
    }
}

/// The thread of `read_along`.
fn along(memory: &Weak<Memory>, came: &Receiver<()>, after: Duration, facts: usize, turns: usize) {
    if came.recv_timeout(after) == Err(mpsc::RecvTimeoutError::Disconnected) {
        return;
    }
    loop {
        while let Some(memory) = memory.upgrade() {
            let at = Instant::now();
            match memory.read_some(facts, turns) {
                Ok(0) => break,
                Ok(_) => {}
                Err(why) => {
                    eprintln!("endue: what memory holds is found by words alone for now ({why})");
                    break;
                }
            }
            // As long at rest as at work: all that was kept before the model came may take minutes.
            drop(memory);
            thread::sleep(at.elapsed());
        }
        if came.recv().is_err() {
            return;
        }
    }
}

/// Up to `count` entries `model` has not read as they are now, each as its kind, id and text.
fn unread(
    state: &State,
    model: &str,
    count: usize,
) -> Result<Vec<(&'static str, String, String)>, MemoryError> {
    let read = state.index.marks(model)?;
    let facts = state.facts.iter().rev().take(NEWEST);
    let facts = facts.map(|fact| ("fact", &fact.id, fact.text.clone()));
    // What the desk did by itself is not read: opening an app says nothing a later line is after.
    let turns = hers(state).rev().take(NEWEST);
    let turns = turns.map(|turn| ("episode", &turn.id, turn_text(turn)));
    let entries = facts
        .chain(turns)
        .filter(|(_, id, text)| read.get(*id) != Some(&mark(text)))
        .map(|(kind, id, text)| (kind, id.clone(), text));
    Ok(entries.take(count).collect())
}

/// What the model reads of the entry `id`: a fact's words, or what was asked and answered.
fn said(state: &State, id: &str) -> Option<String> {
    let fact = state.facts.iter().find(|fact| fact.id == id);
    let turn = || state.episodes.iter().find(|turn| turn.id == id);
    fact.map(|fact| fact.text.clone())
        .or_else(|| turn().map(turn_text))
}

fn turn_text(turn: &MemoryEpisode) -> String {
    format!("{}\n{}", turn.asked, turn.answered)
}

fn same_words(a: &MemoryEpisode, b: &MemoryEpisode) -> bool {
    let words = |turn: &MemoryEpisode| turn.asked.trim().to_lowercase();
    words(a) == words(b)
}
