//! computer.point (ADR 0635): Eris shows where something is. A caller holding computer:see asks
//! for a ring round a frame, and the runtime is told to draw it with its one-line caption for a few
//! seconds; nothing reaches the computer. What cannot be drawn is refused. A teaching mark stays,
//! numbered by its step, until computer.point.clear (ADR 0787).

use desk_bridge::ErrorCode;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

fn point(params: Value) -> Value {
    let mut params = params;
    params["scope"] = see(None);
    params
}

#[test]
fn computer_point_tells_the_runtime_where_to_ring() {
    let (home, fake) = (home("computer-point"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, see(None));
    let deliveries = core.events().subscribe_addressed();
    let frame = json!({ "x": 812.0, "y": 64.0, "width": 72.0, "height": 28.0 });
    let answer = call(
        &core,
        APP,
        "computer.point",
        point(json!({ "frame": frame, "caption": "  Save is here\nand more  " })),
    )
    .expect("pointed");
    assert_eq!(answer, json!({ "seconds": 4 }), "four seconds by default");
    let seen = named(&deliveries, "computer.point");
    assert_eq!(seen.len(), 1, "one ring: {seen:?}");
    assert!(seen[0].is_for("desk"), "for the runtime: {:?}", seen[0].to);
    assert!(!seen[0].is_for(APP), "not for the caller: {:?}", seen[0].to);
    assert_eq!(
        seen[0].data(),
        &json!({ "frame": frame, "caption": "Save is here", "seconds": 4 }),
        "the caption on one line, trimmed"
    );
    let answer = call(
        &core,
        APP,
        "computer.point",
        point(json!({ "frame": frame, "seconds": 9 })),
    )
    .expect("pointed again");
    assert_eq!(answer, json!({ "seconds": 9 }));
    let seen = named(&deliveries, "computer.point");
    assert_eq!(
        seen[0].data(),
        &json!({ "frame": frame, "seconds": 9 }),
        "no caption"
    );
    assert!(fake.acts().is_empty(), "nothing reached the computer");
}

#[test]
fn computer_point_needs_computer_see() {
    let (home, fake) = (home("computer-point-perm"), fake());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    let frame = json!({ "x": 10.0, "y": 10.0, "width": 40.0, "height": 20.0 });
    let refused = call(
        &core,
        APP,
        "computer.point",
        point(json!({ "frame": frame })),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        named(&deliveries, "computer.point").is_empty(),
        "nothing drawn"
    );
}

#[test]
fn computer_point_refuses_what_it_cannot_draw() {
    let (home, fake) = (home("computer-point-invalid"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, see(None));
    let deliveries = core.events().subscribe_addressed();
    let frame = |x: f64, w: f64, h: f64| json!({ "x": x, "y": 10.0, "width": w, "height": h });
    for params in [
        json!({ "frame": frame(10.0, 0.0, 20.0) }),
        json!({ "frame": frame(10.0, 40.0, 0.0) }),
        json!({ "frame": frame(10.0, 1.0e7, 20.0) }),
        json!({ "frame": frame(-1.0e8, 40.0, 20.0) }),
        json!({ "frame": frame(10.0, 40.0, 20.0), "seconds": 0 }),
        json!({ "frame": frame(10.0, 40.0, 20.0), "seconds": 16 }),
    ] {
        let refused = call(&core, APP, "computer.point", point(params.clone())).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{params}");
    }
    assert!(
        named(&deliveries, "computer.point").is_empty(),
        "nothing drawn"
    );
}

#[test]
fn a_teaching_mark_stays_with_its_step_until_it_is_cleared() {
    let (home, fake) = (home("computer-point-stay"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, see(None));
    let deliveries = core.events().subscribe_addressed();
    let frame = json!({ "x": 412.5, "y": 220.5, "width": 160.0, "height": 32.0 });
    let params =
        json!({ "frame": frame, "caption": "Then here", "stay": true, "step": 2, "seconds": 9 });
    let answer = call(&core, APP, "computer.point", point(params)).expect("marked");
    assert_eq!(answer, json!({ "seconds": 0 }), "it stays: no seconds");
    let seen = named(&deliveries, "computer.point");
    assert!(seen[0].is_for("desk"), "for the runtime: {:?}", seen[0].to);
    assert_eq!(
        seen[0].data(),
        &json!({ "frame": frame, "caption": "Then here", "seconds": 0, "stay": true, "step": 2 }),
        "its seconds ignored, its step kept"
    );
    let ring = json!({ "frame": frame, "stay": false, "step": 3 });
    call(&core, APP, "computer.point", point(ring)).expect("a ring with a step");
    let seen = named(&deliveries, "computer.point");
    assert_eq!(
        seen[0].data(),
        &json!({ "frame": frame, "seconds": 4, "step": 3 }),
        "a ring that does not stay goes after its seconds"
    );
    for step in [0, 10] {
        let params = json!({ "frame": frame, "stay": true, "step": step });
        let refused = call(&core, APP, "computer.point", point(params)).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "step {step}");
    }
    let cleared = call(
        &core,
        APP,
        "computer.point.clear",
        json!({ "scope": see(None) }),
    );
    assert_eq!(cleared.expect("cleared"), json!({}));
    let seen = named(&deliveries, "computer.point.clear");
    assert_eq!(seen.len(), 1, "one clear: {seen:?}");
    assert!(
        seen[0].is_for("desk") && !seen[0].is_for(APP),
        "for the runtime: {:?}",
        seen[0].to
    );
    assert_eq!(seen[0].data(), &json!({}));
    assert!(fake.acts().is_empty(), "nothing reached the computer");
}

#[test]
fn clearing_the_marks_needs_computer_see() {
    let (home, fake) = (home("computer-point-clear-perm"), fake());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    let refused = call(
        &core,
        APP,
        "computer.point.clear",
        json!({ "scope": see(None) }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(
        named(&deliveries, "computer.point.clear").is_empty(),
        "nothing cleared"
    );
}
