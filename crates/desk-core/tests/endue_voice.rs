//! Eris's voice through endue AI (ADR 0515) from the core, against the in-process fake platform:
//! a spoken turn's words come back; a sentence is spoken by her own agent, found once; every miss
//! is typed (signed out, closed, a language endue AI does not hear), so the page goes on with the
//! device's own words and her line as soul text (ADR 0827). Nothing leaves 127.0.0.1.

mod support;

use std::sync::Arc;

use desk_core::{Core, VoiceMiss};
use desk_platform::fake::FakePlatform;
use desk_platform::{Platform, Tokens};
use serde_json::json;
use support::*;

const WAV: &str = "UklGRkQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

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
    // Every sentence says which voice endue AI read it in, so her acks can be kept in it too.
    assert_eq!(first.voice.as_deref(), Some("fake-voice"));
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
    // Languages the desk does not have, and turns endue AI would not take, never leave the desk.
    for lang in ["xx", "es", "es-ES", ""] {
        assert_eq!(
            core.endue_dictate(WAV, 1500, lang),
            Err(VoiceMiss::Unsupported),
            "{lang}"
        );
        assert_eq!(
            core.endue_speech("Hola.", lang, 0),
            Err(VoiceMiss::Unsupported),
            "{lang}"
        );
    }
    // A turn or sentence outside endue AI's limits is the desk's own refusal, which tells nothing
    // of the language.
    for wav in ["", "UklGRg=="] {
        assert_eq!(core.endue_dictate(wav, 1500, "ja"), Err(VoiceMiss::Invalid));
    }
    assert_eq!(core.endue_dictate(WAV, 100, "ja"), Err(VoiceMiss::Invalid));
    assert_eq!(
        core.endue_dictate(WAV, 19_000, "ja"),
        Err(VoiceMiss::Invalid)
    );
    assert_eq!(core.endue_speech("  ", "ko", 0), Err(VoiceMiss::Invalid));
    let long = "가".repeat(1_001);
    let refused = core.endue_speech(&long, "ja", 0).unwrap_err();
    assert_eq!(refused, VoiceMiss::Invalid);
    assert_eq!(refused.reason(), "invalid");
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
fn every_desk_language_is_asked_for_and_endue_ai_may_say_it_has_none() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    fake.state().voice_words = "音量を三十にして".to_owned();
    let core = desk("voice-langs", &fake, Some("token-1"));
    // The day endue AI serves a language, its answer is heard and spoken as Korean's is.
    for (lang, asked) in [("ja", "ja"), ("zh-CN", "zh"), ("fr_FR", "fr"), ("DE", "de")] {
        assert_eq!(
            core.endue_dictate(WAV, 1500, lang).unwrap(),
            "音量を三十にして"
        );
        assert_eq!(core.endue_speech("Ja.", lang, 0).unwrap().format, "mp3");
        for path in ["dictations", "speech"] {
            let seen = fake.seen_at("POST", &format!("/api/v1/ai/voice-listen/{path}"));
            assert_eq!(seen.last().unwrap().body["language"], asked, "{path}");
        }
    }
    // Until then it refuses the value: a typed miss the page does not ask for again.
    let refused = "VOICE_LISTEN_INVALID_INPUT";
    fake.state().fail_next(400, refused, refused);
    let heard = core.endue_dictate(WAV, 1500, "ja").unwrap_err();
    assert_eq!(heard, VoiceMiss::Unsupported);
    assert_eq!(heard.reason(), "unsupported");
    fake.state().fail_next(400, refused, refused);
    assert_eq!(
        core.endue_speech("はい。", "ja", 0),
        Err(VoiceMiss::Unsupported)
    );
    // Another value endue AI refuses is a failure, as before.
    fake.state().fail_next(400, "INVALID_BODY", "no");
    let other = core.endue_speech("はい。", "ja", 0).unwrap_err();
    assert_eq!(other.reason(), "failed");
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

#[test]
fn a_sentence_longer_than_endue_ai_speaks_never_leaves_the_desk() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-long", &fake, Some("token-1"));
    // endue AI speaks 240 characters at once and answers 400 to more, the code it also answers
    // for a language it does not have: one long sentence must not read as "no Japanese".
    for (lang, unit) in [("ja", "あ"), ("ko", "가"), ("en", "a"), ("fr", "é")] {
        let refused = core.endue_speech(&unit.repeat(241), lang, 0).unwrap_err();
        assert_eq!(refused, VoiceMiss::Invalid, "{lang}");
        assert!(
            core.endue_speech(&unit.repeat(240), lang, 0).is_ok(),
            "{lang}"
        );
    }
    // Counted as endue AI counts: an emoji is two.
    assert_eq!(
        core.endue_speech(&"\u{1F600}".repeat(121), "en", 0),
        Err(VoiceMiss::Invalid)
    );
    assert!(core.endue_speech(&"\u{1F600}".repeat(120), "en", 0).is_ok());
    let spoken = fake.seen_at("POST", "/api/v1/ai/voice-listen/speech");
    assert_eq!(spoken.len(), 5, "only the sentences that fit were sent");
    assert!(
        spoken
            .iter()
            .all(|s| s.body["text"].as_str().unwrap().encode_utf16().count() <= 240)
    );
}

#[test]
fn endue_ai_naming_what_it_refused_rests_the_language_only_for_the_language() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-field", &fake, Some("token-1"));
    let refused = "VOICE_LISTEN_INVALID_INPUT";
    for (details, miss) in [
        (json!({ "field": "language" }), VoiceMiss::Unsupported),
        (json!({}), VoiceMiss::Unsupported),
        (json!({ "field": "text" }), VoiceMiss::Invalid),
        (json!({ "field": "voice" }), VoiceMiss::Invalid),
    ] {
        fake.state().fail_next_with(400, refused, details.clone());
        assert_eq!(
            core.endue_speech("はい。", "ja", 0),
            Err(miss.clone()),
            "{details}"
        );
        fake.state().fail_next_with(400, refused, details.clone());
        assert_eq!(core.endue_dictate(WAV, 1500, "ja"), Err(miss), "{details}");
    }
}

#[test]
fn warming_finds_her_agent_before_her_first_sentence_and_keeps_it() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-warm", &fake, Some("token-1"));
    core.endue_voice_warm();
    assert_eq!(fake.seen_at("GET", "/api/v1/ai/secretary").len(), 1);
    core.endue_voice_warm();
    for seq in 0..3 {
        assert!(core.endue_speech("네.", "ko", seq).is_ok());
    }
    // Found once for the ear opening twice and three sentences.
    assert_eq!(fake.seen_at("GET", "/api/v1/ai/secretary").len(), 1);
    assert_eq!(
        fake.seen_at("POST", "/api/v1/ai/voice-listen/speech").len(),
        3
    );
}

#[test]
fn warming_signed_out_asks_nothing() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    desk("voice-warm-out", &fake, None).endue_voice_warm();
    assert!(fake.seen().is_empty());
}

#[test]
fn sentences_asked_at_once_find_her_agent_once() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    fake.state().delay = Some(std::time::Duration::from_millis(150));
    let core = Arc::new(desk("voice-at-once", &fake, Some("token-1")));
    let asked: Vec<_> = (0..3)
        .map(|seq| {
            let core = Arc::clone(&core);
            std::thread::spawn(move || core.endue_speech("네.", "ko", seq).is_ok())
        })
        .collect();
    for one in asked {
        assert!(one.join().unwrap());
    }
    assert_eq!(fake.seen_at("GET", "/api/v1/ai/secretary").len(), 1);
}

#[test]
fn her_agent_is_found_again_once_endue_ai_says_it_is_gone() {
    let fake = FakePlatform::start();
    with_eris(&fake);
    let core = desk("voice-gone", &fake, Some("token-1"));
    assert!(core.endue_speech("네.", "ko", 0).is_ok());
    fake.state().fail_next(404, "AGENT_NOT_FOUND", "gone");
    assert!(core.endue_speech("네.", "ko", 1).is_err());
    assert!(core.endue_speech("네.", "ko", 2).is_ok());
    assert_eq!(fake.seen_at("GET", "/api/v1/ai/secretary").len(), 2);
}

#[test]
fn her_agent_found_on_one_endue_ai_is_not_used_on_another() {
    for tag in ["voice-one", "voice-two"] {
        let fake = FakePlatform::start();
        with_eris(&fake);
        let core = desk(tag, &fake, Some("token-1"));
        assert!(core.endue_speech("네.", "ko", 0).is_ok());
        // Each asks its own endue AI, even where a core made later sits where the first one was.
        assert_eq!(
            fake.seen_at("GET", "/api/v1/ai/secretary").len(),
            1,
            "{tag}"
        );
    }
}
