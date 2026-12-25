//! Runtime requests for the window manager's desk, tabs, desktops, drawer, profile and session.
//! Each edit applies to the desk, arranger or undo stack and publishes the new state.
//! Answers include created ids, apps to unmount and undo results. Times are wall-clock milliseconds.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::arrange::arrange_area;
use crate::desk::{ArrangeKind, Arranged, Arranger, Desk, OnRemove};
use crate::desktops::DesktopRef;
use crate::drawer::DrawerItem;
use crate::hints::WindowHints;
use crate::interact::{Change, Geometry};
use crate::layout::Saved;
use crate::tiling::GAP;
use crate::types::{Offset, Placement, Point, Size};
use crate::undo::Undo;

/// What becomes of a removed desktop's windows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Windows {
    Move,
    Close,
}

/// One change the runtime asks for.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case")]
pub enum Edit {
    Saved {
        saved: Saved,
    },
    /// Switch profiles and put the old profile's other windows in the drawer.
    SwitchProfile {
        saved: Saved,
        #[serde(default)]
        titles: BTreeMap<String, String>,
        now: i64,
    },
    /// What `desk.shell.layouts`' session layer holds now: the layouts moved and the list.
    Moved {
        value: Value,
    },
    /// The moved desktops back as the profile saved them, and its list.
    Revert,
    /// The session record as it was saved (`restore` in `shell/link.ts`).
    Restore {
        #[serde(default)]
        desktop: Value,
        #[serde(default)]
        pan: Value,
        /// The drawer's items as saved: read one by one, those it cannot read left out.
        #[serde(default)]
        drawer: Value,
        #[serde(default)]
        slots: Value,
        now: i64,
    },
    Drawer {
        items: Vec<DrawerItem>,
    },
    /// Adopt an app's surface in its current free area.
    Adopt {
        id: String,
        title: String,
        /// What its manifest asks of its window (ADR 0226).
        #[serde(default)]
        window: Option<WindowHints>,
    },
    Release {
        id: String,
    },
    /// Open window `id` on the desktop in front, at `placement` or its default place, focused.
    Open {
        id: String,
        #[serde(default)]
        placement: Option<Placement>,
    },
    /// Place or replace a window on the named desktop, or the current desktop.
    Place {
        #[serde(default)]
        desktop: Option<String>,
        placement: Placement,
    },
    /// Take window `id` out of a desktop's layout (the one in front when none); nothing unmounts.
    Unplace {
        #[serde(default)]
        desktop: Option<String>,
        id: String,
    },
    /// The geometry a drag leaves, used by hosts without compositor input.
    SetGeometry {
        geometry: Geometry,
    },
    ShowApp {
        id: String,
    },
    OpenView {
        view: String,
    },
    /// ⌘N: answers the new window's id.
    NewWindow,
    /// A window in use, showing the tab named (the one it shows when none is).
    Focus {
        window: String,
        #[serde(default)]
        tab: Option<String>,
    },
    /// No window in use.
    Blur,
    /// The stop `step` places on in the focus order; answers it.
    FocusNext {
        step: i64,
    },
    /// Add a tab of the same kind (ADR 0270) and answer its id, or null if refused.
    AddTab {
        window: String,
        view: String,
    },
    /// A tab dropped outside its strip: answers the id of its new window or null.
    DetachTab {
        window: String,
        tab: String,
        at: Point,
    },
    /// Answers the apps to unmount.
    CloseTab {
        #[serde(default)]
        window: Option<String>,
        #[serde(default)]
        tab: Option<String>,
    },
    /// The window in use shows the tab `step` places on (1 next, -1 previous), wrapping around.
    StepTab {
        step: i64,
    },
    /// Answers the apps to unmount.
    CloseWindow {
        id: String,
    },
    ShowInTab {
        window: String,
        tab: String,
        view: String,
    },
    TogglePin {
        id: String,
    },
    ToggleFloating {
        id: String,
    },
    PutAway {
        id: String,
        name: String,
        now: i64,
    },
    BringBack {
        item: String,
    },
    MoveEris {
        #[serde(default)]
        at: Option<Offset>,
    },
    /// Bring a desktop to the front: with the window it had in use (`switch-to`), or with none.
    SwitchTo {
        desktop: DesktopRef,
    },
    SetDesktop {
        desktop: DesktopRef,
    },
    StepDesktop {
        by: i64,
    },
    /// Answers the new desktop's id, or null at the cap.
    AddDesktop {
        #[serde(default)]
        name: Option<String>,
        #[serde(default)]
        go: bool,
    },
    RenameDesktop {
        desktop: DesktopRef,
        name: String,
    },
    /// To position `at` (from 1), or by `by` places.
    ReorderDesktop {
        desktop: DesktopRef,
        #[serde(default)]
        at: Option<i64>,
        #[serde(default)]
        by: Option<i64>,
    },
    /// Answers `{ name, closed }` (the apps to unmount), or null for the last desktop.
    RemoveDesktop {
        desktop: DesktopRef,
        windows: Windows,
    },
    /// Answers whether it moved; `before` is where it was before a drag that ended there.
    MoveToDesktop {
        window: String,
        desktop: DesktopRef,
        #[serde(default)]
        before: Option<Placement>,
    },
    /// To a new desktop at the end; answers whether it moved (false at the cap).
    MoveToNew {
        window: String,
        #[serde(default)]
        before: Option<Placement>,
    },
    /// The last move or removal taken back; answers whether there was one.
    UndoDesktop,
    /// The canvas of a desktop (the one in front when none) at `to`.
    Pan {
        #[serde(default)]
        desktop: Option<String>,
        to: Offset,
    },
    /// A desktop's canvas (the one in front when none) zoomed to `to`, its pan kept (ADR 0550).
    Zoom {
        #[serde(default)]
        desktop: Option<String>,
        to: f64,
    },
    /// A wheel step from the current pan, which may be ahead of the page's last revision.
    PanBy {
        by: Offset,
    },
    /// Pan just enough to bring window `id` wholly into sight; answers whether it panned.
    Reveal {
        id: String,
    },
    /// Tile or cascade the desktop in front; answers what it replaced (`Arranged`), or null.
    Arrange {
        kind: ArrangeKind,
        now: i64,
    },
    /// Put an arrangement back (`from`, an answer the undo stack kept, else the latest); answers
    /// what came back, or null.
    RestoreArrangement {
        #[serde(default)]
        from: Option<Arranged>,
    },
}

/// In-memory history for arrangements and desktop undo.
#[derive(Clone, Debug, Default)]
pub struct Kept {
    pub arranger: Arranger,
    pub undo: Undo,
}

/// Apply `edit` to `desk` on a `screen`-sized app; what it answers.
pub fn apply(desk: &mut Desk, kept: &mut Kept, edit: &Edit, screen: Size) -> Value {
    match edit {
        Edit::Saved { saved } => desk.lay_out(saved.clone()),
        Edit::SwitchProfile { saved, titles, now } => {
            let title = |id: &str| titles.get(id).cloned().unwrap_or_else(|| id.to_string());
            desk.switch_profile(saved.clone(), title, *now);
        }
        Edit::Moved { value } => desk.take_moved(value),
        Edit::Revert => desk.revert(),
        Edit::Restore {
            desktop,
            pan,
            drawer,
            slots,
            now,
        } => desk.restore_session(desktop, pan, drawer, slots, *now),
        Edit::Drawer { items } => desk.set(|d| d.drawer = items.clone()),
        Edit::Adopt { id, title, window } => {
            // From under the top bars down: Eris at rest is in the talk line (ADR 0254).
            desk.adopt(id, title, arrange_area(screen.w, screen.h, false));
            desk.hint(id, *window);
        }
        Edit::Release { id } => desk.release(id),
        Edit::Open { id, placement } => desk.open_surface(id, placement.clone()),
        Edit::Place { desktop, placement } => {
            let at = desk.named_or_here(desktop.as_deref());
            desk.edit_at(at.as_str(), |l| {
                l.surfaces.retain(|p| p.id != placement.id);
                l.surfaces.push(placement.clone());
            });
        }
        Edit::Unplace { desktop, id } => {
            let at = desk.named_or_here(desktop.as_deref());
            desk.edit_at(at.as_str(), |l| l.surfaces.retain(|p| &p.id != id));
        }
        Edit::SetGeometry { geometry } => {
            let desktop = desk.here();
            let geometry = geometry.clone();
            Change::Window { desktop, geometry }.apply(desk);
        }
        Edit::ShowApp { id } => desk.show_app(id),
        Edit::OpenView { view } => desk.open_view(view),
        Edit::NewWindow => return json!(desk.new_window()),
        Edit::Focus { window, tab } => desk.focus_tab(window, tab.as_deref()),
        Edit::Blur => desk.set(|d| {
            d.focused = None;
            d.tab = None;
        }),
        Edit::FocusNext { step } => return json!(desk.focus_next(*step)),
        Edit::AddTab { window, view } => return json!(desk.add_tab(window, view)),
        Edit::DetachTab { window, tab, at } => {
            return json!(desk.detach_tab(window, tab, *at, screen, &[]));
        }
        Edit::CloseTab { window, tab } => {
            let apps = desk.close_tab(window.as_deref(), tab.as_deref());
            return released(desk, apps);
        }
        Edit::StepTab { step } => desk.step_tab(*step),
        Edit::CloseWindow { id } => {
            let apps = desk.close_window(id);
            return released(desk, apps);
        }
        Edit::ShowInTab { window, tab, view } => desk.show_in_tab(window, tab, view),
        Edit::TogglePin { id } => desk.toggle_pin(id),
        Edit::ToggleFloating { id } => desk.toggle_floating(id, screen.w, screen.h),
        Edit::PutAway { id, name, now } => desk.put_away(id, name, *now),
        Edit::BringBack { item } => desk.bring_back(item),
        Edit::MoveEris { at } => desk.move_eris(*at),
        Edit::SwitchTo { desktop } => desk.switch_to(desktop.clone()),
        Edit::SetDesktop { desktop } => desk.set_desktop(desktop.clone()),
        Edit::StepDesktop { by } => desk.step_desktop(*by),
        Edit::AddDesktop { name, go } => {
            let id = desk.add_desktop(name.as_deref());
            if let (Some(id), true) = (&id, go) {
                desk.switch_to(id.as_str());
            }
            return json!(id);
        }
        Edit::RenameDesktop { desktop, name } => desk.rename_desktop(desktop.clone(), name),
        Edit::ReorderDesktop { desktop, at, by } => {
            let id = desk.id_of(desktop.clone());
            let here = crate::math::signed(crate::desktops::position_of(desk.desktops(), &id));
            let to = at.unwrap_or(here.saturating_add(by.unwrap_or(0)));
            desk.reorder_desktop(id.as_str(), to);
        }
        Edit::RemoveDesktop { desktop, windows } => {
            return kept.undo.remove(desk, desktop.clone(), *windows);
        }
        Edit::MoveToDesktop {
            window,
            desktop,
            before,
        } => {
            return json!(
                kept.undo
                    .move_to(desk, window, desktop.clone(), before.as_ref())
            );
        }
        Edit::MoveToNew { window, before } => {
            let Some(id) = desk.add_desktop(None) else {
                return json!(false);
            };
            return json!(kept.undo.move_to(desk, window, id.into(), before.as_ref()));
        }
        Edit::UndoDesktop => return json!(kept.undo.undo(desk)),
        Edit::Pan { desktop, to } => desk.set_pan(desk.named_or_here(desktop.as_deref()), *to),
        Edit::Zoom { desktop, to } => desk.set_zoom(desk.named_or_here(desktop.as_deref()), *to),
        Edit::PanBy { by } => {
            // By what the screen shows, whatever the zoom (ADR 0550).
            let id = desk.here();
            let (pan, zoom) = (desk.pan_of(&id), desk.zoom_of(&id));
            desk.set_pan(id, Offset::new(pan.x + by.x / zoom, pan.y + by.y / zoom));
        }
        Edit::Reveal { id } => return json!(desk.reveal(id, screen.w, screen.h)),
        Edit::Arrange { kind, now } => {
            let arranged = kept
                .arranger
                .arrange(desk, *kind, screen.w, screen.h, GAP, *now);
            return json!(arranged);
        }
        Edit::RestoreArrangement { from } => {
            return json!(kept.arranger.restore(desk, from.as_ref()));
        }
    }
    Value::Null
}

/// Release closed apps before publishing the desk, then return their ids for unmount (ADR 0040).
pub(crate) fn released(desk: &mut Desk, apps: Vec<String>) -> Value {
    for app in &apps {
        desk.release(app);
    }
    json!(apps)
}

impl From<Windows> for OnRemove {
    fn from(w: Windows) -> Self {
        match w {
            Windows::Move => OnRemove::Move,
            Windows::Close => OnRemove::Close,
        }
    }
}
