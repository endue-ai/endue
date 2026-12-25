//! What the checks of the mouse by voice stand on (ADR 0900): a Finder window of files and buttons on
//! a fake computer of two displays, a session that hears Korean, and what the mouse did.

use std::fs;
use std::sync::{Arc, Mutex};

use desk_computer::apps::App as Running;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::input::{Button, Event};
use desk_computer::screen::Display;
use desk_computer::{Action, Control, Rect, Verdict};
use desk_handsfree::{Heard, Screen, Session, Tag};
use desk_memory::learned::LocalLessons;
use desk_spoken::{Lang, Mark, Shown, builtin};
use desk_sys::system::fake::FakeSystem;

pub const FINDER: i32 = 21;
pub const NOTES: i32 = 22;

#[derive(Default)]
pub struct Drawn {
    pub tags: Mutex<Vec<Tag>>,
    pub list: Mutex<Vec<String>>,
}

impl Screen for Drawn {
    fn show(&self, _: &Shown) {}
    fn numbers(&self, tags: &[Tag]) {
        *self.tags.lock().unwrap() = tags.to_vec();
    }
    fn list(&self, items: &[String]) {
        *self.list.lock().unwrap() = items.to_vec();
    }
}

pub fn app(pid: i32, name: &str) -> Running {
    Running {
        pid,
        name: name.to_owned(),
        bundle_id: Some(format!("com.example.{name}")),
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

pub fn display(id: u32, bounds: Rect, main: bool) -> Display {
    Display {
        id,
        bounds,
        work: bounds,
        scale: 2.0,
        main,
        builtin: main,
    }
}

/// The main display, and a larger one to its left that starts higher up.
pub fn two() -> Vec<Display> {
    vec![
        display(2, Rect::new(-1920.0, -180.0, 1920.0, 1080.0), false),
        display(1, Rect::new(0.0, 0.0, 1440.0, 900.0), true),
    ]
}

pub fn button(title: &str, x: f64, y: f64) -> Node {
    let element = Element::new("AXButton").title(title);
    let frame = Rect::new(x, y, 80.0, 24.0);
    Node::new(element.frame(frame).actions(&["AXPress"]))
}

/// A file in the list: a text nothing says can be pressed.
pub fn file(name: &str, y: f64) -> Node {
    let mut element = Element::new("AXStaticText").frame(Rect::new(120.0, y, 300.0, 20.0));
    element.value = Some(name.to_owned());
    Node::new(element)
}

/// A window of `items` at 100, 100, 800 wide and 600 high.
pub fn window(items: Vec<Node>) -> Node {
    let frame = Rect::new(100.0, 100.0, 800.0, 600.0);
    let window = Node::new(Element::new("AXWindow").title("문서").frame(frame)).with(items);
    Node::new(Element::new("AXApplication").title("Finder")).with(vec![window])
}

/// Numbered in this order: 1 새로 만들기, 2 보내기, 3 휴지통.
pub fn finder() -> Node {
    window(vec![
        button("새로 만들기", 120.0, 120.0),
        button("보내기", 220.0, 120.0),
        file("옛 보고서.pdf", 200.0),
        file("보고서.pdf", 230.0),
        file("보고서", 260.0),
        file("지난달 보고.pdf", 900.0),
        button("휴지통", 700.0, 600.0),
    ])
}

pub struct Rig {
    pub fake: Arc<FakeComputer>,
    pub drawn: Arc<Drawn>,
    pub session: Session,
    pub dir: std::path::PathBuf,
}

impl Drop for Rig {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

impl Rig {
    pub fn hear(&self, line: &str) -> Shown {
        match self.session.hear(line, true) {
            Heard::Shown(shown) | Heard::Eris { shown, .. } | Heard::Ask(shown) => shown,
            Heard::Quiet => panic!("“{line}” showed nothing"),
        }
    }

    pub fn done(&self, line: &str) {
        let shown = self.hear(line);
        assert_eq!(shown.mark, Mark::Done, "“{line}”: {}", shown.line);
    }

    /// What the mouse pressed and let go of since the last call: the button, which click it was
    /// and where.
    pub fn presses(&self, seen: &mut usize) -> Vec<(Button, u8, f64, f64)> {
        let posted = self.fake.posted();
        let new = posted[*seen..].iter().filter_map(|event| match event {
            Event::Down { at, button, clicks } => {
                Some((*button, *clicks, at.x.round(), at.y.round()))
            }
            _ => None,
        });
        let new = new.collect();
        *seen = posted.len();
        new
    }

    /// Where the last drag started and ended.
    pub fn dragged(&self) -> [(f64, f64); 2] {
        let posted = self.fake.posted();
        let down = posted.iter().rev().find_map(|event| match event {
            Event::Down { at, .. } => Some((at.x.round(), at.y.round())),
            _ => None,
        });
        let up = posted.iter().rev().find_map(|event| match event {
            Event::Up { at, .. } => Some((at.x.round(), at.y.round())),
            _ => None,
        });
        assert!(
            posted
                .iter()
                .any(|event| matches!(event, Event::Drag { .. }))
        );
        [down.expect("a press"), up.expect("a release")]
    }

    pub fn numbers(&self) -> Vec<u32> {
        let tags = self.drawn.tags.lock().unwrap();
        tags.iter().map(|tag| tag.number).collect()
    }
}

pub fn rig(name: &str, tree: Node) -> Rig {
    let name = format!("desk-handsfree-point-{name}-{}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    let _ = fs::remove_dir_all(&dir);
    let fake = Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(FINDER, "Finder"), app(NOTES, "Notes")])
            .with_tree(FINDER, tree)
            .with_tree(NOTES, Node::new(Element::new("AXApplication")))
            .with_displays(two())
            .with_focus(Some(vec![0]), None),
    );
    fake.bring_to_front(FINDER);
    let drawn = Arc::new(Drawn::default());
    let session = Session::new(
        Lang::Ko,
        Arc::new(Control::new(fake.clone(), |_: &Action| Verdict::Allow)),
        builtin().expect("the connectors read"),
        Arc::new(LocalLessons::open(&dir).expect("the lessons open")),
        Arc::new(FakeSystem::new()),
        drawn.clone(),
    )
    .with_code(|| 47);
    Rig {
        fake,
        drawn,
        session,
        dir,
    }
}
