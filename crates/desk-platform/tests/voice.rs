//! Eris's voice through endue AI (ADR 0515) against the in-process fake: a spoken turn's audio
//! goes to the dictation with the desk's surface and its words come back; one sentence goes to the
//! speech and its audio comes back. Nothing leaves 127.0.0.1.

use std::sync::Arc;

use desk_platform::fake::FakePlatform;
use desk_platform::{
    ErrorKind, MAX_DICTATION_BASE64, MAX_DICTATION_MS, MAX_SPEECH_CHARS, MIN_DICTATION_MS,
    Platform, PlatformError, Tokens, VoiceLang, VoiceRefusal, dictation_fits, speech_chars,
    speech_fits, voice_refusal, voice_unsupported,
};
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

/// A WAV as the page sends it (16 ms of silence): base64, which the desk passes through untouched.
const WAV: &str = "UklGRkQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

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
    // The voice endue AI read it in, as it names it.
    assert_eq!(speech.voice.as_deref(), Some("fake-voice"));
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
fn a_speech_says_which_voice_read_it_and_nothing_when_endue_ai_does_not() {
    let fake = FakePlatform::start();
    fake.state().speech_voice = Some("agent-voice-2".to_owned());
    let named = client(&fake)
        .speech("ag_eris", "알겠어요.", VoiceLang::Ko, 0)
        .unwrap();
    assert_eq!(named.voice.as_deref(), Some("agent-voice-2"));
    // An endue AI that names no voice (or an empty one) leaves it unknown.
    for unnamed in [None, Some(String::new())] {
        fake.state().speech_voice = unnamed;
        let speech = client(&fake)
            .speech("ag_eris", "알겠어요.", VoiceLang::Ko, 0)
            .unwrap();
        assert_eq!(speech.voice, None);
        assert_eq!(speech.format, "mp3");
    }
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
    assert!(!desk_platform::voice_unsupported(&err));
    let other = desk_platform::PlatformError::new(ErrorKind::Offline, "late");
    assert!(!desk_platform::voice_closed(&other));
    assert!(!desk_platform::voice_unsupported(&other));
}

#[test]
fn the_desks_six_languages_are_asked_for_by_their_codes() {
    let fake = FakePlatform::start();
    let client = client(&fake);
    for (lang, code) in [
        (VoiceLang::Ko, "ko"),
        (VoiceLang::En, "en"),
        (VoiceLang::Ja, "ja"),
        (VoiceLang::Zh, "zh"),
        (VoiceLang::Fr, "fr"),
        (VoiceLang::De, "de"),
    ] {
        assert_eq!(lang.code(), code);
        assert_eq!(VoiceLang::parse(code), Some(lang));
        client.speech("ag_eris", "Eris.", lang, 0).unwrap();
        let seen = fake.seen_at("POST", "/api/v1/ai/voice-listen/speech");
        assert_eq!(seen.last().unwrap().body["language"], json!(code));
    }
    for other in ["", "xx", "es", "JA", "zh-CN"] {
        assert_eq!(VoiceLang::parse(other), None, "{other}");
    }
}

#[test]
fn a_language_endue_ai_does_not_have_is_unsupported() {
    let fake = FakePlatform::start();
    let code = "VOICE_LISTEN_INVALID_INPUT";
    fake.state().fail_next(400, code, code);
    let err = client(&fake).dictate(WAV, 1200, VoiceLang::Ja).unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid);
    assert!(desk_platform::voice_unsupported(&err));
    assert!(!desk_platform::voice_closed(&err));
    // Any other refused value is not about the voice's language.
    fake.state().fail_next(400, "INVALID_BODY", "no");
    let other = client(&fake).dictate(WAV, 1200, VoiceLang::Ja).unwrap_err();
    assert!(!desk_platform::voice_unsupported(&other));
}

#[test]
fn a_sentence_is_counted_as_endue_ai_counts_it() {
    // Line breaks and tabs are one space, other control characters nothing, the ends trimmed.
    assert_eq!(speech_chars("  Hi.\r\n\tThere.\u{7}  "), "Hi. There.".len());
    assert_eq!(speech_chars("\n\t "), 0);
    // Counted in UTF-16 code units, as JavaScript counts: an emoji is two, a Hangul syllable one.
    assert_eq!(speech_chars("가나다"), 3);
    assert_eq!(speech_chars("\u{1F600}"), 2);
    assert!(speech_fits(&"가".repeat(MAX_SPEECH_CHARS)));
    assert!(!speech_fits(&"가".repeat(MAX_SPEECH_CHARS + 1)));
    assert!(!speech_fits(&"\u{1F600}".repeat(MAX_SPEECH_CHARS / 2 + 1)));
    assert!(speech_fits(&format!(
        "{}\n\n",
        "가".repeat(MAX_SPEECH_CHARS)
    )));
    assert!(!speech_fits(" \n "));
}

#[test]
fn the_fake_refuses_what_endue_ai_refuses() {
    let fake = FakePlatform::start();
    let platform = client(&fake);
    let long = "a".repeat(MAX_SPEECH_CHARS + 1);
    let err = platform
        .speech("ag_eris", &long, VoiceLang::Ko, 0)
        .unwrap_err();
    // It names the text, so the refusal says nothing of the language.
    assert_eq!(voice_refusal(&err), Some(VoiceRefusal::Value), "{err:?}");
    assert!(!voice_unsupported(&err));
    let err = platform.dictate(WAV, 19_000, VoiceLang::Ko).unwrap_err();
    assert_eq!(voice_refusal(&err), Some(VoiceRefusal::Value), "{err:?}");
    let err = platform
        .dictate("UklGRg==", 1_200, VoiceLang::Ko)
        .unwrap_err();
    assert_eq!(voice_refusal(&err), Some(VoiceRefusal::Value), "{err:?}");
    let fits = "a".repeat(MAX_SPEECH_CHARS);
    assert!(platform.speech("ag_eris", &fits, VoiceLang::Ko, 0).is_ok());
    assert!(dictation_fits(WAV, MIN_DICTATION_MS));
    assert!(!dictation_fits(WAV, MAX_DICTATION_MS + 1));
    assert!(!dictation_fits(
        &"A".repeat(MAX_DICTATION_BASE64 + 4),
        1_200
    ));
}

#[test]
fn a_refusal_rests_the_language_only_when_it_names_the_language_or_nothing() {
    let refused = |details: &str| {
        let body = format!(
            r#"{{"error":{{"code":"VOICE_LISTEN_INVALID_INPUT","message":"no"{details}}}}}"#
        );
        voice_refusal(&PlatformError::from_response(400, body.as_bytes()))
    };
    assert_eq!(
        refused(r#","details":{"field":"language"}"#),
        Some(VoiceRefusal::Language)
    );
    // endue AI before it named the field: read as the language, as the desk asks within limits.
    assert_eq!(refused(""), Some(VoiceRefusal::Language));
    assert_eq!(refused(r#","details":{}"#), Some(VoiceRefusal::Language));
    assert_eq!(
        refused(r#","details":{"field":null}"#),
        Some(VoiceRefusal::Language)
    );
    assert_eq!(
        refused(r#","details":"text""#),
        Some(VoiceRefusal::Language)
    );
    // The text, or any field the desk does not know, is that one call alone.
    for field in [
        r#""text""#,
        r#""seq""#,
        r#""LANGUAGE""#,
        "7",
        r#"["language"]"#,
    ] {
        let details = format!(r#","details":{{"field":{field}}}"#);
        assert_eq!(refused(&details), Some(VoiceRefusal::Value), "{field}");
    }
    let other = PlatformError::from_response(400, br#"{"error":{"code":"INVALID_BODY"}}"#);
    assert_eq!(voice_refusal(&other), None);
}
