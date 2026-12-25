//! A line that only opens an app opens it with no turn of the brain (ADR 0984): one that runs, one of
//! the desk's own, one installed and not running, and one the person added to the desk, by any name it
//! goes by. A name that may mean a thing, two apps of one name and a name of nothing are the brain's.

mod common;
mod quick_desk;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use common::Echo;
use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_computer::apps::{App, Installed};
use desk_computer::fake::FakeComputer;
use desk_core::{Core, Delivery};
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

const COMPUTER: &str = "endue.computer";
const OPEN: &str = "endue.computer.open";
const OURS: &str = "desk.apps.open";
const CHROME: &str = "com.google.Chrome";
const SLACK: &str = "com.tinyspeck.slackmacgap";

fn running(pid: i32, name: &str, bundle: &str) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active: pid == 1,
        hidden: false,
        regular: !bundle.ends_with(".agent"),
    }
}

/// What is installed on a Korean computer, each by the name the system shows and the file's own.
fn listed() -> Vec<Installed> {
    let app = |id: &str, shown: &str, own: &str| Installed::new(id, shown).also(own);
    vec![
        app(CHROME, "Google Chrome", "Google Chrome"),
        app(SLACK, "Slack", "Slack"),
        app("com.apple.calculator", "계산기", "Calculator"),
        app("com.apple.Notes", "메모", "Notes"),
        app("com.apple.Photos", "사진", "Photos"),
        app("com.apple.Music", "음악", "Music"),
        app("com.apple.Siri", "Siri", "Siri").helper(true),
        app("com.example.one", "Twin", "Twin"),
        app("com.example.two", "Twin", "Twin"),
        app("com.example.two", "Twin", "Twin Two"),
        app("firefox", "Firefox", "Firefox"),
        app("com.some_body.app", "Underline", "Underline"),
        app("com.example.kanban", "Kanban", "Kanban"),
    ]
}

struct Desk {
    core: Arc<Core>,
    deliveries: Receiver<Delivery>,
    _echo: Echo,
}

/// A desk on `computer` with its Terminal, Notes, Images, Docker, Computer, palette and app list, and
/// apps the person added.
fn desk_on(tag: &str, computer: FakeComputer) -> Desk {
    let echo = Echo::start();
    let brain: Arc<dyn Brain> = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let home = home(tag);
    let tune = |core: Core| core.with_computer(Arc::new(computer));
    let (core, deliveries) = desk_with(&home, brain, None, false, tune);
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    for app in [
        "computer", "terminal", "notes", "images", "docker", "palette", "sidebar",
    ] {
        assert!(core.install_app(&apps.join(app), true).error.is_none());
    }
    for (id, name, title) in [
        ("example.board", "Team board", "우리 보드"),
        ("example.kanban", "Kanban", "칸반"),
        ("example.obsidian", "Obsidian", "Obsidian"),
    ] {
        let dir = home.join(format!("Apps/{id}"));
        fs::create_dir_all(dir.join("messages")).unwrap();
        let surface =
            json!({ "id": "main", "title": name, "titleMessage": "title", "placement": "center" });
        let manifest = json!({ "id": id, "name": name, "version": "0.1.0", "kind": "ui",
            "entry": "index.html", "messages": "messages", "surfaces": [surface] });
        fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
        fs::write(dir.join("index.html"), "<p>board</p>").unwrap();
        for (lang, title) in [("en", name), ("ko", title)] {
            let messages = json!({ "title": title }).to_string();
            fs::write(dir.join(format!("messages/{lang}.json")), messages).unwrap();
        }
        let info = core.install_app(&dir, false);
        assert!(info.error.is_none(), "{:?}", info.error);
        set_enabled(&core, id, true);
    }
    set_enabled(&core, COMPUTER, true);
    let desk = Desk {
        core,
        deliveries,
        _echo: echo,
    };
    desk.registers(COMPUTER, OPEN);
    desk.registers("desk", OURS);
    desk
}

fn desk(tag: &str) -> Desk {
    let apps = vec![
        running(1, "Google Chrome", CHROME),
        running(2, "음악", "com.apple.Music"),
        running(3, "사진", "com.apple.Photos"),
        running(4, "Slack Helper", "com.example.slack.agent"),
    ];
    let computer = FakeComputer::new().with_apps(apps).with_listed(listed());
    desk_on(tag, computer)
}

impl Desk {
    fn registers(&self, app: &str, command: &str) {
        let command = json!({ "id": command, "title": command });
        call(&self.core, app, "cmd.register", command).unwrap();
    }

    /// `line` ran `command` for `app` and nothing else, without the brain, and is said to be done.
    fn opens(&self, line: &str, command: &str, app: &str) -> Turn {
        let turn = say(&self.core, &self.deliveries, line, None);
        assert_eq!(
            turn.invoked,
            [(command.to_owned(), json!({ "app": app }))],
            "{line}: {turn:?}"
        );
        assert!(turn.completed && !turn.said.is_empty(), "{line}: {turn:?}");
        turn
    }

    fn brains(&self, line: &str) {
        went_to_brain(&say(&self.core, &self.deliveries, line, None), line);
    }
}

#[test]
fn an_app_that_runs_comes_forward_however_it_is_asked_for() {
    let desk = desk("open-running");
    for (line, said) in [
        ("크롬 열어 줘", "열었어요."),
        ("크롬을 열어줘", "열었어요."),
        ("크롬 앱 켜 줘", "열었어요."),
        ("크롬 브라우저 좀 띄워 줄래?", "열었어요."),
        ("구글크롬 실행해 줘", "열었어요."),
        ("Open the Chrome app, please.", "Opened it."),
        ("launch google chrome", "Opened it."),
        ("Chromeを起動して", "開きました。"),
        ("打开谷歌浏览器", "已打开。"),
    ] {
        let turn = desk.opens(line, OPEN, "Google Chrome");
        assert_eq!(turn.said, said, "{line}");
    }
    for (language, line, said) in [
        ("fr", "ouvre-moi Chrome", "C’est ouvert."),
        ("de", "öffne bitte den Chrome-Browser", "Geöffnet."),
    ] {
        set_desk(&desk.core, "language", json!(language));
        let turn = desk.opens(line, OPEN, "Google Chrome");
        assert_eq!(turn.said, said, "{line}");
    }
}

#[test]
fn an_app_that_is_closed_opens_by_the_name_it_goes_by() {
    let desk = desk("open-closed");
    // Its connector's name for it, the system's and the file's own.
    desk.opens("슬랙 열어 줘", OPEN, SLACK);
    desk.opens("slack 켜줘", OPEN, SLACK);
    desk.opens("계산기 켜 줘", OPEN, "com.apple.calculator");
    desk.opens("open the calculator", OPEN, "com.apple.calculator");
    // Its id has no dot, so the computer app takes it by its name.
    desk.opens("Firefox 열어 줘", OPEN, "Firefox");
}

#[test]
fn the_desks_own_apps_open_in_every_language() {
    let desk = desk("open-ours");
    for (language, line) in [
        ("ko", "터미널 열어 줘"),
        ("ko", "터미널 켜 줘"),
        ("ko", "open the terminal"),
        ("ko", "ターミナルを開いて"),
        ("ko", "打开终端"),
        ("fr", "ouvre le terminal"),
        ("de", "öffne das Terminal"),
    ] {
        set_desk(&desk.core, "language", json!(language));
        desk.opens(line, OURS, "endue.terminal");
    }
    // The desk's Notes, not the closed one of the computer's; a board the person added too.
    desk.opens("메모 열어 줘", OURS, "endue.notes");
    desk.opens("우리 보드 열어 줘", OURS, "example.board");
    // What is no window of its own is the brain's to show.
    desk.brains("팔레트 열어 줘");
    desk.brains("앱 열어 줘");
}

#[test]
fn the_computers_app_comes_before_one_the_person_added_of_its_name() {
    let desk = desk("open-same-name");
    desk.opens("open Kanban", OPEN, "com.example.kanban");
    desk.opens("칸반 열어 줘", OURS, "example.kanban");
}

#[test]
fn an_app_of_the_computers_that_runs_comes_before_the_desks_own() {
    let apps = vec![running(1, "메모", "com.apple.Notes")];
    let computer = FakeComputer::new().with_apps(apps).with_listed(listed());
    desk_on("open-running-first", computer).opens("메모 열어 줘", OPEN, "메모");
}

#[test]
fn a_name_that_may_mean_a_thing_is_the_apps_only_where_the_line_says_so() {
    let desk = desk("open-things");
    for line in [
        "사진 열어 줘",
        "음악 켜 줘",
        "음악 실행해 줘",
        "이미지 열어 줘",
        "컴퓨터 켜 줘",
        "open the photos",
        "start music",
        "打开照片",
    ] {
        desk.brains(line);
    }
    desk.opens("사진 앱 열어 줘", OPEN, "사진");
    desk.opens("음악 열어 줘", OPEN, "음악");
    desk.opens("음악 앱을 켜 줘", OPEN, "음악");
    desk.opens("launch Music", OPEN, "음악");
    // It runs, by its name in the computer's language.
    desk.opens("open Photos", OPEN, "사진");
    desk.opens("이미지 앱 열어 줘", OURS, "endue.images");
    desk.opens("open Images", OURS, "endue.images");
}

#[test]
fn a_line_that_names_no_one_app_is_the_brains() {
    let desk = desk("open-none");
    for line in [
        // Two apps go by it.
        "Twin 열어 줘",
        // Nothing does, or only nearly.
        "포토샵 열어 줘",
        "크로옴 열어 줘",
        // A helper shows nothing, and no launch takes an id with an underline.
        "Siri 열어 줘",
        "Underline 열어 줘",
        "Slack Helper 열어 줘",
        // One of the two is no app here, or two of them: neither is opened (ADR 0992).
        "크롬이랑 포토샵 열어 줘",
        "크롬이랑 Twin 열어 줘",
        // More is asked for than to open an app.
        "크롬 열어서 메일 확인해 줘",
        "크롬에서 새 탭 열고 메일 확인해 줘",
    ] {
        desk.brains(line);
    }
    let long = format!("{} 열어 줘", "가".repeat(400));
    desk.brains(&long);
}

#[test]
fn an_app_opens_by_what_people_call_it() {
    let app = |id: &str, name: &str| Installed::new(id, name);
    let listed = vec![
        app("com.adobe.Photoshop", "Adobe Photoshop 2025"),
        app("com.adobe.Photoshop", "Adobe Photoshop 2026"),
        app("com.adobe.Acrobat.Pro", "Adobe Acrobat"),
        app("com.adobe.Reader", "Adobe Acrobat Reader"),
        app("com.todesktop.cursor", "Cursor"),
        app("jp.naver.line.mac", "LINE"),
        // On a computer that speaks English.
        app("com.apple.calculator", "Calculator"),
        app("com.apple.Photos", "Photos"),
        app("com.apple.Maps", "Maps"),
        app("com.docker.docker", "Docker Desktop").also("Docker"),
        // As a Mac keeps a file's name: each letter in its parts.
        app(
            "com.estsoft.alzip",
            "\u{110b}\u{1161}\u{11af}\u{110c}\u{1175}\u{11b8}",
        ),
    ];
    let apps = vec![
        running(1, "Cursor", "com.todesktop.cursor"),
        running(2, "Discord", "com.hnc.Discord"),
    ];
    let computer = FakeComputer::new().with_apps(apps).with_listed(listed);
    let desk = desk_on("open-called", computer);
    for line in [
        "포토샵 열어 줘",
        "어도비 포토샵을 켜 줘",
        "open Photoshop",
        "launch Adobe Photoshop",
        "フォトショップを開いて",
    ] {
        desk.opens(line, OPEN, "com.adobe.Photoshop");
    }
    desk.opens("아크로뱃 리더 열어 줘", OPEN, "com.adobe.Reader");
    desk.opens("Adobe Acrobat 열어 줘", OPEN, "com.adobe.Acrobat.Pro");
    desk.opens("계산기 켜 줘", OPEN, "com.apple.calculator");
    desk.opens("알집 열어 줘", OPEN, "com.estsoft.alzip");
    // Words that mean something else too, where a line only opens something.
    desk.opens("커서 켜 줘", OPEN, "Cursor");
    desk.opens("라인 앱 열어 줘", OPEN, "jp.naver.line.mac");
    desk.opens("지도를 열어 줘", OPEN, "com.apple.Maps");
    desk.opens("사진 앱 열어 줘", OPEN, "com.apple.Photos");
    // One that runs by the name of its site, and one the person added to the desk.
    desk.opens("디스코드 열어 줘", OPEN, "Discord");
    desk.opens("옵시디언 열어 줘", OURS, "example.obsidian");
    // The desk's own comes first, unless what it is named after may be meant: to start Docker.
    desk.opens("도커 열어 줘", OURS, "endue.docker");
    desk.opens("도커 켜 줘", OPEN, "com.docker.docker");
    // Two go by it, it may be a photo, and nothing here is called so.
    for line in ["아크로뱃 열어 줘", "사진 열어 줘", "일러스트 열어 줘"] {
        desk.brains(line);
    }
}

#[test]
fn a_computer_that_lists_no_apps_still_opens_what_it_can() {
    let apps = vec![running(1, "Google Chrome", CHROME)];
    let desk = desk_on("open-unlisted", FakeComputer::new().with_apps(apps));
    desk.opens("크롬 열어 줘", OPEN, "Google Chrome");
    desk.opens("터미널 열어 줘", OURS, "endue.terminal");
    desk.brains("슬랙 열어 줘");
}

#[test]
fn an_app_turned_off_or_a_command_not_there_is_the_brains() {
    let desk = desk("open-off");
    // The Notes of the computer's are next where the desk's are off.
    set_enabled(&desk.core, "endue.notes", false);
    desk.opens("메모 열어 줘", OPEN, "com.apple.Notes");
    // One that waits to be needed opens; one the person turned off does not.
    desk.opens("이미지 앱 열어 줘", OURS, "endue.images");
    set_enabled(&desk.core, "endue.images", false);
    desk.brains("이미지 앱 열어 줘");
    set_enabled(&desk.core, "endue.terminal", false);
    desk.brains("터미널 열어 줘");
    set_enabled(&desk.core, "endue.terminal", true);
    desk.opens("터미널 열어 줘", OURS, "endue.terminal");
    let gone: Value = json!({ "id": OPEN });
    call(&desk.core, COMPUTER, "cmd.unregister", gone).unwrap();
    desk.brains("크롬 열어 줘");
}
