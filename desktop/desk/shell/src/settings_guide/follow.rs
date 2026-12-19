//! The guide's watcher on macOS (ADR 0827): each page the core hands over is followed on a thread
//! of its own, which looks at the system's window and the permission four times a second and tells
//! the panel (`macos.rs`) on the main thread what to do.

use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Weak};
use std::time::Instant;

use desk_boot::report::Channel;
use desk_bridge::{BridgeRequest, BridgeResponse, SystemNeed};
use desk_computer::screen::WindowScope;
use desk_computer::{Computer, Rect};
use desk_core::{Core, SettingsGuide};
use serde_json::json;

use super::{
    Kind, READ_EVERY, Step, TICK, Watch, kind_of, look, macos, place, settings_window, work_of,
};
use crate::pump::Pump;

/// Hands each opened page to the watcher thread.
struct Guide(mpsc::Sender<SystemNeed>);

impl SettingsGuide for Guide {
    fn opened(&self, need: SystemNeed) {
        let _ = self.0.send(need);
    }
}

/// Guide the pages `core` opens from now on. Call once, after boot.
pub fn attach(core: &Arc<Core>, pump: &Pump) {
    if crate::compositor_window::headless() {
        return;
    }
    let Some(bundle) = std::env::current_exe()
        .ok()
        .and_then(|e| super::bundle_of(&e))
    else {
        // Outside an app bundle the system's lists cannot take the desk: no guide.
        return;
    };
    let (send, pages) = mpsc::channel();
    let (weak, pump) = (Arc::downgrade(core), pump.clone());
    let spawned = std::thread::Builder::new()
        .name("settings-guide".to_owned())
        .spawn(move || follow(&pages, &weak, &pump, &bundle));
    match spawned {
        Ok(_) => core.set_settings_guide(Some(Arc::new(Guide(send)))),
        Err(why) => Channel::Shell
            .warn(format!(
                "the guide beside the system's settings is off ({why})"
            ))
            .say(),
    }
}

/// One page followed: its need, its watch, what the panel was told last, the work area found for
/// the window's last frame, and the permission as last read.
struct Page {
    need: SystemNeed,
    watch: Watch,
    told: Option<Step>,
    work: Option<(Rect, Rect)>,
    on: Option<(Instant, bool)>,
}

/// Follow each page handed over until the next one, then that one.
fn follow(
    pages: &mpsc::Receiver<SystemNeed>,
    core: &Weak<Core>,
    pump: &Pump,
    bundle: &std::path::Path,
) {
    let computer = desk_computer::os();
    let own = i32::try_from(std::process::id()).unwrap_or_default();
    let mut page: Option<Page> = None;
    loop {
        let next = match page {
            Some(_) => pages.recv_timeout(TICK),
            None => pages.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match next {
            Ok(need) => {
                macos::forget_close();
                let Some(kind) = kind_of(need) else {
                    // Another page is in front now, one without a panel.
                    pump.run(|_, _| macos::close());
                    page = None;
                    continue;
                };
                let look = look(crate::language::in_force(), need, kind);
                let (bundle, drags) = (bundle.to_path_buf(), kind == Kind::Drag);
                pump.run(move |_, _| macos::open(&look, &bundle, drags));
                let watch = Watch::new(Instant::now());
                page = Some(Page {
                    need,
                    watch,
                    told: None,
                    work: None,
                    on: None,
                });
            }
            Err(RecvTimeoutError::Disconnected) => {
                pump.run(|_, _| macos::close());
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
        }
        let Some(followed) = page.as_mut() else {
            continue;
        };
        if macos::closed_by_person() {
            pump.run(|_, _| macos::close());
            page = None;
            continue;
        }
        let Some(core) = core.upgrade() else { return };
        let now = Instant::now();
        let at = where_now(computer.as_ref(), own, &mut followed.work);
        let on = match followed.on {
            Some((read, on)) if now.duration_since(read) < READ_EVERY => on,
            _ => {
                let on = granted(&core, followed.need);
                followed.on = Some((now, on));
                on
            }
        };
        let step = followed.watch.step(now, at, on);
        if followed.told == Some(step) {
            continue;
        }
        followed.told = Some(step);
        match step {
            Step::Show { frame, front } => pump.run(move |_, _| macos::place(frame, front)),
            Step::Hide => pump.run(|_, _| macos::hide()),
            Step::On => pump.run(|_, _| macos::on()),
            Step::End => {
                pump.run(|_, _| macos::close());
                page = None;
            }
        }
    }
}

/// Where the panel goes now, and whether the system's window is in front; `None` while it is
/// not in sight. The displays are read again only when the window moved (`work`: its last frame
/// and that frame's work area), as reading them waits for the main thread.
fn where_now(
    computer: &dyn Computer,
    own: i32,
    work: &mut Option<(Rect, Rect)>,
) -> Option<(Rect, bool)> {
    let windows = computer.windows(WindowScope::OnScreen).ok()?;
    let (window, front) = settings_window(&windows, own);
    let window = window?;
    let area = match *work {
        Some((frame, area)) if frame == window => area,
        _ => {
            let displays = computer.displays().unwrap_or_default();
            let area = work_of(&displays, window).unwrap_or(window);
            *work = Some((window, area));
            area
        }
    };
    Some((place(window, area), front))
}

/// Whether the system says `need` is on, as the runtime reads it (`system.access`).
fn granted(core: &Core, need: SystemNeed) -> bool {
    let request = json!({ "id": 0, "method": "system.access", "params": {} });
    let Ok(request) = serde_json::from_value::<BridgeRequest>(request) else {
        return false;
    };
    let BridgeResponse::BridgeSuccess(answer) = core.handle(desk_web::sender::RUNTIME, request)
    else {
        return false;
    };
    let need = serde_json::to_value(need).unwrap_or_default();
    let needs = answer.result["needs"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    needs
        .iter()
        .any(|n| n["need"] == need && n["state"] == json!("granted"))
}
