//! Cutting in on the voice alone (ADR 0886): while her line plays, the person's voice that holds
//! 400 ms past her own ends it before any word of theirs is heard, and leaves no word out of their
//! next line. Her own voice, coughs, keys typed near the microphone, a short "응", music and a far
//! TV do not. Each decision is in the desk's log as counts and a reason, never a word. Synthetic
//! sounds and recorded voices over her recorded line in the echo room (`echo_room`); the
//! recogniser hears nothing.

mod echo_room;
mod support;

use std::sync::Arc;

use desk_core::Core;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::speech::fake::FakeRecogniser;
use echo_room::{
    FRAME, RATE, Scene, Step, coughs, db, fake_mic, far_tv, keys, music, rms, short_voice, voice,
};
use serde_json::{Value, json};
use support::{call, grant, home, install_hello_declaring, roots};

/// The person starts this far into her 9.5 s line.
const PERSON_AT: usize = 3 * RATE;

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

fn scene(tag: &str, lang: &str) -> Scene {
    let input = Arc::new(fake_mic());
    let output = Arc::new(FakeOutput::new());
    let speech = FakeRecogniser::new().with_script(&[]).with_langs(&[lang]);
    let home = home(tag);
    let core = Core::new(roots(&home))
        .with_audio(input.clone())
        .with_speech(Arc::new(speech))
        .with_voice_out(output.clone());
    install_hello_declaring(&core, &home, json!([scope()]));
    grant(&core, "desk", scope());
    Scene::new(core, input, output, 150)
}

fn ear(scene: &Scene, lang: &str) -> String {
    let params = json!({ "scope": scope(), "echo": true, "transcribe": { "lang": lang } });
    let started = call(&scene.core, "desk", "audio.capture.start", params).unwrap();
    started["captureId"].as_str().unwrap().to_owned()
}

/// The desk's one canceller hears a first line of hers, as it has by her second.
fn warm(scene: &mut Scene) {
    let params = json!({ "scope": scope(), "echo": true });
    let started = call(&scene.core, "desk", "audio.capture.start", params).unwrap();
    let capture = started["captureId"].as_str().unwrap().to_owned();
    scene.say("en-say-work", "warm", None);
    scene.run(&capture, 3 * RATE / FRAME, &[], 0);
    let stop = json!({ "captureId": capture, "scope": scope() });
    call(&scene.core, "desk", "audio.capture.stop", stop).unwrap();
}

/// Her 9.5 s line with `around` in the room from its start: the steps until 300 ms after it ended.
fn over_her(scene: &mut Scene, capture: &str, around: &[f32]) -> Vec<Step> {
    over_her_saying(scene, capture, around, None)
}

/// As `over_her`, her line's words given.
fn over_her_saying(
    scene: &mut Scene,
    capture: &str,
    around: &[f32],
    text: Option<&str>,
) -> Vec<Step> {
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

fn ended(scene: &mut Scene) -> Option<Value> {
    scene
        .played_now()
        .into_iter()
        .find(|e| e["data"]["line"] == "r1")
        .map(|e| e["data"].clone())
}

/// The person's voice from `PERSON_AT` on, and the frame it first speaks near.
fn person(name: &str) -> (Vec<f32>, usize) {
    let said = voice(name, 0.5);
    let first = said.chunks(FRAME).position(|f| db(rms(f)) > -35.0).unwrap();
    let mut around = vec![0.0; PERSON_AT];
    around.extend(said);
    (around, PERSON_AT / FRAME + first)
}

#[test]
fn the_persons_voice_cuts_her_once_it_holds_before_any_word() {
    for (lang, who) in [("ko", "ko-speech"), ("en", "en-speech")] {
        let mut scene = scene(&format!("held-{who}"), lang);
        warm(&mut scene);
        let capture = ear(&scene, lang);
        let (around, began) = person(who);
        let steps = over_her(&mut scene, &capture, &around);
        let data = ended(&mut scene).unwrap_or_else(|| panic!("{who}: her line never ended"));
        assert_eq!(data["reason"], "cut", "{who} did not cut her");
        assert_eq!(data["heard"], "", "{who}: no word to leave out");
        // Her sound went quiet 400 ms after the voice began, and a little more: never before.
        let quiet = (began..steps.len())
            .find(|&k| rms(&steps[k].played) == 0.0)
            .map(|k| (k - began) * 20);
        assert!(
            quiet.is_some_and(|ms| (400..=700).contains(&ms)),
            "{who}: her sound stopped {quiet:?} ms after the voice began"
        );
    }
}

#[test]
fn her_voice_coughs_keys_and_a_short_sound_do_not_cut_her() {
    let len = 10 * RATE;
    let cases: [(&str, Vec<f32>); 7] = [
        ("her line alone", vec![]),
        ("coughs", coughs(len, PERSON_AT)),
        ("keys typed", keys(len, PERSON_AT)),
        ("a short 응", short_voice("ko-speech", 0.5, 300, PERSON_AT)),
        ("coughs and keys", {
            let (c, k) = (coughs(len, PERSON_AT), keys(len, PERSON_AT));
            c.iter().zip(&k).map(|(a, b)| a + b).collect()
        }),
        ("music", music(len)),
        ("a far TV", far_tv(len)),
    ];
    for (what, around) in cases {
        let mut scene = scene(&format!("held-no-{}", what.replace(' ', "-")), "ko");
        warm(&mut scene);
        let capture = ear(&scene, "ko");
        over_her(&mut scene, &capture, &around);
        let data = ended(&mut scene).unwrap_or_else(|| panic!("{what}: her line never ended"));
        assert_eq!(data["reason"], "done", "{what} cut her");
    }
}

#[test]
fn her_first_line_does_not_cut_itself_before_the_canceller_learned_the_room() {
    let mut scene = scene("held-cold", "ko");
    let capture = ear(&scene, "ko");
    over_her(&mut scene, &capture, &[]);
    let data = ended(&mut scene).expect("her line never ended");
    assert_eq!(data["reason"], "done", "her own voice cut her");
}

#[test]
fn the_cut_is_in_the_log_as_counts_and_a_reason_only() {
    let mut scene = scene("held-log", "ko");
    scene.core.start_connectors();
    warm(&mut scene);
    let capture = ear(&scene, "ko");
    let (around, _) = person("ko-speech");
    let said = "승인을 기다리는 일이 있어서 아직 끝내지 못했어요";
    over_her_saying(&mut scene, &capture, &around, Some(said));
    assert_eq!(ended(&mut scene).unwrap()["reason"], "cut");
    grant(&scene.core, "desk", json!({ "permission": "log:read" }));
    let params = json!({ "channel": "audio", "scope": { "permission": "log:read" } });
    let tail = call(&scene.core, "desk", "log.tail", params).unwrap();
    let cuts: Vec<&Value> = (tail["entries"].as_array().unwrap().iter())
        .filter(|e| {
            e["message"]
                .as_str()
                .is_some_and(|m| m.starts_with("cut-in:"))
        })
        .collect();
    assert_eq!(cuts.len(), 1, "{tail}");
    assert_eq!(cuts[0]["level"], "debug");
    assert_eq!(cuts[0]["message"], "cut-in: cut her (voice held)");
    let fields = &cuts[0]["fields"];
    assert_eq!(fields["gate"], true);
    assert_eq!(fields["personWords"], 0);
    assert_eq!(fields["cut"], true);
    assert_eq!(fields["reason"], "voice held");
    assert_eq!(fields["herWords"], 7, "{fields}");
    assert_eq!(
        fields.as_object().unwrap().len(),
        5,
        "counts, flags and a reason only"
    );
    assert!(!tail.to_string().contains("승인"), "never her words");
}
