//! Whose voice cuts in over her (ADR 0879): with the person's voice learned and a speaker model on
//! this computer, a near voice the model tells is another's says a cut-in over her line and her
//! line plays on; the person's own voice still cuts her; without a voice learned, or with too
//! little of the near voice to tell, the cut is as before (ADR 0610). A voice that holds with no
//! word heard (ADR 0886) waits until the model can tell, and cuts only for the person's. Her voice is recorded and
//! played through a fake output into a room (`echo_room`); the words are a scripted recogniser's,
//! by frame; the model is a fake whose voice the test sets.

mod echo_room;
mod support;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_core::{Core, SpeakerError, SpeakerModel};
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::speech::fake::FakeRecogniser;
use echo_room::{FRAME, RATE, Scene, fake_mic, voice};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

/// The person starts this far into her line.
const PERSON_AT: usize = 3 * RATE;
/// Words a second and a half into their voice, and half a second into it.
const LATE: usize = PERSON_AT / FRAME + 75;
const EARLY: usize = PERSON_AT / FRAME + 25;
/// Words never heard: the line ends long before.
const NEVER: usize = 100_000;

/// A model that hears the person's voice, [1, 0], or another's, [0, 1], as the test says, from a
/// second of samples.
struct Voices {
    theirs: AtomicBool,
    prints: Mutex<usize>,
}

impl SpeakerModel for Voices {
    fn print(&self, pcm: &[i16], least_ms: usize) -> Result<(String, Vec<f32>), SpeakerError> {
        if pcm.len() < least_ms * 16 {
            return Err(SpeakerError::Short);
        }
        *self.prints.lock().unwrap() += 1;
        let print = match self.theirs.load(Ordering::SeqCst) {
            true => vec![1.0, 0.0],
            false => vec![0.0, 1.0],
        };
        Ok(("fake-1".to_owned(), print))
    }

    fn threshold(&self) -> f32 {
        0.4
    }
}

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

/// A desk whose recogniser hears `said` at frame `at`, with `model`; the person's voice learned
/// when `learned`.
fn scene(tag: &str, at: usize, said: &str, model: &Arc<Voices>, learned: bool) -> Scene {
    let input = Arc::new(fake_mic());
    let output = Arc::new(FakeOutput::new());
    let speech = FakeRecogniser::new()
        .with_script(&[(at, said)])
        .with_langs(&["ko", "en"]);
    let speaker: Arc<dyn SpeakerModel> = model.clone();
    let core = Core::new(roots(&home(tag)))
        .with_audio(input.clone())
        .with_speech(Arc::new(speech))
        .with_voice_out(output.clone())
        .with_speaker(speaker);
    grant(&core, "desk", scope());
    if learned {
        model.theirs.store(true, Ordering::SeqCst);
        let saying: Vec<u8> = vec![1000i16; RATE]
            .iter()
            .flat_map(|s| s.to_le_bytes())
            .collect();
        let pcm = base64::engine::general_purpose::STANDARD.encode(saying);
        for _ in 0..3 {
            let params = json!({ "pcm": pcm, "scope": scope() });
            call(&core, "desk", "audio.speaker.learn", params).unwrap();
        }
    }
    Scene::new(core, input, output, 150)
}

fn model(theirs: bool) -> Arc<Voices> {
    Arc::new(Voices {
        theirs: AtomicBool::new(theirs),
        prints: Mutex::new(0),
    })
}

/// Her 9.5 s line with the person speaking from `PERSON_AT`, on her turn ear: how it ended.
fn over_her(scene: &mut Scene) -> Value {
    over_her_at(scene).0
}

/// As `over_her`, and the frame it ended at.
fn over_her_at(scene: &mut Scene) -> (Value, usize) {
    let warm = start(scene, false);
    scene.say("en-say-work", "warm", None);
    scene.run(&warm, 3 * RATE / FRAME, &[], 0);
    call(
        &scene.core,
        "desk",
        "audio.capture.stop",
        json!({ "captureId": warm, "scope": scope() }),
    )
    .unwrap();
    let capture = start(scene, true);
    let mut around = vec![0.0; PERSON_AT];
    around.extend(voice("ko-speech", 0.5));
    scene.say("ko-fail-pendingApproval", "r1", None);
    for k in 0..11 * RATE / FRAME {
        let at = (k * FRAME).min(around.len());
        scene.step(&capture, &around[at..]);
        let played = scene.played_now();
        if let Some(e) = played.iter().find(|e| e["data"]["line"] == "r1") {
            return (e["data"].clone(), k);
        }
    }
    panic!("her line never ended");
}

fn start(scene: &Scene, words: bool) -> String {
    let mut params = json!({ "scope": scope(), "echo": true });
    if words {
        params["transcribe"] = json!({ "lang": "ko" });
    }
    let started = call(&scene.core, "desk", "audio.capture.start", params).unwrap();
    started["captureId"].as_str().unwrap().to_owned()
}

#[test]
fn another_voice_saying_a_cut_in_does_not_cut_her() {
    let voices = model(true);
    let mut other = scene("cut-voice-other", LATE, "아니 그거 말고", &voices, true);
    voices.theirs.store(false, Ordering::SeqCst);
    let ended = over_her(&mut other);
    assert_eq!(ended["reason"], "done", "another's voice cut her: {ended}");
    assert!(
        *voices.prints.lock().unwrap() >= 4,
        "the near voice was checked"
    );
}

#[test]
fn the_persons_own_voice_still_cuts_her() {
    for said in ["아니 그거 말고", "내일 일정 알려줘"] {
        let voices = model(true);
        let tag = format!("cut-voice-theirs-{}", said.len());
        let mut theirs = scene(&tag, LATE, said, &voices, true);
        let ended = over_her(&mut theirs);
        assert_eq!(ended["reason"], "cut", "{said}: {ended}");
    }
}

#[test]
fn without_a_voice_learned_or_enough_of_it_the_cut_is_as_before() {
    // No voice learned: the model is never asked.
    let voices = model(false);
    let mut unlearned = scene(
        "cut-voice-unlearned",
        LATE,
        "아니 그거 말고",
        &voices,
        false,
    );
    let ended = over_her(&mut unlearned);
    assert_eq!(ended["reason"], "cut", "{ended}");
    assert_eq!(*voices.prints.lock().unwrap(), 0);

    // Half a second of the near voice is too little to tell: it cuts her, whoever it is.
    let voices = model(true);
    let mut early = scene("cut-voice-early", EARLY, "아니 그거 말고", &voices, true);
    voices.theirs.store(false, Ordering::SeqCst);
    let ended = over_her(&mut early);
    assert_eq!(ended["reason"], "cut", "{ended}");
}

#[test]
fn a_held_voice_waits_until_the_model_can_tell_and_cuts_only_the_persons() {
    // The person's own voice and no word heard: it cuts her, once there is a second of it.
    let voices = model(true);
    let mut theirs = scene("cut-voice-held-theirs", NEVER, "응", &voices, true);
    let (ended, at) = over_her_at(&mut theirs);
    assert_eq!(ended["reason"], "cut", "{ended}");
    assert_eq!(ended["heard"], "");
    let into = (at - PERSON_AT / FRAME) * 20;
    assert!(
        into >= 1000,
        "cut {into} ms into the voice, before the model could tell"
    );

    // Another's voice held as long, no word heard: her line plays to its end.
    let voices = model(true);
    let mut other = scene("cut-voice-held-other", NEVER, "응", &voices, true);
    voices.theirs.store(false, Ordering::SeqCst);
    let (ended, _) = over_her_at(&mut other);
    assert_eq!(
        ended["reason"], "done",
        "another's held voice cut her: {ended}"
    );
}
