//! The person's own words (ADR 0696): the names and phrases they use, gathered fresh where they
//! live, so a change is heard at the next capture. Most wanted first: the words they added
//! (`desk.eris.words`), what a pick or "그건 X라고 해" taught (`Word` lessons), agent names (endue
//! agents as the desk last listed them, init.yaml's, local agents'), their shortcuts' names and
//! phrases, the phrases they taught (`Phrase` lessons, and protocols' in `desk.eris.protocols`, ADR
//! 0622), the project folders agents work in, the running apps and the synced contacts. A transcribing capture's recogniser starts with them
//! (`Hinted`); hands-free reads the names and phrases to ask back about a near match. Nothing here
//! leaves the computer: only the on-device recognisers get them.

use std::collections::HashSet;
use std::path::Path;
use std::sync::{Arc, Mutex};

use desk_bridge::ItemQuery;
use desk_index::DataReadScope;
use desk_memory::learned::MemoryLessonKind;
use desk_sys::Error;
use desk_sys::audio::Authorization;
use desk_sys::speech::{OnWords, Recogniser, Recognition};
use serde_json::{Value, json};

use crate::calendar_items::INSTANCE;
use crate::contacts_items::CONTACTS;
use crate::handler::Core;

/// The setting that holds the words the person added, a list (or comma separated).
pub(crate) const WORDS: &str = "eris.words";
/// The phrases the person taught for runs of steps (ADR 0622), as the runtime keeps them.
const PROTOCOLS: &str = "eris.protocols";
/// The longest word kept, in characters; a longer one is no name.
const LONGEST: usize = 40;
/// The most words gathered; each recogniser takes what it can of them.
const MOST: usize = 400;

/// The person's names and the phrases they say whole.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Words {
    /// Names: their own words, what they taught and agents, then projects, apps and people.
    pub(crate) names: Vec<String>,
    /// Phrases: their shortcuts' names and phrases, and the phrases they taught.
    pub(crate) phrases: Vec<String>,
    /// How many of `names` come before the phrases in what a recogniser takes.
    first: usize,
}

impl Words {
    /// Everything, as a recogniser takes it, most wanted first: their own words, what they taught
    /// and agents, then the phrases, then projects, apps and people.
    pub(crate) fn heard(&self) -> Vec<String> {
        let (first, rest) = self.names.split_at(self.first.min(self.names.len()));
        let mut seen = HashSet::new();
        first
            .iter()
            .chain(&self.phrases)
            .chain(rest)
            .filter(|word| seen.insert(word.to_lowercase()))
            .cloned()
            .collect()
    }
}

/// The endue agents' names the desk last listed (studio.agents.list): their names live in endue
/// AI, and the runtime lists them for the agent bar.
#[derive(Default)]
pub(crate) struct Listed(Mutex<Vec<String>>);

impl Listed {
    pub(crate) fn set(&self, names: Vec<String>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = names;
    }

    fn get(&self) -> Vec<String> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// Each word once, case aside, trimmed, at most `LONGEST` characters.
struct Gathered {
    seen: HashSet<String>,
    list: Vec<String>,
}

impl Gathered {
    fn new() -> Self {
        Self {
            seen: HashSet::new(),
            list: Vec::new(),
        }
    }

    fn add(&mut self, word: impl AsRef<str>) {
        let word = word.as_ref().trim();
        if word.is_empty() || word.chars().count() > LONGEST || self.list.len() >= MOST {
            return;
        }
        if self.seen.insert(word.to_lowercase()) {
            self.list.push(word.to_owned());
        }
    }
}

impl Core {
    /// The person's own words now, gathered where they live.
    pub(crate) fn person_words(&self) -> Words {
        let mut names = Gathered::new();
        for word in own(self.setting_in_force("desk", WORDS)) {
            names.add(word);
        }
        let lessons = self.path_lessons();
        let taught = |kind| lessons.lessons(Some(kind)).unwrap_or_default();
        for lesson in taught(MemoryLessonKind::Word) {
            names.add(&lesson.value);
        }
        for name in self.voice_listed().get() {
            names.add(name);
        }
        for id in self.init().agents.keys() {
            names.add(id);
        }
        for (_, (name, _)) in self.reported_agents() {
            names.add(name);
        }
        let first = names.list.len();
        let mut phrases = Gathered::new();
        for shortcut in self.chosen_shortcuts() {
            phrases.add(&shortcut.name);
            for phrase in &shortcut.phrases {
                phrases.add(phrase);
            }
        }
        for lesson in taught(MemoryLessonKind::Phrase) {
            phrases.add(&lesson.key);
        }
        for phrase in protocol_phrases(self.setting_in_force("desk", PROTOCOLS)) {
            phrases.add(phrase);
        }
        for run in self.runs_now() {
            let folder = run.item.project.as_deref().or(run.item.cwd.as_deref());
            if let Some(name) = folder.and_then(|f| Path::new(f).file_name()) {
                names.add(name.to_string_lossy());
            }
        }
        if let Ok(computer) = self.computer.computer() {
            for app in computer.apps().unwrap_or_default() {
                if app.regular {
                    names.add(&app.name);
                }
            }
        }
        for person in self.contact_names() {
            names.add(person);
        }
        Words {
            names: names.list,
            phrases: phrases.list,
            first,
        }
    }

    /// The names of the synced contacts, only once the person connected Contacts; the OS is
    /// never asked here.
    fn contact_names(&self) -> Vec<String> {
        let Ok(index) = self.index().cloned() else {
            return Vec::new();
        };
        let mut names = Vec::new();
        let mut cursor: Option<String> = None;
        loop {
            let query = json!({ "sources": [format!("{CONTACTS}/{INSTANCE}")],
                "kinds": ["person"], "limit": 500, "cursor": cursor });
            let Ok(query) = serde_json::from_value::<ItemQuery>(query) else {
                break;
            };
            let Ok(page) = index.query(&query, &DataReadScope::all()) else {
                break;
            };
            for item in page.items {
                let item = serde_json::to_value(item).unwrap_or_default();
                if let Some(title) = item["title"].as_str() {
                    names.push(title.to_owned());
                }
            }
            cursor = page.cursor;
            if cursor.is_none() || names.len() >= MOST {
                break;
            }
        }
        names
    }

    /// `speech`, starting each recognition with the person's words as they are then.
    pub(crate) fn hinted(&self, speech: Arc<dyn Recogniser>) -> Arc<dyn Recogniser> {
        Arc::new(Hinted {
            inner: speech,
            words: self.person_words().heard(),
        })
    }
}

/// The words in `desk.eris.words`: a list of strings, or one string, comma separated.
fn own(value: Option<Value>) -> Vec<String> {
    match value {
        Some(Value::Array(words)) => words
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        Some(Value::String(words)) => words.split(',').map(str::to_owned).collect(),
        _ => Vec::new(),
    }
}

/// The phrases of `desk.eris.protocols`: a list of `{ phrase, .. }`.
fn protocol_phrases(value: Option<Value>) -> Vec<String> {
    let Some(Value::Array(protocols)) = value else {
        return Vec::new();
    };
    protocols
        .iter()
        .filter_map(|p| p.get("phrase").and_then(Value::as_str))
        .map(str::to_owned)
        .collect()
}

/// A recogniser that starts every recognition with the person's words.
struct Hinted {
    inner: Arc<dyn Recogniser>,
    words: Vec<String>,
}

impl Recogniser for Hinted {
    fn supports(&self, lang: &str) -> bool {
        self.inner.supports(lang)
    }

    fn authorization(&self) -> Authorization {
        self.inner.authorization()
    }

    fn request_access(&self) -> Result<Authorization, Error> {
        self.inner.request_access()
    }

    fn start(
        &self,
        lang: &str,
        sample_rate: u32,
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        self.inner
            .start_with(lang, sample_rate, &self.words, on_words)
    }

    fn start_with(
        &self,
        lang: &str,
        sample_rate: u32,
        words: &[String],
        on_words: OnWords,
    ) -> Result<Box<dyn Recognition>, Error> {
        let all: Vec<String> = self.words.iter().chain(words).cloned().collect();
        self.inner.start_with(lang, sample_rate, &all, on_words)
    }
}
