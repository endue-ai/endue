//! computer.files.open (ADR 0477): a document opens in the app named or its default app, after a
//! read of the file and under computer:control for that app; an agent's card names the file and
//! the app; a program is refused before any card, and nothing opens without the read.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use desk_brain_endue::HttpBrain;
use desk_bridge::{ErrorCode, Permission};
use desk_computer::Computer;
use desk_computer::fake::{Call, FakeComputer};
use desk_core::{BrainOptions, Core, Prompter};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

const NUMBERS: &str = "com.apple.Numbers";

fn opening_fake() -> Arc<FakeComputer> {
    Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(412, "Safari", SAFARI, true)])
            .with_installed(vec![app(0, "Numbers", NUMBERS, false)])
            .with_default_app("xlsx", NUMBERS),
    )
}

fn document(home: &Path, name: &str) -> PathBuf {
    let dir = home.join("Documents");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    fs::write(&path, b"cells").unwrap();
    path
}

fn read_of(path: &Path) -> Value {
    json!({ "permission": "fs:read", "paths": [path.to_string_lossy()] })
}

fn open(core: &Core, caller: &str, file: &Path) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "file": file.to_string_lossy(), "scope": control(None) });
    call(core, caller, "computer.files.open", params)
}

fn opened(fake: &FakeComputer) -> usize {
    fake.calls()
        .iter()
        .filter(|c| matches!(c, Call::Open(_)))
        .count()
}

#[test]
fn an_agent_opens_a_document_and_the_card_names_file_and_app() {
    let echo = Echo::start();
    let (home, fake) = (home("open-card"), opening_fake());
    let budget = document(&home, "budget.xlsx");
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, &fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, read_of(&budget));
    let deliveries = core.events().subscribe_addressed();
    let params = json!({ "file": budget.to_string_lossy(), "scope": control(None) });
    let line = format!("tool computer.files.open as mira: {params}");
    let say = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    call(&core, "desk", "brain.say", say).unwrap();
    let card = wait_for(&deliveries, "perm.approval");
    assert_eq!(card.data()["action"], "computer.files.open");
    assert_eq!(card.data()["target"], "Numbers (com.apple.Numbers)");
    let preview = card.data()["preview"]["text"].as_str().unwrap().to_owned();
    assert!(preview.contains(&*budget.to_string_lossy()), "{preview}");
    assert!(preview.contains("in Numbers"), "{preview}");
    assert_eq!(opened(&fake), 0, "nothing opens before the answer");
    approve_as_desk(&core, &card, "once");
    loop {
        let seen = wait_for(&deliveries, "brain.turn");
        if seen.data()["kind"] == "completed" {
            break;
        }
    }
    assert_eq!(opened(&fake), 1);
    let numbers = fake.apps().unwrap();
    let numbers = numbers
        .iter()
        .find(|a| a.bundle_id.as_deref() == Some(NUMBERS));
    assert!(numbers.is_some_and(|a| a.active), "Numbers in front");
}

#[test]
fn an_app_opens_in_the_app_named_or_the_default_one() {
    let (home, fake) = (home("open-app"), opening_fake());
    let fake = Arc::new(Arc::try_unwrap(fake).ok().unwrap().with_installed(vec![
        app(0, "Numbers", NUMBERS, false),
        app(0, "Excel", "com.microsoft.Excel", false),
    ]));
    let core = core(&home, &fake);
    let budget = document(&home, "budget.xlsx");
    grant(&core, APP, control(None));
    grant(&core, APP, read_of(&budget));
    let done = open(&core, APP, &budget).unwrap();
    assert_eq!(done["app"]["bundleId"], NUMBERS);
    let params = json!({ "file": budget.to_string_lossy(), "app": "com.microsoft.Excel",
        "scope": control(None) });
    let done = call(&core, APP, "computer.files.open", params).unwrap();
    assert_eq!(done["app"]["bundleId"], "com.microsoft.Excel");
    let narrow = json!({ "file": budget.to_string_lossy(), "scope": control(Some(&[SAFARI])) });
    let refused = call(&core, APP, "computer.files.open", narrow).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "Numbers is not in the scope"
    );
    assert_eq!(opened(&fake), 2);
}

/// The person, asked for a permission, says no; what was asked is kept.
struct SaysNo(Arc<Mutex<Vec<(String, Permission)>>>);

impl Prompter for SaysNo {
    fn ask(&self, caller: &str, permission: &Permission, _reason: &str) -> bool {
        let mut asked = self.0.lock().unwrap();
        asked.push((caller.to_owned(), permission.clone()));
        false
    }
}

#[test]
fn opening_needs_a_read_of_the_file() {
    let (home, fake) = (home("open-read"), opening_fake());
    let asked = Arc::new(Mutex::new(Vec::new()));
    let core = core(&home, &fake).with_prompter(SaysNo(Arc::clone(&asked)));
    let budget = document(&home, "budget.xlsx");
    grant(&core, APP, control(None));
    grant(&core, MIRA, control(None));
    let refused = open(&core, APP, &budget).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let refused = open(&core, MIRA, &budget).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "the person said no"
    );
    let asked = asked.lock().unwrap().clone();
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].0, MIRA);
    let wanted = serde_json::to_value(&asked[0].1).unwrap();
    assert_eq!(wanted, read_of(&budget));
    assert_eq!(opened(&fake), 0);
}

#[test]
fn a_program_is_refused_before_any_card() {
    let (home, fake) = (home("open-program"), opening_fake());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    let bundle = home.join("Documents/Thing.app");
    fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
    let script = document(&home, "run.command");
    let plain = document(&home, "notes.txt");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&plain, fs::Permissions::from_mode(0o755)).unwrap();
    }
    for program in [&bundle, &script, &plain] {
        grant(&core, MIRA, read_of(program));
        let refused = open(&core, MIRA, program).unwrap_err();
        assert_eq!(
            refused.code,
            ErrorCode::PermissionDenied,
            "{}",
            program.display()
        );
        assert!(
            refused.message.contains("never a program"),
            "{}",
            refused.message
        );
    }
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(
        named(&deliveries, "perm.prompt").is_empty(),
        "no read asked"
    );
    assert_eq!(opened(&fake), 0);
}
