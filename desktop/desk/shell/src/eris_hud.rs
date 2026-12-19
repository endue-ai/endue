//! Eris's HUD over other apps (ADR 0604): while the person works in another app with Listening on,
//! a small window above every app and Space shows what her spoken turn does (`apps/eris/ui/hud.html`),
//! without taking the focus from the app in front. The runtime says what it shows (`eris_hud`); it
//! keeps out of the desk's way, hidden while the desk's own window has the focus. Its page has no
//! bridge: in its window it may only use the `hud_*` commands answered here. It moves its own window
//! when dragged; where the person left it is kept per display (`place`). It asks to be left out of
//! screen captures, which macOS 15.4 and later no longer honour for ScreenCaptureKit. At rest it is
//! her island (ADR 0832): the runtime keeps a view on it, a press on it brings the desk forward
//! (`hud_open`) and tells the desk's page where she stood, and it keeps out of the search
//! window's way as out of the desk's.

pub mod place;

use std::sync::Mutex;

use desk_boot::report::Channel;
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

/// What the shell sends the desk's page when the person picked a choice on the HUD, closed it or
/// cleared the marks that stay.
pub const EVENT: &str = "eris://hud";
/// The HUD's width, and its height until the page says its own, in points.
const SIZE: (f64, f64) = (360.0, 72.0);
const HEIGHTS: (f64, f64) = (24.0, 400.0);
/// How narrow her island may be at rest; it is never wider than the HUD.
const NARROWEST: f64 = 96.0;
/// Where the person left it, the runtime's setting.
const PLACES: &str = "desk.eris.hud-places";
const OWNER: &str = desk_web::sender::RUNTIME;

struct State {
    /// What the runtime last asked it to show; null hides it.
    view: Value,
    /// The desk's own window has the focus.
    desk_in_front: bool,
    height: f64,
    /// Her island at rest is as wide as its sentence; her turn takes the HUD's width.
    width: f64,
}

static STATE: Mutex<State> = Mutex::new(State {
    view: Value::Null,
    desk_in_front: false,
    height: SIZE.1,
    width: SIZE.0,
});

/// The window's size now, in points.
fn size() -> (f64, f64) {
    let state = state();
    (state.width, state.height)
}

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
            // At rest the page says how wide her island is (ADR 0832); her turn says none.
            let width = point("width").map_or(SIZE.0, |w| w.clamp(NARROWEST, SIZE.0));
            let was = {
                let mut state = state();
                state.height = height;
                std::mem::replace(&mut state.width, width)
            };
            desk.pump
                .run(move |shell, _| resize(shell, was, (width, height)));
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
        "hud_open" => desk.pump.run(|shell, _| open_desk(shell)),
        other => return Err(format!("the HUD has no command {other}")),
    }
    Ok(Value::Null)
}

/// The window of `role` got or lost the focus: the HUD keeps out of the desk's way, and out of
/// the search window's, which passes in front of the desk and goes (ADR 0832).
pub fn focused(shell: &mut Shell, event_loop: &ActiveEventLoop, role: Role, focused: bool) {
    match role {
        Role::Main => state().desk_in_front = focused,
        Role::Palette => {}
        _ => return,
    }
    update(shell, event_loop);
}

/// A press on her at rest (ADR 0832): the desk comes forward, and its page hears where she stood,
/// in its own points, so that it opens from there.
fn open_desk(shell: &mut Shell) {
    let points = |window: &Window, at: winit::dpi::PhysicalPosition<i32>| {
        let at = at.to_logical::<f64>(window.scale_factor());
        (at.x, at.y)
    };
    let from = shell.pane(Role::Hud).and_then(|hud| {
        let main = shell.pane(Role::Main)?;
        let page = points(&main.window, main.window.inner_position().ok()?);
        let at = points(&hud.window, hud.window.outer_position().ok()?);
        Some(place::seen_from(page, at, size()))
    });
    crate::palette::reveal_main(shell);
    let from = from.map_or(Value::Null, |(x, y)| json!({ "x": x, "y": y }));
    shell
        .desk
        .pages
        .emit(Role::Main, EVENT, json!({ "act": "open", "from": from }));
}

/// Show what the runtime asked for, or hide it.
fn update(shell: &mut Shell, event_loop: &ActiveEventLoop) {
    let searching = shell
        .pane(Role::Palette)
        .is_some_and(|palette| palette.window.has_focus());
    let wanted = {
        let state = state();
        state.view.is_object() && !state.desk_in_front && !searching
    };
    if shell.pane(Role::Hud).is_none() {
        if !wanted {
            return;
        }
        let attributes = float::attributes("Eris", size());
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

/// The page said its size: the window takes it, and stays centred where it was when its width
/// changed, so her island and her turn stand on the same spot.
fn resize(shell: &Shell, was: f64, size: (f64, f64)) {
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    let window = &pane.window;
    if (was - size.0).abs() >= 0.5
        && let Ok(at) = window.outer_position()
    {
        let at = at.to_logical::<f64>(window.scale_factor());
        let (x, y) = place::recentred((at.x, at.y), was, size.0);
        window.set_outer_position(LogicalPosition::new(x, y));
    }
    let _ = window.request_inner_size(LogicalSize::new(size.0, size.1));
}

/// The page moved its window to `at`; let go there, the place is kept for its display, as where
/// the HUD at its full width stands, so that it holds whatever her island's width is.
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
        let full = place::recentred(at, size.0, SIZE.0);
        write(core, place::remember(&kept(core), display, full));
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

/// Stand where `kept` says; `here`, at the top centre of the display it is on now. Places are
/// those of the HUD at its full width: her island stands centred on the same spot.
fn put(window: &Window, kept: &Value, here: bool) {
    let displays = displays(window);
    let size = size();
    let full = (SIZE.0, size.1);
    let at = if here {
        let now = window
            .outer_position()
            .ok()
            .map(|p| p.to_logical::<f64>(window.scale_factor()));
        let now = now.map_or((0.0, 0.0), |p| (p.x, p.y));
        place::display_at(&displays, now, size).map(|d| place::top_centre(d, full))
    } else {
        place::restore(kept, &displays, full)
    };
    if let Some((x, y)) = at.map(|at| place::recentred(at, SIZE.0, size.0)) {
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
