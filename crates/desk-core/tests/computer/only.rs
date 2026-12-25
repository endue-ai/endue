//! One window for every agent (ADR 0900): only the Computer page sets it; then an agent sees and
//! acts in that window alone, what the window opens included, and once it is closed nothing is
//! reached until the person chooses again.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Screenshot, Target, Window};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const PAGE: &str = "endue.computer";

fn framed(role: &str, title: &str, x: f64) -> Element {
    Element::new(role)
        .title(title)
        .frame(Rect::new(x, 0.0, 700.0, 800.0))
}

/// Safari with a menu bar and two windows: 7 on the left (in front) and 8 on the right under
/// TextEdit's 9.
fn two_windows() -> Arc<FakeComputer> {
    let button = Element::new("AXButton").title("다음").actions(&["AXPress"]);
    let tree = Node::new(Element::new("AXApplication").title("Safari")).with(vec![
        Node::new(framed("AXWindow", "Safari window", 0.0)).with(vec![Node::new(button.clone())]),
        Node::new(framed("AXWindow", "메일", 720.0)).with(vec![Node::new(button)]),
        Node::new(Element::new("AXMenuBar")),
    ]);
    let shot = Screenshot::solid(Rect::new(0.0, 0.0, 700.0, 800.0), 0.1, [9, 9, 9, 255]).unwrap();
    let mut second = window(8, 412, "Safari", SAFARI, 720.0);
    second.title = Some("메일".to_owned());
    Arc::new(
        fake_computer()
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(9, 530, "TextEdit", TEXTEDIT, 720.0),
                second,
            ])
            .with_screenshot(Target::Window(7), shot)
            .with_tree(412, tree),
    )
}

fn paged(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, PAGE, true);
    for who in [PAGE, MIRA, APP] {
        grant(&core, who, see(None));
        grant(&core, who, control(None));
    }
    core
}

fn only(core: &Core, who: &str, window: Option<u32>) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "scope": control(None) });
    if let Some(window) = window {
        params["window"] = json!(window);
    }
    call(core, who, "computer.only", params)
}

fn read(core: &Core, who: &str, method: &str, mut params: Value) -> Result<Value, ErrorCode> {
    params["scope"] = see(None);
    call(core, who, method, params).map_err(|e| e.code)
}

fn press(core: &Core, window: u32) -> Result<Value, desk_bridge::BridgeError> {
    let element = json!({ "pid": 412, "path": [window, 0], "role": "AXButton" });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, MIRA, "computer.ax.perform", params)
}

const DENIED: ErrorCode = ErrorCode::PermissionDenied;

#[test]
fn only_the_page_keeps_agents_to_a_window() {
    let fake = two_windows();
    let core = paged("computer-only-page", &fake);
    for who in [MIRA, APP] {
        assert_eq!(only(&core, who, Some(7)).unwrap_err().code, DENIED, "{who}");
    }
    let gone = only(&core, PAGE, Some(77)).unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
    let status = |who| read(&core, who, "computer.permissions.status", json!({})).unwrap();
    assert!(status(PAGE).get("only").is_none());
    assert_eq!(only(&core, PAGE, Some(7)).unwrap()["window"]["id"], 7);
    assert_eq!(status(MIRA)["only"]["title"], "Safari window");
    assert!(only(&core, PAGE, None).unwrap().get("window").is_none());
    assert!(status(PAGE).get("only").is_none());
}

#[test]
fn a_window_no_agent_may_look_into_is_not_chosen() {
    let fake = two_windows();
    let mut kept = window(5, 600, "1Password", "com.1password.1password", 0.0);
    kept.title = Some("Vault".to_owned());
    let own = i32::try_from(std::process::id()).unwrap();
    let desk = window(6, own, "endue", "ai.endue.desktop", 0.0);
    fake.set_windows(vec![kept, desk, window(7, 412, "Safari", SAFARI, 0.0)]);
    let core = paged("computer-only-kept", &fake);
    only(&core, PAGE, Some(7)).unwrap();
    for (id, says) in [(5, "1Password"), (6, "the desk itself")] {
        let refused = only(&core, PAGE, Some(id)).unwrap_err();
        assert_eq!(refused.code, DENIED);
        assert!(refused.message.contains(says), "{}", refused.message);
        assert!(!refused.message.contains("Vault"), "{}", refused.message);
    }
    // The one chosen before stays.
    let status = read(&core, PAGE, "computer.permissions.status", json!({})).unwrap();
    assert_eq!(status["only"]["id"], 7);
}

#[test]
fn an_agent_sees_that_window_and_nothing_else() {
    let fake = two_windows();
    let core = paged("computer-only-see", &fake);
    only(&core, PAGE, Some(7)).unwrap();
    let shot = |target: Value| {
        let params = json!({ "target": target });
        read(&core, MIRA, "computer.screenshot", params)
    };
    assert!(shot(json!({ "window": 7 })).is_ok());
    for other in [json!({ "window": 8 }), json!({ "window": 9 })] {
        assert_eq!(shot(other), Err(DENIED));
    }
    assert_eq!(
        read(&core, MIRA, "computer.screenshot", json!({})),
        Err(DENIED)
    );
    let listed = read(&core, MIRA, "computer.windows", json!({ "all": true })).unwrap();
    assert_eq!(listed["windows"].as_array().unwrap().len(), 1);
    let page = read(&core, PAGE, "computer.windows", json!({})).unwrap();
    assert_eq!(
        page["windows"].as_array().unwrap().len(),
        3,
        "the person chooses here"
    );

    let tree = |pid: i32, path: Value| {
        let params = json!({ "root": { "pid": pid, "path": path } });
        read(&core, MIRA, "computer.ax.tree", params)
    };
    let whole = tree(412, json!([])).unwrap();
    assert_eq!(
        whole["nodes"][0]["title"], "Safari window",
        "the window, not the app"
    );
    assert!(tree(412, json!([0, 0])).is_ok());
    assert!(tree(412, json!([2])).is_ok(), "its app's menu bar");
    assert_eq!(tree(412, json!([1])), Err(DENIED));
    assert_eq!(tree(530, json!([])), Err(DENIED));
}

#[test]
fn an_agent_acts_in_that_window_and_in_what_it_opens() {
    let fake = two_windows();
    let core = paged("computer-only-act", &fake);
    let deliveries = core.events().subscribe_addressed();
    only(&core, PAGE, Some(7)).unwrap();
    let click = |x: f64| click(&core, MIRA, x, control(None));
    assert_eq!(click(900.0).unwrap_err().code, DENIED, "TextEdit's window");
    assert_eq!(
        press(&core, 1).unwrap_err().code,
        DENIED,
        "Safari's other window"
    );
    let hide = json!({ "pid": 412, "scope": control(None) });
    for method in ["computer.apps.hide", "computer.apps.quit"] {
        let refused = call(&core, MIRA, method, hide.clone()).unwrap_err();
        assert_eq!(refused.code, DENIED, "{method}");
    }
    let launch = json!({ "bundleId": TEXTEDIT, "scope": control(None) });
    let refused = call(&core, MIRA, "computer.apps.launch", launch).unwrap_err();
    assert_eq!(refused.code, DENIED);
    assert!(
        named(&deliveries, "perm.approval").is_empty(),
        "no card for any of them"
    );
    assert!(fake.acts().is_empty());

    approved_once(&core, &deliveries, || click(100.0)).unwrap();
    approved_once(&core, &deliveries, || press(&core, 0)).unwrap();
    // A menu the window opened hangs over its edge.
    let menu = Window {
        layer: 101,
        bounds: Rect::new(600.0, 20.0, 260.0, 300.0),
        ..window(70, 412, "Safari", SAFARI, 0.0)
    };
    let mut windows = vec![menu];
    windows.extend([
        window(7, 412, "Safari", SAFARI, 0.0),
        window(9, 530, "TextEdit", TEXTEDIT, 720.0),
    ]);
    fake.set_windows(windows);
    approved_once(&core, &deliveries, || click(800.0)).unwrap();
}

#[test]
fn keys_and_verbs_go_only_while_that_window_is_in_front() {
    let fake = two_windows();
    let core = paged("computer-only-keys", &fake);
    let deliveries = core.events().subscribe_addressed();
    only(&core, PAGE, Some(7)).unwrap();
    let keys = || {
        let params = json!({ "keys": ["down"], "scope": control(None) });
        call(&core, MIRA, "computer.input.keys", params)
    };
    approved_once(&core, &deliveries, keys).unwrap();
    let verb = |app: &str| {
        let params = json!({ "app": app, "verb": "tab.new", "scope": control(None) });
        call(&core, MIRA, "computer.do", params)
    };
    assert_eq!(verb(TEXTEDIT).unwrap_err().code, DENIED);
    fake.set_windows(vec![
        window(8, 412, "Safari", SAFARI, 720.0),
        window(7, 412, "Safari", SAFARI, 0.0),
    ]);
    assert_eq!(
        keys().unwrap_err().code,
        DENIED,
        "Safari's other window has them"
    );
    assert_eq!(verb(SAFARI).unwrap_err().code, DENIED);
}

#[test]
fn a_closed_window_is_not_replaced_by_the_screen() {
    let fake = two_windows();
    let core = paged("computer-only-closed", &fake);
    only(&core, PAGE, Some(7)).unwrap();
    fake.set_windows(vec![window(9, 530, "TextEdit", TEXTEDIT, 720.0)]);
    let refused = click(&core, MIRA, 900.0, control(None)).unwrap_err();
    assert_eq!(refused.code, DENIED);
    assert!(refused.message.contains("is closed"), "{}", refused.message);
    assert_eq!(
        read(&core, MIRA, "computer.screenshot", json!({})),
        Err(DENIED)
    );
    let status = read(&core, PAGE, "computer.permissions.status", json!({})).unwrap();
    assert_eq!(
        status["only"]["onScreen"], false,
        "the page says it is closed"
    );
    only(&core, PAGE, None).unwrap();
    let deliveries = core.events().subscribe_addressed();
    approved_once(&core, &deliveries, || {
        click(&core, MIRA, 900.0, control(None))
    })
    .unwrap();
}
