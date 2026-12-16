//! Her voice is the person's pick (ADR 0618): the presets the local model offers, Aiden unless the
//! person picked another, the pick kept on this computer, and each line the helper speaks carries it.
#![cfg(unix)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::sync::mpsc;
use std::time::Duration;

use desk_voice::{Hardware, Player, Voice};
use serde_json::Value;

fn mac() -> Hardware {
    Hardware {
        apple_silicon: true,
        memory: 32 * 1024 * 1024 * 1024,
    }
}

#[test]
fn sohee_vivian_serena_and_ono_anna_are_a_womans_voice() {
    use desk_voice::voices::{VOICES, woman};
    let women: Vec<_> = VOICES.into_iter().filter(|v| woman(v)).collect();
    assert_eq!(women, ["sohee", "vivian", "serena", "ono_anna"]);
    assert!(!woman("aiden") && !woman("someone-else"));
}

#[test]
fn the_chosen_voice_is_kept_and_an_unknown_one_falls_back() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("eris-voice");
    let voice = Voice::open(root.clone(), mac());
    let status = voice.status();
    assert_eq!(status.voice, "aiden");
    let offered = [
        "aiden", "ryan", "sohee", "vivian", "serena", "uncle_fu", "dylan", "eric", "ono_anna",
    ];
    assert_eq!(status.voices, offered.map(String::from).to_vec());

    voice.pick("sohee").unwrap();
    assert_eq!(voice.status().voice, "sohee");
    assert_eq!(Voice::open(root.clone(), mac()).status().voice, "sohee");
    assert!(
        voice.pick("someone-else").is_err(),
        "only a voice the model offers"
    );
    assert_eq!(voice.status().voice, "sohee");

    // A name a later release no longer lists reads as the default; the rest of the choice stays.
    let file = root.join("choice.json");
    let mut choice: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    choice["voice"] = Value::from("gone");
    choice["neverAsk"] = Value::from(true);
    fs::write(&file, choice.to_string()).unwrap();
    let reopened = Voice::open(root, mac()).status();
    assert_eq!(reopened.voice, "aiden");
    assert!(reopened.never_ask);
}

#[test]
fn the_helper_hears_the_voice_with_each_line() {
    let dir = tempfile::tempdir().unwrap();
    let helper = dir.path().join("helper");
    let heard = dir.path().join("heard");
    let script = format!(
        "#!/bin/sh\nwhile read -r line; do\nprintf '%s\\n' \"$line\" >> '{}'\necho playing\necho done\ndone\n",
        heard.display()
    );
    fs::write(&helper, script).unwrap();
    fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
    let (tx, rx) = mpsc::channel();
    let player = Player::new(helper, move |id, ok| tx.send((id, ok)).unwrap());

    player
        .start(Some(dir.path()), "one", "안녕하세요", "ko", "sohee")
        .unwrap();
    let ended = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(ended, ("one".to_owned(), true));
    player
        .start(Some(dir.path()), "two", "Hello there", "en", "ryan")
        .unwrap();
    let ended = rx.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(ended, ("two".to_owned(), true));
    player.stop(None);

    let lines: Vec<Value> = fs::read_to_string(&heard)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(lines.len(), 2, "{lines:?}");
    assert_eq!(lines[0]["text"], "안녕하세요");
    assert_eq!(lines[0]["lang"], "ko");
    assert_eq!(lines[0]["voice"], "sohee");
    assert_eq!(lines[1]["voice"], "ryan");
}
