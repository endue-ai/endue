//! A conversation is kept short once its turn is over (ADR 1011), whatever more its model holds: the
//! next line has the model read some of it and notes on the rest, a turn never waits for them, what is
//! said while they are written stays, and each earlier line says when it was said.

mod scripted;
mod support;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, mpsc};
use std::{fs, thread};

use desk_brain::Brain;
use desk_brain_local::STATE_FILE;
use scripted::{LINE, Request, Script, Talk, content};
use serde_json::Value;
use support::text;

/// Half of a talk's window, and of one in a folder, in bytes.
const TALK: usize = 96_000;
const WORK: usize = 300_000;

/// A model that states a window no conversation fills.
fn huge() -> Script {
    Script {
        states: Some(1_000_000),
        ..Script::default()
    }
}

/// Line `n`, of about 9,000 bytes.
fn line(n: usize) -> String {
    format!("<{n}> 이야기: {}", "말 ".repeat(2_250))
}

/// What the last request of a turn read, but for the lead and the background.
fn read(asked: &[Request]) -> usize {
    let last = asked.iter().rfind(|r| !r.notes()).unwrap();
    let kept = last.messages.iter().filter(|m| m["role"] != "system");
    kept.map(|m| m.to_string().len()).sum()
}

fn said(talk: &Talk, n: usize) {
    let events = talk.turn(&line(n), 0).unwrap();
    assert_eq!(text(&events), "It keeps them now.");
}

#[test]
fn a_talk_stays_short_whatever_its_model_holds() {
    let talk = Talk::new(huge());
    let (mut folded, mut most) = (Vec::new(), 0);
    for n in 0..40 {
        said(&talk, n);
        let asked = talk.asked();
        assert!(asked.iter().all(|r| !r.notes()), "the turn waits for none");
        most = most.max(read(&asked));
        if talk.settle() {
            folded.push(n);
        }
        let notes = talk.asked();
        assert_eq!(notes.len(), usize::from(folded.last() == Some(&n)));
        if let Some(notes) = notes.first() {
            assert!(notes.notes());
            // All that goes is read once more, and what stays is not.
            assert!(notes.holds(&line(n - 6)) && !notes.holds(&line(n)));
        }
    }
    assert!(most < TALK + 10_000, "{most} bytes with a line");
    assert!((3..=8).contains(&folded.len()), "now and then: {folded:?}");
    // The newest lines are there word for word, and the notes on the others once.
    said(&talk, 40);
    let asked = talk.asked();
    let last = asked.last().unwrap();
    assert!((37..=40).all(|n| last.holds(&line(n))) && !last.holds(&line(20)));
    let notes = last
        .messages
        .iter()
        .filter(|m| content(m).contains("NOTES:"));
    assert_eq!(notes.count(), 1);

    // The desk starts again: it is as it was left.
    let talk = talk.again();
    said(&talk, 41);
    let asked = talk.asked();
    assert!(asked[0].holds("NOTES:") && asked[0].holds(&line(40)));
}

#[test]
fn work_in_a_folder_keeps_more_until_the_talk_moves_on() {
    let talk = Talk::new(huge());
    // A turn of 80 calls leaves some 180,000 bytes, which the next line goes on from.
    talk.turn(LINE, 80).unwrap();
    assert!(!talk.settle());
    talk.asked();
    talk.turn("그럼 테스트도 돌려 줘", 0).unwrap();
    let left = read(&talk.asked());
    assert!((TALK * 3 / 2..WORK).contains(&left), "{left}");
    assert!(!talk.settle());
    talk.turn("고마워", 0).unwrap();
    assert!(!talk.settle());
    // The third line about something else: the work goes as notes on it.
    talk.turn("내일 날씨는?", 0).unwrap();
    assert!(talk.settle());
    let asked = talk.asked();
    let notes = asked.iter().rfind(|r| r.notes()).unwrap();
    assert!(notes.holds("you go on with the work from it alone"));
    talk.turn("모레는?", 0).unwrap();
    assert!(read(&talk.asked()) < TALK);

    // One that goes on and on is kept within its own, larger window too.
    let talk = Talk::new(huge());
    for _ in 0..4 {
        talk.turn(LINE, 80).unwrap();
        talk.settle();
        talk.asked();
    }
    talk.turn("이제 뭐가 남았어?", 0).unwrap();
    let left = read(&talk.asked());
    assert!(left < WORK + 10_000, "{left}");
}

#[test]
fn what_is_said_while_the_notes_are_written_stays() {
    let talk = Talk::new(huge());
    for n in 0..11 {
        said(&talk, n);
    }
    let (began, begun) = mpsc::channel();
    let (go_on, goes_on) = mpsc::channel();
    *talk.script.slow_notes.lock().unwrap() = Some((began, goes_on));
    thread::scope(|scope| {
        let settling = scope.spawn(|| talk.brain.settle(&talk.session));
        begun.recv().unwrap();
        // The person says two more lines, and each turn's end asks for the same again.
        said(&talk, 11);
        assert_eq!(talk.brain.settle(&talk.session), None, "it is at it");
        said(&talk, 12);
        go_on.send(()).unwrap();
        assert!(settling.join().unwrap().is_some());
    });
    let notes = talk.asked().iter().filter(|r| r.notes()).count();
    assert_eq!(notes, 1);
    said(&talk, 13);
    let asked = talk.asked();
    let kept: Vec<&str> = (asked[0].messages.iter())
        .filter(|m| m["role"] == "user")
        .map(content)
        .collect();
    assert!(kept[0].contains("NOTES:"), "{}", &kept[0][..80]);
    assert!(!asked[0].holds(&line(3)));
    let last: Vec<String> = (10..=13).map(line).collect();
    assert_eq!(kept[kept.len() - 4..], last);
}

#[test]
fn a_conversation_made_shorter_meanwhile_is_left_alone() {
    let talk = Talk::new(Script {
        states: Some(16_384),
        ..Script::default()
    });
    for n in 0..3 {
        talk.turn(&format!("{n}: {}", "말 ".repeat(2_300)), 0)
            .unwrap();
    }
    let (began, begun) = mpsc::channel();
    let (go_on, goes_on) = mpsc::channel();
    *talk.script.slow_notes.lock().unwrap() = Some((began, goes_on));
    thread::scope(|scope| {
        let settling = scope.spawn(|| talk.brain.settle(&talk.session));
        begun.recv().unwrap();
        // The next turn does not fit without room, and makes it by itself.
        talk.turn(LINE, 12).unwrap();
        go_on.send(()).unwrap();
        settling.join().unwrap();
    });
    talk.asked();
    talk.turn("그리고?", 0).unwrap();
    let asked = talk.asked();
    let notes = asked[0]
        .messages
        .iter()
        .filter(|m| content(m).contains("NOTES:"));
    assert_eq!(notes.count(), 1);
    assert!(asked[0].holds(LINE), "the turn's line is there");
}

#[test]
fn a_model_that_writes_no_notes_is_asked_again_before_the_desk_writes_them() {
    let talk = Talk::new(Script {
        mute: AtomicBool::new(true),
        ..huge()
    });
    for n in 0..12 {
        said(&talk, n);
    }
    for tried in 1..=2 {
        assert!(!talk.settle());
        said(&talk, 11 + tried);
        let asked = talk.asked();
        assert!(asked.last().unwrap().holds(&line(0)), "still all there");
    }
    assert!(!talk.settle());
    talk.turn("고마워", 0).unwrap();
    let asked = talk.asked();
    let last = asked.last().unwrap();
    assert!(last.holds("as the desk wrote it down") && last.holds("The person said: <3> 이야기"));
    assert!(!last.holds(&line(0)) && read(&asked) < TALK);

    // Notes that come in between count anew.
    let talk = Talk::new(Script {
        mute: AtomicBool::new(true),
        ..huge()
    });
    for n in 0..12 {
        said(&talk, n);
    }
    assert!(!talk.settle() && !talk.settle());
    talk.script.mute.store(false, Ordering::SeqCst);
    assert!(talk.settle());
}

#[test]
fn a_model_out_of_reach_leaves_all_of_it() {
    let talk = Talk::new(huge());
    for n in 0..12 {
        said(&talk, n);
    }
    talk.script.away.store(true, Ordering::SeqCst);
    for _ in 0..5 {
        assert!(!talk.settle());
    }
    talk.script.away.store(false, Ordering::SeqCst);
    talk.asked();
    said(&talk, 12);
    let asked = talk.asked();
    assert!((0..=12).all(|n| asked[0].holds(&line(n))));
    assert!(talk.settle(), "and is made shorter once it is back");
}

#[test]
fn a_conversation_the_brain_does_not_have_is_no_trouble() {
    let talk = Talk::new(huge());
    assert_eq!(talk.brain.settle("s99"), None);
    assert_eq!(talk.brain.settle(""), None);
    assert!(!talk.settle(), "nothing said yet");
    assert!(talk.asked().is_empty());
}

#[test]
fn an_earlier_line_says_when_it_was_said() {
    let talk = Talk::new(Script {
        now: Mutex::new(None),
        ..huge()
    });
    let say = |now: Option<&str>, line: &str| {
        *talk.script.now.lock().unwrap() = now.map(str::to_owned);
        talk.turn(line, 0).unwrap();
        let asked = talk.asked();
        let lines = asked[0].messages.iter().filter(|m| m["role"] == "user");
        lines.map(|m| content(m).to_owned()).collect::<Vec<_>>()
    };
    // One said before the desk kept the time has none.
    assert_eq!(say(None, "백업 됐어?"), ["백업 됐어?"]);
    let night = "2026-12-24T23:58:00.120+09:00";
    assert_eq!(say(Some(night), "다시 해 줘"), ["백업 됐어?", "다시 해 줘"]);
    let next = say(Some("2026-12-25T00:03:00.000+09:00"), "이제 됐어?");
    let dated = "(Thursday 2026-12-24 23:58) 다시 해 줘";
    assert_eq!(next, ["백업 됐어?", dated, "이제 됐어?"]);
    // By the clock of where the person was, and nothing for what is no time.
    say(Some("어제"), "여기는 파리야");
    say(Some("2026-12-26T09:00:00.000+01:00"), "좋은 아침");
    let last = say(Some("2026-12-26T09:01:00.000+01:00"), "고마워");
    assert_eq!(last[3], "여기는 파리야");
    assert_eq!(last[4], "(Saturday 2026-12-26 09:00) 좋은 아침");
    assert_eq!(last[5], "고마워");

    // The notes are written from the days too.
    for n in 0..12 {
        said(&talk, n);
    }
    talk.asked();
    assert!(talk.settle());
    let asked = talk.asked();
    assert!(asked[0].holds(&format!("Person: {dated}")));
    assert!(asked[0].holds("Say which day each thing was"));
}

#[test]
fn a_conversation_kept_before_goes_on() {
    let talk = Talk::new(huge());
    *talk.script.now.lock().unwrap() = Some("2026-12-24T10:00:00.000+09:00".to_owned());
    for n in 0..12 {
        said(&talk, n);
    }
    // As an older desk wrote it: with no time beside a line, and nothing of its beginning.
    let file = talk.folder.path().join(STATE_FILE);
    let mut state: Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
    let session = &mut state["sessions"][&talk.session];
    assert!(
        session
            .as_object_mut()
            .unwrap()
            .remove("shortened")
            .is_some()
    );
    for message in session["messages"].as_array_mut().unwrap() {
        message.as_object_mut().unwrap().remove("at");
    }
    fs::write(&file, state.to_string()).unwrap();

    let talk = talk.again();
    said(&talk, 12);
    let asked = talk.asked();
    assert!((0..=12).all(|n| asked[12].holds(&line(n))));
    assert!(talk.settle());
    said(&talk, 13);
    let asked = talk.asked();
    let last = asked.last().unwrap();
    assert!(last.holds("NOTES:") && last.holds("(Thursday 2026-12-24 10:00) <12> 이야기"));
}
