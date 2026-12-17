//! Her threads that leave the desk (ADR 0790). The desk's page says, as `eris_threads`, which of
//! her threads go to a window popped out of the desk or to another app's window, and where she is
//! on the page (`packages/runtime/src/eris/outside-threads.ts`). While one does, a thread of its
//! own reads the OS's list of windows every `LOOK`, finds each window, and the overlay draws the
//! strands (desk-overlay's `Strand`): from her point on the desk while the desk's window is on the
//! screen, else from her HUD while it shows, else the rim alone. Where it found each window goes
//! back to the page (`EVENT`), from the page, so the page's own part of the thread heads there.
//! Where her latest answer lies in another app's window, the page sends its regions in that window's
//! points, and the overlay ticks the window's margin beside them (ADR 0792).
//! Nothing is drawn while the screen is shared (`eris_overlay.rs`, ADR 0632), and where the OS gives
//! no list of windows nothing is drawn at all, as the dots could not keep off them.

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::time::Duration;

use desk_computer::screen::WindowScope;
use desk_overlay::{Display, Frame, Hue, Marks, Region, Seen, Strand, Target, covers, find};
use desk_web::sender::Role;
use serde::Deserialize;
use serde_json::{Value, json};
use winit::event_loop::ActiveEventLoop;
use winit::window::Window;

use crate::host::Desk;
use crate::window::Shell;

/// What the shell sends the desk's page: where it found each window, in the page's CSS pixels.
pub const EVENT: &str = "eris://threads";
/// How often the windows are looked for again while a thread is out.
const LOOK: Duration = Duration::from_millis(500);
/// The most a rim outside the desk is lit (ADR 0790).
const MOST: f32 = 0.5;

/// What the page sends.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub struct Report {
    pub threads: Vec<Thread>,
    /// Where she is on the page, in its CSS pixels.
    pub eris: Option<Point>,
}

/// A thread that leaves the desk.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub struct Thread {
    pub id: String,
    pub colour: String,
    pub level: f32,
    /// A window popped out of the desk, where the desk put it.
    pub out: Option<Out>,
    /// Another app, by bundle id or name, and one of its windows by the OS's number.
    pub app: Option<String>,
    pub window: Option<u32>,
    /// Where in that window her latest answer lies, in its points, and what she read there before.
    pub regions: Vec<Place>,
    pub earlier: Vec<Place>,
}

/// A region of a window, from its top left corner, where she read or wrote.
#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(default)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub kind: String,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
pub struct Out {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Thread {
    /// The regions the overlay ticks: what she read before, then her latest answer's; only in a
    /// window the page named by its number, which they are measured in.
    pub fn regions(&self) -> Vec<Region> {
        if self.window.is_none() || self.out.is_some() {
            return Vec::new();
        }
        let region = |p: &Place, now: bool| Region {
            frame: Frame::new(p.x, p.y, p.width, p.height),
            write: p.kind == "write",
            now,
        };
        (self.earlier.iter().map(|p| region(p, false)))
            .chain(self.regions.iter().map(|p| region(p, true)))
            .collect()
    }

    /// What it reaches.
    pub fn target(&self) -> Target {
        match self.out {
            Some(o) => Target::Ours(Frame::new(o.x, o.y, o.w, o.h)),
            None => Target::App {
                app: self.app.clone().filter(|a| !a.trim().is_empty()),
                window: self.window,
            },
        }
    }
}

#[derive(Default)]
struct Watch {
    wanted: Report,
    /// Wakes the thread that looks; made on the first report.
    nudge: Option<Sender<()>>,
    /// The ends the page was told last.
    told: Value,
}

static WATCH: LazyLock<Mutex<Watch>> = LazyLock::new(Mutex::default);

fn watch() -> MutexGuard<'static, Watch> {
    WATCH.lock().unwrap_or_else(|e| e.into_inner())
}

/// The page's `eris_threads`: which of her threads leave the desk, and where she is on the page.
pub fn answer(desk: &Desk, args: &Value) -> Result<Value, String> {
    let report: Report =
        serde_json::from_value(args.clone()).map_err(|e| format!("eris_threads: {e}"))?;
    let mut watch = watch();
    watch.wanted = report;
    if watch.nudge.is_none() {
        watch.nudge = start(desk);
    }
    if let Some(nudge) = &watch.nudge {
        let _ = nudge.send(());
    }
    Ok(Value::Null)
}

/// The thread that looks for the windows while a thread is out, and once more when none is.
fn start(desk: &Desk) -> Option<Sender<()>> {
    let (nudge, nudged) = mpsc::channel::<()>();
    let pump = desk.pump.clone();
    let spawned = std::thread::Builder::new()
        .name("eris-threads".to_owned())
        .spawn(move || {
            let computer = desk_computer::os();
            loop {
                let wanted = watch().wanted.clone();
                let out = !wanted.threads.is_empty();
                // No list of windows: nothing is drawn, as nothing could keep off them.
                let seen = if out {
                    seen_now(computer.as_ref())
                } else {
                    Vec::new()
                };
                pump.run(move |shell, event_loop| placed(shell, event_loop, &wanted, &seen));
                let woke = if out {
                    nudged.recv_timeout(LOOK)
                } else {
                    nudged.recv().map_err(|_| RecvTimeoutError::Disconnected)
                };
                if woke == Err(RecvTimeoutError::Disconnected) {
                    return;
                }
                while nudged.try_recv().is_ok() {}
            }
        });
    spawned.ok().map(|_| nudge)
}

/// What the overlay draws: `marks`, and her threads outside the desk with the windows they keep
/// off, except while the screen is shared (`hud` false, ADR 0632); they come back with it.
pub fn with_threads(marks: &Marks, strands: &[Strand], covers: &[Frame], hud: bool) -> Marks {
    let mut drawn = marks.clone();
    if hud {
        drawn.strands = strands.to_vec();
        drawn.covers = covers.to_vec();
    }
    drawn
}

/// The windows on the screen now, front to back; none where the OS gives no list.
fn seen_now(computer: &dyn desk_computer::Computer) -> Vec<Seen> {
    let ours = std::process::id();
    let listed = computer.windows(WindowScope::OnScreen).unwrap_or_default();
    (listed.into_iter())
        .filter(|w| w.on_screen && w.alpha > 0.01)
        .map(|w| Seen {
            id: w.id,
            frame: Frame::new(w.bounds.x, w.bounds.y, w.bounds.width, w.bounds.height),
            layer: w.layer,
            ours: u32::try_from(w.pid).is_ok_and(|pid| pid == ours),
            app: w.app,
            bundle: w.bundle_id,
        })
        .collect()
}

/// A window's frame on the screen and its content's top left corner, in points, while it shows.
fn frames(window: &Window) -> Option<(Frame, (f64, f64))> {
    if window.is_minimized() == Some(true) || window.is_visible() == Some(false) {
        return None;
    }
    let scale = window.scale_factor();
    let outer = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.outer_size().to_logical::<f64>(scale);
    let inner = window.inner_position().ok()?.to_logical::<f64>(scale);
    let frame = Frame::new(outer.x, outer.y, size.width, size.height);
    Some((frame, (inner.x, inner.y)))
}

/// The desk's own window.
fn desk_window(shell: &Shell) -> Option<Arc<Window>> {
    (shell.compositor.as_ref())
        .map(|c| Arc::clone(&c.window))
        .or_else(|| shell.pane(Role::Main).map(|p| Arc::clone(&p.window)))
}

/// Find each window `wanted` names among `seen`, hand the overlay its strands and tell the page
/// where each lies. On the event loop's thread.
fn placed(shell: &mut Shell, event_loop: &ActiveEventLoop, wanted: &Report, seen: &[Seen]) {
    let displays: Vec<Display> = event_loop
        .available_monitors()
        .map(|m| super::display(&m))
        .collect();
    let order = covers(seen, &displays);
    let desk = desk_window(shell).as_deref().and_then(frames);
    // The desk is on the screen when the OS lists its window where it is.
    let shown = desk.filter(|(frame, _)| find(&Target::Ours(*frame), seen, &order).is_some());
    let hud = (shell.pane(Role::Hud))
        .filter(|p| p.visible())
        .and_then(|p| frames(&p.window));
    let from = match (shown, wanted.eris) {
        (Some((_, at)), Some(her)) => Some((at.0 + her.x, at.1 + her.y)),
        _ => hud.map(|(frame, _)| frame.centre()),
    };
    let mut strands = Vec::new();
    let mut ends = Vec::new();
    for thread in &wanted.threads {
        let Some((to, depth)) = find(&thread.target(), seen, &order) else {
            continue;
        };
        strands.push(Strand {
            from,
            to,
            depth,
            hue: Hue::named(&thread.colour),
            level: thread.level.clamp(0.0, MOST),
            regions: thread.regions(),
        });
        if let Some((_, at)) = desk {
            ends.push(json!({
                "id": thread.id, "x": to.x - at.0, "y": to.y - at.1,
                "w": to.width, "h": to.height,
            }));
        }
    }
    let covers = order.iter().map(|&at| seen[at].frame).collect();
    super::outside(event_loop, &shell.desk.core, strands, covers);
    let ends = json!({ "ends": ends });
    let mut watch = watch();
    if watch.told != ends {
        watch.told = ends.clone();
        shell.desk.pages.emit(Role::Main, EVENT, ends);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pages_report_names_each_threads_window() {
        let report: Report = serde_json::from_value(json!({
            "threads": [
                { "id": "1:app:os:com.apple.mail", "colour": "gold", "level": 0.5,
                  "app": "com.apple.mail" },
                { "id": "1:app:os:#31", "colour": "amber", "level": 0.5, "window": 31 },
                { "id": "1:app:endue.files", "colour": "gold", "level": 0.4,
                  "out": { "window": "w9", "x": 100, "y": 80, "w": 640, "h": 400 } },
                { "id": "1:app:os:", "colour": "red", "level": 1, "app": "  " },
            ],
            "eris": { "x": 664, "y": 109 },
        }))
        .expect("the page's report reads");
        let targets: Vec<Target> = report.threads.iter().map(Thread::target).collect();
        assert_eq!(
            targets,
            [
                Target::App {
                    app: Some("com.apple.mail".to_owned()),
                    window: None
                },
                Target::App {
                    app: None,
                    window: Some(31)
                },
                Target::Ours(Frame::new(100.0, 80.0, 640.0, 400.0)),
                Target::App {
                    app: None,
                    window: None
                },
            ]
        );
        assert_eq!(report.eris, Some(Point { x: 664.0, y: 109.0 }));
        assert!(report.threads.iter().all(|t| t.regions().is_empty()));
        let none: Report = serde_json::from_value(json!({ "threads": [], "eris": null }))
            .expect("an empty report reads");
        assert!(none.threads.is_empty() && none.eris.is_none());
        assert!(serde_json::from_value::<Report>(json!({ "threads": 3 })).is_err());
    }

    #[test]
    fn the_regions_of_her_answer_go_to_the_window_they_were_measured_in() {
        let thread: Thread = serde_json::from_value(json!({
            "id": "1:app:os:safari", "colour": "gold", "level": 0.5,
            "app": "Safari", "window": 21,
            "regions": [{ "x": 600, "y": 20, "width": 60, "height": 24, "kind": "write" }],
            "earlier": [{ "x": 40, "y": 80, "width": 400, "height": 22, "kind": "read" }],
        }))
        .expect("a thread with regions reads");
        assert_eq!(
            thread.regions(),
            [
                Region {
                    frame: Frame::new(40.0, 80.0, 400.0, 22.0),
                    write: false,
                    now: false,
                },
                Region {
                    frame: Frame::new(600.0, 20.0, 60.0, 24.0),
                    write: true,
                    now: true,
                },
            ]
        );
        // Without the window's number they could be in any of the app's windows: none.
        let unnamed = Thread {
            window: None,
            ..thread
        };
        assert!(unnamed.regions().is_empty());
    }

    /// The core's attention.changed, with `hud` as said and sharing held while it is false.
    fn attention(hud: bool) -> desk_bridge::BridgeEvent {
        let state = json!({
            "active": if hud { json!([]) } else { json!(["sharing"]) },
            "unknown": [], "voice": hud, "hud": hud, "listen": true,
            "since": "2026-12-17T00:00:00Z",
        });
        desk_bridge::BridgeEvent::AttentionChanged(desk_bridge::AttentionChangedEvent {
            event: Default::default(),
            data: desk_bridge::AttentionChangedData {
                state: serde_json::from_value(state).expect("an attention state"),
            },
        })
    }

    #[test]
    fn sharing_the_screen_hides_her_threads_with_the_marks_and_they_come_back_after() {
        let window = Frame::new(1500.0, 100.0, 600.0, 400.0);
        let strands = vec![Strand {
            from: Some((700.0, 300.0)),
            to: window,
            depth: 0,
            hue: Hue::Gold,
            level: 0.5,
            regions: Vec::new(),
        }];
        let covers = vec![window];
        let marks = Marks::default();
        // The screen is shared: the overlay's watcher veils the marks, and the threads go too.
        assert_eq!(super::super::veils(&attention(false)), Some(true));
        let hidden = with_threads(&marks, &strands, &covers, false);
        assert!(hidden.strands.is_empty() && hidden.covers.is_empty() && hidden.is_empty());
        // Sharing ends: they are drawn again, with what they keep off.
        assert_eq!(super::super::veils(&attention(true)), Some(false));
        let shown = with_threads(&marks, &strands, &covers, true);
        assert_eq!((shown.strands, shown.covers), (strands, covers));
    }
}
