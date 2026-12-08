//! One desk taking the steps of a run (`steps.rs`), and what it is saved and opened again as.

use std::collections::BTreeMap;

use desk_wm::edits::{Edit, Windows};
use desk_wm::interact::{Kind, Motion, Op, Out, Wm};
use desk_wm::*;
use serde_json::{Value, json};

use crate::common::EPOCH;
use crate::places::{DRAWER, is_away, parted, places, slots, unmounted};
use crate::steps::{APPS, Pick, SCREENS, Step, VIEWS, profile};

/// What a step did that the properties must know.
#[derive(Debug, Default)]
pub struct Did {
    /// The windows it closed, as it was asked to.
    pub closed: Vec<String>,
    /// The window it answered that it opened.
    pub opened: Option<String>,
    /// The window it resized, and whether by its top edge.
    pub resized: Option<(String, bool)>,
}

/// One desk, and the steps it takes.
pub struct Run {
    pub wm: Wm,
    seq: u64,
    /// The last number each app's windows took, as the runtime counts them (`instances.ts`).
    numbers: BTreeMap<String, u32>,
    /// What the arrangements answered, which the desk's undo hands back.
    arranged: Vec<Arranged>,
    files: usize,
}

/// The `n`-th of `list`, round it.
fn pick<T: Clone>(list: &[T], n: Pick) -> Option<T> {
    list.get(n % list.len().max(1)).cloned()
}

impl Run {
    /// A desk with a profile's windows on two desktops, and two apps mounted.
    pub fn new() -> Run {
        let mut wm = Wm::new();
        wm.set_motion(Motion::none());
        wm.start(Desk::new(profile(0)), SCREENS[0]);
        let mut run = Run {
            wm,
            seq: 0,
            numbers: BTreeMap::new(),
            arranged: Vec::new(),
            files: 0,
        };
        run.adopt(APPS[0]);
        run.adopt(APPS[1]);
        run
    }

    /// The runtime's `edit`; what it answers.
    fn edit(&mut self, edit: Edit) -> Value {
        self.seq += 1;
        let out = self.wm.edit(self.seq, &[edit]);
        let answered = out.into_iter().find_map(|o| match o {
            Out::Publish(p) => p.answered,
            _ => None,
        });
        answered.map_or(Value::Null, |a| a.values[0].clone())
    }

    fn adopt(&mut self, key: &str) {
        self.edit(Edit::Adopt {
            id: key.into(),
            title: key.into(),
            window: None,
        });
    }

    /// The key an app's next window takes: its first one's while that is not open, else a number
    /// none took before.
    fn mint(&mut self, app: &str) -> String {
        if !self.wm.desk().holds(app) {
            return app.into();
        }
        let n = self.numbers.entry(app.into()).or_insert(1);
        *n += 1;
        format!("{app}@{n}")
    }

    /// The button pressed on window `id` at `from`, dragged by `dx`, `dy` and let go.
    fn drag(&mut self, kind: Kind, from: Point, dx: f64, dy: f64) {
        let Size { w, h } = self.wm.screen();
        if from.x < 0.0 || from.y < 0.0 || from.x >= w || from.y >= h {
            return;
        }
        let to = Point::new(from.x + dx, from.y + dy);
        self.wm.pressed(from);
        self.wm.grab(kind, from, 0.0);
        self.wm.moved(to, 0.0);
        self.wm.released(to, 0.0);
    }

    /// The desk after the runtime starts again with the same profile and the same apps: what it
    /// saves (`keepShell` in `shell/link.ts`), written and read back.
    pub fn reopened(&self) -> Desk {
        let desk = self.wm.desk();
        let slots: serde_json::Map<String, Value> = (desk.adopted.iter())
            .filter(|a| !is_away(desk, &a.id))
            .map(|a| (a.id.clone(), json!({ "slot": a.slot, "at": a.at })))
            .collect();
        let here = desk.desktops().iter().position(|d| d.id == desk.here());
        let saved = json!({
            "layouts": self.wm.view().moved,
            "pan": desk.pan,
            "desktop": here.unwrap() + 1,
            "drawer": desk.drawer,
            "slots": slots,
        });
        let saved: Value = serde_json::from_str(&saved.to_string()).unwrap();
        // Only an app's first window comes back (ADR 0212); one in the drawer sleeps until used.
        let first = desk.adopted.iter().filter(|a| app_of(&a.id) == a.id);
        let (asleep, awake): (Vec<_>, Vec<_>) = first.partition(|a| is_away(desk, &a.id));
        let adopt = |a: &Adopted| Edit::Adopt {
            id: a.id.clone(),
            title: a.title.clone(),
            window: None,
        };
        let mut edits = vec![Edit::Moved {
            value: saved["layouts"].clone(),
        }];
        edits.extend(awake.into_iter().map(adopt));
        edits.push(Edit::Restore {
            desktop: saved["desktop"].clone(),
            pan: saved["pan"].clone(),
            drawer: saved["drawer"].clone(),
            slots: saved["slots"].clone(),
            now: EPOCH,
        });
        edits.extend(asleep.into_iter().map(adopt));
        let mut next = Wm::new();
        next.start(Desk::new(desk.saved.clone()), self.wm.screen());
        next.edit(1, &edits);
        next.desk().clone()
    }

    /// Take one step, if there is what it names.
    pub fn take(&mut self, step: Step) -> Did {
        self.try_step(step).unwrap_or_default()
    }

    fn try_step(&mut self, step: Step) -> Option<Did> {
        let desk = self.wm.desk().clone();
        let front: Vec<String> = desk.windows().into_iter().map(|p| p.id).collect();
        let window = |n| pick(&front, n);
        let out: Vec<String> = desk.out_windows().into_iter().map(|(_, p)| p.id).collect();
        let desktop = |n| pick(desk.desktops(), n).map(|d| DesktopRef::Id(d.id));
        let mut did = Did::default();
        match step {
            Step::NewWindow => did.opened = self.edit(Edit::NewWindow).as_str().map(String::from),
            Step::OpenView(n) => {
                let view = VIEWS[n].into();
                self.edit(Edit::OpenView { view });
            }
            Step::DropFile => {
                self.files += 1;
                let mut items = vec![DrawerItem {
                    id: format!("file-{}", self.files),
                    kind: DrawerKind::File,
                    name: format!("{}.pdf", self.files),
                    at: EPOCH,
                    placement: None,
                }];
                items.extend(desk.drawer.clone());
                self.edit(Edit::Drawer { items });
            }
            Step::Mount(n) => {
                let key = self.mint(APPS[n]);
                self.adopt(&key);
            }
            Step::Unmount(n) => {
                let id = pick(&desk.adopted, n)?.id;
                // In its slot it has no place to come back to.
                let slotted = slots(&desk, &desk.here()).contains(&id);
                did.closed.extend(slotted.then(|| id.clone()));
                self.edit(Edit::Release { id });
            }
            Step::AddTab(n) => {
                let p = desk.window(&window(n)?)?;
                let app = desk.tab_kind(&p)?;
                let key = self.mint(&app);
                // While an app's own window is placed but the app is not running, a new tab takes
                // the window's name (`mint` in `instances.ts`), and both then show one app. Not
                // mended here (#928).
                if desk.window_ids().contains(&key) {
                    return None;
                }
                // The runtime asks for the tab first, and the app's window then mounts in it.
                let view = format!("{APP_VIEW}{key}");
                let window = p.id;
                if self.edit(Edit::AddTab { window, view }).is_string() {
                    self.adopt(&key);
                }
            }
            Step::DetachTab(n, x, y) => {
                let p = desk.window(&window(n)?)?;
                let (window, tab, at) = (p.id.clone(), p.shown().id, Point::new(x, y));
                let answer = self.edit(Edit::DetachTab { window, tab, at });
                did.opened = answer.as_str().map(String::from);
            }
            Step::CloseTab(n) => {
                let p = desk.window(&window(n)?)?;
                if p.tabs().len() == 1 {
                    did.closed.push(p.id.clone());
                }
                let (window, tab) = (Some(p.id), None);
                self.edit(Edit::CloseTab { window, tab });
            }
            Step::Close(n) => {
                let id = pick(&[front.clone(), out].concat(), n)?;
                did.closed.push(id.clone());
                self.edit(Edit::CloseWindow { id });
            }
            Step::Focus(n) => {
                let (window, tab) = (window(n)?, None);
                self.edit(Edit::Focus { window, tab });
            }
            Step::FocusNext(step) => {
                self.edit(Edit::FocusNext { step });
            }
            Step::PutAway(n) => {
                let id = window(n)?;
                let name = id.clone();
                self.edit(Edit::PutAway {
                    id,
                    name,
                    now: EPOCH,
                });
            }
            Step::BringBack(n) => {
                let item = pick(&desk.drawer, n)?.id;
                self.edit(Edit::BringBack { item });
            }
            Step::Pin(n) => {
                self.edit(Edit::TogglePin { id: window(n)? });
            }
            Step::Float(n) => {
                self.edit(Edit::ToggleFloating { id: window(n)? });
            }
            Step::Maximize(n) => {
                self.wm.run(&Op::Maximize, Some(&window(n)?));
            }
            Step::Snap(n, fill) => {
                self.wm.run(&Op::Snap { fill }, Some(&window(n)?));
            }
            Step::Move(n, dx, dy) => {
                self.wm.run(&Op::Move { dx, dy }, Some(&window(n)?));
            }
            Step::Resize(n, dw, dh) => {
                let id = window(n)?;
                self.wm.run(&Op::Resize { dw, dh }, Some(&id));
                did.resized = Some((id, false));
            }
            Step::Drag(n, dx, dy) => {
                let window = window(n)?;
                let r = self.wm.drawn_rect(&window, 0.0)?;
                let from = Point::new(r.x + 80.0, r.y + 20.0);
                self.drag(Kind::Move { window }, from, dx, dy);
            }
            Step::Pull(n, grip, dx, dy) => {
                let window = window(n)?;
                let edge = grip.rect_in(self.wm.drawn_rect(&window, 0.0)?);
                let from = Point::new(edge.x + edge.w / 2.0, edge.y + edge.h / 2.0);
                did.resized = Some((window.clone(), grip.north()));
                self.drag(Kind::Resize { window, grip }, from, dx, dy);
            }
            Step::PopOut(n) => {
                self.wm.run(&Op::PopOut { frame: None }, Some(&window(n)?));
            }
            Step::Dock(n) => {
                self.wm.run(&Op::Dock, Some(&pick(&out, n)?));
            }
            Step::SwitchTo(n) => {
                self.edit(Edit::SwitchTo {
                    desktop: desktop(n)?,
                });
            }
            Step::AddDesktop(go) => {
                self.edit(Edit::AddDesktop { name: None, go });
            }
            Step::Reorder(n, at) => {
                let (desktop, at, by) = (desktop(n)?, Some(at), None);
                self.edit(Edit::ReorderDesktop { desktop, at, by });
            }
            Step::Remove(n, windows) => {
                let desktop = desktop(n)?;
                if windows == Windows::Close && desk.desktops().len() > 1 {
                    let placed = desk.layout_of(desktop.clone()).surfaces;
                    did.closed.extend(placed.into_iter().map(|p| p.id));
                }
                self.edit(Edit::RemoveDesktop { desktop, windows });
            }
            Step::MoveTo(w, d) => {
                let ids: Vec<String> = desk.window_ids().into_iter().collect();
                let (window, desktop, before) = (pick(&ids, w)?, desktop(d)?, None);
                self.edit(Edit::MoveToDesktop {
                    window,
                    desktop,
                    before,
                });
            }
            Step::MoveToNew(n) => {
                let (window, before) = (window(n)?, None);
                self.edit(Edit::MoveToNew { window, before });
            }
            Step::Undo => {
                did.closed = unmounted(&desk);
                self.edit(Edit::UndoDesktop);
            }
            Step::Pan(x, y) => {
                self.edit(Edit::PanBy {
                    by: Offset::new(x, y),
                });
            }
            Step::Reveal(n) => {
                self.edit(Edit::Reveal { id: window(n)? });
            }
            Step::Arrange(kind) => {
                let arranged = self.edit(Edit::Arrange { kind, now: EPOCH });
                self.arranged
                    .extend(serde_json::from_value::<Arranged>(arranged));
            }
            Step::RestoreArrangement(n) => {
                did.closed = unmounted(&desk);
                let from = n.and_then(|n| pick(&self.arranged, n));
                self.edit(Edit::RestoreArrangement { from });
            }
            // A profile places its apps' own windows again, and the other window that has the app
            // as a tab comes back from the drawer: both show it. Not mended here (#928).
            Step::Revert if parted(&desk, &desk.saved) => return None,
            Step::Profile(n) if parted(&desk, &profile(n)) => return None,
            Step::Revert => {
                let kept: Vec<&str> = desk.saved.placed().collect();
                let placed = places(&desk).into_iter().filter(|(_, at)| at[0] != DRAWER);
                did.closed.extend(
                    placed
                        .map(|(id, _)| id)
                        .filter(|id| !kept.contains(&id.as_str())),
                );
                self.edit(Edit::Revert);
            }
            Step::Profile(n) => {
                let saved = profile(n);
                let kept: Vec<&str> = saved.placed().collect();
                did.closed = unmounted(&desk);
                // Its own windows leave with the last profile, from the drawer too.
                did.closed.extend(
                    (desk.saved.placed().map(String::from))
                        .filter(|id| !kept.contains(&id.as_str())),
                );
                let titles = BTreeMap::new();
                self.edit(Edit::SwitchProfile {
                    saved,
                    titles,
                    now: EPOCH,
                });
            }
            Step::Screen(n) => {
                self.wm.took(self.wm.rev(), SCREENS[n]);
            }
        }
        Some(did)
    }
}
