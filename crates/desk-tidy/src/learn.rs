//! The first question: what one line says of the person that lasts.

use serde::Deserialize;
use serde_json::{Value, json};

use crate::asks::{Asks, NoAnswer, Question};
use crate::grounds::{Learned, grounds};
use crate::holds::holds;
use crate::said::readable;
use crate::script::Tongue;

/// The most facts one line gives.
const FACTS: usize = 3;
/// The most tokens of an answer: a word on the line, and three facts with the words they are taken from.
const TOKENS: u32 = 480;

/// What the model is told before the examples in the line's language (`shown/`).
///
/// A model writes the keys of its answer in the order of the schema, which goes out in the order of the
/// alphabet: what the line is about comes before its facts, and the words before what is made of them.
const SYSTEM: &str = r#"You keep the memory of a person's assistant. You are given one line the person said to it. Write down what the line says about the person that will still be true months from now and helps to serve them: who they are, their family, friends, colleagues and pets, home and work, health and food, what they like or cannot stand, their habits, the tools they use, dates that matter, and how they want things done every time.

Leave out:
- what they ask for, look up, plan or send this once, and every question. That they ask for something does not tell what they like, use or have
- what is so only now, today, this week or on one coming day
- what begins with "if", what is a guess or a joke, and what they say of the world or of other people in general
- a text they want translated, written or sent: it does not speak of them

The answer:
- "about": in a few words, what the line asks for and what it tells of the person
- "facts": what it tells that lasts. Many lines tell nothing that lasts, then it is []

For each fact:
- "copy": the part of the line that says it, copied letter for letter
- "fact": the same in one short sentence that is clear without the line, {language}. Never "I" or "you". Where it is true of somebody else, it names them. It leaves out "now", "from now on" and "since last month", which nobody can count from later. How they want something done is told as what they want, and what they do not want as what they do not want
- "lasts": "yes" if it will still be true months from now, also when it is new: a move, a new job, something they gave up. "no" if it is so only for now

Examples:
"#;

const KO: &str = include_str!("../shown/ko.txt");
const JA: &str = include_str!("../shown/ja.txt");
const ZH: &str = include_str!("../shown/zh.txt");
const FR: &str = include_str!("../shown/fr.txt");
const DE: &str = include_str!("../shown/de.txt");
const EN: &str = include_str!("../shown/en.txt");

/// All that is said to a model for this question.
pub(crate) const ASKED: [&str; 7] = [SYSTEM, KO, JA, ZH, FR, DE, EN];

#[derive(Deserialize)]
struct Answer {
    facts: Vec<Fact>,
}

#[derive(Deserialize)]
struct Fact {
    copy: String,
    fact: String,
    lasts: String,
}

/// What `line` says of the person who said it that lasts, by `model`: nothing where the line is not to
/// be read, nothing that does not rest on its words, and nothing that does not stand a second look.
pub fn learn(model: &dyn Asks, line: &str) -> Result<Vec<Learned>, NoAnswer> {
    let Some(line) = readable(line) else {
        return Ok(Vec::new());
    };
    let answer = model.ask(&question(&line))?;
    let answer: Answer =
        serde_json::from_value(answer).map_err(|e| NoAnswer::Unread(e.to_string()))?;
    let mut learned: Vec<Learned> = Vec::new();
    for fact in answer.facts.iter().filter(|fact| fact.lasts == "yes") {
        if learned.len() < FACTS
            && let Some(fact) = grounds(&line, &fact.copy, &fact.fact)
            && learned.iter().all(|other| other.fact != fact.fact)
            && holds(model, &line, &fact.fact)?
        {
            learned.push(fact);
        }
    }
    Ok(learned)
}

fn question(line: &str) -> Question {
    let (language, examples) = match Tongue::of(line) {
        Tongue::Korean => ("in Korean", KO),
        Tongue::Japanese => ("in Japanese", JA),
        Tongue::Chinese => ("in Chinese", ZH),
        Tongue::French => ("in French", FR),
        Tongue::German => ("in German", DE),
        Tongue::Latin => ("in the language of the line", EN),
    };
    let told = SYSTEM.replace("{language}", language);
    Question {
        system: format!("{told}{}", examples.trim_end()),
        user: format!("Line: {line}"),
        schema: schema(),
        most: TOKENS,
    }
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "about": { "type": "string" },
            "facts": {
                "type": "array",
                "maxItems": FACTS,
                "items": {
                    "type": "object",
                    "properties": {
                        "copy": { "type": "string" },
                        "fact": { "type": "string" },
                        "lasts": { "type": "string", "enum": ["yes", "no"] }
                    },
                    "required": ["copy", "fact", "lasts"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["about", "facts"],
        "additionalProperties": false
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A model that answers a line as the examples do, and holds every fact for lasting.
    struct AsShown(Value);

    impl Asks for AsShown {
        fn ask(&self, question: &Question) -> Result<Value, NoAnswer> {
            let looks = question.user.starts_with("LINE: ");
            Ok(if looks {
                json!({ "because": "", "said": "yes", "still": "yes" })
            } else {
                self.0.clone()
            })
        }
    }

    /// What is shown is a whole answer of which nothing would be dropped, and no line of the exam.
    #[test]
    fn every_example_is_right() {
        let exam = include_str!("../exam/lines.txt");
        for tongue in ["나", "かな", "漢", "a", "je suis", "ich bin"] {
            let shown = question(tongue).system;
            let shown = shown.split_once("Examples:\n").expect("examples").1;
            let lines: Vec<&str> = shown.lines().collect();
            assert!(lines.len() >= 20 && lines.len().is_multiple_of(2));
            for pair in lines.chunks(2) {
                let line = pair[0].strip_prefix("Line: ").expect("a line");
                assert!(!exam.contains(line), "{line}");
                assert_eq!(Tongue::of(line), Tongue::of(tongue), "{line}");
                let value: Value = serde_json::from_str(pair[1]).expect(line);
                let answer: Answer = serde_json::from_value(value.clone()).expect(line);
                let lasting = answer.facts.iter().filter(|fact| fact.lasts == "yes");
                let lasting: Vec<String> = lasting.map(|fact| fact.fact.clone()).collect();
                let learned = learn(&AsShown(value), line).expect(line);
                let learned: Vec<String> = learned.into_iter().map(|l| l.fact).collect();
                assert_eq!(learned, lasting, "{line}");
            }
        }
    }
}
