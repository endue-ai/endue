//! A line that almost says a command or a name (ADR 0696): the question back with its one or two
//! choices, shown and said; the person's pick kept for that wording as a `Word` lesson (heard →
//! meant) and put right in every line after; "아니" keeps the wording as said; "그건 X라고 해" teaches
//! the word of the line before that X was heard as.

use desk_memory::learned::{Lesson, MemoryLessonKind};
use desk_spoken::{App, Choice, Context, Outcome, Question, closest_word, corrected};

use super::{Heard, Session, State};

impl Session {
    /// The apps a line may name: the installed and running ones and the connectors', each also
    /// under the words it was misheard as before.
    pub(super) fn context(&self, state: &State) -> Context {
        let mut apps = state.apps.clone();
        for running in self.control.computer().apps().unwrap_or_default() {
            if let Some(bundle) = running.bundle_id.filter(|_| running.regular) {
                apps.push(App {
                    bundle,
                    names: vec![running.name],
                });
            }
        }
        apps.extend(self.connectors.apps());
        let mut names = state.names.clone();
        for (heard, meant) in self.taught() {
            let lower = meant.to_lowercase();
            for app in &mut apps {
                if app.names.iter().any(|name| name.to_lowercase() == lower) {
                    app.names.push(heard.clone());
                }
            }
            // What the person meant, or kept as said, is a name of theirs.
            names.push(meant);
        }
        Context {
            apps,
            names,
            phrases: state.phrases.clone(),
            halted: self.halted.load(std::sync::atomic::Ordering::SeqCst),
        }
    }

    /// What the person taught, heard → meant, most recent last.
    pub(super) fn taught(&self) -> Vec<(String, String)> {
        self.lessons
            .lessons(Some(MemoryLessonKind::Word))
            .unwrap_or_default()
            .into_iter()
            .map(|lesson| (lesson.key, lesson.value))
            .collect()
    }

    /// `text` with what the person taught put right, before anything reads it.
    pub fn corrected(&self, text: &str) -> String {
        corrected(text, &self.taught())
    }

    /// Keep `meant` for `heard` from now on.
    fn remember(&self, heard: &str, meant: &str) {
        let word = Lesson::new(MemoryLessonKind::Word, heard.trim(), meant.trim());
        let _ = self.lessons.learn(word, "person");
    }

    /// Ask which of the question's choices was meant; the choices are listed, numbered.
    pub(super) fn ask_back(&self, heard: &str, question: &Question) -> Heard {
        let labels: Vec<String> = question.choices.iter().map(|c| c.label.clone()).collect();
        self.screen.list(&labels);
        Heard::Ask(self.show(heard, &Outcome::Which(labels)))
    }

    /// The person picked `choice` for `said`: kept for that wording, then its line is heard.
    pub(super) fn picked(&self, said: &str, choice: Choice) -> Heard {
        self.remember(said, &choice.label);
        self.screen.list(&[]);
        self.hear(&choice.line, true)
    }

    /// What was heard was meant: kept as said, so it is not asked about again, and the line goes
    /// on to Eris as it was heard.
    pub(super) fn as_said(&self, said: &str, line: &str) -> Heard {
        self.remember(said, said);
        self.screen.list(&[]);
        let shown = self.show(line, &Outcome::WithEris);
        Heard::Eris {
            text: line.to_owned(),
            shown,
        }
    }

    /// "그건 X라고 해" with no question waiting: the word of the line before that `meant` was heard
    /// as is `meant` from now on; with none near, `meant` is kept as a word of the person's.
    pub(super) fn meant(&self, heard: &str, meant: &str) -> Heard {
        let previous = self.state().previous.clone();
        let word = closest_word(&previous, meant, self.lang);
        self.remember(word.as_deref().unwrap_or(meant), meant);
        Heard::Shown(self.show(heard, &Outcome::Noted(word, meant.to_owned())))
    }
}
