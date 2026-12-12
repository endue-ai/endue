//! The person's voice (ADR 0613) over a fake speaker model: a line's "voice" is its first sample.
//! A voice is learned from up to five sayings kept as embeddings in the caller's own store, never
//! as audio; a check tells the learned voice from another and keeps nothing; a model of another
//! version has not learned it; forgetting clears it; each needs `audio:capture`.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{AppStatus, BridgeError, ErrorCode};
use desk_core::{Core, SpeakerError, SpeakerModel};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const HELLO: &str = "example.hello";
/// An app that never asked for the microphone.
const MUTE: &str = "example.mute";

/// One embedding per voice: voice `v` points along axis `v % 4`, a little off it.
struct FakeModel {
    version: Mutex<String>,
}

impl SpeakerModel for FakeModel {
    fn print(&self, pcm: &[i16], least_ms: usize) -> Result<(String, Vec<f32>), SpeakerError> {
        if pcm.len() < least_ms * 16 {
            return Err(SpeakerError::Short);
        }
        let voice = usize::from(pcm[0].unsigned_abs()) % 4;
        let mut print = [0.1f32; 4];
        print[voice] = 1.0;
        let norm = print.iter().map(|x| x * x).sum::<f32>().sqrt();
        let version = self.version.lock().unwrap().clone();
        Ok((version, print.iter().map(|x| x / norm).collect()))
    }

    fn threshold(&self) -> f32 {
        0.8
    }
}

fn line(voice: i16, ms: usize) -> String {
    let samples = vec![voice; 16 * ms];
    let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn mic() -> Value {
    json!({ "permission": "audio:capture" })
}

fn install(core: &Core, home: &Path, id: &str, permissions: Value) {
    let dir = home.join("apps").join(id);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    let manifest = json!({
        "id": id, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "surfaces": [{ "id": "main", "placement": "center" }],
        "permissions": permissions,
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
}

fn desk(tag: &str, model: Option<Arc<FakeModel>>) -> (Core, std::path::PathBuf) {
    let home = home(tag);
    let store = home.join("store.json");
    let mut core = Core::new(roots(&home)).with_store_file(store.clone());
    if let Some(model) = model {
        core = core.with_speaker(model);
    }
    install(&core, &home, HELLO, json!([mic()]));
    install(&core, &home, MUTE, json!([]));
    grant(&core, HELLO, mic());
    (core, store)
}

fn model() -> Arc<FakeModel> {
    Arc::new(FakeModel {
        version: Mutex::new("v1".to_owned()),
    })
}

fn learn(core: &Core, voice: i16) -> Result<Value, BridgeError> {
    call(
        core,
        HELLO,
        "audio.speaker.learn",
        json!({ "pcm": line(voice, 2_000), "scope": mic() }),
    )
}

fn check(core: &Core, voice: i16) -> Result<Value, BridgeError> {
    call(
        core,
        HELLO,
        "audio.speaker.check",
        json!({ "pcm": line(voice, 1_000), "scope": mic() }),
    )
}

#[test]
fn a_learned_voice_is_told_from_another_and_only_embeddings_are_kept() {
    let (core, store) = desk("speaker-learn", Some(model()));
    for n in 1..=5 {
        assert_eq!(learn(&core, 1).unwrap()["sayings"], n);
    }
    assert_eq!(
        learn(&core, 1).unwrap()["sayings"],
        5,
        "a sixth replaces the oldest"
    );
    let kept = fs::read_to_string(&store).unwrap();
    assert!(kept.contains("audio.speaker"), "{kept}");
    assert!(!kept.contains(&line(1, 2_000)[..64]), "the audio was kept");

    let same = check(&core, 1).unwrap();
    assert_eq!(same["same"], true, "{same}");
    assert!(same["score"].as_f64().unwrap() > 0.99);
    let other = check(&core, 2).unwrap();
    assert_eq!(other["same"], false, "{other}");
    assert!(other["score"].as_f64().unwrap() < 0.8);
    assert_eq!(
        fs::read_to_string(&store).unwrap(),
        kept,
        "a check keeps nothing"
    );

    call(
        &core,
        HELLO,
        "audio.speaker.forget",
        json!({ "scope": mic() }),
    )
    .unwrap();
    assert_eq!(check(&core, 1).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn nothing_is_checked_before_a_voice_is_learned_or_without_a_model() {
    let (core, _) = desk("speaker-unlearned", Some(model()));
    assert_eq!(check(&core, 1).unwrap_err().code, ErrorCode::NotFound);
    let short = call(
        &core,
        HELLO,
        "audio.speaker.learn",
        json!({ "pcm": line(1, 500), "scope": mic() }),
    );
    assert_eq!(
        short.unwrap_err().code,
        ErrorCode::InvalidParams,
        "too little speech"
    );

    let (bare, _) = desk("speaker-bare", None);
    assert_eq!(learn(&bare, 1).unwrap_err().code, ErrorCode::Unsupported);
    assert_eq!(check(&bare, 1).unwrap_err().code, ErrorCode::Unsupported);
}

#[test]
fn a_new_model_has_not_learned_the_voice() {
    let fake = model();
    let (core, _) = desk("speaker-version", Some(Arc::clone(&fake)));
    learn(&core, 1).unwrap();
    learn(&core, 1).unwrap();
    *fake.version.lock().unwrap() = "v2".to_owned();
    assert_eq!(check(&core, 1).unwrap_err().code, ErrorCode::NotFound);
    assert_eq!(
        learn(&core, 1).unwrap()["sayings"],
        1,
        "the old sayings are dropped"
    );
    assert_eq!(check(&core, 1).unwrap()["same"], true);
}

#[test]
fn learning_and_checking_need_the_microphone() {
    let (core, _) = desk("speaker-scope", Some(model()));
    for method in ["audio.speaker.learn", "audio.speaker.check"] {
        let params = json!({ "pcm": line(1, 2_000), "scope": mic() });
        let refused = call(&core, MUTE, method, params).unwrap_err();
        assert_eq!(
            refused.code,
            ErrorCode::PermissionDenied,
            "{method}: {refused:?}"
        );
    }
    let refused = call(
        &core,
        MUTE,
        "audio.speaker.forget",
        json!({ "scope": mic() }),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
}
