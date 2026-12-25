//! Where an act reaches (`Reach`): the app under a point, at the focus, at the live pointer, by pid
//! or bundle id; and whether an act that finds its app where the pointer or the focus is still finds
//! the one it was checked against (`still`), before each step and after a wait for the person's
//! hands (ADR 0784).

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::Computer;
use desk_computer::apps::App;

use super::act::Reach;
use super::{app_at, app_of, frontmost};
use crate::handler::{error, sys_error};

pub(super) fn identity(app: Option<&App>) -> Option<(i32, Option<&str>)> {
    app.map(|app| (app.pid, app.bundle_id.as_deref()))
}

/// The app an act reaches (`None`: the screen) and, for a drag, the one it ends on.
pub(super) type Reached = (Option<App>, Option<Option<App>>);

/// Whether an act that finds its app where the pointer or the focus is (`reach`) still finds the
/// one it was checked against (`then`); an act on a named app finds the same app every time.
pub(super) fn still(
    computer: &dyn Computer,
    reach: &Reach,
    then: (&Option<App>, &Option<Option<App>>),
) -> Result<(), BridgeError> {
    if !matches!(reach, Reach::Point(_) | Reach::Drag(..) | Reach::Frontmost) {
        return Ok(());
    }
    let (app, end) = self::reach(computer, reach)?;
    let pid = |app: &Option<App>| app.as_ref().map(|a| a.pid);
    let ends = |end: &Option<Option<App>>| end.as_ref().map(pid);
    if pid(&app) == pid(then.0) && ends(&end) == ends(then.1) {
        return Ok(());
    }
    let now = app.as_ref().map_or("the screen", |a| a.name.as_str());
    Err(error(
        ErrorCode::Cancelled,
        format!("{now} is where it would act now, not the app it was allowed for: ask again"),
    ))
}

pub(super) fn reach(computer: &dyn Computer, reach: &Reach) -> Result<Reached, BridgeError> {
    Ok(match reach {
        Reach::Point(point) => (app_at(computer, *point)?, None),
        Reach::Drag(from, to) => (app_at(computer, *from)?, Some(app_at(computer, *to)?)),
        Reach::Frontmost => (frontmost(computer)?, None),
        Reach::Pointer => (
            app_at(computer, computer.pointer_position().map_err(sys_error)?)?,
            None,
        ),
        Reach::Pid(pid) => (app_of(computer, *pid)?, None),
        Reach::Bundle(id) | Reach::Named(id, _) => {
            let apps = computer.apps().map_err(sys_error)?;
            let running = apps
                .into_iter()
                .find(|a| a.bundle_id.as_deref() == Some(id));
            let shown = match reach {
                Reach::Named(_, name) => name,
                _ => id,
            };
            let named = || App {
                pid: 0,
                name: shown.clone(),
                bundle_id: Some(id.clone()),
                path: None,
                active: false,
                hidden: false,
                regular: true,
            };
            (Some(running.unwrap_or_else(named)), None)
        }
        Reach::Unknown => (None, None),
    })
}
