//! Eris's voice through endue AI (ADR 0515) against the in-process fake: a spoken turn's audio
//! goes to the dictation with the desk's surface and its words come back; one sentence goes to the
//! speech and its audio comes back. Nothing leaves 127.0.0.1.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{ErrorKind, Platform, Tokens, VoiceLang};
use serde_json::json;

struct Token;

impl Tokens for Token {
    fn token(&self) -> Option<String> {
        Some("token-1".to_owned())
    }

    fn refresh(&self, _rejected: &str) -> Option<String> {
        None
    }
}

fn client(fake: &FakePlatform) -> Platform {
    Platform::new(fake.url(), Arc::new(Token)).unwrap()
}

/// A WAV as the page sends it: base64, which the desk passes through untouched.
const WAV: &str = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=";

#[test]
fn dictation_sends_the_desk_surface_and_reads_the_words() {
    let fake = FakePlatform::start();
    fake.state().voice_words = "볼륨 30으로 맞춰 줘".to_owned();
    let words = client(&fake).dictate(WAV, 1200, VoiceLang::Ko).unwrap();
    assert_eq!(words, "볼륨 30으로 맞춰 줘");
    let seen = fake.seen_at("POST", "/api/v1/ai/voice-listen/dictations");
    assert_eq!(seen.len(), 1);
    assert_eq!(seen[0].headers["authorization"], "Bearer token-1");
    let body = &seen[0].body;
    assert_eq!(body["surface"], json!("desk"));
    assert_eq!(body["language"], json!("ko"));
    assert_eq!(body["audio"]["format"], json!("wav"));
    assert_eq!(body["audio"]["duration_ms"], json!(1200));
    assert_eq!(body["audio"]["data"], json!(WAV));
}

#[test]
fn speech_reads_one_sentences_audio() {
    let fake = FakePlatform::start();
    let speech = client(&fake)
        .speech("ag_eris", "Good evening.", VoiceLang::En, 3)
        .unwrap();
    assert_eq!(speech.format, "mp3");
    // The fake's audio is the sentence itself, base64 as endue AI sends it.
    assert_eq!(speech.data, "R29vZCBldmVuaW5nLg==");
    let seen = fake.seen_at("POST", "/api/v1/ai/voice-listen/speech");
    assert_eq!(
        seen[0].body,
        json!({
            "agent_id": "ag_eris",
            "language": "en",
            "seq": 3,
            "kind": "reply",
            "text": "Good evening."
        })
    );
}

#[test]
fn a_closed_voice_is_unavailable() {
    let fake = FakePlatform::start();
    fake.state()
        .fail_next(503, "VOICE_LISTEN_UNAVAILABLE", "closed");
    let err = client(&fake)
        .speech("ag_eris", "안녕하세요.", VoiceLang::Ko, 0)
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Failed);
    assert!(desk_platform::voice_closed(&err));
    let other = desk_platform::PlatformError::new(ErrorKind::Offline, "late");
    assert!(!desk_platform::voice_closed(&other));
}
