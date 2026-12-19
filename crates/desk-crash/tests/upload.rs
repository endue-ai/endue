//! Sending reports to endue (ADR 0826): nothing before the person allows it on the card; then the
//! report the card showed and every newer one, each once, with the install's id; a report that
//! could not go waits for the next round, one the platform refuses is not tried again, and stopping
//! sends nothing more.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use desk_crash::{Context, Crashes, Device, Outcome, Report, Sent, Upload};
use serde_json::Value;

fn data(tag: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!("desk-upload-{tag}-{}-{n}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
}

fn write(crashes: &Crashes, message: &str) -> String {
    let report = Report::webview(message, "", &Context::new("0.1.0", None, None));
    let path = crashes.write(&report).unwrap();
    path.file_name().unwrap().to_string_lossy().into_owned()
}

/// Send every report in the outbox through a post that answers `status`, keeping the bodies.
fn send(crashes: &Crashes, status: Result<u16, String>) -> (Sent, Vec<Value>) {
    let mut bodies = Vec::new();
    let round = crashes.send_all(|body| {
        bodies.push(body.clone());
        status.clone()
    });
    (round, bodies)
}

fn messages(bodies: &[Value]) -> Vec<&str> {
    bodies
        .iter()
        .map(|body| body["report"]["message"].as_str().unwrap())
        .collect()
}

#[test]
fn nothing_is_sent_before_the_person_allows_it() {
    let dir = data("unasked");
    let crashes = Crashes::in_data(&dir);
    write(&crashes, "one");
    assert!(crashes.take_unseen().is_some());
    assert_eq!(crashes.upload(), Upload::Unasked);
    let (round, bodies) = send(&crashes, Ok(202));
    assert_eq!(round, Sent::default());
    assert!(bodies.is_empty());
    assert!(
        !crashes.dir().join(".install").exists(),
        "no id is made before it is needed"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn allowing_sends_the_report_shown_and_every_newer_one_once() {
    let dir = data("allow");
    let crashes = Crashes::in_data(&dir);
    write(&crashes, "older, never shown");
    std::thread::sleep(std::time::Duration::from_millis(2));
    let shown = write(&crashes, "shown");
    assert_eq!(crashes.take_unseen().unwrap()["message"], "shown");
    assert_eq!(crashes.allow(true).unwrap(), Upload::On { from: shown });
    std::thread::sleep(std::time::Duration::from_millis(2));
    write(&crashes, "after");

    let (round, bodies) = send(&crashes, Ok(202));
    assert_eq!(round.sent, 2);
    assert_eq!(messages(&bodies), ["shown", "after"]);
    let install = bodies[0]["install"].as_str().unwrap();
    assert_eq!(install.len(), 32);
    assert_eq!(bodies[1]["install"], install);
    assert_ne!(bodies[0]["report"]["id"], bodies[1]["report"]["id"]);
    assert_eq!(
        crashes.install().unwrap(),
        install,
        "the install keeps its id"
    );

    let (again, bodies) = send(&crashes, Ok(202));
    assert_eq!(again, Sent::default());
    assert!(bodies.is_empty(), "a report sent is not sent again");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_report_that_could_not_go_waits_for_the_next_round() {
    let dir = data("later");
    let crashes = Crashes::in_data(&dir);
    crashes.allow(true).unwrap();
    write(&crashes, "a");
    std::thread::sleep(std::time::Duration::from_millis(2));
    write(&crashes, "b");

    let (round, failed) = send(&crashes, Err("offline".to_owned()));
    assert_eq!(round.waiting, 2);
    assert_eq!(failed.len(), 1, "the first failure stops the round");
    let (busy, _) = send(&crashes, Ok(503));
    assert_eq!(busy.waiting, 2);

    let (round, bodies) = send(&crashes, Ok(202));
    assert_eq!(round.sent, 2);
    assert_eq!(messages(&bodies), ["a", "b"]);
    assert_eq!(
        bodies[0]["report"]["id"], failed[0]["report"]["id"],
        "a report tried again keeps its id, so the platform stores it once"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_report_the_platform_refuses_is_not_tried_again() {
    let dir = data("refused");
    let crashes = Crashes::in_data(&dir);
    crashes.allow(true).unwrap();
    write(&crashes, "too big");
    let (round, _) = send(&crashes, Ok(413));
    assert_eq!(round.refused, 1);
    let (again, bodies) = send(&crashes, Ok(202));
    assert_eq!(again, Sent::default());
    assert!(bodies.is_empty());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn stopping_sends_nothing_more() {
    let dir = data("stop");
    let crashes = Crashes::in_data(&dir);
    crashes.allow(true).unwrap();
    assert_eq!(crashes.allow(false).unwrap(), Upload::Off);
    write(&crashes, "after stopping");
    let (round, bodies) = send(&crashes, Ok(202));
    assert_eq!(round, Sent::default());
    assert!(bodies.is_empty());
    assert_eq!(crashes.upload(), Upload::Off);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_report_written_before_ids_gets_the_same_id_every_time() {
    let dir = data("old");
    let crashes = Crashes::in_data(&dir);
    fs::create_dir_all(crashes.dir()).unwrap();
    let old = r#"{"schema":1,"kind":"exit","at":"2026-12-19T08:08:49.379Z","version":"0.0.0","os":"macos","arch":"aarch64","message":"m","backtrace":[],"apps":[]}"#;
    fs::write(crashes.dir().join("20261219T080849379Z.json"), old).unwrap();
    crashes.allow(true).unwrap();
    let install = crashes.install().unwrap();
    let one = crashes.body(&install, "20261219T080849379Z.json").unwrap();
    let two = crashes.body(&install, "20261219T080849379Z.json").unwrap();
    assert_eq!(one["report"]["id"], two["report"]["id"]);
    assert_eq!(one["report"]["id"].as_str().unwrap().len(), 32);
    assert_eq!(one["report"]["kind"], "exit");
    let (round, _) = send(&crashes, Ok(200));
    assert_eq!(round.sent, 1);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn an_answer_says_whether_to_try_again() {
    assert_eq!(Outcome::of(&Ok(202)), Outcome::Sent);
    assert_eq!(Outcome::of(&Ok(200)), Outcome::Sent);
    for status in [400, 401, 413, 422] {
        assert_eq!(Outcome::of(&Ok(status)), Outcome::Refused, "{status}");
    }
    // 404: a platform that does not take reports yet keeps them waiting, not lost.
    for status in [404, 408, 425, 429, 500, 502, 503] {
        assert_eq!(Outcome::of(&Ok(status)), Outcome::Later, "{status}");
    }
    assert_eq!(Outcome::of(&Err("no network".to_owned())), Outcome::Later);
}

#[test]
fn a_report_says_what_the_computer_is_and_how_it_was_doing() {
    let context = Context::new("0.1.0", None, None);
    assert!(Report::webview("before", "", &context).device.is_none());
    context.set_device(Device {
        os_name: Some("macOS".to_owned()),
        os_version: Some("26.1".to_owned()),
        model_id: Some("Mac14,14".to_owned()),
        memory: Some(64 << 30),
        ..Device::default()
    });
    context.set_live(|device| device.memory_used = Some(12 << 30));
    assert!(context.has_device());
    let report = Report::webview("after", "", &context);
    let device = report.device.as_ref().unwrap();
    assert_eq!(device.os_version.as_deref(), Some("26.1"));
    assert_eq!(device.memory_used, Some(12 << 30));
    let json = serde_json::to_value(&report).unwrap();
    assert_eq!(json["device"]["osName"], "macOS");
    assert_eq!(json["device"]["modelId"], "Mac14,14");
    assert!(
        json["device"].get("chip").is_none(),
        "what is not known is left out"
    );
    assert_eq!(json["id"].as_str().unwrap().len(), 32);
}
