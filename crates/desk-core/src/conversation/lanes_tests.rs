//! A turn's session is free by the time the turn says it is over (ADR 0727).

use std::sync::{Mutex, PoisonError, Weak};
use std::time::Duration;

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_bridge::{BrainTurnKind, BridgeEvent};
use serde_json::{Value, json};

use super::*;
use crate::conversation::BrainOptions;
use crate::events::EventBus;

const NOW: &str = "2026-12-24T03:00:00.000Z";

/// Answers every line but "fail".
struct Short;

fn read<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).unwrap()
}

fn lease(session: &str) -> Lease {
    read(
        json!({ "leaseId": "l1", "sessionId": session, "holder": { "deskId": "d1" },
        "acquiredAt": NOW, "expiresAt": "2099-01-01T00:00:00.000Z", "ttlSeconds": 60 }),
    )
}

impl Brain for Short {
    fn create_session(&self, _: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        Ok(read(
            json!({ "id": "s1", "status": "active", "createdAt": NOW, "updatedAt": NOW }),
        ))
    }
    fn get_session(&self, _: &str) -> Result<Session, BrainFailure> {
        Err(BrainFailure::Protocol("not asked".to_owned()))
    }
    fn create_turn(
        &self,
        _: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        if request.message.content[0].text.ends_with("fail") {
            return Err(BrainFailure::Protocol("no".to_owned()));
        }
        on(read(json!({ "type": "turn.started", "turnId": "b1" })));
        on(read(
            json!({ "type": "text.delta", "turnId": "b1", "text": "Yes." }),
        ));
        on(read(
            json!({ "type": "turn.completed", "turnId": "b1", "stopReason": "end_turn" }),
        ));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        _: &str,
        _: &ToolResultRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        Err(BrainFailure::Protocol("not asked".to_owned()))
    }
    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        Ok(lease(session))
    }
    fn acquire_lease(&self, session: &str, _: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        Ok(lease(session))
    }
    fn renew_lease(
        &self,
        session: &str,
        _: &str,
        _: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure> {
        Ok(lease(session))
    }
    fn release_lease(&self, _: &str, _: &str) -> Result<(), BrainFailure> {
        Ok(())
    }
}

/// The conversation `watch` looks at.
static WATCHED: Mutex<Weak<Conversation>> = Mutex::new(Weak::new());
/// Whether it was busy as each event was published.
static SEEN: Mutex<Vec<(BrainTurnKind, bool)>> = Mutex::new(Vec::new());

/// The bus asks this as an event goes out, before anyone hears it.
fn watch(event: &BridgeEvent) -> bool {
    let watched = WATCHED.lock().unwrap_or_else(PoisonError::into_inner);
    if let (BridgeEvent::BrainTurn(event), Some(of)) = (event, watched.upgrade()) {
        let mut seen = SEEN.lock().unwrap_or_else(PoisonError::into_inner);
        seen.push((event.data.kind, of.busy()));
    }
    true
}

#[test]
fn the_session_is_free_once_a_turn_says_it_is_over() {
    let events = EventBus::default();
    let conversation = Conversation::new(Arc::new(Short), events.clone(), BrainOptions::default());
    *WATCHED.lock().unwrap() = Arc::downgrade(&conversation);
    let heard = events.subscribe_to(watch);
    for (line, last) in [
        ("hello", BrainTurnKind::Completed),
        ("fail", BrainTurnKind::Error),
        ("안녕", BrainTurnKind::Completed),
    ] {
        conversation.say_first(line, |_| {});
        loop {
            let event = heard.recv_timeout(Duration::from_secs(10)).unwrap();
            if matches!(event, BridgeEvent::BrainTurn(e) if e.data.kind == last) {
                break;
            }
        }
        let seen = std::mem::take(&mut *SEEN.lock().unwrap());
        assert_eq!(seen.last(), Some(&(last, false)), "{line}: {seen:?}");
        if last == BrainTurnKind::Completed {
            assert_eq!(seen[0], (BrainTurnKind::Started, true), "{line}: {seen:?}");
        }
    }
}

/// Who reads the session's id holds its lock for a moment, as the history does on a completed.
#[test]
fn reading_the_session_is_no_turn() {
    let conversation = Conversation::new(
        Arc::new(Short),
        EventBus::default(),
        BrainOptions::default(),
    );
    let reading = conversation.lock();
    assert!(!conversation.busy());
    drop(reading);
    let turn = conversation.take();
    assert!(conversation.busy());
    drop(turn);
    assert!(!conversation.busy());
}
