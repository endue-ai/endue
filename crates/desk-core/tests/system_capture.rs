//! A part of the screen and a short recording (ADR 0900): a region goes to the clipboard or a new
//! file in whole points; a recording is a new movie in the person's Movies, named by its time. An
//! agent's recording waits for the person unless their own line asked for one; a screenshot waits
//! for nobody. Everything runs on desk-sys's `FakeSystem`.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use desk_sys::system::fake::FakeSystem;
use desk_sys::system::{Act, Area, Film, Shot};
use serde_json::{Value, json};
use support::*;

const APP: &str = "example.system";
const MIRA: &str = "agent:mira";

fn display() -> Value {
    json!({ "permission": "system:control", "groups": ["display"] })
}

fn core(home: &Path, system: &Arc<FakeSystem>) -> Core {
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(init)
        .with_system(Arc::clone(system) as _);
    grant(&core, "desk", manage());
    for who in [APP, MIRA] {
        grant(&core, who, display());
    }
    core
}

fn act(core: &Core, who: &str, mut params: Value) -> Result<Value, BridgeError> {
    params["scope"] = display();
    call(core, who, "system.act", params)
}

fn region(x: f64, width: f64) -> Value {
    json!({ "x": x, "y": 40.2, "width": width, "height": 200.0 })
}

#[test]
fn a_region_goes_where_a_screenshot_goes_in_whole_points() {
    let (home, system) = (home("capture-region"), Arc::new(FakeSystem::new()));
    let core = core(&home, &system);
    let shot = |to: Option<&str>, region: Value| {
        let mut params = json!({ "act": "screenshot", "region": region });
        if let Some(to) = to {
            params["to"] = json!(to);
        }
        act(&core, APP, params)
    };
    shot(None, region(-1200.5, 300.0)).unwrap();
    shot(Some("~/부분.png"), region(10.0, 20.0)).unwrap();
    let area = |x, width| Area {
        x,
        y: 40,
        width,
        height: 201,
    };
    assert_eq!(
        system.acts(),
        [
            Act::Region(area(-1201, 301), Shot::Clipboard),
            Act::Region(area(10, 20), Shot::File(home.join("부분.png"))),
        ]
    );
    for (odd, why) in [
        (json!({ "act": "screenshot", "seconds": 3 }), "seconds"),
        (
            json!({ "act": "lock", "region": region(1.0, 2.0) }),
            "a region",
        ),
        (json!({ "act": "sleep-display", "seconds": 3 }), "seconds"),
        (
            json!({ "act": "screenshot", "region": region(1.0, 2.0), "to": "a.png" }),
            "relative",
        ),
    ] {
        let refused = act(&core, APP, odd).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{why}");
    }
    assert_eq!(system.acts().len(), 2);
}

#[test]
fn a_recording_is_a_new_movie_named_by_its_time() {
    let (home, system) = (home("capture-record"), Arc::new(FakeSystem::new()));
    let core = core(&home, &system);
    let done = act(&core, APP, json!({ "act": "record" })).unwrap();
    let file = done["file"].as_str().unwrap();
    let movies = home.join("Movies");
    assert_eq!(Path::new(file).parent(), Some(movies.as_path()));
    assert!(movies.is_dir(), "the folder is made");
    assert!(file.ends_with(".mov") && !file[movies.to_string_lossy().len()..].contains(':'));
    let Some(Act::Record(Film {
        to, seconds, area, ..
    })) = system.acts().first().cloned()
    else {
        panic!("a recording: {:?}", system.acts());
    };
    assert_eq!((to.to_str(), seconds, area), (Some(file), 5, None));

    let there = home.join("있던 것.mov");
    fs::write(&there, "x").unwrap();
    for (params, code) in [
        (json!({ "to": "~/있던 것.mov" }), ErrorCode::AlreadyExists),
        (json!({ "to": "~/a.png" }), ErrorCode::InvalidParams),
        (json!({ "to": "clipboard" }), ErrorCode::InvalidParams),
        (
            json!({ "region": region(0.0, 0.0) }),
            ErrorCode::InvalidParams,
        ),
    ] {
        let mut params = params;
        params["act"] = json!("record");
        assert_eq!(
            act(&core, APP, params.clone()).unwrap_err().code,
            code,
            "{params}"
        );
    }
    let part =
        json!({ "act": "record", "to": "~/b.mov", "seconds": 15, "region": region(0.0, 9.0) });
    assert_eq!(
        act(&core, APP, part).unwrap()["file"],
        json!(home.join("b.mov"))
    );
}

#[test]
fn an_agents_recording_waits_for_the_person_and_its_screenshot_does_not() {
    let (home, system) = (home("capture-agent"), Arc::new(FakeSystem::new()));
    let core = core(&home, &system);
    let deliveries = core.events().subscribe_addressed();
    act(&core, MIRA, json!({ "act": "screenshot" })).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty());
    let record = || act(&core, MIRA, json!({ "act": "record", "seconds": 1 }));
    let (approval, refused) = held(&core, &deliveries, "deny", record);
    assert_eq!(approval.data()["action"], "system.act");
    assert_eq!(approval.data()["target"], "record");
    assert_eq!(approval.data()["risk"], "record");
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(system.acts().len(), 1, "nothing was recorded");
    let (_, done) = held(&core, &deliveries, "once", record);
    assert!(done.unwrap()["file"].is_string());
}
