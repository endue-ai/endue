//! Cutting in over her (ADR 0610, ADR 0757, ADR 0853): while her line plays, a runtime capture with
//! `echo` and words ends it when a near voice's first words are a cut-in, or when it says two words
//! of its own, and no words do otherwise: her own voice, music, a far TV, words that only say the
//! person listens, her latest lines' words however they were heard, an app's capture, or a capture
//! without echo or words. Her voice is recorded and played through a fake output into a room
//! (`echo_room`); the words are a scripted recogniser's, by frame. Words that must not cut her come
//! over a near sound too short to cut her by itself (ADR 0886, `audio_cut_held.rs`).

mod echo_room;
mod support;

use std::sync::Arc;

use desk_core::Core;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::speech::fake::FakeRecogniser;
use echo_room::{FRAME, RATE, Scene, Step, fake_mic, far_tv, music, rms, short_voice, voice};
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

/// A near sound of the person's too short to cut her by itself (ADR 0886): 300 ms from
/// `PERSON_AT`, as a "응" is, while the recogniser gives the words the test names.
fn short(name: &str) -> Vec<f32> {
    short_voice(name, 0.5, 300, PERSON_AT)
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
        stopped_in_time(&steps, said);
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
    let cases: [(&str, Vec<f32>, &str, Words); 5] = [
        ("her line alone", vec![], "ko", &[(WORDS_AT, "아니")]),
        (
            "her line misheard",
            vec![],
            "ko",
            &[(WORDS_AT, "내일 일정 알려줘")],
        ),
        ("music", music(len), "ko", &[]),
        ("a far TV", far_tv(len), "en", &[(WORDS_AT, "stop")]),
        (
            "a far TV talking",
            far_tv(len),
            "en",
            &[(WORDS_AT, "and now the weather")],
        ),
    ];
    for (what, around, lang, words) in cases {
        let mut scene = scene(
            &format!("no-cut-{lang}-{}", what.replace(' ', "-")),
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

/// Her sound stopped within 300 ms of the words, and stays stopped.
fn stopped_in_time(steps: &[Step], what: &str) {
    let late = (WORDS_AT + 1..steps.len())
        .find(|&k| rms(&steps[k].played) == 0.0)
        .map(|k| (k - WORDS_AT) * 20);
    assert!(
        late.is_some_and(|ms| ms <= 300),
        "{what}: her sound stopped {late:?} ms after the words"
    );
}

#[test]
fn a_line_of_the_persons_own_cuts_her_and_is_kept_whole() {
    let cases = [
        ("ko", "내일 일정 알려줘", "ko-speech"),
        ("ko", "응 오늘 날씨는 어때", "ko-speech"),
        ("en", "what is the weather today", "en-speech"),
        ("ja", "今日の天気を教えて", "en-speech"),
        ("zh", "明天的天气怎么样", "en-speech"),
        ("fr", "quel temps fait il", "en-speech"),
        ("de", "wie spät ist es", "en-speech"),
    ];
    for (lang, said, who) in cases {
        let mut scene = scene(
            &format!("own-{lang}-{}", said.len()),
            &[(WORDS_AT, said)],
            &[lang, "en"],
        );
        warm(&mut scene);
        let capture = ear(&scene, "desk", lang, true, true);
        let steps = over_her(&mut scene, &capture, &person(who), None);
        let data = ended(&mut scene).unwrap_or_else(|| panic!("{lang} {said:?} did not cut her"));
        assert_eq!(data["reason"], "cut", "{lang} {said:?}");
        // Nothing came before the person's words: all of them are their next line.
        assert_eq!(data["heard"], "", "{lang} {said:?}");
        assert_eq!(data["captureId"], capture.as_str());
        stopped_in_time(&steps, said);
    }
}

/// One of her lines, as the turn whose "하고 있어요" she once answered said it.
const CODEX_LINE: &str =
    "CPU 사용량을 실시간 그래프로 보여주는 작업을 진행하고 있고, 아직 완료 결과는 나오지 않았어요.";

#[test]
fn listening_words_and_her_own_words_do_not_cut_her() {
    let lines = [
        ("ko", "응 그래", None),
        ("ko", "고마워", None),
        ("en", "yeah okay", None),
        ("ko", "오늘 날씨는", Some("오늘 날씨는 맑아요.")),
        ("ko", "아니", Some("아니요, 그건 아직이에요.")),
        ("en", "the meeting", Some("The meeting is at noon.")),
        // What was left of her voice, its ending heard otherwise or spaced otherwise.
        ("ko", "하고 있어요", Some(CODEX_LINE)),
        ("ko", "진행 하고 있고", Some(CODEX_LINE)),
    ];
    for (k, (lang, said, text)) in lines.into_iter().enumerate() {
        let who = if lang == "ko" {
            "ko-speech"
        } else {
            "en-speech"
        };
        let mut scene = scene(&format!("no-cut-line-{k}"), &[(WORDS_AT, said)], &[lang]);
        warm(&mut scene);
        let capture = ear(&scene, "desk", lang, true, true);
        over_her(&mut scene, &capture, &short(who), text);
        assert_eq!(
            ended(&mut scene).unwrap()["reason"],
            "done",
            "{said:?} cut her"
        );
    }
}

#[test]
fn only_the_runtimes_echo_ear_with_words_cuts_her() {
    // An app's capture, a capture without echo, and one without words never cut her.
    for (k, (caller, echo, words)) in [
        ("example.hello", true, true),
        ("desk", false, true),
        ("desk", true, false),
    ]
    .into_iter()
    .enumerate()
    {
        let mut scene = scene(
            &format!("no-cut-ear-{k}"),
            &[(WORDS_AT, "잠깐 내일 일정")],
            &["ko"],
        );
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

/// Her reply goes sentence by sentence, each its own line: `CODEX_LINE` for 3.5 s with a short near
/// sound at 3 s (too short to cut her by itself, ADR 0886), then the next line, and `said` heard
/// 300 ms into it. How the next line ended, if it did.
fn over_two_lines(tag: &str, said: &str) -> Option<Value> {
    let (first, near) = (175, 150);
    let mut scene = scene(tag, &[(first + 15, said)], &["ko"]);
    warm(&mut scene);
    let capture = ear(&scene, "desk", "ko", true, true);
    let around = short_voice("ko-speech", 0.5, 300, near * FRAME);
    scene.say("ko-fail-pendingApproval", "r0", Some(CODEX_LINE));
    scene.run(&capture, first, &around, 0);
    scene.say(
        "ko-fail-pendingApproval",
        "r1",
        Some("결과가 나오면 알려 드릴게요."),
    );
    scene.run(&capture, 30, &around, first * FRAME);
    ended(&mut scene)
}

#[test]
fn the_words_of_her_line_before_heard_late_do_not_cut_the_next() {
    // The recogniser gives the words left of the line before after the next began.
    let late = over_two_lines("late-words", "진행하고 있고 아직");
    assert!(late.is_none(), "her late words cut her next line: {late:?}");
    // The person's own words over the same lines still cut her.
    let own = over_two_lines("late-own", "내일 일정 알려줘");
    assert_eq!(
        own.expect("the person's words did not cut her")["reason"],
        "cut"
    );
}
