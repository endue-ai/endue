//! When the person's line has ended (ADR 0880) over a fake line-end model: a line whose last
//! sample is quiet has "ended". The check answers a likelihood from 0 to 1, keeps nothing, needs
//! `audio:capture`, is `unsupported` without a model, and never passes on a number that is none.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{AppStatus, BridgeError, ErrorCode};
use desk_core::{Core, TurnError, TurnModel};
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const HELLO: &str = "example.hello";
/// An app that never asked for the microphone.
const MUTE: &str = "example.mute";

/// Ended when the line's last sample is quiet; an answer it was told to give instead, if any.
struct FakeModel {
    heard: Mutex<Vec<usize>>,
    answer: Option<f32>,
    fails: bool,
}

impl TurnModel for FakeModel {
    fn ended(&self, pcm: &[i16]) -> Result<f32, TurnError> {
        self.heard.lock().unwrap().push(pcm.len());
        if self.fails {
            return Err(TurnError::Failed("the model failed".to_owned()));
        }
        let quiet = pcm.last().is_some_and(|s| s.unsigned_abs() < 100);
        Ok(self.answer.unwrap_or(if quiet { 0.97 } else { 0.03 }))
    }
}

fn model(answer: Option<f32>, fails: bool) -> Arc<FakeModel> {
    Arc::new(FakeModel {
        heard: Mutex::new(Vec::new()),
        answer,
        fails,
    })
}

fn line(loud: i16, last: i16, ms: usize) -> String {
    let mut samples = vec![loud; 16 * ms];
    if let Some(end) = samples.last_mut() {
        *end = last;
    }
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
        core = core.with_turn(model);
    }
    install(&core, &home, HELLO, json!([mic()]));
    install(&core, &home, MUTE, json!([]));
    grant(&core, HELLO, mic());
    (core, store)
}

fn check(core: &Core, caller: &str, pcm: String) -> Result<Value, BridgeError> {
    call(
        core,
        caller,
        "audio.turn.check",
        json!({ "pcm": pcm, "scope": mic() }),
    )
}

#[test]
fn a_line_is_heard_whole_and_its_likelihood_comes_back_with_nothing_kept() {
    let fake = model(None, false);
    let (core, store) = desk("turn-check", Some(Arc::clone(&fake)));
    let before = fs::read_to_string(&store).unwrap_or_default();
    let ended = check(&core, HELLO, line(9_000, 0, 1_500)).unwrap();
    assert!(ended["ended"].as_f64().unwrap() > 0.9, "{ended}");
    let going = check(&core, HELLO, line(9_000, 9_000, 1_500)).unwrap();
    assert!(going["ended"].as_f64().unwrap() < 0.1, "{going}");
    assert_eq!(
        *fake.heard.lock().unwrap(),
        [24_000, 24_000],
        "every sample, as sent"
    );
    assert_eq!(
        fs::read_to_string(&store).unwrap_or_default(),
        before,
        "a check keeps nothing"
    );
    // Ten seconds is the most a line may be; past it, or half a sample, is not a line.
    assert!(check(&core, HELLO, line(1, 0, 10_000)).is_ok());
    for bad in [
        line(1, 0, 10_001),
        "AQ==".to_owned(),
        "not base64!".to_owned(),
    ] {
        let refused = check(&core, HELLO, bad).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{refused:?}");
    }
}

#[test]
fn without_a_model_or_the_microphone_nothing_is_heard() {
    let (bare, _) = desk("turn-bare", None);
    let refused = check(&bare, HELLO, line(1, 0, 500)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported, "{refused:?}");

    let fake = model(None, false);
    let (core, _) = desk("turn-scope", Some(Arc::clone(&fake)));
    let refused = check(&core, MUTE, line(1, 0, 500)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
    assert!(
        fake.heard.lock().unwrap().is_empty(),
        "nothing reached the model"
    );
}

#[test]
fn an_answer_past_the_range_is_held_to_it_and_no_number_is_an_error() {
    for (answer, want) in [
        (1.5, Some(1.0)),
        (-0.2, Some(0.0)),
        (f32::NAN, None),
        (f32::INFINITY, None),
    ] {
        let (core, _) = desk("turn-range", Some(model(Some(answer), false)));
        let got = check(&core, HELLO, line(1, 0, 500));
        match want {
            Some(want) => assert_eq!(got.unwrap()["ended"].as_f64(), Some(want), "{answer}"),
            None => assert_eq!(got.unwrap_err().code, ErrorCode::Internal, "{answer}"),
        }
    }
    let (core, _) = desk("turn-fails", Some(model(None, true)));
    let failed = check(&core, HELLO, line(1, 0, 500)).unwrap_err();
    assert_eq!(
        (failed.code, failed.message.as_str()),
        (ErrorCode::Internal, "the model failed")
    );
}
