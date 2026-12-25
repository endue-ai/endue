//! The host of windows on the compositor (#81; `packages/runtime/src/surface/host.ts`,
//! `layout.ts`, `edges.ts` and `frames/*`): what the compositor draws for the desktop in front and
//! in which order, from one `Desk` state.
//!
//! - `bars`: the bands the bars float in and the free area between them (ADR 0028, ADR 0132).
//! - `tabs`: each window's body under its title bar, and the strip of its tabs (ADR 0270).
//! - [`Plan`] (`Desk::host_plan`): every window of the desktop in front back to front, at its
//!   rectangle on screen, with its title, its fill's title clearance, and the box of the tab it
//!   shows and what that is: an app's surface, or a view the page draws (the launcher, a sample
//!   view); which
//!   apps are in sight (ADR 0070's cover); and where the page's system layer (bars, Eris,
//!   menus) is drawn above the windows (`page`): the screen without what the page draws of a
//!   window (its title bar's tools, its own views, its tabs' strip) under another window, which is
//!   drawn at its window's place.
//! - `budget`: the live budget (ADR 0134): who keeps a renderer, who sleeps, who wakes.
//! - `surfaces`: the surfaces made and the lifecycle steps (`specs/surface/v0`) each look calls
//!   for: never a reload for a tab, the drawer or a desktop switch (ADR 0040's reload goes).
//!
//! Plain data again: the compositor's shell turns a plan into a scene and the steps into protocol
//! messages; the runtime publishes the state it keeps (ADR 0151, ADR 0156).

mod bars;
mod budget;
mod cut;
mod out;
mod parts;
mod shown;
mod surfaces;
mod tabs;

use std::collections::{BTreeMap, BTreeSet};

pub use bars::{Bars, ERIS_H, ERIS_W, bars};
pub use budget::{Decision, LiveBudget};
pub use cut::{intersect, subtract};
pub use out::OutWindow;
pub use parts::{PagePart, cut_out, page_parts};
pub use shown::{Laid, PageShown, QUIET_MS};
pub use surfaces::{FrameDoc, FrameState, Seat, Step, Surfaces};
pub use tabs::{BORDER, TAB_STRIP, TITLE, TITLE_END, TITLE_START, body_of, strip_of, title_bar_of};

use crate::clearance::{TitleClearance, TopChrome, title_clearance};
use crate::coordinates::{is_floating, screen_rect};
use crate::cover::covered_apps_zoomed;
use crate::desk::Desk;
use crate::geometry::screen_area;
use crate::placed::APP_VIEW;
use crate::snapshot::Seen;
use crate::types::{Fill, Placement, Rect, Size};

/// What a window shows, on screen: the tab it shows (ADR 0270). A window's other tabs have no
/// place on screen, so their apps have no seat.
#[derive(Clone, Debug, PartialEq)]
pub struct HostPane {
    pub id: String,
    /// What it shows, resolved: `app:<id>` for an app's surface, else the page's view.
    pub view: String,
    /// The app whose surface it shows; `None` for a view the page draws.
    pub app: Option<String>,
    pub title: String,
    /// Its box in the window: the window's body.
    pub rect: Rect,
    /// The strip of the window's tabs, which the page draws, in a window of more than one tab.
    pub head: Option<Rect>,
    /// What it shows: its box under the strip.
    pub body: Rect,
    /// The tab in use, in the window in use.
    pub focused: bool,
}

impl HostWindow {
    /// Where `r`, a box of it as the plan lays it out (its rect, a pane's body), is drawn on
    /// screen: zoomed with the canvas for a normal window (ADR 0550).
    pub fn on_screen(&self, r: Rect) -> Rect {
        crate::zoom::zoomed(r, self.zoom)
    }

    /// Where it is drawn on screen.
    pub fn seen(&self) -> Rect {
        self.on_screen(self.rect)
    }

    /// What the page draws of it, at its place in the stack: its title bar's icon and tools, and
    /// what its tab leaves to the page.
    pub fn drawn_by_page(&self) -> Vec<Rect> {
        let mut all = vec![self.title_bar];
        all.extend(self.panes.iter().flat_map(HostPane::drawn_by_page));
        all
    }

    /// Where its title's text goes, which the compositor draws over the page's title bar.
    pub fn title_text(&self) -> Rect {
        let (start, end) = self.title_insets();
        let bar = self.title_bar;
        let x = self.rect.x + start;
        Rect::new(x, bar.y, (self.rect.right() - end - x).max(0.0), bar.h)
    }

    /// From its left and right edges, where its title's text starts and ends: past the icon and
    /// before the tools, both moved in by the top chips' clearance of a fill (ADR 0132).
    pub fn title_insets(&self) -> (f64, f64) {
        title_insets_of(self.clearance)
    }
}

/// The same for a window whose title keeps `clearance`: what the window manager reads of a window
/// it hit-tests where it is drawn (#124).
pub fn title_insets_of(clearance: TitleClearance) -> (f64, f64) {
    let pad = |clear: Option<f64>, own: f64| clear.map_or(own, |c| c.max(own));
    let start = pad(clearance.left, 12.0) - 12.0 + TITLE_START + BORDER;
    let end = pad(clearance.right, 8.0) - 8.0 + TITLE_END + BORDER;
    (start, end)
}

impl HostPane {
    /// What the page draws of it: its window's strip of tabs, and the whole of a view of its own.
    pub fn drawn_by_page(&self) -> Vec<Rect> {
        match self.app {
            None => vec![self.rect],
            Some(_) => self.head.into_iter().collect(),
        }
    }
}

/// One window of the desktop in front, on screen.
#[derive(Clone, Debug, PartialEq)]
pub struct HostWindow {
    pub id: String,
    pub rect: Rect,
    /// Its stacking level (`cover::z_of`): windows floating by choice above the rest; within
    /// each kind the focused one on top, pinned ones above the unpinned, then the order of use.
    pub level: usize,
    pub focused: bool,
    pub pinned: bool,
    pub floating: bool,
    /// The zoom it is drawn at: the canvas's for a normal window, 1 for a floating one (ADR 0550).
    pub zoom: f64,
    /// The part of the app it fills, a floating window's only.
    pub fill: Option<Fill>,
    /// How far its title keeps clear of the top chips at each end.
    pub clearance: TitleClearance,
    /// The title bar's text: the title of the tab it shows.
    pub title: String,
    /// Its title bar, whose icon and tools the page draws.
    pub title_bar: Rect,
    /// The tab it shows: one, always.
    pub panes: Vec<HostPane>,
    /// None: a window's inside no longer splits (ADR 0270). The compositor's shell still reads it.
    pub dividers: Vec<Rect>,
    /// Where the page's picture shows it: where it is drawn, unless the window manager moves it
    /// ahead of the page (#80) or the page has not painted where its DOM has it yet (`PageShown`).
    pub page: Rect,
    /// Where the page's DOM lays it out: the page hears the pointer on its parts there.
    pub heard: Rect,
    /// What the page draws of it, from the page to where it is drawn (`parts.rs`).
    pub page_parts: Vec<PagePart>,
}

/// What the compositor draws for the desktop in front, on a `screen`-sized app.
#[derive(Clone, Debug, PartialEq)]
pub struct Plan {
    pub screen: Size,
    /// The canvas's zoom, at which normal windows are drawn (`HostWindow::seen`, ADR 0550).
    pub zoom: f64,
    pub bars: Bars,
    /// Back to front.
    pub windows: Vec<HostWindow>,
    /// The apps in sight: in a window of the desktop in front that is not wholly covered or
    /// off the screen.
    pub shown: BTreeSet<String>,
    /// The app with the keys: the one the tab in use shows.
    pub focused_app: Option<String>,
    /// Where the page's system layer is drawn above every window: the screen without what the
    /// page draws of a window (`HostWindow::drawn_by_page`) where another window lies over it;
    /// that is drawn with its window, at its place in the stack.
    pub page: Vec<Rect>,
    /// The windows out of the canvas, each in an OS window of its own (#235): drawn by nobody
    /// here, their apps in sight and seated at their OS windows' sizes.
    pub out: Vec<OutWindow>,
}

impl Plan {
    /// Where app `app` sits: the frontmost window showing it, and whether it is in sight.
    /// One in a tab its window does not show has no seat.
    pub fn seat(&self, app: &str) -> Seat {
        let pane = (self.windows.iter().rev())
            .flat_map(|w| w.panes.iter())
            .find(|p| p.app.as_deref() == Some(app));
        if pane.is_none()
            && let Some(out) = self.out.iter().find(|w| w.apps.iter().any(|p| p == app))
        {
            return Seat {
                size: Some((out.frame.w, out.frame.h)),
                visible: true,
            };
        }
        Seat {
            size: pane.map(|p| (p.body.w, p.body.h)),
            visible: pane.is_some() && self.shown.contains(app),
        }
    }

    pub fn window(&self, id: &str) -> Option<&HostWindow> {
        self.windows.iter().find(|w| w.id == id)
    }

    /// Every window's tab showing app `app`, back to front.
    pub fn panes_of<'a>(&'a self, app: &'a str) -> impl Iterator<Item = &'a HostPane> + 'a {
        (self.windows.iter())
            .flat_map(|w| w.panes.iter())
            .filter(move |p| p.app.as_deref() == Some(app))
    }
}

/// Where windows are drawn, and shown by the page, other than where their placements put them
/// (#80): a window a gesture holds or that glides, and one the page has not moved yet. By id, on
/// screen.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Places {
    pub drawn: BTreeMap<String, Rect>,
    /// Where the page's picture shows a window, which its parts are taken from (`PageShown`).
    pub page: BTreeMap<String, Rect>,
    /// Where the page's DOM lays a window out, which hears the pointer on its parts, where it is
    /// not where the picture shows it yet.
    pub heard: BTreeMap<String, Rect>,
    /// Windows the page's picture does not show yet: drawn without what the page draws of them.
    pub unpainted: BTreeSet<String>,
    /// What the picture may still show of windows gone from the page: never drawn above the
    /// windows.
    pub stale: Vec<Rect>,
    /// The system layer's parts where the page shows them, drawn whole above every window: what
    /// the page draws of a window leaves them out.
    pub over: Vec<Rect>,
    /// The snap preview and the window it lies under: what the page draws of the windows below
    /// it is drawn with them, under it (#159 finding 19).
    pub preview: Option<(Rect, String)>,
    /// The windows drawn from a page of their own (ADR 0201): the desk's page draws nothing of
    /// them, so nothing of it is kept under the windows for their sake.
    pub own: BTreeSet<String>,
}

impl Desk {
    /// The plan of the desktop in front on a `vw`×`vh` app, the top chips' edges `top` measured
    /// by whoever draws them; `seen` names the page's own views.
    pub fn host_plan(&self, vw: f64, vh: f64, top: TopChrome, seen: &dyn Seen) -> Plan {
        self.host_plan_at(vw, vh, top, seen, &Places::default())
    }

    /// The same with windows drawn or laid out by the page at `places`.
    pub fn host_plan_at(
        &self,
        vw: f64,
        vh: f64,
        top: TopChrome,
        seen: &dyn Seen,
        places: &Places,
    ) -> Plan {
        let here = self.here();
        let (pan, rail) = (self.pan_of(&here), self.rail_shown(here.as_str()));
        let windows = self.windows_of(here.as_str());
        let focused = self.focused.as_deref();
        let levels = self.used.levels(&windows, focused);
        let apps = |p: &Placement| self.shown_apps(p);
        let zoom = self.zoom_of(&here);
        let covered = covered_apps_zoomed(&windows, &levels, apps, (pan, zoom), vw, vh, rail);
        let mut shown = BTreeSet::new();
        for p in &windows {
            shown.extend(
                self.shown_apps(p)
                    .into_iter()
                    .filter(|id| !covered.contains(id)),
            );
        }
        let out = self.out_plan();
        shown.extend(out.iter().flat_map(|w| w.apps.iter().cloned()));
        // Equal levels keep desk order, as the page's stacking does.
        let stack = self.used.stack(&windows, focused);
        let hosted: Vec<HostWindow> = (stack.into_iter())
            .map(|(level, p)| {
                let at = screen_rect(p, pan, vw, vh, rail);
                let drawn = places.drawn.get(&p.id).copied().unwrap_or(at);
                let mut w = self.host_window(p, level, drawn, top, seen);
                let page = places.page.get(&p.id).copied().unwrap_or(at);
                if places.unpainted.contains(&p.id) {
                    w.page_parts.clear();
                } else if page != drawn {
                    let laid = self.host_window(p, level, page, top, seen);
                    w.page = page;
                    w.page_parts = page_parts(&laid, &w);
                }
                w.page_parts = cut_out(&w.page_parts, &places.over);
                w.heard = places.heard.get(&p.id).copied().unwrap_or(w.page);
                w
            })
            .collect();
        // The page is one picture: where it draws part of a window under another (its icons,
        // its views), drawing it again above every window would put that part over the other.
        // Each title's text is the compositor's own, drawn over the page's title bar. A window
        // the page lays out elsewhere than it is drawn leaves all of that place to its window.
        // A window drawn from its own page has none of this in the desk's page: kept out of the
        // system layer all the same, its title's box and what lay under the windows above it cut
        // the soft shadow of a pill or a notice lying over them into rectangles, stepped like the
        // windows piled under it.
        let paged = |w: &&HostWindow| !places.own.contains(&w.id);
        let mut under: Vec<Rect> = (hosted.iter().filter(paged))
            .map(|w| w.on_screen(w.title_text()))
            .collect();
        under.extend(places.stale.iter().copied());
        // The snap preview is drawn over every window but the one it lies under.
        let preview =
            (places.preview.as_ref()).filter(|(_, by)| hosted.iter().any(|w| &w.id == by));
        for (i, w) in hosted.iter().enumerate() {
            if places.own.contains(&w.id) {
                continue;
            }
            // A zoomed window is drawn elsewhere than the page lays it out too (ADR 0550).
            let moved = w.page != w.rect || w.zoom != crate::zoom::UNZOOMED;
            let tinted = preview.filter(|(_, by)| *by != w.id).map(|(r, _)| *r);
            for (part, _) in &w.page_parts {
                if moved {
                    under.push(*part);
                    continue;
                }
                let over = hosted[i + 1..]
                    .iter()
                    .map(HostWindow::seen)
                    .chain(tinted)
                    .filter_map(|u| intersect(*part, u));
                under.extend(over);
            }
        }
        Plan {
            screen: Size { w: vw, h: vh },
            zoom,
            bars: bars(vw, vh, &self.layout()),
            windows: hosted,
            shown,
            focused_app: self.focused_app(),
            page: subtract(screen_area(vw, vh), &under),
            out,
        }
    }

    fn host_window(
        &self,
        p: &Placement,
        level: usize,
        rect: Rect,
        top: TopChrome,
        seen: &dyn Seen,
    ) -> HostWindow {
        let focused = self.focused.as_deref() == Some(p.id.as_str());
        let floating = is_floating(p);
        let fill = p.fill.filter(|_| floating);
        let tab = p.shown();
        let resolved = self.resolve(p, &tab.view);
        let app = resolved.strip_prefix(APP_VIEW).map(String::from);
        let title = match &app {
            Some(app) => (self.adopted.iter().find(|a| &a.id == app))
                .map_or_else(|| app.clone(), |a| a.title.clone()),
            None => seen.title(&tab.view).unwrap_or_else(|| tab.view.clone()),
        };
        let whole = body_of(rect);
        let (head, body) = strip_of(whole, p.tabs().len() > 1);
        let panes = vec![HostPane {
            id: tab.id,
            view: resolved,
            app,
            title: title.clone(),
            rect: whole,
            head,
            body,
            focused,
        }];
        let mut w = HostWindow {
            id: p.id.clone(),
            rect,
            level,
            focused,
            pinned: p.pinned,
            floating,
            zoom: if floating {
                1.0
            } else {
                self.zoom_of(&self.here())
            },
            fill,
            clearance: title_clearance(fill, top),
            title,
            title_bar: title_bar_of(rect),
            panes,
            dividers: Vec::new(),
            page: rect,
            heard: rect,
            page_parts: Vec::new(),
        };
        w.page_parts = parts::in_place(&w);
        w
    }
}
