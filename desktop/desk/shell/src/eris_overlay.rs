//! Eris's marks over other apps (ADR 0635): hands-free numbers over what can be pressed and over
//! the grid's cells (`voice.numbers`), a ring with a caption round what she points at
//! (`computer.point`), the teaching marks that stay until `computer.point.clear` (ADR 0787), and
//! her hand on the pointer while an agent operates the computer (`hand`, ADR 0785), and her threads
//! to windows outside the desk (`outside`, ADR 0790), drawn over every app and Space in a
//! see-through window per display. The
//! windows take no clicks and never the focus, are left out of screen captures where the OS allows,
//! and are made when first needed and hidden while their display has nothing on it.
//!
//! The shell hears the core's events itself, so the runtime and the HUD are not involved. What goes
//! where is desk-overlay's; the windows are drawn by desk-compositor on a device of their own, on a
//! thread of their own (`paint`). A ring goes after its seconds; Stop takes the ring, the teaching
//! marks, the numbers and the hand away; the numbers otherwise stay until hands-free use takes them
//! away, the teaching marks until they are cleared.
//!
//! While the screen is shared or recorded nothing shows (ADR 0632): the attention state's `hud` is
//! the one rule for every surface she draws over other apps, and macOS 15.4 and later capture
//! windows that ask to stay out of captures, so the marks hide rather than trust that. What they
//! held comes back once sharing ends, unless the person keeps them showing while sharing.

mod hand;
#[cfg(test)]
mod heard_tests;
pub mod outside;
mod paint;

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{RecvTimeoutError, Sender};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_bridge::{BridgeEvent, ComputerActivityState};
use desk_compositor::Tokens;
use desk_core::Core;
use desk_overlay::{Display, Follow, Frame, Look, Marks, Ring, Strand, Tag, plan};
use winit::dpi::{LogicalPosition, LogicalSize};
use winit::event_loop::ActiveEventLoop;
use winit::monitor::MonitorHandle;
use winit::window::Window;

use crate::float::{self, Spaces};
use crate::pump::Pump;

/// How long the watcher waits for an event while no ring is up and no hand is followed.
const IDLE: Duration = Duration::from_secs(3600);

#[derive(Default)]
struct Overlay {
    /// What the windows' surfaces are made on, and the thread that draws on them.
    instance: Option<wgpu::Instance>,
    jobs: Option<Sender<paint::Job>>,
    /// The window of each display, by its key.
    windows: HashMap<String, Arc<Window>>,
    /// Displays whose window cannot be see-through: nothing is drawn there.
    refused: HashSet<String>,
    /// Runs window work on the event loop's thread.
    pump: Option<Pump>,
    /// What the marks' watcher drew last, veiled while the screen is shared.
    marks: Marks,
    /// Her threads outside the desk and the windows they keep off (`outside`).
    strands: Vec<Strand>,
    covers: Vec<Frame>,
}

static OVERLAY: LazyLock<Mutex<Overlay>> = LazyLock::new(Mutex::default);

fn overlay() -> MutexGuard<'static, Overlay> {
    OVERLAY.lock().unwrap_or_else(|e| e.into_inner())
}

/// Hear the core's marks and draw them; nothing is made until the first one.
pub fn attach(core: &Arc<Core>, pump: &Pump) {
    if crate::compositor_window::headless() {
        return;
    }
    let events = core.events().subscribe_to(|event| {
        matches!(
            event,
            BridgeEvent::VoiceNumbers(_)
                | BridgeEvent::ComputerPoint(_)
                | BridgeEvent::ComputerPointClear(_)
                | BridgeEvent::ComputerActivity(_)
                | BridgeEvent::AttentionChanged(_)
        )
    });
    overlay().pump = Some(pump.clone());
    let (core, pump) = (Arc::clone(core), pump.clone());
    let spawned = std::thread::Builder::new()
        .name("eris-marks".to_owned())
        .spawn(move || {
            let mut marks = Marks::default();
            let mut until: Option<Instant> = None;
            let mut hidden = !core.attention().hud;
            // The hand follows the pointer, read only while it is shown or an agent acts.
            let (mut follow, computer) = (Follow::default(), desk_computer::os());
            let mut look_at: Option<Instant> = None;
            loop {
                let due = [until, look_at].into_iter().flatten().min();
                let wait = due.map_or(IDLE, |at| at.saturating_duration_since(Instant::now()));
                let mut changed = match events.recv_timeout(wait) {
                    Ok(event) => match veils(&event) {
                        Some(hide) => std::mem::replace(&mut hidden, hide) != hide,
                        None => {
                            let now = Instant::now();
                            let moved = hand::heard(&mut follow, &event, now);
                            heard(&mut marks, &mut until, event, now) | moved
                        }
                    },
                    Err(RecvTimeoutError::Timeout) => {
                        expired(&mut marks, &mut until, Instant::now())
                    }
                    Err(RecvTimeoutError::Disconnected) => return,
                };
                let now = Instant::now();
                let wanted = follow.next(now).is_some();
                if wanted && look_at.is_none_or(|at| at <= now) {
                    changed |= follow.looked(hand::pointer(computer.as_ref()), now);
                }
                look_at = follow.next(now);
                marks.hand = follow.hand();
                if changed {
                    let marks = if hidden {
                        Marks::default()
                    } else {
                        marks.clone()
                    };
                    let core = Arc::clone(&core);
                    pump.run(move |_, event_loop| {
                        overlay().marks = marks;
                        show(event_loop, &core);
                    });
                }
            }
        });
    if let Err(why) = spawned {
        Channel::Shell
            .warn(format!("Eris's marks over other apps are off ({why})"))
            .say();
    }
}

/// Whether `event` hides the marks (true) or lets them show (false): the attention state's one
/// rule for every surface over other apps (ADR 0632). `None` for any other event.
pub fn veils(event: &BridgeEvent) -> Option<bool> {
    match event {
        BridgeEvent::AttentionChanged(changed) => Some(!changed.data.state.hud),
        _ => None,
    }
}

/// What `event` changes in `marks`, the ring kept `until` then; true when anything changed.
pub fn heard(
    marks: &mut Marks,
    until: &mut Option<Instant>,
    event: BridgeEvent,
    now: Instant,
) -> bool {
    match event {
        BridgeEvent::VoiceNumbers(numbers) => {
            let tags = (numbers.data.tags.into_iter())
                .map(|tag| Tag {
                    number: u32::try_from(tag.number).unwrap_or(u32::MAX),
                    frame: Frame::new(tag.x, tag.y, tag.width, tag.height),
                })
                .collect();
            marks.tags = tags;
            true
        }
        BridgeEvent::ComputerPoint(point) => {
            let data = point.data;
            let frame = Frame::new(
                data.frame.x,
                data.frame.y,
                data.frame.width,
                data.frame.height,
            );
            let ring = Ring {
                frame,
                caption: data.caption,
                step: data.step.and_then(|step| u32::try_from(step).ok()),
            };
            if data.stay == Some(true) {
                marks.keep(ring);
                return true;
            }
            marks.ring = Some(ring);
            *until = Some(now + Duration::from_secs(data.seconds));
            true
        }
        BridgeEvent::ComputerPointClear(_) => {
            let had = !marks.kept.is_empty();
            marks.kept.clear();
            had
        }
        BridgeEvent::ComputerActivity(activity)
            if activity.data.state == ComputerActivityState::Stopped =>
        {
            *until = None;
            let had = !marks.is_empty();
            *marks = Marks::default();
            had
        }
        _ => false,
    }
}

/// Take the ring away once its time is up; true when it went.
pub fn expired(marks: &mut Marks, until: &mut Option<Instant>, now: Instant) -> bool {
    if until.is_some_and(|at| at <= now) {
        *until = None;
        return marks.ring.take().is_some();
    }
    false
}

/// The display `monitor` is, in points.
fn display(monitor: &MonitorHandle) -> Display {
    let scale = monitor.scale_factor();
    let at = monitor.position().to_logical::<f64>(scale);
    let size = monitor.size().to_logical::<f64>(scale);
    let key = monitor
        .name()
        .unwrap_or_else(|| format!("{}x{}@{},{}", size.width, size.height, at.x, at.y));
    Display {
        key,
        frame: Frame::new(at.x, at.y, size.width, size.height),
        scale,
    }
}

/// The look of the theme in force.
fn look(core: &Core) -> Look {
    let table = core.theme_tokens();
    let tokens: Tokens = (table.tokens.iter())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    Look::from_tokens(&tokens)
}

/// Her threads outside the desk are now `strands`, keeping off `covers`: draw them with the marks.
fn outside(event_loop: &ActiveEventLoop, core: &Core, strands: Vec<Strand>, covers: Vec<Frame>) {
    {
        let mut overlay = overlay();
        if overlay.strands == strands && overlay.covers == covers {
            return;
        }
        overlay.strands = strands;
        overlay.covers = covers;
    }
    show(event_loop, core);
}

/// Draw the marks and her threads outside the desk on the displays connected now, the threads
/// none while the screen is shared; a display with nothing on it hides its window.
fn show(event_loop: &ActiveEventLoop, core: &Core) {
    let monitors: Vec<MonitorHandle> = event_loop.available_monitors().collect();
    let displays: Vec<Display> = monitors.iter().map(display).collect();
    let mut overlay = overlay();
    let mut marks = overlay.marks.clone();
    if core.attention().hud {
        marks.strands.clone_from(&overlay.strands);
        marks.covers.clone_from(&overlay.covers);
    }
    let plans = plan(&marks, &displays);
    let drawn: HashSet<&str> = plans
        .iter()
        .map(|p| displays[p.display].key.as_str())
        .collect();
    let gone: Vec<String> = (overlay.windows.keys())
        .filter(|key| !displays.iter().any(|d| &d.key == *key))
        .cloned()
        .collect();
    for key in gone {
        overlay.windows.remove(&key);
        overlay.send(paint::Job::Drop { key });
    }
    for (key, window) in &overlay.windows {
        if !drawn.contains(key.as_str()) {
            window.set_visible(false);
        }
    }
    if plans.is_empty() {
        return;
    }
    let look = look(core);
    for plan in plans {
        let (display, monitor) = (&displays[plan.display], &monitors[plan.display]);
        if overlay.refused.contains(&display.key) {
            continue;
        }
        let Some(window) = overlay.window(event_loop, display) else {
            continue;
        };
        window.set_outer_position(LogicalPosition::new(display.frame.x, display.frame.y));
        let _ =
            window.request_inner_size(LogicalSize::new(display.frame.width, display.frame.height));
        float::show_quietly(&window);
        let size = monitor.size();
        overlay.send(paint::Job::Draw(Box::new(paint::Drawing {
            key: display.key.clone(),
            plan,
            size: (size.width, size.height),
            scale: display.scale,
            look,
        })));
    }
}

impl Overlay {
    fn send(&self, job: paint::Job) {
        if let Some(jobs) = &self.jobs {
            let _ = jobs.send(job);
        }
    }

    /// The window of `display`, made with its surface the first time.
    fn window(&mut self, event_loop: &ActiveEventLoop, display: &Display) -> Option<Arc<Window>> {
        if let Some(window) = self.windows.get(&display.key) {
            return Some(Arc::clone(window));
        }
        let size = (display.frame.width, display.frame.height);
        let attributes = float::attributes("Eris", size)
            .with_transparent(true)
            .with_position(LogicalPosition::new(display.frame.x, display.frame.y));
        #[cfg(target_os = "windows")]
        let attributes = {
            use winit::platform::windows::WindowAttributesExtWindows;
            // DirectComposition draws it, so the window keeps no bitmap of its own.
            attributes.with_no_redirection_bitmap(true)
        };
        let window = match crate::sight::open(event_loop, attributes) {
            Ok(window) => Arc::new(window),
            Err(why) => {
                Channel::Shell
                    .warn(format!("Eris's marks: no window ({why})"))
                    .say();
                return None;
            }
        };
        float::click_through(&window);
        float::join(&window, Spaces::Over);
        float::keep_out_of_captures(&window);
        let surface = self.instance().create_surface(Arc::clone(&window));
        match surface {
            Ok(surface) => {
                let key = display.key.clone();
                self.send(paint::Job::Open { key, surface });
            }
            Err(why) => {
                Channel::Shell
                    .warn(format!("Eris's marks: no surface ({why})"))
                    .say();
                self.refused.insert(display.key.clone());
                return None;
            }
        }
        self.windows
            .insert(display.key.clone(), Arc::clone(&window));
        Some(window)
    }

    /// The instance, and the drawing thread, made the first time.
    fn instance(&mut self) -> wgpu::Instance {
        if let Some(instance) = &self.instance {
            return instance.clone();
        }
        let instance = wgpu::Instance::new(paint::descriptor());
        let pump = self.pump.clone();
        self.jobs = paint::start(instance.clone(), move |key| {
            if let Some(pump) = &pump {
                pump.run(move |_, _| refused(key));
            }
        });
        self.instance = Some(instance.clone());
        instance
    }
}

/// The display of `key` cannot be drawn see-through: hide its window and draw nothing there. On
/// the event loop's thread.
fn refused(key: String) {
    let mut overlay = overlay();
    if let Some(window) = overlay.windows.remove(&key) {
        window.set_visible(false);
    }
    overlay.refused.insert(key);
}
