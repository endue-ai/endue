//! The desk the seen tests share (ADR 0852): Safari in front on a shop's page and TextEdit behind
//! it with a letter and a password box, on desk-computer's fake, a core on it with a hand-set
//! clock, an opener that records the pages it opens, and a folder for what was on screen.
#![allow(dead_code)]

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use desk_computer::apps::App;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::front::Front;
use desk_computer::screen::Window;
use desk_computer::{Computer, Rect};
use desk_core::Core;
use desk_sys::Error;
use desk_sys::shell::Opener;
use serde_json::{Value, json};

use super::support::*;

pub const T0: u64 = 1_800_000_000;
pub const SAFARI: i32 = 412;
pub const TEXTEDIT: i32 = 530;
pub const PAGE: &str = "https://shop.example/item/1?ref=mail";

#[derive(Clone, Default)]
pub struct Opened(pub Arc<Mutex<Vec<String>>>);

impl Opener for Opened {
    fn open_url(&self, url: &str) -> Result<(), Error> {
        self.0.lock().unwrap().push(url.to_owned());
        Ok(())
    }
    fn open_url_in(&self, url: &str, app: &str) -> Result<(), Error> {
        self.0.lock().unwrap().push(format!("{app} {url}"));
        Ok(())
    }
    fn reveal(&self, _path: &Path) -> Result<(), Error> {
        Ok(())
    }
}

pub fn at(secs: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(T0 + secs)
}

/// `at(secs)` as seen.* writes a time.
pub fn stamp(secs: u64) -> String {
    let whole = desk_app_host::rfc3339(at(secs));
    format!("{}.000Z", whole.trim_end_matches('Z'))
}

pub fn app(pid: i32, name: &str, bundle: &str, active: bool) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active,
        hidden: false,
        regular: true,
    }
}

pub fn window(id: u32, pid: i32, name: &str, title: &str) -> Window {
    Window {
        id,
        pid,
        app: name.to_owned(),
        bundle_id: None,
        title: Some(title.to_owned()),
        bounds: Rect::new(0.0, 25.0, 1200.0, 800.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

/// An app whose window, at path 0, holds `children`.
pub fn tree(title: &str, children: Vec<Node>) -> Node {
    let window = Node::new(Element::new("AXWindow").title(title)).with(children);
    Node::new(Element::new("AXApplication")).with(vec![window])
}

pub fn text(line: &str) -> Node {
    Node::new(Element::new("AXStaticText").value(line))
}

pub fn front(title: &str, url: Option<&str>, secure: bool) -> Front {
    Front {
        title: Some(title.to_owned()),
        selection: None,
        url: url.map(str::to_owned),
        document: None,
        secure,
    }
}

/// Safari in front on a shop's page, and TextEdit behind it with a letter and a password box.
pub fn screen() -> FakeComputer {
    let shop = tree(
        "MacBook Air - Shop",
        vec![text("맥북에어 13형 할인가격 1,290,000원"), text("무료배송")],
    );
    let letter = tree(
        "Letter",
        vec![
            text("Dear Mira, the keys are under the mat."),
            Node::new(
                Element::new("AXTextField")
                    .subrole("AXSecureTextField")
                    .value("hunter2"),
            ),
        ],
    );
    FakeComputer::new()
        .with_apps(vec![
            app(SAFARI, "Safari", "com.apple.Safari", true),
            app(TEXTEDIT, "TextEdit", "com.apple.TextEdit", false),
        ])
        .with_windows(vec![
            window(7, SAFARI, "Safari", "MacBook Air - Shop"),
            window(9, TEXTEDIT, "TextEdit", "Letter"),
        ])
        .with_tree(SAFARI, shop)
        .with_tree(TEXTEDIT, letter)
        .with_front(SAFARI, Ok(front("MacBook Air - Shop", Some(PAGE), false)))
        .with_front(TEXTEDIT, Ok(front("Letter", None, false)))
        .with_focus(Some(vec![0]), None)
}

pub struct Desk {
    pub core: Core,
    pub clock: Arc<Hand>,
    pub fake: Arc<FakeComputer>,
    pub opened: Opened,
}

pub fn desk(home: &Path, fake: FakeComputer) -> Desk {
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let clock = Arc::new(Hand::new(at(0)));
    let fake = Arc::new(fake);
    let opened = Opened::default();
    let core = Core::new(roots(home))
        .with_init_file(init)
        .with_computer(Arc::clone(&fake) as Arc<dyn Computer>)
        .with_clock(clock.clone())
        .with_opener(opened.clone())
        .with_seen_dir(home.join("seen"));
    Desk {
        core,
        clock,
        fake,
        opened,
    }
}

impl Desk {
    pub fn tick(&self, secs: u64) {
        self.clock.set(secs);
        self.core.tick_seen_at(at(secs));
    }

    pub fn set(&self, key: &str, value: Value) {
        let params = json!({ "key": key, "value": value });
        call(&self.core, "desk", "settings.set", params).unwrap();
    }

    pub fn call(&self, method: &str, params: Value) -> Value {
        call(&self.core, "desk", method, params).unwrap()
    }

    pub fn find(&self, words: &str) -> Vec<Value> {
        let found = self.call("seen.search", json!({ "words": words }));
        found["hits"].as_array().unwrap().clone()
    }

    pub fn kept(&self) -> u64 {
        self.call("seen.status", json!({}))["kept"]
            .as_u64()
            .unwrap()
    }

    pub fn trees(&self) -> usize {
        let calls = self.fake.calls();
        calls.iter().filter(|c| matches!(c, Call::Tree(..))).count()
    }
}
