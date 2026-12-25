//! What the person keeps to themselves is in no picture and no reading (ADR 0896): a password
//! manager's or a listed app's window is painted over wherever it shows, a picture of the window
//! alone, its text and its controls are refused, its title is left out, and a password's value is
//! told to nobody.

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::picture::Picture;
use desk_computer::screen::{Screenshot, Target};
use desk_computer::text::TextLine;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const SAFE: &str = "com.1password.1password";
const WHITE: [u8; 4] = [255; 4];

fn shot() -> Screenshot {
    Screenshot::solid(Rect::new(0.0, 0.0, 1440.0, 900.0), 0.1, WHITE).unwrap()
}

/// Safari on the left over 1Password, which shows from x = 700 to 720 and is under TextEdit beyond.
fn beside(name: &str, id: &str) -> Arc<FakeComputer> {
    let mut kept = window(5, 600, name, id, 20.0);
    kept.title = Some("Vault".to_owned());
    Arc::new(
        fake_computer()
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(530, "TextEdit", TEXTEDIT, false),
                app(600, name, id, false),
            ])
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(9, 530, "TextEdit", TEXTEDIT, 720.0),
                kept,
            ])
            .with_screenshot(Target::MainDisplay, shot())
            .with_screenshot(Target::Window(5), shot())
            .with_tree(600, Node::new(Element::new("AXApplication").title(name)))
            .with_text(vec![TextLine {
                text: "안녕".to_owned(),
                frame: Rect::new(10.0, 10.0, 40.0, 20.0),
                confidence: Some(1.5),
            }]),
    )
}

fn looking(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    for who in [MIRA, APP] {
        grant(&core, who, see(None));
    }
    core
}

fn read(core: &Core, who: &str, method: &str, mut params: Value) -> Result<Value, ErrorCode> {
    params["scope"] = see(None);
    call(core, who, method, params).map_err(|e| e.code)
}

/// The colour at a screen point of an answered picture.
fn colour(answer: &Value, x: f64) -> [u8; 4] {
    use base64::Engine as _;
    let png = base64::engine::general_purpose::STANDARD
        .decode(answer["image"].as_str().unwrap())
        .unwrap();
    let shot = Screenshot { png, ..shot() };
    Picture::of(&shot).unwrap().colour_at(x, 400.0).unwrap()
}

#[test]
fn a_password_managers_window_is_painted_over_as_far_as_it_shows() {
    let fake = beside("1Password", SAFE);
    let core = looking("computer-kept", &fake);
    for who in [MIRA, APP] {
        let shown = read(&core, who, "computer.screenshot", json!({})).unwrap();
        assert_eq!(shown["hidden"], json!(["1Password"]), "{who}");
        assert_ne!(
            colour(&shown, 710.0),
            WHITE,
            "the part between the two windows"
        );
        assert_eq!(colour(&shown, 300.0), WHITE, "Safari is over it");
        assert_eq!(colour(&shown, 1000.0), WHITE, "TextEdit is beside it");
        let alone = json!({ "target": { "window": 5 } });
        for method in ["computer.screenshot", "computer.screen.text"] {
            assert_eq!(
                read(&core, who, method, alone.clone()),
                Err(ErrorCode::PermissionDenied),
                "{method}"
            );
        }
        for method in ["computer.ax.tree", "computer.ax.find"] {
            let root = json!({ "root": { "pid": 600, "path": [] } });
            assert_eq!(
                read(&core, who, method, root),
                Err(ErrorCode::PermissionDenied),
                "{method}"
            );
        }
        let text = read(&core, who, "computer.screen.text", json!({})).unwrap();
        assert_eq!(text["hidden"], json!(["1Password"]));
        assert_eq!(text["lines"][0]["confidence"], 1.0, "kept to 0…1");
    }
}

#[test]
fn an_app_on_the_persons_list_is_kept_out_and_its_title_too() {
    let fake = beside("메모", "com.example.diary");
    let core = looking("computer-kept-list", &fake);
    let titles = |core: &Core| -> Vec<Value> {
        let listed = read(core, MIRA, "computer.windows", json!({})).unwrap();
        let windows = listed["windows"].as_array().unwrap();
        windows.iter().map(|w| w["title"].clone()).collect()
    };
    let before = read(&core, MIRA, "computer.screenshot", json!({})).unwrap();
    assert!(before.get("hidden").is_none());
    assert_eq!(titles(&core)[2], "Vault");
    let list = json!({ "key": "eris.seen-skip", "value": "com.example.other, com.example.diary" });
    call(&core, "desk", "settings.set", list).unwrap();
    let after = read(&core, MIRA, "computer.screenshot", json!({})).unwrap();
    assert_eq!(after["hidden"], json!(["메모"]));
    assert_eq!(
        titles(&core),
        [
            json!("Safari window"),
            json!("TextEdit window"),
            Value::Null
        ]
    );
}

#[test]
fn a_window_that_opened_while_the_picture_was_taken_is_covered_too() {
    let fake = beside("1Password", SAFE);
    let windows = |kept: bool| {
        let mut all = vec![window(7, 412, "Safari", SAFARI, 0.0)];
        if kept {
            all.insert(0, window(5, 600, "1Password", SAFE, 720.0));
        }
        all
    };
    fake.set_windows(windows(false));
    fake.opens(windows(true));
    let core = looking("computer-kept-late", &fake);
    let shown = read(&core, MIRA, "computer.screenshot", json!({})).unwrap();
    assert_eq!(shown["hidden"], json!(["1Password"]));
    assert_ne!(colour(&shown, 1000.0), WHITE);
}

#[test]
fn a_password_field_tells_its_state_and_never_its_value() {
    let secret = Element::new("AXTextField")
        .subrole("AXSecureTextField")
        .title("암호")
        .value("hunter2");
    let mut name = Element::new("AXTextField").value("mira");
    name.placeholder = Some("이름".to_owned());
    let mut remember = Element::new("AXCheckBox").title("기억하기").value("1");
    remember.expanded = Some(false);
    let window = Node::new(Element::new("AXWindow").title("로그인"))
        .with([secret, name, remember].map(Node::new).to_vec());
    let tree = Node::new(Element::new("AXApplication").title("Safari")).with(vec![window]);
    let fake = Arc::new(fake_computer().with_tree(412, tree));
    let core = looking("computer-kept-value", &fake);
    let root = json!({ "root": { "pid": 412, "path": [] } });
    let answer = read(&core, MIRA, "computer.ax.tree", root).unwrap();
    assert!(!answer.to_string().contains("hunter2"), "{answer}");
    let node = |i: usize| &answer["nodes"][2 + i];
    assert_eq!(node(0)["title"], "암호");
    assert!(node(0).get("value").is_none());
    assert_eq!(node(1)["value"], "mira");
    assert_eq!(node(1)["placeholder"], "이름");
    assert_eq!(node(2)["checked"], "on");
    assert_eq!(node(2)["expanded"], false);
}
