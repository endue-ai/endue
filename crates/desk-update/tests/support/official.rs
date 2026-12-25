//! The official apps a release lists (#1803): `release.json` documents with `desk.apps`, their
//! bundles on the in-memory origin, and the two places a desk looks for its own release.

use std::sync::Mutex;

use desk_update::verify::sha256_hex;
use desk_update::{Transport, UpdateError};
use serde_json::{Value, json};

use super::{Key, Origin};

pub const MIB: u64 = 1024 * 1024;

pub fn tag(version: &str) -> String {
    format!("https://github.com/endue-ai/endue/releases/download/v{version}/release.json")
}

pub fn bucket(version: &str) -> String {
    format!("https://releases.endue.ai/desk/releases/{version}/release.json")
}

pub fn bundle(id: &str) -> Vec<u8> {
    format!("the bundle of {id}\n").repeat(300).into_bytes()
}

pub fn app(id: &str, bytes: &[u8]) -> Value {
    let digest = sha256_hex(bytes);
    json!({
        "version": "1.2.0", "kind": "app", "name": format!("App {id}"),
        "url": format!("https://github.com/endue-ai/endue/releases/download/v0.6.0/{id}-{digest}.desk-app"),
        "sha256": digest, "size": bytes.len(),
        "permissions": [{ "kind": "net", "hosts": ["api.example.test"] }],
        "groups": ["dev-tools"]
    })
}

/// A `release.json` for `version`; with `apps`, its `desk.apps`.
pub fn release(version: &str, apps: Option<Value>) -> Vec<u8> {
    let mut desk = json!({ "commit": "c46d12b", "artifacts": {} });
    if let Some(apps) = apps {
        desk["apps"] = apps;
    }
    let document = json!({ "version": version, "platforms": {}, "desk": desk });
    serde_json::to_vec_pretty(&document).unwrap()
}

/// `bytes` at `url`, with a `.sig` by `key`.
pub fn publish(origin: &Origin, key: &Key, url: &str, bytes: Vec<u8>) {
    origin.put(&format!("{url}.sig"), key.sign(&bytes, None).into_bytes());
    origin.put(url, bytes);
}

/// Why the desk's list of `version` was refused; a list that passes fails the test.
pub fn refused(origin: &Origin, key: &Key, version: &str) -> String {
    match desk_update::official::read(origin, &key.public(), version) {
        Ok(list) => panic!("accepted from {}", list.url()),
        Err(why) => why.to_string(),
    }
}

/// Two apps with their bundles on the origin.
pub fn two_apps(origin: &Origin) -> Value {
    let mut apps = serde_json::Map::new();
    for id in ["endue.database", "desk.terminal"] {
        let bytes = bundle(id);
        let listed = app(id, &bytes);
        origin.put(listed["url"].as_str().unwrap(), bytes);
        apps.insert(id.to_owned(), listed);
    }
    Value::Object(apps)
}

/// A transport over `origin` that records the limit each bounded download is given; with
/// `ignores`, it answers the whole file whatever the limit, as a transport that ignores it would.
pub struct Limits<'a> {
    pub origin: &'a Origin,
    pub asked: Mutex<Vec<u64>>,
    pub ignores: bool,
}

impl<'a> Limits<'a> {
    pub fn over(origin: &'a Origin, ignores: bool) -> Self {
        Self {
            origin,
            asked: Mutex::default(),
            ignores,
        }
    }
}

impl Transport for Limits<'_> {
    fn get(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.origin.get(url)
    }

    fn download(
        &self,
        url: &str,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        self.origin.download(url, progress)
    }

    fn download_at_most(
        &self,
        url: &str,
        limit: u64,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        self.asked.lock().unwrap().push(limit);
        if self.ignores {
            return self.origin.download(url, progress);
        }
        self.origin.download_at_most(url, limit, progress)
    }
}
