//! Eris's voice through endue AI (ADR 0515) from the core, against the in-process fake platform:
//! a spoken turn's words come back; a sentence is spoken by her own agent, found once; every miss
//! is typed (signed out, closed, a language endue AI does not hear), so the page keeps the desk's
//! own words and voice. Nothing leaves 127.0.0.1.

mod support;

use std::sync::Arc;

use desk_core::{Core, VoiceMiss};
use desk_platform::fake::FakePlatform;
use desk_platform::{Platform, Tokens};
use support::*;

const WAV: &str = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";

struct Token(Option<&'static str>);

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        self.0.map(str::to_owned)
    }

    fn refresh(&self, _rejected: &str) -> Option<String> {
        None
    }
}

fn desk(tag: &str, fake: &FakePlatform, token: Option<&'static str>) -> Core {
    let platform = Platform::new(fake.url(), Arc::new(Token(token))).unwrap();
    Core::new(roots(&home(tag))).with_platform(platform)
}

fn with_eris(fake: &FakePlatform) {
    fake.state().eris = Some(("ag_eris".to_owned(), "cv_eris".to_owned()));
}

#[test]
fn a_spoken_turn_comes_back_as_words() {
    let fake = FakePlatform::start();
    fake.state().voice_words = " 볼륨 30으로 맞춰 줘 ".to_owned();
    let core = desk("voice-dictate", &fake, Some("token-1"));
    assert!(core.endue_voice_ready());
    let words = core.endue_dictate(WAV, 1500, "ko-KR").unwrap();
    assert_eq!(words, "볼륨 30으로 맞춰 줘");
    let seen = fake.seen_at("POST", "/api/v1/ai/voice-listen/dictations");
    assert_eq!(seen[0].body["language"], "ko");
    assert_eq!(seen[0].body["surface"], "desk");
}

#[test]
fn sentences_are_spoken_by_her_agent_found_once() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-speech", &fake, Some("token-1"));
    let first = core.endue_speech("Good evening.", "en", 0).unwrap();
    assert_eq!(first.format, "mp3");
    assert_eq!(first.data, "R29vZCBldmVuaW5nLg==");
    core.endue_speech("All set.", "en", 1).unwrap();
    let spoken = fake.seen_at("POST", "/api/v1/ai/voice-listen/speech");
    assert_eq!(spoken.len(), 2);
    assert!(spoken.iter().all(|s| s.body["agent_id"] == "ag_eris"));
    assert_eq!(spoken[1].body["seq"], 1);
    assert_eq!(fake.seen_at("GET", "/api/v1/ai/secretary").len(), 1);
}

#[test]
fn misses_are_typed_and_reach_nothing_they_need_not() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-misses", &fake, Some("token-1"));
    // Languages endue AI does not hear, and turns it would not take, never leave the desk.
    assert_eq!(
        core.endue_dictate(WAV, 1500, "ja"),
        Err(VoiceMiss::Unsupported)
    );
    assert_eq!(
        core.endue_dictate(WAV, 100, "ko"),
        Err(VoiceMiss::Unsupported)
    );
    assert_eq!(
        core.endue_dictate(WAV, 19_000, "ko"),
        Err(VoiceMiss::Unsupported)
    );
    assert_eq!(
        core.endue_speech("  ", "ko", 0),
        Err(VoiceMiss::Unsupported)
    );
    let long = "가".repeat(1_001);
    assert_eq!(
        core.endue_speech(&long, "ko", 0),
        Err(VoiceMiss::Unsupported)
    );
    assert!(fake.seen().is_empty(), "nothing reached endue AI");

    fake.state()
        .fail_next(503, "VOICE_LISTEN_UNAVAILABLE", "voice is closed");
    let closed = core.endue_dictate(WAV, 1500, "ko").unwrap_err();
    assert_eq!(closed, VoiceMiss::Closed);
    assert_eq!(closed.reason(), "closed");

    fake.state().fail_next(500, "INTERNAL", "boom");
    let failed = core.endue_dictate(WAV, 1500, "en").unwrap_err();
    assert_eq!(failed.reason(), "failed");
}

#[test]
fn signed_out_or_without_eris_she_is_not_spoken_there() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let out = desk("voice-out", &fake, None);
    assert_eq!(
        out.endue_dictate(WAV, 1500, "ko"),
        Err(VoiceMiss::SignedOut)
    );
    assert_eq!(
        out.endue_speech("안녕하세요.", "ko", 0),
        Err(VoiceMiss::SignedOut)
    );

    let none = FakePlatform::start();
    let core = desk("voice-no-eris", &none, Some("token-1"));
    assert_eq!(
        core.endue_speech("안녕하세요.", "ko", 0),
        Err(VoiceMiss::Closed)
    );
    assert!(
        none.seen_at("POST", "/api/v1/ai/voice-listen/speech")
            .is_empty()
    );

    let bare = Core::new(roots(&home("voice-bare")));
    assert!(!bare.endue_voice_ready());
    assert_eq!(
        bare.endue_dictate(WAV, 1500, "ko"),
        Err(VoiceMiss::SignedOut)
    );
}
