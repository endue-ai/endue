//! Her closing words as they reach the person (ADR 0991): in place of what waited for her check, apart
//! from what she said before, and none once the person stopped her.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use desk_brain::{TextDeltaEvent, TurnEvent};
use desk_bridge::{BrainTurnKind, BridgeEvent};

use super::Sink;
use crate::events::EventBus;

const SAVED: &str = "회의록을 저장했어요.";

fn says(sink: &mut Sink<'_>, text: &str) {
    sink.on(TurnEvent::TextDelta(TextDeltaEvent {
        r#type: Default::default(),
        turn_id: "turn1".to_owned(),
        text: text.to_owned(),
    }));
}

/// What the person heard once `does` was done with a turn's sink, and the answer it keeps.
fn heard(does: impl FnOnce(&mut Sink<'_>)) -> (Vec<String>, String) {
    let events = EventBus::new();
    let hears = events.subscribe();
    let mut sink = Sink::new(&events, "t1");
    does(&mut sink);
    let said = hears.try_iter().filter_map(|event| match event {
        BridgeEvent::BrainTurn(turn) if turn.data.kind == BrainTurnKind::Delta => turn.data.text,
        _ => None,
    });
    (said.collect(), sink.answer)
}

#[test]
fn they_take_the_place_of_what_was_held() {
    let (said, answer) = heard(|sink| {
        sink.hold();
        says(sink, "이제 저장할게요.");
        sink.close(SAVED);
        // Nothing is left to be let go at the end of the turn.
        sink.let_go();
    });
    assert_eq!((said, answer), (vec![SAVED.to_owned()], SAVED.to_owned()));
}

#[test]
fn they_stand_apart_from_what_she_said_before() {
    for (before, after) in [
        ("저장할게요.", " "),
        ("저장할게요.\n", ""),
        ("저장할게요. ", ""),
    ] {
        let (said, answer) = heard(|sink| {
            says(sink, before);
            sink.hold();
            sink.close(SAVED);
        });
        assert_eq!(said, [before.to_owned(), format!("{after}{SAVED}")]);
        assert_eq!(answer, said.concat());
    }
}

#[test]
fn a_stopped_turn_says_none() {
    let (said, _) = heard(|sink| {
        sink.stop = Some(Arc::new(AtomicBool::new(true)));
        sink.close(SAVED);
    });
    assert!(said.is_empty(), "{said:?}");
}
