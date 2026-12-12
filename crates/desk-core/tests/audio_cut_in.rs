//! Cutting in over her (ADR 0610): while her line plays, a runtime capture with `echo` and words
//! ends it when a near voice's first words are a cut-in, and nothing else does: her own voice, music,
//! a far TV, a line that is not a cut-in, an app's capture, or a capture without echo or words. Her
//! voice is recorded and played through a fake output into a room (`echo_room`); the words are a
//! scripted recogniser's, by frame.

mod echo_room;
mod support;

use std::sync::Arc;

use desk_core::Core;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::speech::fake::FakeRecogniser;
use echo_room::{FRAME, RATE, Scene, Step, fake_mic, far_tv, music, rms, voice};
use serde_json::{Value, json};
use support::{call, grant, home, install_hello_declaring, roots};

/// The person starts this far into her line, and the recogniser gives their words 500 ms after.
const PERSON_AT: usize = 3 * RATE;
const WORDS_AT: usize = PERSON_AT / FRAME + 25;

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

fn scene(tag: &str, words: &[(usize, &str)], langs: &[&str]) -> Scene {
    let input = Arc::new(fake_mic());
    let output = Arc::new(FakeOutput::new());
    let speech = FakeRecogniser::new().with_script(words).with_langs(langs);
    let home = home(tag);
    let core = Core::new(roots(&home))
        .with_audio(input.clone())
        .with_speech(Arc::new(speech))
        .with_voice_out(output.clone());
    install_hello_declaring(&core, &home, json!([scope()]));
    grant(&core, "desk", scope());
    grant(&core, "example.hello", scope());
    Scene::new(core, input, output, 150)
}

fn ear(scene: &Scene, caller: &str, lang: &str, echo: bool, words: bool) -> String {
    let mut params = json!({ "scope": scope(), "echo": echo });
    if words {
        params["transcribe"] = json!({ "lang": lang });
    }
    let started = call(&scene.core, caller, "audio.capture.start", params).unwrap();
    started["captureId"].as_str().unwrap().to_owned()
}

/// The desk's one canceller hears a first line of hers, as it has by her second.
fn warm(scene: &mut Scene) {
    let capture = ear(scene, "desk", "en", true, false);
    scene.say("en-say-work", "warm", None);
    scene.run(&capture, 3 * RATE / FRAME, &[], 0);
    let stop = json!({ "captureId": capture, "scope": scope() });
    call(&scene.core, "desk", "audio.capture.stop", stop).unwrap();
}

/// Her 9.5 s line with `around` in the room from the start: the steps until 300 ms after it ended.
fn over_her(scene: &mut Scene, capture: &str, around: &[f32], text: Option<&str>) -> Vec<Step> {
    scene.say("ko-fail-pendingApproval", "r1", text);
    let mut steps = Vec::new();
    let mut ended_at = None;
    for k in 0..11 * RATE / FRAME {
        let at = (k * FRAME).min(around.len());
        steps.push(scene.step(capture, &around[at..]));
        if ended_at.is_none() && scene.played_now().iter().any(|e| e["data"]["line"] == "r1") {
            ended_at = Some(k);
        }
        if ended_at.is_some_and(|end| k >= end + 15) {
            break;
        }
    }
    steps
}

fn person(name: &str) -> Vec<f32> {
    let mut around = vec![0.0; PERSON_AT];
    around.extend(voice(name, 0.5));
    around
}

fn ended(scene: &mut Scene) -> Option<Value> {
    scene
        .played_now()
        .into_iter()
        .find(|e| e["data"]["line"] == "r1")
        .map(|e| e["data"].clone())
}

#[test]
fn a_cut_in_over_her_line_hushes_it_within_300_ms() {
    let cases = [
        ("ko", "잠깐 내일 일정 알려줘", "잠깐", "ko-speech"),
        ("ko", "아니 그거 말고", "아니", "ko-speech"),
        ("ko", "멈춰", "멈춰", "ko-speech"),
        ("en", "wait open my mail", "wait", "en-speech"),
        ("en", "no not that", "no", "en-speech"),
        ("en", "stop", "stop", "en-speech"),
        ("ja", "ちょっと待って", "ちょっと待って", "en-speech"),
        ("zh", "等一下", "等一下", "en-speech"),
        ("fr", "attends une seconde", "attends", "en-speech"),
        ("de", "nein nicht das", "nein", "en-speech"),
    ];
    for (lang, said, cut, who) in cases {
        let mut scene = scene(
            &format!("cut-{lang}-{cut}"),
            &[(WORDS_AT, said)],
            &[lang, "en"],
        );
        warm(&mut scene);
        let capture = ear(&scene, "desk", lang, true, true);
        let steps = over_her(&mut scene, &capture, &person(who), None);
        let data = ended(&mut scene).unwrap_or_else(|| panic!("{lang} {said:?} did not cut her"));
        assert_eq!(data["reason"], "cut", "{lang} {said:?}");
        assert_eq!(data["heard"], cut, "{lang} {said:?}");
        assert_eq!(data["captureId"], capture.as_str());
        // The words came with frame WORDS_AT; her sound is gone from the next pull on.
        let after: Vec<f32> = steps
            .iter()
            .skip(WORDS_AT + 1)
            .flat_map(|s| s.played.clone())
            .collect();
        let late = (WORDS_AT + 1..steps.len())
            .find(|&k| rms(&steps[k].played) == 0.0)
            .map(|k| (k - WORDS_AT) * 20);
        assert!(
            late.is_some_and(|ms| ms <= 300),
            "{lang} {said:?}: her sound stopped {late:?} ms after the words"
        );
        assert!(
            after.iter().skip(FRAME).all(|&x| x == 0.0),
            "{lang}: and stays stopped"
        );
    }
}

/// What the recogniser hears, and at which frame.
type Words<'a> = &'a [(usize, &'a str)];

#[test]
fn her_voice_music_and_a_far_tv_do_not_cut_her() {
    let len = 10 * RATE;
    let cases: [(&str, Vec<f32>, &str, Words); 3] = [
        ("her line alone", vec![], "ko", &[(WORDS_AT, "아니")]),
        ("music", music(len), "ko", &[]),
        ("a far TV", far_tv(len), "en", &[(WORDS_AT, "stop")]),
    ];
    for (what, around, lang, words) in cases {
        let mut scene = scene(
            &format!("no-cut-{lang}-{}", what.len()),
            words,
            &[lang, "en"],
        );
        warm(&mut scene);
        let capture = ear(&scene, "desk", lang, true, true);
        over_her(&mut scene, &capture, &around, None);
        let data = ended(&mut scene).unwrap_or_else(|| panic!("{what}: her line never ended"));
        assert_eq!(data["reason"], "done", "{what} cut her");
    }
}

#[test]
fn a_line_that_is_not_a_cut_in_does_not_cut_her() {
    // A near voice whose first words are no cut-in, or a cut-in her own line says.
    let lines = [
        ("내일 일정 알려줘", None),
        ("아니", Some("아니요, 그건 아직이에요.")),
    ];
    for (k, (said, text)) in lines.into_iter().enumerate() {
        let mut scene = scene(&format!("no-cut-line-{k}"), &[(WORDS_AT, said)], &["ko"]);
        warm(&mut scene);
        let capture = ear(&scene, "desk", "ko", true, true);
        over_her(&mut scene, &capture, &person("ko-speech"), text);
        assert_eq!(
            ended(&mut scene).unwrap()["reason"],
            "done",
            "{said:?} cut her"
        );
    }
    // An app's capture, a capture without echo, and one without words never cut her.
    for (k, (caller, echo, words)) in [
        ("example.hello", true, true),
        ("desk", false, true),
        ("desk", true, false),
    ]
    .into_iter()
    .enumerate()
    {
        let mut scene = scene(&format!("no-cut-ear-{k}"), &[(WORDS_AT, "잠깐")], &["ko"]);
        warm(&mut scene);
        let capture = ear(&scene, caller, "ko", echo, words);
        over_her(&mut scene, &capture, &person("ko-speech"), None);
        assert_eq!(
            ended(&mut scene).unwrap()["reason"],
            "done",
            "{caller} echo {echo} words {words}"
        );
    }
}
