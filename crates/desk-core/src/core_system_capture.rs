//! Screenshots and short recordings of the screen (ADR 0465, ADR 0900): the whole screen or a part of
//! it, on the clipboard or in a new file; a recording is a movie of 1 to 15 seconds in the person's
//! Movies. A screenshot waits for nobody. An agent's recording waits for the person unless their own
//! line asked for one: it takes in whatever comes on the screen meanwhile.

use desk_bridge::{
    BridgeError, ComputerRect, ErrorCode, SystemAct, SystemActParams, SystemActResult, True,
};
use desk_sys::system::{Act, Area, Film, Shot};

use crate::approval_action::Action;
use crate::core_system::within;
use crate::core_system_acts::{group_of, name_of};
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// How long a recording runs when nobody says.
const SECONDS: u8 = 5;
/// Where recordings go, in the person's home.
const FILMS: &str = "~/Movies";

fn invalid(why: &str) -> BridgeError {
    error(ErrorCode::InvalidParams, why.to_owned())
}

/// A region in whole screen points, reaching no less than what was asked for.
fn area(region: &ComputerRect) -> Result<Area, BridgeError> {
    let whole = |v: f64| format!("{v:.0}").parse::<i32>().ok();
    let odd = || invalid("the region is not a part of the screen");
    let left = whole(region.x.floor()).ok_or_else(odd)?;
    let top = whole(region.y.floor()).ok_or_else(odd)?;
    let right = whole((region.x + region.width).ceil()).ok_or_else(odd)?;
    let bottom = whole((region.y + region.height).ceil()).ok_or_else(odd)?;
    let side = |from: i32, to: i32| to.checked_sub(from).and_then(|n| u32::try_from(n).ok());
    Ok(Area {
        x: left,
        y: top,
        width: side(left, right).ok_or_else(odd)?,
        height: side(top, bottom).ok_or_else(odd)?,
    })
}

impl Core {
    pub(crate) fn system_capture(&self, caller: &str, params: SystemActParams) -> Answer {
        let SystemActParams {
            act,
            to,
            region,
            seconds,
            reason,
            run,
            minutes,
            pane,
            scope,
            invocation_id,
        } = params;
        if reason.is_some() || run.is_some() || minutes.is_some() || pane.is_some() {
            return Err(invalid(
                "reason, run and minutes are for keep-awake, pane for open-settings",
            ));
        }
        let records = act == SystemAct::Record;
        if seconds.is_some() && !records {
            return Err(invalid("seconds is for a recording"));
        }
        let agent = match invocation_id {
            Some(id) => self.system_invocation(caller, &id, name_of(act))?,
            None => None,
        };
        let part = region.as_ref().map(area).transpose()?;
        let (act_out, file) = if records {
            let film = Film {
                to: self.film(to.as_deref())?,
                seconds: match seconds {
                    None => SECONDS,
                    Some(n) => u8::try_from(n).map_err(|_| invalid("a recording is short"))?,
                },
                area: part,
            };
            let file = film.to.to_string_lossy().into_owned();
            (Act::Record(film), Some(file))
        } else {
            let shot = self.shot(to.as_deref())?;
            let act = match part {
                Some(area) => Act::Region(area, shot),
                None => Act::Screenshot(shot),
            };
            (act, None)
        };
        let scope = within(scope, &[group_of(act)])?;
        match agent {
            Some(agent) => {
                self.check(caller, &scope, &Target::None)?;
                if records {
                    self.hold_unasked_act(&agent, &scope, act)?;
                }
            }
            None if records => {
                let action = Action::System {
                    act: name_of(act),
                    note: None,
                };
                self.authorize_action(caller, &scope, action)?;
            }
            None => self.check(caller, &scope, &Target::None)?,
        }
        self.system().act(&act_out).map_err(sys_error)?;
        json(SystemActResult { done: True, file })
    }

    /// Where a screenshot goes: the clipboard, or a path rooted as bridge paths are.
    fn shot(&self, to: Option<&str>) -> Result<Shot, BridgeError> {
        match to {
            None | Some("clipboard") => Ok(Shot::Clipboard),
            Some(path) => {
                let path = self.resolve(path)?;
                Shot::parse(path.to_str()).map_err(sys_error)
            }
        }
    }

    /// Where a recording goes: the path given, or a new file in the person's Movies.
    fn film(&self, to: Option<&str>) -> Result<std::path::PathBuf, BridgeError> {
        if let Some(path) = to {
            return self.resolve(path);
        }
        let now: String = self
            .now_text()
            .chars()
            .take_while(|c| *c != '.' && *c != 'Z')
            .map(|c| if c == ':' { '-' } else { c })
            .collect();
        let folder = self.resolve(FILMS)?;
        // A computer without the folder gets it; one that cannot be made is the system's to report.
        let _ = std::fs::create_dir_all(&folder);
        Ok(folder.join(format!("endue-{now}.mov")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_region_reaches_what_was_asked_for_in_whole_points() {
        let region = |x, y, width, height| ComputerRect {
            x,
            y,
            width,
            height,
        };
        let found = area(&region(-1200.4, 10.0, 300.2, 99.5)).unwrap();
        assert_eq!((found.x, found.y), (-1201, 10));
        assert_eq!((found.width, found.height), (301, 100));
        assert_eq!(area(&region(5.0, 5.0, 0.0, 0.0)).unwrap().width, 0);
        for odd in [
            region(f64::NAN, 0.0, 1.0, 1.0),
            region(0.0, 0.0, 1e300, 1.0),
        ] {
            assert_eq!(area(&odd).unwrap_err().code, ErrorCode::InvalidParams);
        }
        assert!(area(&region(0.0, 0.0, -5.0, 1.0)).is_err());
    }
}
