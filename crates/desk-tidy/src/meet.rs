//! The second question: how a new note about the person goes with one that is there.

use serde::Deserialize;
use serde_json::{Value, json};

use crate::asks::{Asks, NoAnswer, Question};
use crate::whose::of_the_same;

/// The most tokens of an answer.
const TOKENS: u32 = 240;

/// What the model is told, with none of the exam's notes. It says what each note says, of whom, before
/// how they go together: the keys go out in the order of the alphabet, and it writes them in that order.
pub(crate) const SYSTEM: &str = r#"You keep the memory of a person's assistant. You are given two notes about the person. EARLIER was written some time ago, NOW today. Say how they go together.

- "earlier" and "now": what each note says, in one English sentence with whose it is and what exactly. A note that names nobody is about the person themself
- "still": "yes" if what EARLIER says can still be true today although NOW is true, "no" if NOW takes its place
- "together": "same" if both say the same thing in other words, so that NOW adds nothing. "changed" if NOW takes the place of EARLIER: the same thing of the same person is now another. "both" for everything else: other people, other things, or both true at once

If you are not sure, the answer is "both".

Examples:
EARLIER: 대전에 삼
NOW: 수원으로 이사함
{"earlier":"The person lives in Daejeon.","now":"The person moved to Suwon.","still":"no","together":"changed"}
EARLIER: 부모님은 강릉에 사심
NOW: 춘천에 삼
{"earlier":"The person's parents live in Gangneung.","now":"The person lives in Chuncheon.","still":"yes","together":"both"}
EARLIER: Brother's birthday is June 3
NOW: Mother's birthday is August 20
{"earlier":"The brother's birthday is June 3.","now":"The mother's birthday is August 20.","still":"yes","together":"both"}
EARLIER: Uses Firefox
NOW: Firefox is the browser they use
{"earlier":"The person uses the browser Firefox.","now":"The person's browser is Firefox.","still":"yes","together":"same"}
EARLIER: Joue du piano
NOW: Joue aussi de la guitare
{"earlier":"The person plays the piano.","now":"The person also plays the guitar.","still":"yes","together":"both"}
EARLIER: 紅茶が好き
NOW: 紅茶にミルクは入れない
{"earlier":"The person likes black tea.","now":"The person takes no milk in black tea.","still":"yes","together":"both"}
EARLIER: 回答用中文
NOW: 以后回答都用英文
{"earlier":"The person wants answers in Chinese.","now":"The person wants answers in English from now on.","still":"no","together":"changed"}"#;

/// How a new note goes with an old one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Meets {
    /// It says the same.
    Same,
    /// It says what the old one was about as it is now.
    Changed,
    /// Both stay.
    Both,
}

#[derive(Deserialize)]
struct Answer {
    earlier: String,
    now: String,
    still: String,
    together: Meets,
}

/// How the note `new` goes with `old`, by `model`. Two notes of the same letters are not asked about.
/// By `Same` and `Changed` one of the two goes, so both are only told where the model says so whichever
/// of them it reads first, and where what it reads in them is of the same people.
pub fn meet(model: &dyn Asks, old: &str, new: &str) -> Result<Meets, NoAnswer> {
    if plain(old) == plain(new) {
        return Ok(Meets::Same);
    }
    let told = ask(model, old, new)?;
    if told == Meets::Both || ask(model, new, old)? != told {
        return Ok(Meets::Both);
    }
    Ok(told)
}

fn ask(model: &dyn Asks, earlier: &str, now: &str) -> Result<Meets, NoAnswer> {
    let question = Question {
        system: SYSTEM.to_owned(),
        user: format!("EARLIER: {}\nNOW: {}", one_line(earlier), one_line(now)),
        schema: schema(),
        most: TOKENS,
    };
    let answer = model.ask(&question)?;
    let answer: Answer =
        serde_json::from_value(answer).map_err(|e| NoAnswer::Unread(e.to_string()))?;
    // An answer that takes the old note for true and for gone at once says neither.
    let holds = match answer.together {
        Meets::Same => answer.still == "yes",
        Meets::Changed => answer.still == "no",
        Meets::Both => return Ok(Meets::Both),
    };
    // A small model says that one is the daughter's and one the son's, and then that one has changed.
    let holds = holds && of_the_same(&answer.earlier, &answer.now);
    Ok(if holds { answer.together } else { Meets::Both })
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "earlier": { "type": "string" },
            "now": { "type": "string" },
            "still": { "type": "string", "enum": ["yes", "no"] },
            "together": { "type": "string", "enum": ["same", "changed", "both"] }
        },
        "required": ["earlier", "now", "still", "together"],
        "additionalProperties": false
    })
}

/// A note as it is asked about: on one line, so that it is not taken for the other one.
fn one_line(note: &str) -> String {
    note.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// A note by its letters and digits alone.
fn plain(note: &str) -> String {
    note.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}
