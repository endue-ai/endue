//! Acceptance tests of #1318 (ADR 0696) through voice.hear: a line near two of the person's words
//! is asked back, aloud (`say`) and on screen (a voice.list of the choices), and the answer is
//! taken in words; the pick is kept for that wording; "그건 X라고 해" teaches the word of the line
//! before, and the desk's next capture hears with it. What the person taught is kept as `Word`
//! lessons in the desk's memory.

// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::Arc;

use desk_core::Core;
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::speech::fake::FakeRecogniser;
use fake::*;
use serde_json::{Value, json};
use support::*;

fn hear(core: &Core, text: &str) -> Value {
    let params = json!({ "text": text, "final": true, "lang": "ko" });
    call(core, "desk", "voice.hear", params).unwrap()
}

fn set(core: &Core, key: &str, value: Value) {
    let params = json!({ "key": key, "value": value });
    call(core, "desk", "settings.set", params).unwrap();
}

#[test]
fn a_line_near_two_names_is_asked_back_aloud_and_the_answer_heard() {
    let (home, fake) = (home("voice-unsure-ask"), fake());
    let core = core(&home, &fake).with_memory_dir(home.join("memory"));
    let lists = core.events().subscribe_addressed();
    set(&core, "eris.words", json!(["Seed", "Sid"]));

    let asked = hear(&core, "시드한테 보고서 부탁해");
    assert_eq!(
        asked,
        json!({ "heard": "shown", "line": "Seed요, Sid요?", "mark": "asking",
            "mode": "command", "say": "Seed요, Sid요?" })
    );
    let listed = named(&lists, "voice.list");
    let choices = listed.first().expect("the choices are listed");
    assert_eq!(choices.data()["items"], json!(["Seed", "Sid"]));
    assert_eq!(
        choices.to,
        Some(vec!["desk".to_owned()]),
        "to the runtime alone"
    );

    let picked = hear(&core, "첫 번째요");
    assert_eq!(picked["heard"], "eris");
    assert_eq!(picked["text"], "Seed한테 보고서 부탁해");
    assert!(picked.get("say").is_none());

    // Kept for that wording: put right at once, with no question.
    let again = hear(&core, "시드한테 회의록 부탁해");
    assert_eq!(again["heard"], "eris");
    assert_eq!(again["text"], "Seed한테 회의록 부탁해");
}

#[test]
fn that_is_x_teaches_a_word_the_next_capture_hears_with() {
    let home = home("voice-unsure-meant");
    let fake = fake();
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: "fake:mic".to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let speech = Arc::new(FakeRecogniser::new());
    let core = core(&home, &fake)
        .with_memory_dir(home.join("memory"))
        .with_audio(input)
        .with_speech(speech.clone());
    grant(&core, "desk", json!({ "permission": "audio:capture" }));

    assert_eq!(hear(&core, "무즈 시안 보여 줘")["heard"], "eris");
    let noted = hear(&core, "그건 Muse라고 해");
    assert_eq!(noted["line"], "기억할게요: 무즈 → Muse");
    assert_eq!(noted["mark"], "done");
    let again = hear(&core, "무즈 시안 보여 줘");
    assert_eq!(
        again["text"], "Muse 시안 보여 줘",
        "put right before it is read"
    );

    let params = json!({ "scope": { "permission": "audio:capture" },
        "transcribe": { "lang": "ko" } });
    let started = call(&core, "desk", "audio.capture.start", params).unwrap();
    let words = speech.words();
    let heard_with = words.last().expect("the recogniser started");
    assert!(heard_with.contains(&"Muse".to_owned()), "{heard_with:?}");
    assert!(
        !heard_with.contains(&"무즈".to_owned()),
        "what was misheard is not a word"
    );
    let stop = json!({ "captureId": started["captureId"],
        "scope": { "permission": "audio:capture" } });
    call(&core, "desk", "audio.capture.stop", stop).unwrap();
}
