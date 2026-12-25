//! The desk of the press tests with the runtime's command that tells the weather, and two of the
//! computer's.

use desk_computer::fake::FakeComputer;
use serde_json::{Value, json};

use super::desk::{COMPUTER, Desk, computer, desk_on};
use super::quick_desk::{Turn, set_desk};
use super::support::*;

pub const TELL: &str = "desk.weather.tell";
pub const OPEN: &str = "endue.computer.open";
pub const DO: &str = "endue.computer.do";

pub struct Rig {
    pub desk: Desk,
}

/// What the command answers: `said`, which leaves the place open, of where the person is.
pub fn sky(said: &str) -> Value {
    json!({ "result": { "day": "today", "place": "Seoul", "said": said } })
}

/// What it is asked for `day` in `lang`, at the town that is `at` a place in a time zone.
pub fn asked(day: &str, lang: &str, at: Option<(f64, f64, &str)>) -> Value {
    let mut args = json!({ "day": day, "lang": lang });
    if let Some((lat, lon, zone)) = at {
        args["at"] = json!({ "lat": lat, "lon": lon, "zone": zone });
    }
    args
}

pub const BUSAN: Option<(f64, f64, &str)> = Some((35.18, 129.08, "Asia/Seoul"));

impl Rig {
    pub fn new(tag: &str) -> Self {
        Self::on(tag, computer())
    }

    pub fn on(tag: &str, computer: FakeComputer) -> Self {
        let desk = desk_on(tag, computer, None, |core| core);
        for id in [OPEN, DO] {
            let command = json!({ "id": id, "title": id });
            call(&desk.core, COMPUTER, "cmd.register", command).unwrap();
        }
        let rig = Self { desk };
        rig.tells();
        rig.speaks("ko");
        rig
    }

    /// The command as the runtime registers it: what it does not take is refused.
    pub fn tells(&self) {
        let number = json!({ "type": "number" });
        let at = json!({ "type": "object", "additionalProperties": false,
            "properties": { "lat": number, "lon": number, "zone": { "type": "string" } },
            "required": ["lat", "lon", "zone"] });
        let takes = json!({ "type": "object", "additionalProperties": false, "required": ["lang"],
            "properties": { "day": { "type": "string" }, "lang": { "type": "string" }, "at": at } });
        let command = json!({ "id": TELL, "title": "날씨", "argsSchema": takes });
        call(&self.desk.core, "desk", "cmd.register", command).unwrap();
    }

    pub fn speaks(&self, language: &str) {
        set_desk(&self.desk.core, "language", json!(language));
    }

    /// Say `line`; the weather is `answer`, and anything else is done.
    pub fn say(&self, line: &str, answer: &Value) -> Turn {
        self.say_as(line, answer, "changed")
    }

    /// `say`, `outcome` being what the screen showed of anything else.
    pub fn say_as(&self, line: &str, answer: &Value, outcome: &str) -> Turn {
        self.desk
            .say_to(line, &mut |command| match command["id"] == TELL {
                true => answer.clone(),
                false => json!({ "result": { "outcome": outcome } }),
            })
    }

    /// `line` ran the command alone with `args`, with no turn of the brain, and she said `said`.
    pub fn does(&self, line: &str, answer: &Value, args: Value, said: &str) {
        let turns = self.desk.turns();
        let turn = self.say(line, answer);
        assert_eq!(turn.invoked, [(TELL.to_owned(), args)], "{line}: {turn:?}");
        assert!(turn.completed && turn.tools.len() == 2, "{line}: {turn:?}");
        assert_eq!(turn.said, said, "{line}");
        assert_eq!(self.desk.turns(), turns, "{line}: no brain");
    }

    /// `line` was the brain's from the start.
    pub fn brains(&self, line: &str) {
        self.desk.went_to_brain(line);
    }
}
