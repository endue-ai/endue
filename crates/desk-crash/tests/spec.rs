//! Contract: specs/crash/v0. Its vectors are judged by its schema, and what this crate writes and
//! sends is a `CrashReport` and a `CrashUpload` by the same schema, so the desk and endue's platform
//! agree on one written format (ADR 0826).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_crash::{Context, Crashes, Device, Report};
use serde_json::{Value, json};

fn spec() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs/crash/v0")
}

fn read_json(path: &Path) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

/// A validator for one definition of the crash schema.
fn validator(target: &str) -> jsonschema::Validator {
    let doc = read_json(&spec().join("upload.schema.json"));
    let id = doc["$id"].as_str().unwrap().to_owned();
    assert!(
        doc["$defs"].get(target).is_some(),
        "no definition named {target}"
    );
    let registry = jsonschema::Registry::new()
        .extend([(id.clone(), doc)])
        .unwrap()
        .prepare()
        .unwrap();
    jsonschema::options()
        .with_registry(&registry)
        .should_validate_formats(false)
        .build(&json!({ "$ref": format!("{id}#/$defs/{target}") }))
        .unwrap()
}

fn errors(target: &str, instance: &Value) -> Vec<String> {
    validator(target)
        .iter_errors(instance)
        .map(|e| format!("{e} at {}", e.instance_path()))
        .collect()
}

#[test]
fn the_vectors_are_judged_by_the_schema() {
    for (kind, valid) in [("valid", true), ("invalid", false)] {
        let dir = spec().join("vectors").join(kind);
        let mut paths: Vec<PathBuf> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .collect();
        paths.sort();
        assert!(paths.len() >= 5, "{kind}: at least five vectors");
        for path in paths {
            let vector = read_json(&path);
            let target = vector["target"].as_str().unwrap();
            let found = errors(target, &vector["instance"]);
            let name = path.file_name().unwrap().to_string_lossy();
            assert_eq!(found.is_empty(), valid, "{kind}/{name}: {found:?}");
            if valid && target == "CrashReport" {
                let read: Report = serde_json::from_value(vector["instance"].clone())
                    .unwrap_or_else(|e| panic!("{name}: the desk cannot read it ({e})"));
                assert_eq!(read.kind, vector["instance"]["kind"]);
            }
        }
    }
}

#[test]
fn every_kind_of_report_the_crate_writes_and_sends_is_in_the_contract() {
    let dir = std::env::temp_dir().join(format!("desk-crash-spec-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    let crashes = Crashes::in_data(&dir);
    let context = Arc::new(Context::new(
        "0.5.0",
        Some("8b2c012bd"),
        Some(Path::new("/Users/mira")),
    ));
    context.set_device(Device {
        os_name: Some("macOS".to_owned()),
        memory_pressure: Some("warning".to_owned()),
        load: Some(1.5),
        ..Device::default()
    });
    let reports = [
        Report::panic(
            "boom at /Users/mira/x",
            Some("src/a.rs:1:2"),
            Some("main"),
            "0: f\n1: g",
            &context,
        ),
        Report::webview("TypeError: x", "at f (desk-app://app/a.js:1:2)", &context),
        Report::exit("2026-12-19T05:55:52.076Z", 9047, true, &context),
        Report::start("the data folder cannot be written", &Context::default()),
    ];
    // Allowed before any report: every one written after goes.
    crashes.allow(true).unwrap();
    for report in &reports {
        let written = serde_json::to_value(report).unwrap();
        assert_eq!(
            errors("CrashReport", &written),
            Vec::<String>::new(),
            "{written}"
        );
        crashes.write(report).unwrap();
    }
    let mut bodies = Vec::new();
    crashes.send_all(|body| {
        bodies.push(body.clone());
        Ok(202)
    });
    assert_eq!(bodies.len(), reports.len());
    for body in &bodies {
        assert_eq!(errors("CrashUpload", body), Vec::<String>::new(), "{body}");
    }
    fs::remove_dir_all(dir).unwrap();
}
