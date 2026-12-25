//! The contracts of a space (`specs/platform/v0/space-*.openapi.yaml`), which nothing is generated
//! from: a request the client makes that none of them names fails the test that made it.
#![allow(dead_code)]

use std::fs;
use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use desk_platform::fake::FakePlatform;
use serde_json::Value;

const METHODS: [&str; 5] = ["get", "post", "put", "patch", "delete"];

pub fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs/platform/v0")
}

pub fn read(file: &str) -> Value {
    let text = fs::read_to_string(folder().join(file)).unwrap();
    yaml_serde::from_str(&text).unwrap_or_else(|why| panic!("{file}: {why}"))
}

/// The files of the platform's contracts whose name passes `named`, in order.
pub fn files(named: impl Fn(&str) -> bool) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(folder())
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| named(name))
        .collect();
    out.sort();
    out
}

/// Each operation of `document`: its method in capitals, its path and itself.
pub fn operations(document: &Value) -> Vec<(String, String, &Value)> {
    let paths = document["paths"].as_object().unwrap();
    paths
        .iter()
        .flat_map(|(path, item)| {
            METHODS
                .iter()
                .filter_map(move |method| Some((method, item.get(method)?)))
                .map(move |(method, operation)| (method.to_uppercase(), path.clone(), operation))
        })
        .collect()
}

/// Whether `path` is one of `template`'s: a `{name}` stands for one segment, whatever it is.
fn fits(template: &str, path: &str) -> bool {
    let (mut told, mut asked) = (template.split('/'), path.split('/'));
    loop {
        match (told.next(), asked.next()) {
            (None, None) => return true,
            (Some(told), Some(asked)) if told == asked => {}
            (Some(told), Some(asked)) if told.starts_with('{') && !asked.is_empty() => {}
            _ => return false,
        }
    }
}

/// Fails unless a contract of the space names this request. A query is not part of `path`'s match.
#[track_caller]
pub fn named(method: &str, path: &str) {
    static SPACE: OnceLock<Vec<(String, String)>> = OnceLock::new();
    let space = SPACE.get_or_init(|| {
        files(|name| name.starts_with("space-") && name.ends_with(".openapi.yaml"))
            .iter()
            .flat_map(|file| {
                let document = read(file);
                operations(&document)
                    .into_iter()
                    .map(|(method, path, _)| (method, path))
                    .collect::<Vec<_>>()
            })
            .collect()
    });
    let path = path.split('?').next().unwrap_or_default();
    assert!(
        space
            .iter()
            .any(|(told, template)| told == method && fits(template, path)),
        "no contract of the space names {method} {path}"
    );
}

/// A fake platform that holds each request it saw against the contracts as it goes.
pub struct Contracted(pub FakePlatform);

impl Deref for Contracted {
    type Target = FakePlatform;

    fn deref(&self) -> &FakePlatform {
        &self.0
    }
}

impl Drop for Contracted {
    fn drop(&mut self) {
        if !std::thread::panicking() {
            for seen in self.0.seen() {
                named(&seen.method, &seen.path);
            }
        }
    }
}
