//! How sure the recogniser was of the desk's own ear's final words (ADR 0876). The OS's on-device
//! recognition on macOS says it for each word of its final result (`Recognition::finish_sure`).
//! The core keeps the last `KEPT` finals of the runtime's own captures for `KEPT_FOR`. A line for
//! Eris whose words end one of them, with a word below `UNSURE`, runs nothing without the brain
//! (`core_quick.rs`). The brain hears which words were unsure, and asks back before it changes
//! anything for them. Nothing leaves the computer, and nothing is kept past `KEPT_FOR`. The desk's
//! log keeps how sure the least sure word of each line was and how many were unsure, never the
//! words, so the limit can be set from a person's own voice.

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use desk_brain::{ContextFact, TurnContext};
use desk_bridge::LogLevel;
use desk_sys::speech::Final;
use serde_json::{Map, json};

use crate::handler::Core;

/// A word the recogniser was less sure of than this is unsure. Chosen low, before a measurement on
/// a person's voice: only words the recogniser all but guessed (ADR 0876).
pub(crate) const UNSURE: f32 = 0.35;
/// How many finals, and lines told unsure, are kept.
const KEPT: usize = 8;
/// How long a final is kept: a line goes to Eris within moments of its final words.
const KEPT_FOR: Duration = Duration::from_secs(120);
/// The id of the fact that tells the brain which words were unsure.
pub(crate) const FACT: &str = "desk.heard-unsure";

/// Each word of a final with its confidence.
type Words = Vec<(String, f32)>;

#[derive(Default)]
pub(crate) struct HeardSure {
    /// The finals heard, oldest first: when, and their words.
    finals: Mutex<VecDeque<(Instant, Words)>>,
    /// The lines found unsure, and their unsure words, for their turns' brain.
    told: Mutex<VecDeque<(Instant, String, Vec<String>)>>,
}

/// How sure the recogniser was of a line's words.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Sureness {
    /// The confidence of its least sure word.
    pub(crate) least: f32,
    /// Its words below `UNSURE`.
    pub(crate) unsure: Vec<String>,
}

impl HeardSure {
    /// The final words of one of the desk's own captures. A final that says nothing of how sure
    /// it was, or says 0 for every word, is not kept: it tells nothing.
    pub(crate) fn heard(&self, heard: &Final) {
        if heard.words.iter().all(|(_, sure)| *sure <= 0.0) {
            return;
        }
        let mut finals = lock(&self.finals);
        finals.push_back((Instant::now(), heard.words.clone()));
        while finals.len() > KEPT {
            finals.pop_front();
        }
    }

    /// How sure the recogniser was of `line`'s words, when `line` ends one of the finals kept;
    /// that final is taken, so a later line does not match it again. None for any other line: a
    /// typed one, or one the recogniser said nothing of how sure it was.
    pub(crate) fn sureness(&self, line: &str) -> Option<Sureness> {
        self.sureness_at(line, Instant::now())
    }

    fn sureness_at(&self, line: &str, now: Instant) -> Option<Sureness> {
        let want = squeezed(line);
        if want.is_empty() {
            return None;
        }
        let mut finals = lock(&self.finals);
        finals.retain(|(at, _)| now.saturating_duration_since(*at) <= KEPT_FOR);
        let at = (0..finals.len())
            .rev()
            .find_map(|at| Some((at, tail(&finals.get(at)?.1, &want)?)));
        let (at, from) = at?;
        let (_, words) = finals.remove(at)?;
        let words: Vec<_> = words[from..]
            .iter()
            .filter(|(word, _)| !squeezed(word).is_empty())
            .collect();
        let least = words.iter().map(|(_, sure)| *sure).fold(1.0, f32::min);
        let unsure = words
            .iter()
            .filter(|(_, sure)| *sure < UNSURE)
            .map(|(word, _)| word.clone())
            .collect();
        Some(Sureness { least, unsure })
    }

    /// Keep `words`, unsure in `line`, for the brain's turn on it.
    pub(crate) fn tell(&self, line: &str, words: Vec<String>) {
        let mut told = lock(&self.told);
        told.retain(|(_, said, _)| said != line);
        told.push_back((Instant::now(), line.to_owned(), words));
        while told.len() > KEPT {
            told.pop_front();
        }
    }

    /// The unsure words of the turn on `line`, while they are fresh: each try of its turn hears
    /// them.
    pub(crate) fn told(&self, line: &str) -> Option<Vec<String>> {
        let told = lock(&self.told);
        let (_, _, words) = told
            .iter()
            .rev()
            .find(|(at, said, _)| said == line && at.elapsed() <= KEPT_FOR)?;
        Some(words.clone())
    }
}

/// Where in `words` the words that end with `want` start, if they do: from the last word back,
/// until they hold as many letters as `want`.
fn tail(words: &[(String, f32)], want: &str) -> Option<usize> {
    let wanted = want.chars().count();
    let mut held = String::new();
    let mut from = words.len();
    while from > 0 && held.chars().count() < wanted {
        from -= 1;
        held = squeezed(&words[from].0) + &held;
    }
    held.ends_with(want).then_some(from)
}

/// The letters and digits of `text`, lower case: what two spellings of the same words share.
fn squeezed(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// The fact that tells the brain which words of the line were unsure (ADR 0876).
pub(crate) fn unsure_fact(words: &[String]) -> ContextFact {
    let words = words
        .iter()
        .map(|word| format!("\"{word}\""))
        .collect::<Vec<_>>()
        .join(", ");
    ContextFact {
        id: FACT.to_owned(),
        text: format!(
            "The person said this line aloud, and the recogniser was unsure of {words}: they may \
             be misheard. Before you change anything because of them, ask the person in one short \
             question whether that is what they said."
        ),
    }
}

impl Core {
    /// The context of the turn on `line`, with the fact of its unsure words when it had any.
    pub(crate) fn with_unsure(
        &self,
        line: &str,
        context: Option<TurnContext>,
    ) -> Option<TurnContext> {
        let Some(words) = self.heard_sure.told(line) else {
            return context;
        };
        let mut context = context.unwrap_or(TurnContext {
            facts: None,
            episodes: None,
            working: None,
            work: None,
        });
        let facts = context.facts.get_or_insert_with(Vec::new);
        facts.retain(|fact| fact.id != FACT);
        facts.push(unsure_fact(&words));
        Some(context)
    }

    /// Whether the line of turn `turn` was heard unsure: then it runs nothing without the brain,
    /// and the brain hears which words. Either way the desk's log (channel `brain`) keeps how sure
    /// its least sure word was and how many were unsure, never the words or the line.
    pub(crate) fn heard_unsure(&self, turn: &str, line: &str) -> bool {
        let Some(heard) = self.heard_sure.sureness(line) else {
            return false;
        };
        let unsure = heard.unsure.len();
        let mut fields = Map::new();
        fields.insert("quickTurn".to_owned(), json!(turn));
        let least = (f64::from(heard.least) * 100.0).round() / 100.0;
        fields.insert("leastSure".to_owned(), json!(least));
        fields.insert("unsureWords".to_owned(), json!(unsure));
        let message = match unsure {
            0 => "a spoken line was heard sure",
            _ => "a spoken line was heard unsure: the brain hears it",
        };
        self.append("brain", LogLevel::Debug, message.to_owned(), Some(fields));
        if unsure > 0 {
            self.heard_sure.tell(line, heard.unsure);
        }
        unsure > 0
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
#[path = "heard_sure_tests.rs"]
mod tests;
