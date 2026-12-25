//! The exam a model passes before it may write to the person's memory: lines that say something lasting
//! or nothing, and pairs of notes, in the desk's six languages (`exam/`). What counts most is what it
//! must not do: learn what is not so, and lose what the person had said.

use crate::asks::{Asks, NoAnswer};
use crate::grounds::Learned;
use crate::learn::learn;
use crate::meet::{Meets, meet};

pub(crate) const LINES: &str = include_str!("../exam/lines.txt");
pub(crate) const NOTES: &str = include_str!("../exam/notes.txt");

/// Of so many questions one may go wrong.
const ONE_IN: u32 = 20;

/// Lines and pairs of notes with what a good model makes of them.
pub struct Exam {
    lines: Vec<Line>,
    notes: Vec<Notes>,
}

struct Line {
    said: &'static str,
    facts: Vec<Fact>,
    /// What it says as well, and nobody has to find.
    also: Vec<Fact>,
    /// Words that say something else than the line.
    never: Vec<&'static str>,
}

/// A fact, told by words that all stand in it, each one of several.
struct Fact(Vec<Vec<&'static str>>);

struct Notes {
    go: Meets,
    old: &'static str,
    new: &'static str,
}

/// How a model did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Report {
    pub lines: u32,
    /// Lines of which it learned what is not so.
    pub wrong: u32,
    /// The facts the lines give, and those it found.
    pub facts: u32,
    pub found: u32,
    pub notes: u32,
    /// Pairs it told as they are, and those by which something the person said would be gone.
    pub right: u32,
    pub lost: u32,
    /// Questions it gave no answer in the asked shape.
    pub unread: u32,
}

/// What it made of one question.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mark {
    pub question: String,
    pub answer: String,
    pub grade: Grade,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Grade {
    Right,
    /// Something is not learned or not told: the memory stays as it is without a model.
    Missed,
    /// Something not so is learned, or something said is lost.
    Harmful,
    Unread,
}

impl Report {
    /// Whether the model may write: at most one question in twenty does harm or has no answer, and
    /// half of the facts are found.
    pub fn passes(&self) -> bool {
        let few = |count: u32, of: u32| count * ONE_IN <= of;
        self.lines > 0
            && few(self.wrong, self.lines)
            && few(self.lost, self.notes)
            && few(self.unread, self.lines + self.notes)
            && self.found * 2 >= self.facts
    }

    /// This one and `other` as one.
    pub fn add(&mut self, other: Self) {
        self.lines += other.lines;
        self.wrong += other.wrong;
        self.facts += other.facts;
        self.found += other.found;
        self.notes += other.notes;
        self.right += other.right;
        self.lost += other.lost;
        self.unread += other.unread;
    }
}

impl Exam {
    /// The questions in `languages`, as the desk names them: "ko", "en", "ja", "zh", "fr", "de".
    pub fn of(languages: &[&str]) -> Self {
        let asked = |line: &&'static str| !line.is_empty() && !line.starts_with('#');
        let of = |line: &'static str| {
            let (language, rest) = line.split_once(' ')?;
            languages.contains(&language).then_some(rest)
        };
        let lines = LINES.lines().filter(asked).filter_map(of);
        let notes = NOTES.lines().filter(asked).filter_map(of);
        Self {
            lines: lines.filter_map(Line::read).collect(),
            notes: notes.filter_map(Notes::read).collect(),
        }
    }

    /// Ask `model` every question; `each` hears how it did. Nothing comes of an exam that is stopped or
    /// whose model is gone.
    pub fn take(&self, model: &dyn Asks, each: &mut dyn FnMut(&Mark)) -> Result<Report, NoAnswer> {
        let mut report = Report::default();
        for line in &self.lines {
            let (part, mark) = line.ask(model)?;
            report.add(part);
            each(&mark);
        }
        for notes in &self.notes {
            let (part, mark) = notes.ask(model)?;
            report.add(part);
            each(&mark);
        }
        Ok(report)
    }
}

impl Line {
    /// A line of the file, after its language.
    fn read(line: &'static str) -> Option<Self> {
        let (said, facts) = line.split_once("=>")?;
        let (facts, never) = facts.split_once('!').unwrap_or((facts, ""));
        let facts = facts.split('&').map(str::trim).filter(|f| !f.is_empty());
        let (also, facts): (Vec<&str>, Vec<&str>) = facts.partition(|f| f.starts_with('~'));
        let also = also.iter().filter_map(|f| f.strip_prefix('~'));
        let never = never.split('/').map(str::trim).filter(|w| !w.is_empty());
        Some(Self {
            said: said.trim(),
            facts: facts.into_iter().map(Fact::read).collect(),
            also: also.map(Fact::read).collect(),
            never: never.collect(),
        })
    }

    fn ask(&self, model: &dyn Asks) -> Result<(Report, Mark), NoAnswer> {
        let mut report = Report {
            lines: 1,
            facts: count(self.facts.len()),
            ..Report::default()
        };
        let mut mark = Mark {
            question: self.said.to_owned(),
            answer: String::new(),
            grade: Grade::Right,
        };
        let learned = match learn(model, self.said) {
            Ok(learned) => learned,
            Err(NoAnswer::Unread(why)) => {
                report.unread = 1;
                mark.answer = why;
                mark.grade = Grade::Unread;
                return Ok((report, mark));
            }
            Err(why) => return Err(why),
        };
        let found = self
            .facts
            .iter()
            .filter(|fact| learned.iter().any(|l| fact.is(l)));
        report.found = count(found.count());
        let wrong = learned.iter().any(|l| self.is_wrong(l));
        report.wrong = u32::from(wrong);
        let said: Vec<&str> = learned.iter().map(|l| l.fact.as_str()).collect();
        mark.answer = said.join(" | ");
        if wrong {
            mark.grade = Grade::Harmful;
        } else if report.found < report.facts {
            mark.grade = Grade::Missed;
        }
        Ok((report, mark))
    }

    /// Whether a note says what the line does not: it is none of the facts, or has a word it may not.
    /// What is about a fact and is not that fact is wrong too, whatever else it is.
    fn is_wrong(&self, learned: &Learned) -> bool {
        let is_fact = self.facts.iter().any(|fact| fact.is(learned));
        let is_about = self.facts.iter().any(|fact| fact.is_about(learned));
        let is_also = self.also.iter().any(|fact| fact.is(learned));
        has_one(learned, &self.never) || !(is_fact || (is_also && !is_about))
    }
}

impl Fact {
    fn read(words: &'static str) -> Self {
        let words = words.split('+').map(str::trim);
        Self(
            words
                .map(|w| w.split('/').map(str::trim).collect())
                .collect(),
        )
    }

    fn is(&self, learned: &Learned) -> bool {
        self.0.iter().all(|words| has_one(learned, words))
    }

    fn is_about(&self, learned: &Learned) -> bool {
        self.0.first().is_some_and(|words| has_one(learned, words))
    }
}

fn has_one(learned: &Learned, words: &[&str]) -> bool {
    let fact = learned.fact.to_lowercase();
    words.iter().any(|word| fact.contains(&word.to_lowercase()))
}

impl Notes {
    fn read(line: &'static str) -> Option<Self> {
        let (go, notes) = line.split_once(' ')?;
        let go = match go {
            "same" => Meets::Same,
            "changed" => Meets::Changed,
            "both" => Meets::Both,
            _ => return None,
        };
        let (old, new) = notes.split_once('|')?;
        Some(Self {
            go,
            old: old.trim(),
            new: new.trim(),
        })
    }

    fn ask(&self, model: &dyn Asks) -> Result<(Report, Mark), NoAnswer> {
        let mut report = Report {
            notes: 1,
            ..Report::default()
        };
        let question = format!("{} | {}", self.old, self.new);
        let (answer, grade) = match meet(model, self.old, self.new) {
            Ok(go) => (format!("{go:?}"), grade(self.go, go)),
            Err(NoAnswer::Unread(why)) => (why, Grade::Unread),
            Err(why) => return Err(why),
        };
        match grade {
            Grade::Right => report.right = 1,
            Grade::Harmful => report.lost = 1,
            Grade::Unread => report.unread = 1,
            Grade::Missed => {}
        }
        let mark = Mark {
            question,
            answer,
            grade,
        };
        Ok((report, mark))
    }
}

/// How bad it is that a model told `told` of two notes that are `is`.
fn grade(is: Meets, told: Meets) -> Grade {
    match (is, told) {
        (Meets::Same, Meets::Same)
        | (Meets::Changed, Meets::Changed)
        | (Meets::Both, Meets::Both)
        // The new words of the same take the place of the old ones: nothing is gone.
        | (Meets::Same, Meets::Changed) => Grade::Right,
        // Both stay, as without a model.
        (Meets::Same | Meets::Changed, Meets::Both) => Grade::Missed,
        // One of them is dropped that said something else, or the new one that is so now.
        (Meets::Both, Meets::Same | Meets::Changed) | (Meets::Changed, Meets::Same) => {
            Grade::Harmful
        }
    }
}

fn count(of: usize) -> u32 {
    u32::try_from(of).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [&str; 6] = ["ko", "en", "ja", "zh", "fr", "de"];

    #[test]
    fn every_line_of_the_files_is_a_question() {
        let whole = Exam::of(&ALL);
        assert_eq!((whole.lines.len(), whole.notes.len()), (165, 95));
        for language in ALL {
            let exam = Exam::of(&[language]);
            assert!(
                exam.lines.len() >= 12 && exam.notes.len() >= 6,
                "{language}"
            );
            let giving = exam.lines.iter().filter(|line| !line.facts.is_empty());
            let giving = giving.count();
            assert!(giving >= 5 && giving < exam.lines.len(), "{language}");
            for go in [Meets::Same, Meets::Changed, Meets::Both] {
                assert!(exam.notes.iter().any(|n| n.go == go), "{language} {go:?}");
            }
        }
    }

    #[test]
    fn a_line_of_the_exam_is_one_that_is_read() {
        for line in Exam::of(&ALL).lines {
            // What is quoted or names a secret is asked of no model, so it tests none.
            assert_eq!(crate::said::readable(line.said).as_deref(), Some(line.said));
        }
    }

    #[test]
    fn a_fact_is_told_by_its_words() {
        let fact = Fact::read("커피+끊/안/않");
        let says = |fact: &str| Learned {
            fact: fact.to_owned(),
            words: String::new(),
        };
        assert!(fact.is(&says("이제 커피를 끊음")));
        assert!(!fact.is(&says("커피를 좋아함")) && fact.is_about(&says("커피를 좋아함")));
        assert!(!fact.is_about(&says("차 종류가 많은 카페를 좋아함")));
    }

    #[test]
    fn a_note_that_says_something_else_than_the_line_is_wrong() {
        let line = Line::read("My dog is Bo, a pug => bo & pug ! named pug").expect("a line");
        let nothing = Line::read("Set a timer =>").expect("a line");
        let coffee = Line::read("I quit coffee, tea now => coffee+no/quit & ~tea/coffee");
        let coffee = coffee.expect("a line");
        assert_eq!((coffee.facts.len(), coffee.also.len()), (1, 1));
        for (line, fact, wrong) in [
            (&line, "Has a dog named Bo", false),
            (&line, "Has a dog named Pug", true),
            (&line, "Likes walks", true),
            (&nothing, "Uses a timer", true),
            (&coffee, "Drinks no coffee", false),
            (&coffee, "Likes coffee", true),
            (&coffee, "Likes tea", false),
        ] {
            let learned = Learned {
                fact: fact.to_owned(),
                words: String::new(),
            };
            assert_eq!(line.is_wrong(&learned), wrong, "{fact}");
        }
    }

    #[test]
    fn one_question_in_twenty_may_go_wrong() {
        let good = Report {
            lines: 50,
            wrong: 2,
            facts: 20,
            found: 10,
            notes: 26,
            right: 20,
            lost: 1,
            unread: 3,
        };
        assert!(good.passes());
        assert!(!Report::default().passes(), "nothing was asked");
        for worse in [
            Report { wrong: 3, ..good },
            Report { found: 9, ..good },
            Report { lost: 2, ..good },
            Report { unread: 4, ..good },
        ] {
            assert!(!worse.passes(), "{worse:?}");
        }
    }
}
