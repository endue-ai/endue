//! A second look at a fact before it is learned: whether the line says so of the person, and for longer
//! than today. It is asked of the fact alone, beside its line, so a model that made too much of a mere
//! request sees what it wrote.

use serde::Deserialize;
use serde_json::{Value, json};

use crate::asks::{Asks, NoAnswer, Question};

/// The most tokens of an answer.
const TOKENS: u32 = 120;

/// What the model is told, with none of the exam's lines. The reason comes before the two answers by the
/// order of the alphabet, as in `learn.rs`. They are two, since a small model that is to choose one word
/// out of four takes "not" for a fact it has just told rightly.
pub(crate) const SYSTEM: &str = r#"You look after the notes of a person's assistant. You are given a line the person said and a note somebody took of it. The note will be read for years, when the line is long forgotten.

- "because": in a few words, what the person says in the line about this, and of whom
- "said": "yes" if the line tells what the note says, of the person themself or of somebody the note names, such as their child, their manager or a customer. Also "yes" if they say that they want it so every time. "no" if they only ask for something this once, if the line is a question, an if, a guess or a text to translate, to write or to send, if the note has it the other way round, or if it is true of somebody else and the note does not say of whom
- "still": "yes" if it goes on for months or years, also when it is new: a move, a new job, a habit they changed. "no" if it is so only right now, today, this week or on one coming day

Examples:
LINE: 나 우유 못 마시니까 라테 말고 다른 걸로 추천해 줘
NOTE: 우유를 못 마심
{"because":"they cannot drink milk","said":"yes","still":"yes"}
LINE: 이 창은 닫고 소리는 줄여 줘
NOTE: 소리가 작은 것을 좋아함
{"because":"they ask to lower the sound this once","said":"no","still":"no"}
LINE: We sold the car, I cycle everywhere now
NOTE: Cycles everywhere
{"because":"they gave up the car and cycle from now on","said":"yes","still":"yes"}
LINE: 일요일에 친구랑 등산 가니까 날씨 알려 줘
NOTE: 친구와 등산을 감
{"because":"they go there this Sunday","said":"yes","still":"no"}
LINE: My wife Dana is vegetarian and teaches chemistry
NOTE: Wife Dana teaches chemistry
{"because":"their wife Dana teaches chemistry","said":"yes","still":"yes"}
LINE: Put this in Italian: I work at a bakery
NOTE: Works at a bakery
{"because":"it is a text to translate, not about them","said":"no","still":"yes"}
LINE: Always read me the headlines first
NOTE: Wants the headlines read first
{"because":"they want it so every time","said":"yes","still":"yes"}
LINE: Don't play music while I'm on a call
NOTE: Wants music during calls
{"because":"they want no music during calls","said":"no","still":"yes"}
LINE: 내 동생은 오토바이로 출근하니까 길 찾을 때 알아 둬
NOTE: 오토바이로 출근함
{"because":"it is their sibling who rides to work, the note does not say of whom","said":"no","still":"yes"}
LINE: 내 동생은 오토바이로 출근하니까 길 찾을 때 알아 둬
NOTE: 동생이 오토바이로 출근함
{"because":"their sibling rides to work, and the note names them","said":"yes","still":"yes"}
LINE: 우리 세무사는 김도윤 씨야, 서류는 그분한테 보내 줘
NOTE: 세무사는 김도윤 씨임
{"because":"their tax accountant is Kim Do-yun","said":"yes","still":"yes"}
LINE: 夜型はやめて、今は毎朝五時に起きてる
NOTE: 毎朝五時に起きる
{"because":"they changed it and get up at five every day","said":"yes","still":"yes"}
LINE: 打开火狐，搜一下附近的花店
NOTE: 使用火狐
{"because":"they ask to open it for one search","said":"no","still":"yes"}
LINE: Wie alt wird mein Vater dieses Jahr?
NOTE: Hat einen Vater
{"because":"they ask for an age and tell nothing","said":"no","still":"yes"}
LINE: Meine Mutter hat am 2. Oktober Geburtstag, was schenke ich ihr?
NOTE: Mutter hat am 2. Oktober Geburtstag
{"because":"their mother's birthday is that day every year","said":"yes","still":"yes"}
LINE: Mir ist kalt, mach die Heizung an
NOTE: Friert
{"because":"they are cold right now","said":"yes","still":"no"}
LINE: J'ai pris un chat, il s'appelle Filou, trouve-moi un véto
NOTE: A un chat qui s'appelle Filou
{"because":"they have a cat with that name","said":"yes","still":"yes"}"#;

#[derive(Deserialize)]
struct Answer {
    said: String,
    still: String,
}

/// Whether the `fact` taken from `line` is one to keep, by `model`.
pub(crate) fn holds(model: &dyn Asks, line: &str, fact: &str) -> Result<bool, NoAnswer> {
    let answer = model.ask(&Question {
        system: SYSTEM.to_owned(),
        user: format!("LINE: {line}\nNOTE: {fact}"),
        schema: schema(),
        most: TOKENS,
    })?;
    let answer: Answer =
        serde_json::from_value(answer).map_err(|e| NoAnswer::Unread(e.to_string()))?;
    Ok(answer.said == "yes" && answer.still == "yes")
}

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "because": { "type": "string" },
            "said": { "type": "string", "enum": ["yes", "no"] },
            "still": { "type": "string", "enum": ["yes", "no"] }
        },
        "required": ["because", "said", "still"],
        "additionalProperties": false
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_line_of_the_exam_is_shown() {
        let exam = include_str!("../exam/lines.txt");
        let lines = SYSTEM
            .lines()
            .filter_map(|line| line.strip_prefix("LINE: "));
        assert_eq!(lines.clone().count(), 17);
        for line in lines {
            assert!(!exam.contains(line), "{line}");
        }
    }
}
