//! How a new note goes with an old one, and what an exam makes of a model.

mod says;

use std::cell::Cell;

use desk_tidy::{Asks, Exam, Grade, Meets, NoAnswer, Question, meet};
use says::{Says, facts};
use serde_json::{Value, json};

fn go(together: &str) -> Value {
    let still = if together == "changed" { "no" } else { "yes" };
    told(still, together)
}

fn told(still: &str, together: &str) -> Value {
    let says = "The person lives in Seoul.";
    of(says, says, still, together)
}

fn of(earlier: &str, now: &str, still: &str, together: &str) -> Value {
    json!({ "earlier": earlier, "now": now, "still": still, "together": together })
}

#[test]
fn a_model_tells_how_two_notes_go_together() {
    for (said, is) in [
        ("same", Meets::Same),
        ("changed", Meets::Changed),
        ("both", Meets::Both),
    ] {
        let model = Says::new([go(said), go(said)]);
        assert_eq!(meet(&model, "서울에 삼", "부산에\n삼"), Ok(is));
        // A note with a line of its own cannot be taken for the other one.
        let asked = model.asked();
        assert_eq!(asked[0].user, "EARLIER: 서울에 삼\nNOW: 부산에 삼");
        // Nothing goes by an answer to one way of asking.
        let other = asked.get(1).map(|question| question.user.as_str());
        let turned = (is != Meets::Both).then_some("EARLIER: 부산에 삼\nNOW: 서울에 삼");
        assert_eq!(other, turned);
    }
    let odd = Says::new([go("replace")]);
    assert!(matches!(
        meet(&odd, "서울에 삼", "부산에 삼"),
        Err(NoAnswer::Unread(_))
    ));
}

#[test]
fn both_stay_where_the_model_is_not_of_one_mind() {
    for answers in [
        // Another answer when the other note is read first.
        vec![go("same"), go("both")],
        vec![go("changed"), go("same")],
        vec![go("same"), go("changed")],
        // The old one is still so and gone, or the same and no longer so.
        vec![told("yes", "changed")],
        vec![told("no", "same")],
    ] {
        let model = Says::new(answers.clone());
        assert_eq!(
            meet(&model, "서울에 삼", "부산에 삼"),
            Ok(Meets::Both),
            "{answers:?}"
        );
        assert_eq!(model.asked().len(), answers.len());
    }
}

#[test]
fn both_stay_where_they_are_of_two_people() {
    // As a small model told of two birthdays, whichever note it read first.
    let daughter = "The daughter's birthday is March 14th.";
    let son = "The son's birthday is July 9th.";
    for (still, together) in [("no", "changed"), ("yes", "same")] {
        let model = Says::new([of(daughter, son, still, together)]);
        assert_eq!(
            meet(&model, "딸 생일은 3월 14일", "아들 생일은 7월 9일"),
            Ok(Meets::Both)
        );
    }
    let moved = of(son, "The son's birthday is July 19th.", "no", "changed");
    let back = of("The son's birthday is July 19th.", son, "no", "changed");
    let model = Says::new([moved, back]);
    assert_eq!(
        meet(&model, "아들 생일은 7월 9일", "아들 생일은 7월 19일"),
        Ok(Meets::Changed)
    );
}

#[test]
fn what_each_note_says_comes_before_how_they_go() {
    let model = Says::new([go("both")]);
    meet(&model, "서울에 삼", "부산에 삼").unwrap();
    let sent = model.asked()[0].schema.to_string();
    let at = |key: &str| sent.find(&format!("\"{key}\":{{")).expect("the key");
    let keys = ["earlier", "now", "still", "together"].map(at);
    assert!(keys.is_sorted(), "{sent}");
}

#[test]
fn notes_of_the_same_letters_are_asked_of_nobody() {
    let model = Says::new([]);
    assert_eq!(
        meet(&model, "Prefers pnpm over npm.", "prefers PNPM over npm"),
        Ok(Meets::Same)
    );
    assert!(model.asked().is_empty());
}

/// A model that answers each kind of question in one way.
struct Always {
    learns: Value,
    tells: Value,
    left: Cell<u32>,
}

impl Asks for Always {
    fn ask(&self, question: &Question) -> Result<Value, NoAnswer> {
        if self.left.get() == 0 {
            return Err(NoAnswer::Stopped);
        }
        self.left.set(self.left.get() - 1);
        let learns = question.user.starts_with("Line: ");
        Ok(if learns { &self.learns } else { &self.tells }.clone())
    }
}

fn always(learns: Value, tells: Value) -> Always {
    Always {
        learns,
        tells,
        left: Cell::new(u32::MAX),
    }
}

#[test]
fn a_model_that_learns_nothing_does_no_harm_and_does_not_pass() {
    let exam = Exam::of(&["ko", "en"]);
    let model = always(facts([]), go("both"));
    let mut marks = Vec::new();
    let report = exam
        .take(&model, &mut |mark| marks.push(mark.clone()))
        .unwrap();
    assert_eq!((report.lines, report.notes), (87, 47));
    assert_eq!((report.wrong, report.lost, report.found), (0, 0, 0));
    assert!(!report.passes(), "{report:?}");
    assert_eq!(marks.len(), 134);
    assert!(marks.iter().all(|mark| mark.grade != Grade::Harmful));
}

#[test]
fn a_model_that_makes_one_note_of_two_loses_what_was_said() {
    let exam = Exam::of(&["ko"]);
    let report = exam
        .take(&always(facts([]), go("same")), &mut |_| {})
        .unwrap();
    // Thirteen that both stay, and eight of which the new one is so now.
    assert_eq!(report.lost, 21, "{report:?}");
}

#[test]
fn answers_in_no_shape_are_counted_and_an_exam_that_is_stopped_gives_nothing() {
    let exam = Exam::of(&["de"]);
    let odd = always(json!("no"), json!({ "still": "yes", "together": "?" }));
    let report = exam.take(&odd, &mut |_| {}).unwrap();
    assert_eq!(report.unread, report.lines + report.notes);
    let model = always(facts([]), go("both"));
    model.left.set(5);
    assert_eq!(exam.take(&model, &mut |_| {}), Err(NoAnswer::Stopped));
}
