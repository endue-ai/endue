//! What an agent reads besides a picture (ADR 0898, ADR 0900): the text on the screen and where it
//! is, the apps installed by name, numbers drawn on the controls it asks for, a part of the screen
//! close up, what each control is in; apps' icons for a page that lists them; and the Computer
//! page's check of all of it.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::apps::Installed;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::picture::Picture;
use desk_computer::screen::{Screenshot, Target};
use desk_computer::text::TextLine;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

pub const PAGE: &str = "endue.computer";

fn read(core: &Core, who: &str, method: &str, mut params: Value) -> Result<Value, ErrorCode> {
    params["scope"] = see(None);
    call(core, who, method, params).map_err(|e| e.code)
}

fn seeing(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    grant(&core, MIRA, see(None));
    core
}

fn line(n: usize) -> TextLine {
    TextLine {
        text: format!("줄 {n}"),
        frame: Rect::new(0.0, 0.0, 10.0, 10.0),
        confidence: None,
    }
}

#[test]
fn the_text_on_the_screen_comes_with_its_place_and_an_end() {
    let fake = Arc::new(fake_computer().with_text((0..501).map(line).collect()));
    let core = seeing("computer-text", &fake);
    let text = read(&core, MIRA, "computer.screen.text", json!({})).unwrap();
    assert_eq!(text["lines"].as_array().unwrap().len(), 500);
    assert_eq!(text["truncated"], true);
    assert_eq!(text["lines"][0]["text"], "줄 0");
    assert_eq!(text["bounds"]["width"], 1440.0);
    assert_eq!(
        read(&core, APP, "computer.screen.text", json!({})),
        Err(ErrorCode::PermissionDenied)
    );
    // A computer without text recognition says so.
    let without = seeing("computer-text-none", &super::fake::fake());
    let none = read(&without, MIRA, "computer.screen.text", json!({}));
    assert_eq!(none, Err(ErrorCode::Unsupported));
}

#[test]
fn an_app_is_found_by_the_name_a_person_says() {
    let installed = |id: &str, names: &[&str]| {
        let [first, more @ ..] = names else {
            panic!("an app has a name")
        };
        more.iter()
            .fold(Installed::new(id, *first), |app, name| app.also(*name))
    };
    let fake = Arc::new(fake_computer().with_listed(vec![
        installed("com.apple.Notes", &["메모", "Notes"]),
        installed(SAFARI, &["Safari"]),
        installed("com.kakao.KakaoTalkMac", &["카카오톡", "KakaoTalk"]),
        installed("com.google.Chrome", &["Google Chrome"]),
        installed("com.adobe.Photoshop", &["Adobe Photoshop 2026"]),
    ]));
    let core = seeing("computer-installed", &fake);
    let named = |name: Value| {
        let mut params = json!({});
        if !name.is_null() {
            params["name"] = name;
        }
        read(&core, MIRA, "computer.apps.installed", params).unwrap()["apps"].clone()
    };
    for said in ["notes", "메모"] {
        assert_eq!(
            named(json!(said))[0]["bundleId"],
            "com.apple.Notes",
            "{said}"
        );
    }
    // By the name its connector knows it by, which the system does not (ADR 0984).
    assert_eq!(named(json!("크롬"))[0]["name"], "Google Chrome");
    assert_eq!(named(json!("kakaotalk"))[0]["running"], false);
    // By what people call it, which nothing on the computer says (ADR 0989).
    assert_eq!(named(json!("포토샵"))[0]["name"], "Adobe Photoshop 2026");
    assert_eq!(named(json!("safari"))[0]["running"], true);
    assert_eq!(named(json!("없는 앱")), json!([]));
    assert_eq!(named(Value::Null).as_array().unwrap().len(), 5);
    let narrow = json!({ "scope": see(Some(&[SAFARI])) });
    grant(&core, APP, see(Some(&[SAFARI])));
    let few = call(&core, APP, "computer.apps.installed", narrow).unwrap();
    assert_eq!(few["apps"].as_array().unwrap().len(), 1, "a scope's apps");
}

#[test]
fn numbers_are_drawn_on_the_controls_asked_for() {
    let blank = Screenshot::solid(Rect::new(0.0, 0.0, 1440.0, 900.0), 0.5, [255; 4]).unwrap();
    let fake = Arc::new(fake_computer().with_screenshot(Target::MainDisplay, blank));
    let core = seeing("computer-marks", &fake);
    let shot = |params: Value| read(&core, MIRA, "computer.screenshot", params);
    let plain = shot(json!({})).unwrap();
    let mark = |n: u32| json!({ "n": n, "frame": { "x": 100.0, "y": 100.0, "width": 80.0, "height": 30.0 } });
    let marked = shot(json!({ "marks": [mark(1)] })).unwrap();
    assert_ne!(plain["image"], marked["image"]);
    assert_eq!(
        plain["width"], marked["width"],
        "the picture keeps its size"
    );
    let two = shot(json!({ "marks": [mark(2)] })).unwrap();
    assert_ne!(marked["image"], two["image"], "each its own number");
}

#[test]
fn a_part_of_the_screen_comes_close_up_from_its_own_pixels() {
    let part = Rect::new(100.0, 100.0, 160.0, 100.0);
    let close = Screenshot::solid(part, 2.0, [255; 4]).unwrap();
    let mut own = Picture::of(&close).unwrap();
    assert!(own.cover(Rect::new(120.0, 120.0, 40.0, 10.0)));
    let window = Rect::new(0.0, 0.0, 700.0, 800.0);
    let fake = Arc::new(
        fake_computer()
            .with_screenshot(Target::Region(part), own.shot().unwrap())
            .with_screenshot(
                Target::Window(7),
                Screenshot::solid(window, 1.0, [9; 4]).unwrap(),
            ),
    );
    let core = seeing("computer-close-up", &fake);
    let of = |target: Option<Value>, part: Rect| {
        let crop = json!({ "x": part.x, "y": part.y, "width": part.width, "height": part.height });
        let mut params = json!({ "crop": crop, "maxWidth": 1280, "maxHeight": 800 });
        if let Some(target) = target {
            params["target"] = target;
        }
        read(&core, MIRA, "computer.screenshot", params)
    };
    // 320 by 200 pixels of the screen, four times as large.
    let shown = of(None, part).unwrap();
    assert_eq!(
        (&shown["width"], &shown["height"]),
        (&json!(1280), &json!(800))
    );
    assert_eq!(
        shown["bounds"],
        json!({ "x": 100.0, "y": 100.0, "width": 160.0, "height": 100.0 })
    );
    assert_eq!(shown["scale"], 8.0);
    // Of a window's own picture, as far as the window goes.
    let window = || Some(json!({ "window": 7 }));
    let edge = of(window(), Rect::new(650.0, 700.0, 160.0, 100.0)).unwrap();
    assert_eq!(edge["bounds"]["width"], 50.0);
    assert_eq!(edge["width"], 200);
    let beside = of(window(), Rect::new(900.0, 0.0, 50.0, 50.0));
    assert_eq!(beside, Err(ErrorCode::InvalidParams));
}

#[test]
fn a_tree_numbers_what_can_be_pressed_and_tells_a_field_from_a_label() {
    let at = |y: f64| Rect::new(20.0, y, 200.0, 24.0);
    let press = |role: &str, y: f64| Element::new(role).frame(at(y)).actions(&["AXPress"]);
    let mut wifi = press("AXCheckBox", 120.0).title("와이파이");
    wifi.value = Some("1".to_owned());
    let mut secret = Element::new("AXTextField").title("암호").frame(at(200.0));
    secret.subrole = Some("AXSecureTextField".to_owned());
    secret.value = Some("hunter2".to_owned());
    let window = Element::new("AXWindow").frame(Rect::new(0.0, 0.0, 700.0, 800.0));
    let tree = Node::new(Element::new("AXApplication")).with(vec![
        Node::new(window).with(
            vec![
                press("AXButton", 40.0).title("보내기"),
                Element::new("AXStaticText")
                    .title("받는 사람")
                    .frame(at(80.0)),
                wifi,
                Element::new("AXTextField").title("이름").frame(at(160.0)),
                secret,
            ]
            .into_iter()
            .map(Node::new)
            .collect(),
        ),
    ]);
    let fake = Arc::new(fake_computer().with_tree(412, tree));
    let core = seeing("computer-tree-states", &fake);
    let nodes = read(&core, MIRA, "computer.ax.tree", json!({})).unwrap()["nodes"].clone();
    let told = |key: &str| -> Vec<Value> {
        let nodes = nodes.as_array().unwrap().iter().skip(1);
        nodes.map(|node| node[key].clone()).collect()
    };
    let none = Value::Null;
    let numbers = [json!(1), none.clone(), json!(2), json!(3), json!(4)];
    assert_eq!(told("number"), numbers);
    assert_eq!(told("field")[3..], [json!(true), json!(true)]);
    assert_eq!(
        told("field")[..3],
        [none.clone(), none.clone(), none.clone()]
    );
    assert_eq!(told("checked")[2], "on");
    assert!(!nodes.to_string().contains("hunter2"));
    // Found by itself, one has no number: it was drawn on no picture.
    let found = json!({ "title": "와이파이" });
    let found = read(&core, MIRA, "computer.ax.find", found).unwrap()["elements"][0].clone();
    assert_eq!((&found["checked"], &found["number"]), (&json!("on"), &none));
}

pub fn paged(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = seeing(tag, fake);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, PAGE, true);
    grant(&core, PAGE, see(None));
    for who in [PAGE, MIRA, APP] {
        grant(&core, who, control(None));
    }
    core
}

pub fn check(core: &Core, who: &str) -> Result<Value, ErrorCode> {
    let params = json!({ "scope": control(None) });
    call(core, who, "computer.check", params).map_err(|e| e.code)
}

fn oks(answer: &Value) -> Vec<(String, bool)> {
    let checks = answer["checks"].as_array().unwrap();
    checks
        .iter()
        .map(|c| (c["check"].as_str().unwrap().to_owned(), c["ok"] == true))
        .collect()
}

#[test]
fn the_check_looks_reads_and_moves_and_only_for_the_page() {
    let window = Node::new(Element::new("AXWindow").title("Start Page"));
    let tree = Node::new(Element::new("AXApplication").title("Safari")).with(vec![window]);
    let display = Rect::new(0.0, 0.0, 1440.0, 900.0);
    let blank = Screenshot::solid(display, 0.1, [0, 0, 0, 255]).unwrap();
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, tree)
            .with_screenshot(Target::Display(1), blank),
    );
    let core = paged("computer-check", &fake);
    for who in [MIRA, APP] {
        assert_eq!(check(&core, who), Err(ErrorCode::PermissionDenied), "{who}");
    }
    let start = fake.pointer();
    let found = oks(&check(&core, PAGE).unwrap());
    let names: Vec<&str> = found.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(
        names,
        [
            "accessibility",
            "screen-recording",
            "displays",
            "pictures",
            "windows",
            "controls",
            "pointer"
        ]
    );
    // A picture of nothing is what macOS gives an app it does not let look.
    let failed: Vec<&str> = found
        .iter()
        .filter(|(_, ok)| !ok)
        .map(|(name, _)| name.as_str())
        .collect();
    assert_eq!(failed, ["pictures"]);
    assert_eq!(fake.pointer(), start, "the pointer is back");
}

#[test]
fn a_check_without_the_permissions_says_which_and_why() {
    let fake = Arc::new(fake_computer().with_permissions(false, false));
    let core = paged("computer-check-denied", &fake);
    let answer = check(&core, PAGE).unwrap();
    let found = oks(&answer);
    for name in ["accessibility", "screen-recording", "pictures", "controls"] {
        assert!(
            found.contains(&(name.to_owned(), false)),
            "{name}: {answer}"
        );
    }
    let why = answer["checks"].as_array().unwrap();
    let pictures = why.iter().find(|c| c["check"] == "pictures").unwrap();
    assert!(pictures["error"].is_string(), "{pictures}");
}

#[test]
fn an_apps_icon_comes_by_bundle_id_or_name_at_twice_the_points() {
    let png = |n: u8| vec![0x89, b'P', b'N', b'G', n];
    let fake = Arc::new(
        fake_computer()
            .with_listed(vec![
                Installed::new("com.apple.Notes", "메모").also("Notes"),
            ])
            .with_icon(SAFARI, png(1))
            .with_icon("com.apple.Notes", png(2)),
    );
    let core = seeing("computer-icons", &fake);
    let apps = json!(["com.apple.safari", "notes", "TextEdit", "Nothing"]);
    let icons = read(
        &core,
        MIRA,
        "computer.apps.icons",
        json!({ "apps": apps, "size": 16 }),
    )
    .unwrap()["icons"]
        .clone();
    // Safari by its id in another case, Notes by a name it goes by; TextEdit has no icon to give
    // and Nothing is no app, so both are left out.
    assert_eq!(icons.as_array().unwrap().len(), 2, "{icons}");
    assert_eq!(icons[0]["app"], "com.apple.safari");
    assert_eq!(icons[0]["bundleId"], SAFARI);
    assert_eq!(icons[0]["name"], "Safari");
    assert_eq!(icons[0]["image"], "iVBORwE=");
    assert_eq!(icons[0]["mediaType"], "image/png");
    assert_eq!(icons[1]["bundleId"], "com.apple.Notes");
    assert_eq!(icons[1]["name"], "메모");
    let sizes: Vec<u32> = fake
        .calls()
        .into_iter()
        .filter_map(|call| match call {
            desk_computer::fake::Call::Icon(_, pixels) => Some(pixels),
            _ => None,
        })
        .collect();
    assert!(sizes.iter().all(|&pixels| pixels == 32), "{sizes:?}");
    // A scope that names apps reaches only those; a caller with no grant reaches none.
    grant(&core, APP, see(Some(&[TEXTEDIT])));
    let narrow = json!({ "apps": ["Safari"], "scope": see(Some(&[TEXTEDIT])) });
    let none = call(&core, APP, "computer.apps.icons", narrow).unwrap();
    assert_eq!(none["icons"], json!([]));
    let stranger = call(
        &core,
        "example.other",
        "computer.apps.icons",
        json!({
            "apps": ["Safari"], "scope": see(None)
        }),
    );
    assert_eq!(
        stranger.map_err(|e| e.code),
        Err(ErrorCode::PermissionDenied)
    );
    // A computer that cannot give icons says so.
    let without = seeing("computer-icons-none", &super::fake::fake());
    let unsupported = read(
        &without,
        MIRA,
        "computer.apps.icons",
        json!({ "apps": ["Safari"] }),
    );
    assert_eq!(unsupported, Err(ErrorCode::Unsupported));
}
