//! computer.windows.act (ADR 0476): another app's window moved, sized, minimised, restored, put in
//! or out of full screen, or closed, by its id, through the act pipeline (`act.rs`): the scope's
//! apps and the app's allowance as for any act; close asks at every call. A named place is computed
//! from the work area of the window's display, or of the display named.

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerPlace, ComputerWindowAct, ComputerWindowsActParams,
    ComputerWindowsActResult, ErrorCode,
};
use desk_computer::screen::{Place, WindowAct, WindowScope, display_of};
use desk_computer::{Action, Rect};

use super::map::{self, invalid};
use super::{Act, Reach};
use crate::handler::{Answer, Core, error, json, sys_error};

fn place(place: ComputerPlace) -> Place {
    match place {
        ComputerPlace::LeftHalf => Place::LeftHalf,
        ComputerPlace::RightHalf => Place::RightHalf,
        ComputerPlace::TopHalf => Place::TopHalf,
        ComputerPlace::BottomHalf => Place::BottomHalf,
        ComputerPlace::TopLeft => Place::TopLeft,
        ComputerPlace::TopRight => Place::TopRight,
        ComputerPlace::BottomLeft => Place::BottomLeft,
        ComputerPlace::BottomRight => Place::BottomRight,
        ComputerPlace::Fill => Place::Fill,
        ComputerPlace::Centre => Place::Centre,
    }
}

impl Core {
    pub(crate) fn computer_window_act(
        &self,
        caller: &str,
        params: ComputerWindowsActParams,
    ) -> Answer {
        let computer = self.computer.computer()?;
        let id = u32::try_from(params.window)
            .map_err(|_| invalid(format!("{} is not a window id", params.window)))?;
        let windows = computer.windows(WindowScope::All).map_err(sys_error)?;
        let window = windows
            .into_iter()
            .find(|w| w.id == id)
            .ok_or_else(|| error(ErrorCode::NotFound, format!("there is no window {id}")))?;
        let act = match params.act {
            ComputerWindowAct::Frame => WindowAct::Frame(self.frame_for(&params, window.bounds)?),
            ComputerWindowAct::Minimize => WindowAct::Minimize,
            ComputerWindowAct::Restore => WindowAct::Restore,
            ComputerWindowAct::Raise => WindowAct::Raise,
            ComputerWindowAct::FullScreen => WindowAct::FullScreen(true),
            ComputerWindowAct::ExitFullScreen => WindowAct::FullScreen(false),
            ComputerWindowAct::Close => WindowAct::Close,
        };
        let act = Act {
            method: ApprovalAction::ComputerWindowsAct,
            actions: vec![Action::Window { id, act }],
            reach: Reach::Pid(window.pid),
            scope: params.scope,
            invocation: params.invocation_id,
        };
        let (done, last) = self.act_through(caller, act)?;
        json(ComputerWindowsActResult {
            summary: done.summary,
            window: last.and_then(|done| done.window).map(map::window),
            run_id: done.run_id,
        })
    }

    /// The frame a `frame` act asks for: the rectangle given, or the named place (`centre` with a
    /// display alone) in the work area of the display named or the one the window is on.
    fn frame_for(&self, params: &ComputerWindowsActParams, now: Rect) -> Result<Rect, BridgeError> {
        match (&params.frame, params.place, params.display) {
            (Some(frame), None, None) => Ok(map::from_rect(frame)),
            (Some(_), _, _) => Err(invalid(
                "give a frame, or a place and a display, not both".to_owned(),
            )),
            (None, None, None) => Err(invalid(
                "a frame act needs a frame, a place or a display".to_owned(),
            )),
            (None, named, display) => {
                let displays = self.computer.computer()?.displays().map_err(sys_error)?;
                let on = match display {
                    Some(id) => {
                        displays
                            .iter()
                            .find(|d| u64::from(d.id) == id)
                            .ok_or_else(|| {
                                error(ErrorCode::NotFound, format!("there is no display {id}"))
                            })?
                    }
                    None => display_of(&displays, now).ok_or_else(|| {
                        error(ErrorCode::NotFound, "no display is active".to_owned())
                    })?,
                };
                let named = named.map_or(Place::Centre, place);
                Ok(named.frame(on.work, (now.width, now.height)))
            }
        }
    }
}
