//! What kind each failure of the updater is (#916, ADR 0430): those its other tests provoke, and
//! one at least of every kind, each with the sentence the person reads. A step that runs by itself
//! tells its failure in the status: `failure` is the kind, and `reason` its sentence.

mod support;

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::thread;

use desk_update::https::Https;
use desk_update::stage::Stage;
use desk_update::verify::verify;
use desk_update::{Channel, Prefs, State, Status, Transport, UpdateError, Updater, manifest};
use serde_json::{Value, json};
use support::bundle::chosen;
use support::*;

const CANARY: Prefs = Prefs {
    channel: Channel::Canary,
    auto: true,
    check: true,
};

/// `$error` is of `$kind`, and its sentence, which is all it displays, has `$says` in it.
macro_rules! is {
    ($error:expr, $kind:ident, $says:expr) => {{
        let error: UpdateError = $error;
        let UpdateError::$kind(sentence) = &error else {
            panic!("not {}: {error:?}", stringify!($kind));
        };
        assert!(sentence.contains($says), "{sentence}");
        assert_eq!(&error.to_string(), sentence);
    }};
}

#[path = "kinds/install.rs"]
mod install;

/// Why `status` failed, once its sentence is the one it shows.
fn failure(status: Status) -> UpdateError {
    assert_eq!(status.state, State::Failed, "{status:?}");
    let failure = status.failure.expect("a failed status says what kind");
    assert_eq!(status.reason, Some(failure.to_string()));
    failure
}

fn updater(tag: &str, key: &Key, origin: &Arc<Origin>) -> Updater {
    let config = config(&dir(tag), key, "0.1.0");
    Updater::new(config, origin.clone(), shared(Recorder::default()), CANARY).unwrap()
}

/// Why a check fails once `publish` has put a canary channel on the origin.
fn check(tag: &str, publish: impl FnOnce(&Origin, &Key)) -> UpdateError {
    let (key, origin) = (Key::new(), shared(Origin::default()));
    publish(&origin, &key);
    failure(updater(tag, &key, &origin).check_now(CANARY))
}

/// The URL of an origin on this machine that answers one request, with 404.
fn missing() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/index.json", listener.local_addr().unwrap());
    thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let head = BufReader::new(stream.try_clone().unwrap()).lines();
        head.map_while(Result::ok).find(String::is_empty);
        let none = "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n";
        stream.write_all(none.as_bytes())
    });
    url
}

#[test]
fn an_origin_that_does_not_answer_is_the_network() {
    // A port that nothing listens on any more.
    let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr();
    let url = format!("http://{}/index.json", closed.unwrap());
    let https = Https::new(true);
    is!(https.get(&url).unwrap_err(), Network, &url);
    let download = https.download(&url, &mut |_, _| {});
    is!(download.unwrap_err(), Network, &url);
    // Plain HTTP, without the desk's leave.
    is!(Https::new(false).get(&url).unwrap_err(), Network, &url);
    let url = missing();
    let says = format!("{url} answered 404");
    is!(https.get(&url).unwrap_err(), Network, &says);
    is!(check("kinds-offline", |_, _| {}), Network, "404 https://");
}

#[test]
fn a_document_that_is_not_the_one_it_should_be_is_the_manifest() {
    let index = manifest::index(b"{").unwrap_err();
    is!(index, Manifest, "the channel index does not read: ");
    let channel = json!({ "channel": "nightly", "serial": 1, "releases": [] });
    let channel = manifest::index(channel.to_string().as_bytes()).unwrap_err();
    is!(channel, Manifest, "the channel index does not read: ");
    let release = manifest::release(b"{").unwrap_err();
    is!(release, Manifest, "the release manifest does not read: ");

    let none = check("kinds-serial", |origin, key| {
        origin.index(key, "canary", 0, vec![]);
    });
    is!(none, Manifest, "has no positive index serial");
    let stable = check("kinds-channel", |origin, key| {
        origin.index(key, "stable", 1, vec![]);
        for end in ["", ".sig"] {
            let index = |channel| format!("{BASE}/channels/{channel}/index.json{end}");
            origin.put(&index("canary"), origin.get(&index("stable")).unwrap());
        }
    });
    is!(stable, Manifest, "the canary index says it is stable's");
    let other = check("kinds-manifest", |origin, key| {
        origin.release(key, "0.3.0", &[LINUX], "0.1.0");
        let mut listed = origin.release(key, "0.2.0", &[LINUX], "0.1.0");
        listed["release"] = json!("releases/0.3.0/release.json");
        origin.index(key, "canary", 1, vec![listed]);
    });
    is!(
        other,
        Manifest,
        "the manifest is for 0.3.0, the index lists 0.2.0"
    );

    // One older than one already seen.
    let (key, origin) = (Key::new(), shared(Origin::default()));
    let updater = updater("kinds-stale", &key, &origin);
    origin.index(&key, "canary", 5, vec![]);
    assert_eq!(updater.check_now(CANARY).failure, None);
    origin.index(&key, "canary", 4, vec![]);
    let stale = failure(updater.check_now(CANARY));
    is!(stale, Manifest, "older than one already seen (4 < 5)");
    // Once the next check is well, nothing has failed any more.
    origin.index(&key, "canary", 6, vec![]);
    let status = updater.check_now(CANARY);
    assert_eq!((status.failure, status.reason), (None, None));
}

#[test]
fn githubs_list_and_a_tags_path_are_the_manifest_too() {
    const API: &str = "https://api.github.com/repos/endue-ai/endue/releases?per_page=30&page=1";
    let (key, origin) = (Key::new(), shared(Origin::default()));
    let mut config = config(&dir("kinds-github"), &key, "0.1.0");
    config.base = desk_update::GITHUB_RELEASES.to_owned();
    let stable = Prefs::default();
    let recorder = shared(Recorder::default());
    let updater = Updater::new(config, origin.clone(), recorder, stable).unwrap();
    origin.put(API, b"not a list".to_vec());
    let list = failure(updater.check_now(stable));
    is!(list, Manifest, "GitHub Releases could not be read: ");

    // The only tag, and the path attached to it. Answers the path's URL.
    let tagged = |tag: &str, channel: &str, release: &str| {
        let row = json!([{ "tag_name": tag, "draft": false, "prerelease": channel != "stable",
            "assets": [{ "name": "UPGRADE_PATH.json" }] }]);
        origin.put(API, row.to_string().into_bytes());
        let mut listed = origin.release(&key, "1.0.0", &[DEB], "0.1.0");
        listed["release"] = json!(release);
        let path = json!({ "channel": channel, "serial": 1, "releases": [listed] });
        let path = path.to_string().into_bytes();
        let base = desk_update::GITHUB_RELEASES;
        let url = format!("{base}/download/{tag}/UPGRADE_PATH.json");
        origin.put(&format!("{url}.sig"), key.sign(&path, None).into_bytes());
        origin.put(&url, path);
        url
    };
    let beta = Prefs {
        channel: Channel::Beta,
        ..stable
    };
    tagged("desk-updates-beta", "beta", "releases/1.0.0/release.json");
    let relative = failure(updater.check_now(beta));
    let says = "desk-updates-beta must name absolute HTTPS manifests";
    is!(relative, Manifest, says);
    let elsewhere = "https://example.test/v1.0.0/release.json";
    let url = tagged("v1.0.0", "stable", elsewhere);
    let wrong = failure(updater.check_now(stable));
    let says = "UPGRADE_PATH.json does not match release v1.0.0";
    is!(wrong, Manifest, says);
    origin.put(&url, b"{}".to_vec());
    let forged = failure(updater.check_now(stable));
    let says = "the channel index: the signature does not match";
    is!(forged, Signature, says);
}

#[test]
fn what_another_key_signed_is_a_signature() {
    let (key, other) = (Key::new(), Key::new());
    let data = b"endue Desk 0.2.0";
    let signature = key.sign(data, None);
    let check =
        |data: &[u8], signature: &str, key: &str| verify(data, signature, key, None).unwrap_err();
    let says = "the signature does not match the updater key";
    is!(check(data, &signature, &other.public()), Signature, says);
    is!(
        check(b"changed", &signature, &key.public()),
        Signature,
        says
    );
    let text = check(data, "not base64!", &key.public());
    is!(text, Signature, "the signature is not base64");
    let empty = check(data, &signature, "");
    is!(
        empty,
        Signature,
        "the updater key is not a minisign public key"
    );
    let none = check(data, "", &key.public());
    is!(none, Signature, "the signature is not a minisign signature");
    // The base64 of a byte that is no text.
    let byte = check(data, "/w==", &key.public());
    is!(byte, Signature, "the signature is not text");

    let forged = self::check("kinds-forged", |origin, _| {
        let listed = origin.release(&other, "0.2.0", &[LINUX], "0.1.0");
        origin.index(&other, "canary", 1, vec![listed]);
    });
    is!(forged, Signature, &format!("the channel index: {says}"));
    let bytes = self::check("kinds-bytes", |origin, key| {
        origin.index(key, "canary", 1, vec![]);
        origin.put(
            &format!("{BASE}/channels/canary/index.json.sig"),
            vec![0xff],
        );
    });
    let not_text = "the channel index: the signature is not text";
    is!(bytes, Signature, not_text);
    let cut = self::check("kinds-cut", |origin, key| {
        let listed = origin.release(key, "0.2.0", &[LINUX], "0.1.0");
        origin.index(key, "canary", 1, vec![listed]);
        let url = format!("{BASE}/releases/0.2.0/endue-desk_0.2.0_{LINUX}.bin");
        origin.put(&url, artifact("0.2.0", LINUX)[1..].to_vec());
    });
    is!(cut, Signature, &format!("the update: {says}"));
}

#[test]
fn a_build_that_is_not_for_this_desk_is_the_version() {
    let key = Key::new();
    let data = b"endue Desk 0.1.0";
    let signed = |by: Option<&str>| {
        verify(data, &key.sign(data, by), &key.public(), Some("0.2.0")).unwrap_err()
    };
    let replayed = "the artifact was signed for 0.1.0, not 0.2.0";
    is!(signed(Some("0.1.0")), Version, replayed);
    is!(
        signed(None),
        Version,
        "the signature does not name a version"
    );

    // The index says the build is for this desk, and the manifest that it is not.
    let listed_as = |key: &'static str, value: Value, targets: &'static [&'static str], min| {
        check("kinds-version", move |origin, signer| {
            let mut listed = origin.release(signer, "0.2.0", targets, min);
            listed[key] = value;
            origin.index(signer, "canary", 1, vec![listed]);
        })
    };
    let target = listed_as("targets", json!([LINUX]), &[MAC], "0.1.0");
    is!(target, Version, "0.2.0 has no artifact for this desk");
    let min = listed_as("minFrom", json!("0.1.0"), &[LINUX], "0.1.5");
    is!(min, Version, "0.2.0 requires a newer installed version");

    let mut config = config(&dir("kinds-current"), &key, "not a version");
    config.targets.clear();
    let (origin, recorder) = (shared(Origin::default()), shared(Recorder::default()));
    let current = Updater::new(config, origin, recorder, CANARY);
    let current = current.err().expect("a desk without a version");
    is!(current, Version, "not a version is not a version: ");
}

#[test]
fn changed_bytes_are_the_digest_and_files_are_the_disk() {
    let folder = dir("kinds-stage");
    let stage = Stage::open(&folder).unwrap();
    let bytes = artifact("0.2.0", LINUX);
    let build = chosen("0.2.0", LINUX, "desk.bin", &bytes);
    let short = stage.put(&build, &bytes[1..]).unwrap_err();
    is!(short, Digest, &format!("not the {} its", bytes.len()));
    let mut other = bytes.clone();
    other[0] ^= 1;
    let sha = "the update's sha256 differs from its manifest";
    is!(stage.put(&build, &other).unwrap_err(), Digest, sha);
    stage.put(&build, &bytes).unwrap();
    fs::write(folder.join("0.2.0/desk.bin"), &other).unwrap();
    is!(stage.read(&build).unwrap_err(), Digest, sha);

    fs::remove_file(folder.join("0.2.0/desk.bin")).unwrap();
    is!(
        stage.read(&build).unwrap_err(),
        Disk,
        "the staged update is gone: "
    );
    stage.discard();
    fs::write(folder.join("0.2.0"), b"in the way").unwrap();
    let kept = "the update could not be kept on disk: ";
    is!(stage.put(&build, &bytes).unwrap_err(), Disk, kept);

    // The updates folder is a file.
    let config = config(&folder.join("0.2.0"), &Key::new(), "0.1.0");
    let (origin, recorder) = (shared(Origin::default()), shared(Recorder::default()));
    let none = Updater::new(config, origin, recorder, CANARY);
    let none = none.err().expect("a desk without its folder");
    is!(none, Disk, "no updates folder at ");
}

#[test]
fn nothing_to_do_and_what_the_installer_says() {
    let (key, origin) = (Key::new(), shared(Origin::default()));
    let listed = origin.release(&key, "0.2.0", &[LINUX], "0.1.0");
    origin.index(&key, "canary", 1, vec![listed]);
    let folder = dir("kinds-install");
    let recorder = shared(Recorder::default());
    let config = config(&folder, &key, "0.1.0");
    let updater = Updater::new(config, origin, recorder.clone(), CANARY).unwrap();
    let download = "no update is available to download";
    is!(updater.download().unwrap_err(), Nothing, download);
    is!(updater.download_now().unwrap_err(), Nothing, download);
    is!(updater.apply().unwrap_err(), Nothing, "no update is staged");
    is!(
        updater.apply_now().unwrap_err(),
        Nothing,
        "no update is staged"
    );

    let staged = updater.check_now(CANARY).release.unwrap();
    *recorder.refuse.lock().unwrap() = Some("endue could not replace the app".to_owned());
    let refused = failure(updater.apply_now().unwrap());
    assert_eq!(
        refused,
        UpdateError::Refused("endue could not replace the app".to_owned())
    );
    let mut bytes = artifact("0.2.0", LINUX);
    bytes[7] ^= 0x20;
    fs::write(folder.join("0.2.0").join(&staged.file), bytes).unwrap();
    let changed = failure(updater.apply_now().unwrap());
    is!(changed, Digest, "the update's sha256 differs");

    // The build goes after the person chose it and before its turn.
    assert_eq!(updater.check_now(CANARY).state, State::Staged);
    updater.listen(move |status| {
        if status.state == State::Applying {
            Stage::open(&folder).unwrap().discard();
        }
    });
    let gone = failure(updater.apply_now().unwrap());
    is!(gone, Nothing, "the chosen update is no longer staged");
}
