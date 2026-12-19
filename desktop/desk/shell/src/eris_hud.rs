//! Eris's HUD over other apps (ADR 0604): while the person works in another app with Listening on,
//! a small window above every app and Space shows what her spoken turn does (`apps/eris/ui/hud.html`),
//! without taking the focus from the app in front. The runtime says what it shows (`eris_hud`); it
//! keeps out of the desk's way, hidden while the desk's own window has the focus. Its page has no
//! bridge: in its window it may only use the `hud_*` commands answered here. It moves its own window
//! when dragged; where the person left it is kept per display (`place`). It asks to be left out of
//! screen captures, which macOS 15.4 and later no longer honour for ScreenCaptureKit. While it shows
//! live subtitles (ADR 0832) it stands under the window of the app they hear (`under`), as wide as
//! most of it, and goes back to its kept place once they end.

pub mod place;
pub mod under;

use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_computer::Computer;
use desk_computer::screen::WindowScope;
use desk_web::sender::{HUD_PAGE, Role};
use serde_json::{Value, json};
use winit::dpi::{LogicalPosition, LogicalSize};
use winit::event_loop::ActiveEventLoop;
use winit::window::Window;

use crate::eris_window::calls::call;
use crate::float::{self, Spaces};
use crate::host::Desk;
use crate::window::Shell;
use place::Display;
use under::Frame;

/// What the shell sends the desk's page when the person picked a choice on the HUD, closed it or
/// cleared the marks that stay.
pub const EVENT: &str = "eris://hud";
/// The HUD's width, and its height until the page says its own, in points.
const SIZE: (f64, f64) = (360.0, 72.0);
const HEIGHTS: (f64, f64) = (40.0, 400.0);
/// Where the person left it, the runtime's setting.
const PLACES: &str = "desk.eris.hud-places";
const OWNER: &str = desk_web::sender::RUNTIME;
/// How often the window under the subtitles is looked for again.
const LOOK: Duration = Duration::from_millis(500);

struct State {
    /// What the runtime last asked it to show; null hides it.
    view: Value,
    /// The desk's own window has the focus.
    desk_in_front: bool,
    height: f64,
    width: f64,
    /// While subtitles show: the window they stand under, and when it was last looked for.
    under: Option<(Frame, Instant)>,
}

static STATE: Mutex<State> = Mutex::new(State {
    view: Value::Null,
    desk_in_front: false,
    height: SIZE.1,
    width: SIZE.0,
    under: None,
});

fn state() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// The runtime's `eris_hud`: `{ view }` to show (null hides), or `{ reset: true }`.
pub fn answer(desk: &Desk, args: &Value) -> Result<Value, String> {
    if args.get("reset").and_then(Value::as_bool) == Some(true) {
        reset(desk);
        return Ok(Value::Null);
    }
    let view = args.get("view").cloned().unwrap_or(Value::Null);
    if !view.is_object() && !view.is_null() {
        return Err("eris_hud shows a view or null".to_owned());
    }
    state().view = view;
    desk.pump.run(update);
    Ok(Value::Null)
}

/// One of the HUD page's commands (`desk_web::sender::Sender::Hud`).
pub fn command(desk: &Desk, cmd: &str, args: &Value) -> Result<Value, String> {
    let point = |name: &str| {
        args.get(name)
            .and_then(Value::as_f64)
            .filter(|v| v.is_finite())
    };
    match cmd {
        "hud_ready" => desk.pump.run(|shell, _| push(shell)),
        "hud_move" | "hud_drop" => {
            let (Some(x), Some(y)) = (point("x"), point("y")) else {
                return Err(format!("{cmd} takes x and y"));
            };
            let dropped = cmd == "hud_drop";
            desk.pump.run(move |shell, _| moved(shell, (x, y), dropped));
        }
        "hud_size" => {
            let height = point("height").ok_or("hud_size takes a height")?;
            let height = height.clamp(HEIGHTS.0, HEIGHTS.1);
            state().height = height;
            desk.pump.run(move |shell, _| {
                if let Some(pane) = shell.pane(Role::Hud) {
                    let width = state().width;
                    let _ = pane
                        .window
                        .request_inner_size(LogicalSize::new(width, height));
                }
            });
        }
        "hud_pick" => {
            let n = args
                .get("n")
                .and_then(Value::as_u64)
                .filter(|n| (1..=9).contains(n));
            let n = n.ok_or("hud_pick takes a choice from 1 to 9")?;
            desk.pages
                .emit(Role::Main, EVENT, json!({ "act": "pick", "n": n }));
            desk.pump.run(|_, _| float::give_back_focus());
        }
        "hud_close" => {
            desk.pages
                .emit(Role::Main, EVENT, json!({ "act": "close" }));
            desk.pump.run(|shell, _| {
                if let Some(pane) = shell.pane(Role::Hud) {
                    pane.hide();
                }
                float::give_back_focus();
            });
        }
        "hud_unmark" => {
            // Clear on the marks that stay (ADR 0787): the runtime clears them; the HUD stays.
            desk.pages
                .emit(Role::Main, EVENT, json!({ "act": "unmark" }));
            desk.pump.run(|_, _| float::give_back_focus());
        }
        "hud_reset" => reset(desk),
        other => return Err(format!("the HUD has no command {other}")),
    }
    Ok(Value::Null)
}

/// The window of `role` got or lost the focus: the HUD keeps out of the desk's way.
pub fn focused(shell: &mut Shell, event_loop: &ActiveEventLoop, role: Role, focused: bool) {
    if role != Role::Main {
        return;
    }
    state().desk_in_front = focused;
    update(shell, event_loop);
}

/// Show what the runtime asked for, or hide it.
fn update(shell: &mut Shell, event_loop: &ActiveEventLoop) {
    let wanted = {
        let state = state();
        state.view.is_object() && !state.desk_in_front
    };
    if shell.pane(Role::Hud).is_none() {
        if !wanted {
            return;
        }
        let size = size();
        let attributes = float::attributes("Eris", size);
        let url = format!("{HUD_PAGE}?lang={}", crate::language::in_force().code());
        let Some(pane) = shell.open_pane(event_loop, Role::Hud, attributes, &url) else {
            return;
        };
        float::join(&pane.window, Spaces::Over);
        float::keep_out_of_captures(&pane.window);
    }
    push(shell);
    let core = std::sync::Arc::clone(&shell.desk.core);
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    match (wanted, pane.visible()) {
        (true, false) => {
            put(&pane.window, &kept(&core), false);
            pane.show_quietly();
        }
        (false, true) => pane.hide(),
        _ => {}
    }
    if wanted {
        follow(&pane.window, &core);
    }
}

/// The HUD's size now, in points.
fn size() -> (f64, f64) {
    let state = state();
    (state.width, state.height)
}

/// While subtitles show, stand under the window of the app they hear, as it moves; once they end,
/// at the kept place and width again.
fn follow(window: &Window, core: &desk_core::Core) {
    let pid = {
        let state = state();
        let subtitles = state.view.get("subtitles");
        subtitles.and_then(|s| s.get("pid")).and_then(Value::as_i64)
    };
    let Some(pid) = pid.and_then(|pid| i32::try_from(pid).ok()) else {
        let was = state().under.take();
        if was.is_some() {
            state().width = SIZE.0;
            let height = state().height;
            let _ = window.request_inner_size(LogicalSize::new(SIZE.0, height));
            put(window, &kept(core), false);
        }
        return;
    };
    let last = state().under;
    if last.is_some_and(|(_, at)| at.elapsed() < LOOK) {
        return;
    }
    let Some(frame) = app_window(pid) else {
        return;
    };
    state().under = Some((frame, Instant::now()));
    if last.is_some_and(|(was, _)| was == frame) {
        return;
    }
    let width = under::width(frame.width);
    let height = {
        let mut state = state();
        state.width = width;
        state.height
    };
    let _ = window.request_inner_size(LogicalSize::new(width, height));
    if let Some((x, y)) = under::under(frame, (width, height), &displays(window)) {
        window.set_outer_position(LogicalPosition::new(x, y));
    }
}

/// The largest window `pid` shows on screen now.
fn app_window(pid: i32) -> Option<Frame> {
    static COMPUTER: OnceLock<Arc<dyn Computer>> = OnceLock::new();
    let computer = COMPUTER.get_or_init(desk_computer::os);
    let windows = computer.windows(WindowScope::OnScreen).ok()?;
    let frames: Vec<Frame> = (windows.iter())
        .filter(|w| w.pid == pid && w.on_screen && w.layer == 0 && w.alpha > 0.01)
        .map(|w| Frame {
            x: w.bounds.x,
            y: w.bounds.y,
            width: w.bounds.width,
            height: w.bounds.height,
        })
        .collect();
    under::largest(&frames)
}

/// Hand the page what to show.
fn push(shell: &Shell) {
    use cef::{ImplBrowser, ImplFrame};
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    let view = state().view.to_string();
    let script = format!("window.deskHud && window.deskHud.show({view})");
    if let Some(frame) = pane.browser.as_ref().and_then(|b| b.main_frame()) {
        frame.execute_java_script(Some(&script.as_str().into()), None, 0);
    }
}

/// The page moved its window to `at`; let go there, the place is kept for its display.
fn moved(shell: &Shell, at: (f64, f64), dropped: bool) {
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    pane.window
        .set_outer_position(LogicalPosition::new(at.0, at.1));
    if !dropped {
        return;
    }
    let displays = displays(&pane.window);
    let size = size();
    if let Some(display) = place::display_at(&displays, at, size) {
        let core = &shell.desk.core;
        write(core, place::remember(&kept(core), display, at));
    }
    float::give_back_focus();
}

/// Forget every place and stand at the top centre of the display it is on.
fn reset(desk: &Desk) {
    write(&desk.core, json!({}));
    desk.pump.run(|shell, _| {
        if let Some(pane) = shell.pane(Role::Hud) {
            put(&pane.window, &json!({}), true);
        }
    });
}

/// Stand where `kept` says; `here`, at the top centre of the display it is on now.
fn put(window: &Window, kept: &Value, here: bool) {
    let displays = displays(window);
    let size = size();
    let at = if here {
        let now = window
            .outer_position()
            .ok()
            .map(|p| p.to_logical::<f64>(window.scale_factor()));
        let now = now.map_or((0.0, 0.0), |p| (p.x, p.y));
        place::display_at(&displays, now, size).map(|d| place::top_centre(d, size))
    } else {
        place::restore(kept, &displays, size)
    };
    if let Some((x, y)) = at {
        window.set_outer_position(LogicalPosition::new(x, y));
    }
}

/// The displays connected now, the main one first, in points.
fn displays(window: &Window) -> Vec<Display> {
    let main = window.primary_monitor();
    let mut all: Vec<_> = window.available_monitors().collect();
    all.sort_by_key(|m| Some(m) != main.as_ref());
    all.iter()
        .map(|m| {
            let scale = m.scale_factor();
            let at = m.position().to_logical::<f64>(scale);
            let size = m.size().to_logical::<f64>(scale);
            let key = m
                .name()
                .unwrap_or_else(|| format!("{}x{}@{},{}", size.width, size.height, at.x, at.y));
            Display {
                key,
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}

fn kept(core: &desk_core::Core) -> Value {
    let request = json!({ "id": 0, "method": "settings.get", "params": { "key": PLACES } });
    call(core, OWNER, request)
        .ok()
        .and_then(|answer| answer.get("value").cloned())
        .unwrap_or(Value::Null)
}

fn write(core: &desk_core::Core, value: Value) {
    let request = json!({ "id": 0, "method": "settings.set",
                          "params": { "key": PLACES, "value": value } });
    if let Err(why) = call(core, OWNER, request) {
        Channel::Shell
            .warn(format!("Eris's HUD: its place was not kept ({why})"))
            .say();
    }
}
