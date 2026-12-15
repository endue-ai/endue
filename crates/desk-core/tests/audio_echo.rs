//! Her voice through the desk (ADR 0610): audio.play and audio.hush are the runtime's alone, a line
//! ends once with audio.played, and a capture with `echo` hears the person and not her, over her
//! recorded voice played through a fake output and heard back through a room (`echo_room`).

mod echo_room;
mod support;

use std::sync::Arc;

use base64::Engine as _;
use desk_bridge::ErrorCode;
use desk_core::Core;
use desk_sys::audio::fake_out::FakeOutput;
use echo_room::{FRAME, RATE, Scene, db, fake_mic, play, rms, voice};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const HELLO: &str = "example.hello";

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

fn tone(seconds: f32) -> String {
    let samples: Vec<u8> = (0..(seconds * RATE as f32) as usize)
        .map(|i| ((i as f32 * 0.05).sin() * 8000.0) as i16)
        .flat_map(|s| s.to_le_bytes())
        .collect();
    base64::engine::general_purpose::STANDARD.encode(samples)
}

fn piece(line: &str, seconds: f32, last: bool) -> Value {
    json!({ "line": line, "pcm": tone(seconds), "sampleRate": RATE, "last": last })
}

fn scene(tag: &str, output: bool) -> Scene {
    let input = Arc::new(fake_mic());
    let out = Arc::new(FakeOutput::new());
    let mut core = Core::new(roots(&home(tag))).with_audio(input.clone());
    if output {
        core = core.with_voice_out(out.clone());
    }
    grant(&core, "desk", scope());
    Scene::new(core, input, out, 150)
}

fn start(scene: &Scene, echo: bool) -> (String, Option<bool>) {
    let params = json!({ "scope": scope(), "echo": echo });
    let started = call(&scene.core, "desk", "audio.capture.start", params).unwrap();
    let id = started["captureId"].as_str().unwrap().to_owned();
    (id, started["echo"].as_bool())
}

#[test]
fn only_the_runtime_plays_her_voice() {
    let mut scene = scene("echo-runtime", true);
    for (method, params) in [
        ("audio.play", piece("r1", 0.2, true)),
        ("audio.hush", json!({})),
    ] {
        let refused = call(&scene.core, HELLO, method, params).unwrap_err();
        assert_eq!(
            refused.code,
            ErrorCode::PermissionDenied,
            "{method} from an app"
        );
    }
    play(&scene.core, piece("r1", 0.2, true)).unwrap();
    let played = scene.output.advance(RATE / 2);
    assert!(
        rms(&played[..RATE / 5]) > 0.1,
        "the line plays through the output"
    );
    let ended = scene.played(1);
    assert_eq!(
        ended,
        [json!({ "event": "audio.played", "data": { "line": "r1", "reason": "done" } })]
    );
    scene.output.advance(RATE / 2);
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert_eq!(scene.played_now().len(), 1, "a line ends once");

    let quiet = self::scene("echo-no-output", false);
    let refused = play(&quiet.core, piece("r1", 0.2, true)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported, "no output, no voice");
}

#[test]
fn a_new_line_or_a_hush_ends_the_one_playing() {
    let mut scene = scene("echo-hush", true);
    play(&scene.core, piece("r1", 1.0, false)).unwrap();
    scene.output.advance(FRAME);
    play(&scene.core, piece("r2", 1.0, false)).unwrap();
    let ended = scene.played(1);
    assert_eq!(
        ended[0]["data"],
        json!({ "line": "r1", "reason": "hushed" })
    );
    assert!(
        rms(&scene.output.advance(FRAME)) > 0.1,
        "the new line plays"
    );
    call(&scene.core, "desk", "audio.hush", json!({})).unwrap();
    let ended = scene.played(2);
    assert_eq!(
        ended[1]["data"],
        json!({ "line": "r2", "reason": "hushed" })
    );
    assert_eq!(
        rms(&scene.output.advance(FRAME)),
        0.0,
        "a hush stops her sound at once"
    );
}

/// A voice that streams its pieces (ADR 0759) can send one after her line was hushed or cut.
#[test]
fn a_late_piece_of_a_line_that_ended_does_not_start_it_again() {
    let mut scene = scene("echo-late", true);
    play(&scene.core, piece("r1", 1.0, false)).unwrap();
    scene.output.advance(FRAME);
    play(&scene.core, piece("r2", 1.0, false)).unwrap();
    scene.output.advance(FRAME);
    call(&scene.core, "desk", "audio.hush", json!({})).unwrap();
    assert_eq!(scene.played(2).len(), 2);
    for late in ["r1", "r2"] {
        play(&scene.core, piece(late, 0.5, false)).unwrap();
        assert_eq!(rms(&scene.output.advance(FRAME)), 0.0, "{late} came back");
    }
    play(&scene.core, piece("r3", 0.5, true)).unwrap();
    assert!(rms(&scene.output.advance(FRAME)) > 0.1, "a new line plays");
    scene.output.advance(RATE);
    let ended = scene.played(3);
    assert_eq!(ended[2]["data"], json!({ "line": "r3", "reason": "done" }));
    assert_eq!(scene.played_now().len(), 3, "a late piece ended nothing");
}

#[test]
fn an_echo_capture_hears_the_person_and_not_her() {
    let quiet = scene("echo-none", false);
    assert_eq!(
        start(&quiet, true).1,
        Some(false),
        "no output: her voice is not taken out"
    );
    assert_eq!(start(&quiet, false).1, Some(false));

    let mut scene = scene("echo-capture", true);
    let (capture, echo) = start(&scene, true);
    assert_eq!(echo, Some(true));
    scene.say("ko-fail-pendingApproval", "r1", None);
    let start_at = 4 * RATE;
    let person = voice("ko-speech", 0.5);
    let mut around = vec![0.0; start_at];
    around.extend(&person);
    let steps = scene.run(&capture, around.len() / FRAME, &around, 0);
    let frames: Vec<f32> = steps
        .iter()
        .flat_map(|s| s.frame.iter().map(|&x| f32::from(x) / 32768.0))
        .collect();
    let mic: Vec<f32> = steps.iter().flat_map(|s| s.mic.clone()).collect();
    let alone = RATE / 2..start_at;
    let (said, left) = (db(rms(&mic[alone.clone()])), db(rms(&frames[alone])));
    assert!(
        said - left >= 25.0,
        "her voice: {said:.1} dB at the microphone, {left:.1} dB left"
    );
    let theirs = start_at..around.len();
    let (spoken, kept) = (db(rms(&around[theirs.clone()])), db(rms(&frames[theirs])));
    assert!(
        (spoken - kept).abs() <= 8.0,
        "the person: {spoken:.1} dB said, {kept:.1} dB kept"
    );

    let (plain, echo) = start(&scene, false);
    assert_eq!(echo, Some(false));
    let step = scene.step(&plain, &[0.25; FRAME]);
    assert!(
        step.frame
            .iter()
            .zip(&step.mic)
            .all(|(&f, &m)| (f32::from(f) / 32768.0 - m).abs() < 1e-3),
        "without echo the frames are the microphone's"
    );
}
