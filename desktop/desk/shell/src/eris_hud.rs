//! Eris's island over other apps (ADR 0604, ADR 0832, ADR 0846): while the person works in another
//! app, a small window above every app and Space hangs from the top of the main display, in the
//! strip of the menu bar, and shows her at rest and what her spoken turn does
//! (`apps/eris/ui/hud.html`), without taking the focus from the app in front. The runtime says what
//! it shows (`eris_hud`); it keeps out of the desk's way, hidden while the desk's own window has
//! the focus, and out of the search window's. Its page has no bridge: in its window it may only use
//! the `hud_*` commands answered here. The page says how wide and how tall it is, and the shell
//! hangs a window of that size from the top centre (`place`), with its lower corners rounded where
//! the system can, and grows and shrinks it in the time the page names (`shape`); nothing moves it.
//! A press on her brings the desk forward (`hud_open`) and tells the desk's page where she was
//! drawn, so that it opens from her. A line to her is typed on the island itself: it takes the keys
//! while the app in front stays in front (`hud_type`, `panel`), hands the line over (`hud_say`) and
//! gives the keys back. Her question that waits is answered with a press on it (`hud_answer`).
//! The shell also looks where the pointer is and tells the page when it comes
//! onto the island and leaves it (`watch`), so that it comes down under the pointer whatever the
//! engine passes on to a window that is not in front. A Mac's screenshot has it, as it has the
//! menu bar; while the screen is shared the runtime takes it away (ADR 0630).

mod answer;
mod grow;
mod panel;
pub mod place;
mod shape;
mod typed;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use cef::ImplBrowserHost;
use desk_web::sender::{HUD_PAGE, Role};
use serde_json::{Value, json};
use winit::event_loop::ActiveEventLoop;
use winit::window::Window;

use crate::float::{self, Spaces};
use crate::host::Desk;
use crate::pane::Pane;
use crate::window::Shell;

/// What the shell sends the desk's page when the person picked a choice on the HUD, closed it,
/// cleared the marks that stay, began to type her a line, typed it or turned Listening on or off.
pub const EVENT: &str = "eris://hud";
/// The island's size until its page says its own, in points: her at rest.
const SIZE: (f64, f64) = (300.0, 32.0);
/// How narrow and how wide, how low and how tall its page may make it.
const WIDTHS: (f64, f64) = (96.0, 600.0);
const HEIGHTS: (f64, f64) = (22.0, 400.0);
/// The longest a change of size takes, in milliseconds.
const SLOWEST: f64 = 600.0;
/// How often the shell looks where the pointer is, at most: the event loop turns far more often.
const LOOK: Duration = Duration::from_millis(50);

struct State {
    /// What the runtime last asked it to show; null hides it.
    view: Value,
    /// The desk's own window has the focus.
    desk_in_front: bool,
    /// As wide and as tall as its page last said: narrow at rest, wider come down.
    width: f64,
    height: f64,
    /// The person types on it: it has the keys, and the app in front stays in front.
    typing: bool,
    /// The pointer is on the island, as the shell last told its page, and when it last looked.
    over: bool,
    looked: Option<Instant>,
}

static STATE: Mutex<State> = Mutex::new(State {
    view: Value::Null,
    desk_in_front: false,
    width: SIZE.0,
    height: SIZE.1,
    typing: false,
    over: false,
    looked: None,
});

/// The island's size, in points: its window's, but for the moment it grows or shrinks.
fn size() -> (f64, f64) {
    let state = state();
    (state.width, state.height)
}

fn state() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

/// The runtime's `eris_hud`: `{ view }` to show; null hides it.
pub fn answer(desk: &Desk, args: &Value) -> Result<Value, String> {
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
        "hud_size" => {
            let (Some(width), Some(height)) = (point("width"), point("height")) else {
                return Err("hud_size takes a width and a height".to_owned());
            };
            {
                let mut state = state();
                state.width = width.clamp(WIDTHS.0, WIDTHS.1);
                state.height = height.clamp(HEIGHTS.0, HEIGHTS.1);
            }
            let ms = point("ms").unwrap_or(0.0).clamp(0.0, SLOWEST);
            desk.pump.run(move |shell, _| {
                if let Some(pane) = shell.pane(Role::Hud) {
                    let ms = if pane.visible() { ms } else { 0.0 };
                    grow::put(&pane.window, ms, &shell.desk.pump);
                }
            });
        }
        "hud_pick" => {
            let n = args
                .get("n")
                .and_then(Value::as_u64)
                .filter(|n| (1..=9).contains(n));
            let n = n.ok_or("hud_pick takes a choice from 1 to 9")?;
            act(desk, json!({ "act": "pick", "n": n }));
        }
        // Her question answered by a press (ADR 0920): which question, and allow or not.
        "hud_answer" => {
            let id = args
                .get("id")
                .and_then(Value::as_str)
                .and_then(answer::ask_id);
            let yes = args.get("yes").and_then(Value::as_bool);
            let (Some(id), Some(yes)) = (id, yes) else {
                return Err("hud_answer takes a question's id and whether it is allowed".to_owned());
            };
            act(desk, json!({ "act": "answer", "id": id, "yes": yes }));
        }
        "hud_close" => {
            desk.pump.run(|shell, _| {
                if let Some(pane) = shell.pane(Role::Hud) {
                    pane.hide();
                }
            });
            act(desk, json!({ "act": "close" }));
        }
        // Clear on the marks that stay (ADR 0787): the runtime clears them; the HUD stays.
        "hud_unmark" => act(desk, json!({ "act": "unmark" })),
        "hud_listen" => act(desk, json!({ "act": "listen" })),
        "hud_type" => {
            let on = args.get("on").and_then(Value::as_bool);
            let on = on.ok_or("hud_type takes whether the person types")?;
            desk.pump.run(move |shell, _| type_on(shell, on));
        }
        "hud_say" => {
            let text = args
                .get("text")
                .and_then(Value::as_str)
                .and_then(typed::line);
            let text = text.ok_or("hud_say takes a line")?;
            // The keys go back at once: what she does for it may type into the app in front.
            desk.pump.run(|shell, _| type_on(shell, false));
            act(desk, json!({ "act": "say", "text": text }));
        }
        "hud_open" => {
            // Where the page drew her, in its window's points; without it, the island's middle.
            let drawn = point("x").zip(point("y"));
            desk.pump.run(move |shell, _| open_desk(shell, drawn));
        }
        other => return Err(format!("the HUD has no command {other}")),
    }
    Ok(Value::Null)
}

/// Tell the desk's page what the person did on the island, and leave the focus where it was.
fn act(desk: &Desk, act: Value) {
    desk.pages.emit(Role::Main, EVENT, act);
    desk.pump.run(|_, _| float::give_back_focus());
}

/// Take the keys for the island's field, or give them back to the app in front. Its page hears it
/// either way, so that it comes down for the line and lets go of it; the desk's page hears that a
/// line begins, so that what it will be asked on opens meanwhile (ADR 0982).
fn type_on(shell: &Shell, on: bool) {
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    state().typing = on;
    if on {
        panel::take_keys(&pane.window);
        let begins = json!({ "act": "type" });
        shell.desk.pages.emit(Role::Main, EVENT, begins);
    } else {
        panel::give_keys_back(&pane.window);
    }
    if let Some(host) = pane.host() {
        host.set_focus(i32::from(on));
    }
    run(
        pane,
        &format!("window.deskHud && window.deskHud.type({on})"),
    );
}

/// Her shortcut and the tray's way to talk to her, pressed over another app: where the island
/// shows, its field takes the keys, or gives them back when it had them.
pub fn talk(shell: &Shell) {
    let typing = state().typing;
    type_on(shell, !typing);
}

/// The window of `role` got or lost the focus: the HUD keeps out of the desk's way, and out of
/// the search window's, which passes in front of the desk and goes (ADR 0832). The island itself
/// lost the keys: the person went on in another window.
pub fn focused(shell: &mut Shell, event_loop: &ActiveEventLoop, role: Role, focused: bool) {
    match role {
        Role::Main => state().desk_in_front = focused,
        Role::Palette => {}
        Role::Hud if !focused && state().typing => return type_on(shell, false),
        _ => return,
    }
    update(shell, event_loop);
}

/// A press on her (ADR 0832): the desk comes forward, and its page hears where she was drawn, in
/// its own points, so that it opens from her.
fn open_desk(shell: &mut Shell, drawn: Option<(f64, f64)>) {
    let points = |window: &Window, at: winit::dpi::PhysicalPosition<i32>| {
        let at = at.to_logical::<f64>(window.scale_factor());
        (at.x, at.y)
    };
    let from = shell.pane(Role::Hud).and_then(|hud| {
        let main = shell.pane(Role::Main)?;
        let page = points(&main.window, main.window.inner_position().ok()?);
        let at = points(&hud.window, hud.window.outer_position().ok()?);
        Some(place::seen_from(page, at, place::within(drawn, size())))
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
        let open = || shell.open_pane(event_loop, Role::Hud, attributes, &url);
        let Some(pane) = panel::made_as_panel(open) else {
            return;
        };
        panel::settle(&pane.window);
        float::join(&pane.window, Spaces::Over);
        // Windows never tells that the screen is shared, so there it stays out of every capture.
        #[cfg(target_os = "windows")]
        float::keep_out_of_captures(&pane.window);
        shape::hang(&pane.window);
    }
    push(shell);
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    match (wanted, pane.visible()) {
        (true, false) => {
            grow::put(&pane.window, 0.0, &shell.desk.pump);
            pane.show_quietly();
        }
        (false, true) => {
            pane.hide();
            // Hidden under the pointer, its page rests; the next look says where the pointer is.
            let mut state = state();
            state.over = false;
            state.typing = false;
        }
        _ => {}
    }
}

/// On each turn of the event loop: whether the pointer is on the island, told to its page when
/// that changes. The page hears its own pointer too, as far as the engine passes one on to a
/// window that is not in front; the shell's own look holds whatever the engine does. Only macOS
/// says where the pointer is (`displays::pointer`).
pub fn watch(shell: &Shell) {
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    let now = Instant::now();
    {
        let mut state = state();
        if state.looked.is_some_and(|at| now.duration_since(at) < LOOK) {
            return;
        }
        state.looked = Some(now);
    }
    if !pane.visible() {
        return;
    }
    let window = &pane.window;
    let (Some(pointer), Ok(at)) = (crate::displays::pointer(), window.outer_position()) else {
        return;
    };
    let scale = window.scale_factor();
    let at = at.to_logical::<f64>(scale);
    let room = window.inner_size().to_logical::<f64>(scale);
    let size = size();
    let at = place::hung((at.x, at.y), room.width, size.0);
    let over = place::holds(at, size, pointer);
    if std::mem::replace(&mut state().over, over) != over {
        run(
            pane,
            &format!("window.deskHud && window.deskHud.over({over})"),
        );
    }
}

/// Run `script` in the island's page.
fn run(pane: &Pane, script: &str) {
    use cef::{ImplBrowser, ImplFrame};
    if let Some(frame) = pane.browser.as_ref().and_then(|b| b.main_frame()) {
        frame.execute_java_script(Some(&script.into()), None, 0);
    }
}

/// Hand the page what to show, with what it cannot know of where it hangs.
fn push(shell: &Shell) {
    let Some(pane) = shell.pane(Role::Hud) else {
        return;
    };
    let mut view = state().view.clone();
    if let Some(shown) = view.as_object_mut() {
        shown.insert("top".to_owned(), top(shell, &pane.window));
    }
    run(
        pane,
        &format!("window.deskHud && window.deskHud.show({view})"),
    );
}

/// The top of the main display, in points: how tall the menu bar's strip is where there is one,
/// how wide a notch in it, and the keys that summon her while the desk holds them.
fn top(shell: &Shell, window: &Window) -> Value {
    let main = window.primary_monitor();
    let strip = main.as_ref().map_or(0.0, |monitor| {
        let down = crate::displays::work_area(monitor).y - monitor.position().y;
        f64::from(down) / monitor.scale_factor()
    });
    let notch = main.as_ref().map_or(0.0, crate::displays::notch);
    let keys = shell.desk.eris.get().map(|eris| eris.keys());
    json!({
        "strip": (strip > 0.0).then_some(strip),
        "notch": notch,
        "keys": keys.unwrap_or_default(),
    })
}
