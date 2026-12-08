//! The steps a person, an app or the runtime takes on a desk: the runtime's edits, the window
//! commands and the pointer. A step names a window, a desktop or a drawer item by its place among
//! those there when it runs, so a run still makes sense with steps taken out of it.

use std::collections::BTreeMap;

use desk_wm::edits::Windows;
use desk_wm::interact::{GRIPS, Grip};
use desk_wm::*;
use proptest::prelude::*;

use crate::common::{at, layout};

/// A window, a desktop or a drawer item, by its place among those there.
pub type Pick = usize;

#[derive(Clone, Copy, Debug)]
pub enum Step {
    NewWindow,
    OpenView(usize),
    DropFile,
    /// An app's window mounts, or unmounts by itself.
    Mount(usize),
    Unmount(Pick),
    AddTab(Pick),
    DetachTab(Pick, f64, f64),
    CloseTab(Pick),
    Close(Pick),
    Focus(Pick),
    FocusNext(i64),
    PutAway(Pick),
    BringBack(Pick),
    Pin(Pick),
    Float(Pick),
    Maximize(Pick),
    Snap(Pick, Fill),
    Move(Pick, f64, f64),
    Resize(Pick, f64, f64),
    /// The window dragged by its title bar, or by one of its edges.
    Drag(Pick, f64, f64),
    Pull(Pick, Grip, f64, f64),
    PopOut(Pick),
    Dock(Pick),
    SwitchTo(Pick),
    AddDesktop(bool),
    Reorder(Pick, i64),
    Remove(Pick, Windows),
    MoveTo(Pick, Pick),
    MoveToNew(Pick),
    Undo,
    Pan(f64, f64),
    Reveal(Pick),
    Arrange(ArrangeKind),
    /// The desktop in front's last arrangement put back, or the one the desk's undo names.
    RestoreArrangement(Option<Pick>),
    Revert,
    Profile(usize),
    Screen(usize),
}

pub const VIEWS: [&str; 4] = ["notes", "calendar", "agent:ana", "keys"];
pub const APPS: [&str; 3] = ["endue.mail", "endue.terminal", "endue.music"];
/// Wider than 1048: on a narrower app a window opened where `default_placement` says (x 1000 at
/// most) has no title bar in reach. Not mended here (#928).
pub const SCREENS: [Size; 4] = [
    Size {
        w: 1440.0,
        h: 900.0,
    },
    Size {
        w: 1280.0,
        h: 800.0,
    },
    Size {
        w: 1920.0,
        h: 1080.0,
    },
    Size {
        w: 1152.0,
        h: 720.0,
    },
];
const FILLS: [Fill; 8] = [
    Fill::Left,
    Fill::Right,
    Fill::Top,
    Fill::Bottom,
    Fill::TopLeft,
    Fill::TopRight,
    Fill::BottomLeft,
    Fill::BottomRight,
];

/// The two profiles a run switches between: what each places, and its desktops.
pub fn profile(n: usize) -> Saved {
    let notes = at("notes", "endue.notes", 140.0, 260.0, 380.0, 300.0);
    let calendar = at("calendar", "endue.calendar", 520.0, 240.0, 560.0, 400.0);
    let mail = at("endue.mail", "endue.mail", 200.0, 120.0, 700.0, 500.0);
    let mut saved = Saved::default();
    if n == 0 {
        saved.desktops = BTreeMap::from([
            ("1".into(), layout(vec![notes, mail])),
            ("2".into(), layout(vec![calendar])),
        ]);
    } else {
        saved.list.truncate(2);
        saved.list.push(Desktop {
            id: "7".into(),
            name: "Reading".into(),
        });
        saved.desktops = BTreeMap::from([("7".into(), layout(vec![notes, calendar]))]);
    }
    saved
}

/// Whole pixels up to `most` either way, as the pointer and a pan come to rest.
fn px(most: i32) -> impl Strategy<Value = f64> {
    (-most..=most).prop_map(f64::from)
}

fn step() -> impl Strategy<Value = Step> {
    let pick = || 0usize..24;
    let by = || (pick(), px(900), px(900));
    let windows = prop_oneof![
        3 => Just(Step::NewWindow),
        3 => (0..VIEWS.len()).prop_map(Step::OpenView),
        1 => Just(Step::DropFile),
        3 => (0..APPS.len()).prop_map(Step::Mount),
        1 => pick().prop_map(Step::Unmount),
        2 => pick().prop_map(Step::AddTab),
        2 => (pick(), 0i32..1440, 0i32..900)
            .prop_map(|(w, x, y)| Step::DetachTab(w, x.into(), y.into())),
        1 => pick().prop_map(Step::CloseTab),
        2 => pick().prop_map(Step::Close),
    ];
    let states = prop_oneof![
        2 => pick().prop_map(Step::Focus),
        1 => (-2i64..=2).prop_map(Step::FocusNext),
        3 => pick().prop_map(Step::PutAway),
        3 => pick().prop_map(Step::BringBack),
        1 => pick().prop_map(Step::Pin),
        2 => pick().prop_map(Step::Float),
        1 => pick().prop_map(Step::PopOut),
        1 => pick().prop_map(Step::Dock),
    ];
    let places = prop_oneof![
        2 => pick().prop_map(Step::Maximize),
        3 => (pick(), prop::sample::select(FILLS.to_vec())).prop_map(|(w, f)| Step::Snap(w, f)),
        2 => by().prop_map(|(w, x, y)| Step::Move(w, x, y)),
        2 => by().prop_map(|(w, x, y)| Step::Resize(w, x, y)),
        3 => by().prop_map(|(w, x, y)| Step::Drag(w, x, y)),
        2 => (by(), prop::sample::select(GRIPS.to_vec()))
            .prop_map(|((w, x, y), grip)| Step::Pull(w, grip, x, y)),
        2 => (px(2000), px(2000)).prop_map(|(x, y)| Step::Pan(x, y)),
        1 => pick().prop_map(Step::Reveal),
    ];
    let kind = prop_oneof![Just(ArrangeKind::Tile), Just(ArrangeKind::Cascade)];
    let arranged = prop_oneof![
        2 => kind.prop_map(Step::Arrange),
        1 => proptest::option::of(pick()).prop_map(Step::RestoreArrangement),
        1 => (0..SCREENS.len()).prop_map(Step::Screen),
    ];
    let desktops = prop_oneof![
        4 => pick().prop_map(Step::SwitchTo),
        1 => any::<bool>().prop_map(Step::AddDesktop),
        1 => (pick(), 1i64..6).prop_map(|(d, to)| Step::Reorder(d, to)),
        2 => (pick(), any::<bool>()).prop_map(|(d, close)| {
            Step::Remove(d, if close { Windows::Close } else { Windows::Move })
        }),
        3 => (pick(), pick()).prop_map(|(w, d)| Step::MoveTo(w, d)),
        1 => pick().prop_map(Step::MoveToNew),
        3 => Just(Step::Undo),
        1 => (0usize..8).prop_map(|n| if n == 0 { Step::Revert } else { Step::Profile(n % 2) }),
    ];
    prop_oneof![
        6 => windows,
        5 => states,
        6 => places,
        2 => arranged,
        5 => desktops,
    ]
}

pub fn steps() -> impl Strategy<Value = Vec<Step>> {
    proptest::collection::vec(step(), 1..48)
}
