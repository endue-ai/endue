//! Computer use on the CEF shell (ADR 0120, ADR 0123; the Tauri shell's `computer.rs`): the core gets
//! desk-computer's OS driver and a folder for the screenshots of agents' acts, and while an agent
//! operates the computer the person sees it and can stop it from any app. A small window above every
//! app and Space shows endue.computer's banner (`ui/banner.html`) with Stop, without taking the focus
//! from the app in front; Stop and Resume come back as a navigation to `?stop` or `?resume`, which
//! the banner's browser never makes (`client.rs`), and so does Done as `?done` while Eris watches
//! the person do a task (ADR 0851). The stop key (Escape held, or the chord
//! `endue.computer.stop-key` names) is the desk's only while an agent acts, never while she watches.

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::RecvTimeoutError;
use std::time::{Duration, Instant};

use desk_boot::report::Channel;
use desk_bridge::{BridgeEvent, BridgeRequest, BridgeResponse, ComputerActivityData};
use desk_core::Core;
use desk_handoff::Ranked;
use desk_web::sender::Role;
use serde_json::{Value, json};
use winit::dpi::LogicalPosition;

use crate::float::{self, Spaces};
use crate::hotkeys::Action;
use crate::locks;
use crate::pump::Pump;
use crate::window::Shell;
use crate::words::{Language, text};

const APP: &str = "endue.computer";
const BANNER: (f64, f64) = (460.0, 52.0);
/// The banner's name, as its page's title. It has no title bar: a screen reader says it.
const TITLE: &str = "desk.banner.title";
/// Below the menu bar, from the top of the main display.
const TOP: f64 = 34.0;
/// After an agent's last act the banner and the stop key stay this long.
const LINGER: Duration = Duration::from_secs(10);
/// Escape stops once it has been held this long; a tap stays the app's.
const HOLD: Duration = Duration::from_millis(500);
const DEFAULT_KEY: &str = "Escape";

/// What the banner's Stop, Resume and, while Eris watches the person (ADR 0851), Done ask for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ask {
    Stop,
    Resume,
    Done,
}

/// What a navigation of the banner's browser to `url` asks for, if anything.
pub fn asked(url: &str) -> Option<Ask> {
    let page = url.split('#').next().unwrap_or_default();
    let query = page.split_once('?')?.1;
    if query.starts_with("stop") {
        Some(Ask::Stop)
    } else if query.starts_with("resume") {
        Some(Ask::Resume)
    } else if query.starts_with("done") {
        Some(Ask::Done)
    } else {
        None
    }
}

/// The banner's page, which has no bridge: its language in the query, the first activity in its
/// fragment.
pub fn banner_url(first: &Value, language: Language) -> String {
    let page = format!("desk-app-surface://localhost/{APP}/ui/banner.html");
    let Ok(mut url) = url::Url::parse(&page) else {
        return page;
    };
    url.set_query(Some(&format!("lang={}", language.code())));
    url.set_fragment(Some(&first.to_string()));
    url.into()
}

/// What the watcher knows: the key the desk holds now, whether it stops when held, and when it
/// went down.
#[derive(Default)]
pub struct Watch {
    key: Option<String>,
    hold: bool,
    pressed: Option<Instant>,
}

/// The stop key, shared by the window that hears it and the thread that watches the agents.
pub type Watching = Arc<Ranked<locks::StopKey, Watch>>;

/// Give the core the OS driver, and show the banner and hold the stop key while agents act.
pub fn attach(core: &Arc<Core>, pump: &Pump, data: &Path) -> Watching {
    core.serve_computer(desk_computer::os(), Some(data.join("computer")));
    let events =
        (core.events()).subscribe_to(|event| matches!(event, BridgeEvent::ComputerActivity(_)));
    let watch = Watching::default();
    let (pump, core, watching) = (pump.clone(), Arc::clone(core), Arc::clone(&watch));
    let spawned = std::thread::Builder::new()
        .name("desk-computer".to_owned())
        .spawn(move || {
            let mut last: Option<Instant> = None;
            loop {
                match events.recv_timeout(Duration::from_secs(1)) {
                    Ok(BridgeEvent::ComputerActivity(activity)) => {
                        heard(&pump, &core, &watching, &activity.data, &mut last);
                    }
                    Ok(_) | Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => return,
                }
                let idle = last.is_some_and(|at| at.elapsed() >= LINGER);
                if idle && !core.computer_stopped() && !core.computer_watching() {
                    last = None;
                    quiet(&pump, &watching);
                }
            }
        });
    if let Err(why) = spawned {
        Channel::Shell
            .warn(format!("computer use is not watched ({why})"))
            .say();
    }
    watch
}

/// One `computer.activity`: the banner hears it, and an agent's act keeps the banner and the key.
fn heard(
    pump: &Pump,
    core: &Arc<Core>,
    watch: &Watching,
    data: &ComputerActivityData,
    last: &mut Option<Instant>,
) {
    use desk_bridge::ComputerActivityState as S;
    let value = serde_json::to_value(data).unwrap_or_default();
    let wanted = data.state == S::Stopped || data.agent.is_some();
    pump.run(move |shell, event_loop| match shell.pane(Role::Banner) {
        Some(pane) => eval(
            pane,
            &format!("window.deskBanner && window.deskBanner.show({value})"),
        ),
        // Made once it is first needed; the page reads this first activity from its URL.
        None if wanted => {
            let language = crate::language::in_force();
            let attributes = float::attributes(&text(language, TITLE), BANNER);
            let url = banner_url(&value, language);
            if let Some(pane) = shell.open_pane(event_loop, Role::Banner, attributes, &url) {
                float::join(&pane.window, Spaces::Over);
                if let Some(monitor) = pane.window.primary_monitor() {
                    let width = monitor
                        .size()
                        .to_logical::<f64>(monitor.scale_factor())
                        .width;
                    pane.window
                        .set_outer_position(LogicalPosition::new((width - BANNER.0) / 2.0, TOP));
                }
            }
        }
        None => {}
    });
    match data.state {
        S::Resumed => {
            *last = None;
            quiet(pump, watch);
        }
        S::Stopped => {
            *last = Some(Instant::now());
            show(pump);
        }
        S::Acting | S::Done | S::Failed if data.agent.is_some() => {
            *last = Some(Instant::now());
            show(pump);
            hold_key(pump, core, watch);
        }
        // An act waiting for the person's hands keeps the banner up until it goes on or ends
        // (ADR 0784): no idle time runs out while it waits.
        S::Waiting if data.agent.is_some() => {
            *last = None;
            show(pump);
            hold_key(pump, core, watch);
        }
        // While Eris watches the person (ADR 0851) the banner stays up the whole time, and holds
        // no key: the person's keys are theirs. A stop raised meanwhile keeps its banner.
        S::Watching => {
            *last = None;
            show(pump);
        }
        S::Watched if !core.computer_stopped() => {
            *last = None;
            quiet(pump, watch);
        }
        _ => {}
    }
}

/// The desk speaks `language` now: the banner is named in it and says itself again in it.
pub(crate) fn reword(shell: &Shell, language: Language) {
    if let Some(pane) = shell.pane(Role::Banner) {
        pane.window.set_title(&text(language, TITLE));
        let code = language.code();
        eval(
            pane,
            &format!("window.deskBanner && window.deskBanner.language('{code}')"),
        );
    }
}

fn eval(pane: &crate::pane::Pane, script: &str) {
    use cef::{ImplBrowser, ImplFrame};
    if let Some(frame) = pane.browser.as_ref().and_then(|b| b.main_frame()) {
        frame.execute_java_script(Some(&script.into()), None, 0);
    }
}

/// Show the banner over the app in front without activating the desk.
fn show(pump: &Pump) {
    pump.run(|shell, _| {
        if let Some(pane) = shell.pane(Role::Banner) {
            pane.show_quietly();
        }
    });
}

/// The agent went idle, or the person resumed: hide the banner, give the key back.
fn quiet(pump: &Pump, watch: &Watching) {
    let mut held = watch.lock();
    held.key = None;
    held.pressed = None;
    pump.run(|shell, _| {
        if let Some(pane) = shell.pane(Role::Banner) {
            pane.hide();
        }
        shell.hotkeys.unregister(Action::StopComputer);
    });
}

/// Hold the stop key while an agent acts: Escape held for `HOLD`, any other chord at once.
fn hold_key(pump: &Pump, core: &Core, watch: &Watching) {
    let mut held = watch.lock();
    if held.key.is_some() {
        return;
    }
    let key = stop_key(core);
    held.hold = matches!(key.to_ascii_lowercase().as_str(), "escape" | "esc");
    held.key = Some(key.clone());
    // The banner words it: no chord is Escape, held.
    let chord = if held.hold { "" } else { &key };
    let chord = serde_json::to_string(chord).unwrap_or_default();
    pump.run(move |shell, _| {
        if let Err(why) = shell.hotkeys.register(Action::StopComputer, &key) {
            Channel::Shell
                .warn(format!(
                    "the stop key {key} is unavailable ({why}); use Stop"
                ))
                .say();
        }
        if let Some(pane) = shell.pane(Role::Banner) {
            eval(
                pane,
                &format!("window.deskBanner && window.deskBanner.key({chord})"),
            );
        }
    });
}

/// The stop key went down (`pressed`) or up.
pub fn key(shell: &Shell, watch: &Watching, pressed: bool) {
    let core = Arc::clone(&shell.desk.core);
    let mut held = watch.lock();
    if !held.hold {
        if pressed {
            core.stop_computer();
        }
        return;
    }
    match (pressed, held.pressed) {
        (true, None) => {
            let down = Instant::now();
            held.pressed = Some(down);
            let watch = Arc::clone(watch);
            std::thread::spawn(move || {
                std::thread::sleep(HOLD);
                let still = watch.lock().pressed;
                if still == Some(down) {
                    core.stop_computer();
                }
            });
        }
        (true, Some(_)) => {}
        (false, _) => held.pressed = None,
    }
}

/// `endue.computer.stop-key`, else Escape.
fn stop_key(core: &Core) -> String {
    let request = json!({ "id": 0, "method": "settings.get", "params": { "key": "stop-key" } });
    let Ok(request) = serde_json::from_value::<BridgeRequest>(request) else {
        return DEFAULT_KEY.to_owned();
    };
    let chosen = match core.handle(APP, request) {
        BridgeResponse::BridgeSuccess(ok) => ok.result["value"].as_str().map(str::to_owned),
        BridgeResponse::BridgeFailure(_) => None,
    };
    chosen
        .map(|key| key.trim().to_owned())
        .filter(|key| !key.is_empty())
        .unwrap_or_else(|| DEFAULT_KEY.to_owned())
}

#[cfg(test)]
mod tests {
    use super::{Ask, asked, banner_url};
    use crate::words::Language;
    use serde_json::json;

    #[test]
    fn stop_and_resume_are_navigations_the_banner_never_makes() {
        let page = "desk-app-surface://localhost/endue.computer/ui/banner.html";
        assert_eq!(asked(&format!("{page}?stop")), Some(Ask::Stop));
        assert_eq!(asked(&format!("{page}?resume")), Some(Ask::Resume));
        assert_eq!(asked(&format!("{page}?done")), Some(Ask::Done));
        assert_eq!(asked(&format!("{page}?stop#x")), Some(Ask::Stop));
        assert_eq!(asked(page), None);
        assert_eq!(asked(&format!("{page}#?stop")), None);
        assert_eq!(asked(&format!("{page}?other")), None);
    }

    #[test]
    fn the_banner_opens_in_the_desks_language_with_its_first_activity_in_the_fragment() {
        let first = json!({ "state": "acting", "agent": "a b" });
        let url = banner_url(&first, Language::De);
        let (page, fragment) = url.split_once('#').unwrap();
        assert_eq!(
            page,
            "desk-app-surface://localhost/endue.computer/ui/banner.html?lang=de"
        );
        assert_eq!(asked(&url), None);
        assert!(!fragment.contains(' '), "{fragment}");
        assert!(fragment.contains("acting"), "{fragment}");
    }
}
