//! The data every part of the window manager shares: rects, offsets, a window's placement and the
//! fills it can take. The shapes and names are the runtime's (`SurfacePlacement` in
//! `packages/runtime/src/modes/types.ts`), so a profile or a session saved by the web desk reads
//! here unchanged and writes back the same JSON. Numbers are `f64` pixels, as in the runtime.

use serde::{Deserialize, Serialize};

/// A rectangle in pixels, its origin at the top left.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub const fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Self { x, y, w, h }
    }

    /// Its right edge, `x + w`.
    pub fn right(&self) -> f64 {
        self.x + self.w
    }

    /// Its bottom edge, `y + h`.
    pub fn bottom(&self) -> f64 {
        self.y + self.h
    }

    /// Whether the two share any area (touching edges do not).
    pub fn overlaps(&self, other: &Rect) -> bool {
        self.x < other.right()
            && other.x < self.right()
            && self.y < other.bottom()
            && other.y < self.bottom()
    }
}

/// A point, or how far the canvas is panned: the canvas's origin on screen.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Offset {
    pub x: f64,
    pub y: f64,
}

impl Offset {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}

/// A point on screen, in app pixels.
pub type Point = Offset;

/// A width and a height.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Size {
    pub w: f64,
    pub h: f64,
}

/// Room kept on each side of an area.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Insets {
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub bottom: f64,
}

/// What a filled window takes: the whole app (ADR 0132), an edge's half or a corner's quarter
/// (ADR 0128). A drag snaps to every fill but `Full`, which the title bar's double-click and
/// Maximize give.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Fill {
    Full,
    Left,
    Right,
    Top,
    Bottom,
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

impl Fill {
    /// A quarter: one of the four corners.
    pub fn is_quarter(self) -> bool {
        matches!(
            self,
            Fill::TopLeft | Fill::TopRight | Fill::BottomLeft | Fill::BottomRight
        )
    }

    /// The bottom half or a bottom quarter.
    pub fn is_bottom(self) -> bool {
        matches!(self, Fill::Bottom | Fill::BottomLeft | Fill::BottomRight)
    }
}

/// Where a filled window comes back to: its place before it filled, in the coordinates of the mode
/// it had then, and that mode (`floating`; absent in layouts saved before snaps floated). A window
/// maximized from a half or a quarter also keeps that part (`fill`, never `Full`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Restore {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floating: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<Fill>,
}

impl Restore {
    pub fn rect(&self) -> Rect {
        Rect::new(self.x, self.y, self.w, self.h)
    }
}

/// One tab of a window (ADR 0270): its id (`p1`, `p2`, ..., the ids panes had, so a saved layout
/// and `desk.windows.list` keep theirs) and the view it shows: `"calendar"`, `"launcher"`,
/// `"agent:<id>"`, `"app:<key>"`, ... The operations on a window's tabs are the tabs module's.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tab {
    pub id: String,
    pub view: String,
}

impl Tab {
    /// A tab named `id` showing `view`.
    pub fn new(id: impl Into<String>, view: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            view: view.into(),
        }
    }
}

/// A window's tabs as a layout stores them: a list, or the pane tree a layout saved while a
/// window could be split inside (`panes`, before ADR 0270), whose panes become tabs, first to last.
#[derive(Deserialize)]
#[serde(untagged)]
enum StoredTabs {
    Tabs(Vec<Tab>),
    Panes(SavedPane),
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum SavedPane {
    View {
        id: String,
        view: String,
    },
    Split {
        a: Box<SavedPane>,
        b: Box<SavedPane>,
    },
}

impl SavedPane {
    fn tabs(self, out: &mut Vec<Tab>) {
        match self {
            SavedPane::View { id, view } => out.push(Tab { id, view }),
            SavedPane::Split { a, b } => {
                a.tabs(out);
                b.tabs(out);
            }
        }
    }
}

fn stored_tabs<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Vec<Tab>>, D::Error> {
    let tabs = match Option::<StoredTabs>::deserialize(d)? {
        None => return Ok(None),
        Some(StoredTabs::Tabs(tabs)) => tabs,
        Some(StoredTabs::Panes(tree)) => {
            let mut tabs = Vec::new();
            tree.tabs(&mut tabs);
            tabs
        }
    };
    Ok(Some(tabs).filter(|t| !t.is_empty()))
}

/// A window on a desktop. A normal one (`floating` absent or false) keeps world pixels on the
/// desktop's canvas and moves with its pan; a floating one keeps the 1440×900 reference frame and
/// stays put on screen, above the normal ones.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Placement {
    pub id: String,
    pub app: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floating: Option<bool>,
    /// Absent: one tab showing the view named by `id`. A layout saved with `panes` reads here.
    #[serde(
        default,
        alias = "panes",
        deserialize_with = "stored_tabs",
        skip_serializing_if = "Option::is_none"
    )]
    pub tabs: Option<Vec<Tab>>,
    /// The tab it shows; absent, or naming one it does not have: its first.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tab: Option<String>,
    /// Present only while the window fills the app or a part of it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub restore: Option<Restore>,
    /// The part it fills until moved or resized. A fill floats the window (ADR 0128); a normal
    /// window filled before fills floated keeps the world rect it was filled to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<Fill>,
    /// Out of the canvas, in an OS window of its own at this frame (#235, ADR 0205), in points of
    /// the OS's desktop. Its place on the canvas stays where it was, for when it docks back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out: Option<Rect>,
}

impl Placement {
    /// A normal, unpinned window of one pane at `rect`.
    pub fn new(id: impl Into<String>, app: impl Into<String>, rect: Rect) -> Self {
        Self {
            id: id.into(),
            app: app.into(),
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
            pinned: false,
            floating: None,
            tabs: None,
            tab: None,
            restore: None,
            fill: None,
            out: None,
        }
    }

    /// Its stored rect, in the coordinates of its mode.
    pub fn rect(&self) -> Rect {
        Rect::new(self.x, self.y, self.w, self.h)
    }

    pub fn set_rect(&mut self, r: Rect) {
        self.x = r.x;
        self.y = r.y;
        self.w = r.w;
        self.h = r.h;
    }

    /// Its tabs, first to last: as saved, or one tab `p1` showing the view named by its id.
    pub fn tabs(&self) -> Vec<Tab> {
        match &self.tabs {
            Some(tabs) if !tabs.is_empty() => tabs.clone(),
            _ => vec![Tab::new("p1", self.id.clone())],
        }
    }

    /// The tab it shows: the one `tab` names, else its first.
    pub fn shown(&self) -> Tab {
        let mut tabs = self.tabs();
        let at = (self.tab.as_deref())
            .and_then(|id| tabs.iter().position(|t| t.id == id))
            .unwrap_or(0);
        tabs.swap_remove(at)
    }
}

/// An app surface the runtime handed to the window manager: its window's slot, kept while it
/// stays mounted, the pan its desktop had when it arrived (`at`) and the app's free area then
/// (`area`, #158), so the slot opens in sight and inside the app.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Adopted {
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub at: Option<Offset>,
    /// The free area its slot is laid in; `None`: the reference frame's (`geometry::FREE`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub area: Option<Rect>,
    /// What its manifest asks of its window (`hints.rs`, ADR 0226).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hints: Option<crate::hints::WindowHints>,
}

/// A key as the DOM names it (`KeyboardEvent.key`: `"ArrowLeft"`, `"Tab"`, `"Enter"`, ...), with
/// the modifiers the window manager reads.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyPress {
    pub key: String,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub meta: bool,
    #[serde(default)]
    pub ctrl: bool,
}

impl KeyPress {
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            key: key.into(),
            ..Self::default()
        }
    }

    /// The same key with Shift held.
    pub fn with_shift(mut self) -> Self {
        self.shift = true;
        self
    }
}
