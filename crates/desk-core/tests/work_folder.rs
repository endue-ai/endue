//! The folder a conversation works in (ADR 0892), through turns with a scripted brain: given by the
//! person or asked for by Eris, offered with its tools whatever the line says, told with its
//! instructions, kept with the conversation, taken back, and refused where nobody works in a whole
//! folder.

mod support;
mod work_desk;

use std::fs;

use desk_bridge::ErrorCode;
use serde_json::{Value, json};
use support::*;
use work_desk::lines::CONFINED;
use work_desk::*;

/// The tools of a folder she may read: programs run in it too where they are confined to it.
const WORK: &[&str] = if CONFINED {
    &[
        "desk_work_open",
        "desk_work_read",
        "desk_work_search",
        "desk_work_find",
        "desk_work_run",
        "desk_work_output",
        "desk_work_send",
        "desk_work_stop",
    ]
} else {
    &[
        "desk_work_open",
        "desk_work_read",
        "desk_work_search",
        "desk_work_find",
    ]
};

fn work_tools(offered: &[String]) -> Vec<&str> {
    let work = offered.iter().filter(|name| name.starts_with("desk_work_"));
    work.map(String::as_str).collect()
}

fn scope(folder: &str, access: &str) -> serde_json::Value {
    json!({ "permission": "fs:work", "folders": [folder], "access": access })
}

#[test]
fn the_folder_the_person_gives_comes_with_every_turn_and_no_question() {
    let desk = desk("work-given");
    let given = desk.give(APP, "read");
    assert_eq!(given["path"], APP);
    assert_eq!(given["name"], "app");
    let changed = wait_for(&desk.deliveries, "work.changed");
    assert_eq!(changed.data()["folder"]["path"], APP);
    assert_eq!(changed.to, strings(&["desk"]), "the runtime alone hears it");

    // A line that is no work gets the same tools, before any other command.
    for line in ["고마워", "what is this about?"] {
        desk.say(line, vec![says("네.")]);
        let offered = desk.offered();
        assert_eq!(offered[..2], ["desk-tools", "desk-run"]);
        assert_eq!(offered[2..2 + WORK.len()], *WORK);
        let told = desk.told();
        assert_eq!(told["folder"], APP);
        assert_eq!(told["access"], "read");
        assert_eq!(told["instructions"][0]["path"], "AGENTS.md");
        let text = told["instructions"][0]["text"].as_str().unwrap();
        assert!(text.contains("make test"), "{text}");
    }
    let (text, failed) = desk.runs("desk_work_read", json!({ "path": "README.md" }));
    assert!(!failed, "{text}");
    assert_eq!(text, "1: # App\n2: \n3: A small app.");
    assert!(
        desk.person.asked().is_empty(),
        "choosing it is the permission"
    );
}

#[test]
fn without_a_folder_only_the_command_that_asks_for_one_is_there() {
    let desk = desk("work-none");
    desk.say(
        "이 프로젝트 코드에서 버그 찾아줘",
        vec![says("어느 폴더죠?")],
    );
    assert_eq!(work_tools(&desk.offered()), ["desk_work_open"]);
    assert!(desk.told().is_null());
    assert!(desk.folder().is_null());
    // A tool that is not offered says what to do instead.
    let (text, failed) = desk.runs("desk_work_read", json!({ "path": "README.md" }));
    assert!(failed);
    assert!(text.contains("desk_work_open"), "{text}");
}

#[test]
fn eris_asks_for_a_folder_and_works_in_it_in_the_same_turn() {
    let desk = desk("work-asks");
    let asks = json!({ "folder": APP, "why": "버그를 찾으려고 코드를 읽어요" });
    desk.say(
        "~/Project/app 에서 인사하는 코드 찾아줘",
        vec![
            calls("desk_work_open", asks),
            calls("desk_work_search", json!({ "pattern": "greet\\(" })),
            says("src/greet.rs에 있어요."),
        ],
    );
    let asked = desk.person.asked();
    assert_eq!(asked.len(), 1, "one question for the folder");
    assert_eq!(asked[0].0, scope(APP, "read"));
    assert_eq!(asked[0].1, "버그를 찾으려고 코드를 읽어요");

    let results = desk.results();
    let opened = results[0].output.as_str().unwrap();
    assert!(
        opened.contains("AGENTS.md") && opened.contains("src/"),
        "{opened}"
    );
    // Its tools and instructions come with the answer, once.
    let tools = results[0].tools.as_deref().unwrap_or_default();
    let names: Vec<String> = tools.iter().map(|t| t.name.clone()).collect();
    assert_eq!(work_tools(&names), WORK);
    let work = results[0].work.as_ref().unwrap();
    assert_eq!(work.folder, APP);
    assert_eq!(work.instructions.as_ref().unwrap().len(), 1);
    let found = results[1].output.as_str().unwrap();
    assert!(
        found.contains("src/greet.rs") && found.contains("src/main.rs"),
        "{found}"
    );
    assert!(results[1].tools.is_none() && results[1].work.is_none());

    // The next turn begins with it.
    desk.say("고마워", vec![]);
    assert_eq!(desk.told()["folder"], APP);
    assert_eq!(desk.folder()["path"], APP);
}

#[test]
fn a_folder_the_person_refuses_is_no_folder() {
    let desk = desk("work-refused");
    desk.person.will_say(&[false]);
    let (text, failed) = desk.runs("desk_work_open", json!({ "folder": APP }));
    assert!(failed);
    assert!(text.contains("did not allow"), "{text}");
    assert!(desk.folder().is_null());
    assert_eq!(desk.person.asked().len(), 1);
}

#[test]
fn more_than_reading_is_asked_for_and_less_takes_nothing_back() {
    let desk = desk("work-more");
    desk.give(APP, "read");
    let edit = json!({ "folder": APP, "access": "edit", "why": "to fix it" });
    let (_, failed) = desk.runs("desk_work_open", edit);
    assert!(!failed);
    assert_eq!(
        desk.person.asked(),
        [(scope(APP, "edit"), "to fix it".to_owned())]
    );
    assert_eq!(desk.folder()["access"], "edit");
    // The read grant went with the change: one grant stands for one folder.
    let held: Vec<_> = query(&desk.core, ERIS);
    assert_eq!(held.len(), 1, "{held:#?}");
    assert_eq!(held[0]["permission"], scope(APP, "edit"));

    let (_, failed) = desk.runs("desk_work_open", json!({ "folder": APP }));
    assert!(!failed && desk.person.asked().is_empty());
    assert_eq!(desk.folder()["access"], "edit");
}

#[test]
fn nobody_works_in_a_whole_disk_a_home_or_where_keys_are() {
    let desk = desk("work-wide");
    fs::create_dir_all(desk.home.join(".ssh")).unwrap();
    fs::create_dir_all(desk.home.join(".config/gh")).unwrap();
    let above = desk.home.parent().unwrap().display().to_string();
    let data = "~/Library/Application Support/endue";
    for wide in [
        "~",
        "~/",
        "/",
        "~/Project/..",
        &above,
        "/usr",
        "~/.ssh",
        "~/.config",
        data,
    ] {
        let refused = desk.ask("work.set", json!({ "path": wide, "access": "read" }));
        assert_eq!(refused.unwrap_err().code, ErrorCode::InvalidValue, "{wide}");
        let (text, failed) = desk.runs("desk_work_open", json!({ "folder": wide }));
        assert!(failed, "{wide}: {text}");
    }
    let gone = desk.ask(
        "work.set",
        json!({ "path": "~/Project/gone", "access": "read" }),
    );
    assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
    let file = desk.ask(
        "work.set",
        json!({ "path": "~/Project/app/README.md", "access": "read" }),
    );
    assert_eq!(file.unwrap_err().code, ErrorCode::NotFound);
    assert!(
        desk.person.asked().is_empty(),
        "nobody is asked for what cannot be"
    );
    assert_eq!(desk.give("~/.config/gh", "read")["path"], "~/.config/gh");
}

#[cfg(unix)]
#[test]
fn a_link_to_somewhere_wide_is_as_wide() {
    let desk = desk("work-link");
    std::os::unix::fs::symlink(&desk.home, desk.home.join("Project/all")).unwrap();
    let refused = desk.ask(
        "work.set",
        json!({ "path": "~/Project/all", "access": "read" }),
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::InvalidValue);
}

#[test]
fn after_a_restart_the_folder_is_there_and_asked_for_once_more() {
    let desk = desk("work-restart");
    desk.give(APP, "read");
    desk.say("안녕", vec![]);
    let desk = desk.restarted();
    assert_eq!(desk.folder()["path"], APP, "kept with the conversation");
    let read = json!({ "path": "README.md" });
    desk.say(
        "이어서 하자",
        vec![
            calls("desk_work_read", read.clone()),
            calls("desk_work_read", read),
            says("네."),
        ],
    );
    assert_eq!(work_tools(&desk.offered()), WORK);
    assert_eq!(
        desk.person.asked().len(),
        1,
        "the session's permission went with it"
    );
    assert!(desk.results().iter().all(|r| r.is_error.is_none()));
}

#[test]
fn a_folder_kept_asks_nothing_until_it_is_taken_back() {
    let desk = desk("work-kept");
    let keep = json!({ "path": APP, "access": "read", "keep": true });
    let given = desk.ask("work.set", keep).unwrap();
    assert_eq!(given["folder"]["kept"], true);
    desk.say("안녕", vec![]);
    let desk = desk.restarted();
    let read = json!({ "path": "README.md" });
    let (_, failed) = desk.runs("desk_work_read", read.clone());
    assert!(!failed && desk.person.asked().is_empty());

    let managing = grant(&desk.core, "desk", manage());
    let id = query(&desk.core, ERIS)[0]["grantId"].clone();
    let revoke = json!({ "grantId": id, "scope": manage() });
    call(&desk.core, "desk", "perm.revoke", revoke).unwrap();
    // Questions go to the Prompter again once nobody manages permissions.
    call(
        &desk.core,
        "desk",
        "perm.revoke",
        json!({ "grantId": managing }),
    )
    .unwrap();
    desk.person.will_say(&[false]);
    let (text, failed) = desk.runs("desk_work_read", read);
    assert!(failed, "{text}");
    assert_eq!(desk.person.asked().len(), 1);
    assert!(desk.folder()["kept"].is_null());
}

#[test]
fn ending_the_work_ends_its_tools_and_permission() {
    let desk = desk("work-clear");
    assert_eq!(desk.ask("work.clear", json!({})).unwrap()["cleared"], false);
    desk.give(APP, "edit");
    wait_for(&desk.deliveries, "work.changed");
    assert_eq!(desk.ask("work.clear", json!({})).unwrap()["cleared"], true);
    assert!(wait_for(&desk.deliveries, "work.changed").data()["folder"].is_null());
    assert!(query(&desk.core, ERIS).is_empty());
    desk.say("프로젝트 코드 봐줘", vec![]);
    assert_eq!(work_tools(&desk.offered()), ["desk_work_open"]);
}

#[test]
fn each_conversation_has_its_own_folder() {
    let desk = desk("work-each");
    fs::create_dir_all(desk.home.join("Project/other")).unwrap();
    desk.give(APP, "read");
    desk.say("이 앱을 보자", vec![]);
    let first = desk.conversation();
    drain(&desk.deliveries);

    desk.ask("brain.conversations.new", json!({})).unwrap();
    assert!(wait_for(&desk.deliveries, "work.changed").data()["folder"].is_null());
    assert!(
        desk.folder().is_null(),
        "a new conversation begins with none"
    );
    desk.give("~/Project/other", "read");
    desk.say("다른 것도 보자", vec![]);
    let recent = desk.ask("work.get", json!({})).unwrap()["recent"].clone();
    let paths: Vec<_> = recent
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["path"].clone())
        .collect();
    assert_eq!(paths, ["~/Project/other", APP], "newest first, each once");

    drain(&desk.deliveries);
    let resume = json!({ "conversationId": first });
    desk.ask("brain.conversations.resume", resume).unwrap();
    assert_eq!(
        wait_for(&desk.deliveries, "work.changed").data()["folder"]["path"],
        APP
    );
    desk.say("다시 이 앱", vec![]);
    assert_eq!(desk.told()["folder"], APP);
}

#[test]
fn a_folder_that_is_gone_leaves_only_the_way_to_another() {
    let desk = desk("work-gone");
    desk.give(APP, "read");
    fs::rename(desk.app(), desk.home.join("Project/moved")).unwrap();
    assert_eq!(desk.folder()["missing"], true);
    desk.say("계속하자", vec![]);
    assert_eq!(work_tools(&desk.offered()), ["desk_work_open"]);
    assert!(desk.told().is_null());
    let (text, failed) = desk.runs("desk_work_read", json!({ "path": "README.md" }));
    assert!(failed && text.contains("no folder ~/Project/app"), "{text}");
}

#[test]
fn nobody_else_works_in_the_persons_folder() {
    let desk = desk("work-others");
    desk.give(APP, "read");
    desk.say("안녕", vec![]);
    grant(&desk.core, NOTES, json!({ "permission": "brain:converse" }));
    for method in ["work.get", "work.clear"] {
        let scope = json!({ "scope": { "permission": "brain:converse" } });
        let refused = call(&desk.core, NOTES, method, scope).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{method}");
    }
    // An app's line to Eris is not the person's: it has no folder.
    let line = json!({ "text": "read README.md", "scope": { "permission": "brain:converse" } });
    let said = call(&desk.core, NOTES, "brain.say", line).unwrap();
    let ended =
        |step: &Seen| step.data()["turnId"] == said["turnId"] && step.data()["kind"] == "completed";
    while !ended(&wait_for(&desk.deliveries, "brain.turn")) {}
    assert!(work_tools(&desk.offered()).is_empty());
    assert!(desk.told().is_null());
    // Nor does another agent, or Eris outside a conversation, run one of its commands.
    for caller in ["agent:codex", ERIS] {
        let invoke = json!({ "permission": "cmd:invoke", "ids": ["desk.work.read"] });
        grant(&desk.core, caller, invoke.clone());
        let params = json!({ "id": "desk.work.read", "args": { "path": "README.md" },
            "scope": invoke });
        drain(&desk.deliveries);
        call(&desk.core, caller, "cmd.invoke", params).unwrap();
        let answer = wait_for(&desk.deliveries, "cmd.answered");
        assert!(
            answer.data()["error"]["message"].is_string(),
            "{caller}: {answer:?}"
        );
        assert!(answer.data()["result"].is_null());
    }
}

#[test]
fn a_kept_folder_lasts_this_session_once_the_person_says_so() {
    let desk = desk("work-unkept");
    let give = |keep: Value| {
        let mut params = json!({ "path": APP, "access": "edit" });
        if !keep.is_null() {
            params["keep"] = keep;
        }
        desk.ask("work.set", params).unwrap()["folder"]["kept"].clone()
    };
    assert_eq!(give(json!(false)), Value::Null, "nothing was kept yet");
    assert_eq!(give(json!(true)), true);
    assert_eq!(give(Value::Null), true, "said nothing of, it stays");
    assert_eq!(give(json!(false)), Value::Null);
    grant(&desk.core, "desk", manage());
    let held = query(&desk.core, ERIS);
    let folders: Vec<&Value> = (held.iter())
        .filter(|grant| grant["permission"]["permission"] == "fs:work")
        .collect();
    assert_eq!(folders.len(), 1, "{held:?}");
    assert_eq!(folders[0]["duration"], "session");
    let (_, failed) = desk.runs("desk_work_read", json!({ "path": "README.md" }));
    assert!(!failed && desk.person.asked().is_empty());
}
