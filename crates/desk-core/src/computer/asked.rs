//! The input calls of the bridge as acts for the pipeline (`act.rs`): a click, a drag, typing, keys
//! and an element's own act, each with the app it reaches, the control its caller saw there
//! (ADR 0897), what the caller says it costs (ADR 0896) and, for a click or a drag, the keys and the
//! hold it asks for (ADR 0899).

use std::time::Duration;

use desk_bridge::{
    ApprovalAction, BridgeError, BridgeRequest, ComputerAppsLaunchParams, ComputerAxPerformParams,
    ComputerAxSetParams, ComputerHold, ComputerInputClickParams, ComputerInputDragParams,
    ComputerInputKeysParams, ComputerInputMoveParams, ComputerInputScrollParams,
    ComputerInputTypeParams, ComputerModifiers, ErrorCode, RequestId,
};
use desk_computer::apps::Launch;
use desk_computer::ax::Setting;
use desk_computer::gesture::Gesture;
use desk_computer::input::Mouse;
use desk_computer::keys::Chord;
use desk_computer::{Action, Point};

use super::act::{Act, Reach};
use super::map::{self, invalid};
use crate::handler::{Answer, Core, error, sys_error};

impl Core {
    /// The computer.* calls that put input in or act on an element: each one's id and answer.
    pub(crate) fn computer_input(
        &self,
        caller: &str,
        request: BridgeRequest,
    ) -> (RequestId, Answer) {
        use BridgeRequest as R;
        let (id, act) = match request {
            R::ComputerAppsLaunch(r) => (r.id, self.launch(caller, r.params)),
            R::ComputerAxPerform(r) => (r.id, perform(r.params)),
            R::ComputerAxSet(r) => (r.id, set(r.params)),
            R::ComputerInputClick(r) => (r.id, click(r.params)),
            R::ComputerInputMove(r) => (r.id, Ok(pointer_move(r.params))),
            R::ComputerInputDrag(r) => (r.id, drag(r.params)),
            R::ComputerInputScroll(r) => (r.id, Ok(scroll(r.params))),
            R::ComputerInputType(r) => (r.id, Ok(typed(r.params))),
            R::ComputerInputKeys(r) => (r.id, keys(r.params)),
            other => {
                let wrong = format!("{other:?} is not a computer.* call");
                (0, Err(error(ErrorCode::Internal, wrong)))
            }
        };
        (id, act.and_then(|act| self.computer_act(caller, act)))
    }

    fn launch(&self, caller: &str, p: ComputerAppsLaunchParams) -> Result<Act, BridgeError> {
        let (launch, reach) = match (p.bundle_id, p.path) {
            (Some(id), None) => (Launch::BundleId(id.clone()), Reach::Bundle(id)),
            (None, Some(path)) => (Launch::Path(path), Reach::Unknown),
            _ => return Err(invalid("give bundleId or path".to_owned())),
        };
        self.launch_unwritten(caller, p.invocation_id.as_deref(), &launch)?;
        let method = ApprovalAction::ComputerAppsLaunch;
        let actions = vec![Action::Launch(launch)];
        Ok(Act::new(method, actions, reach, p.scope, p.invocation_id))
    }
}

fn perform(p: ComputerAxPerformParams) -> Result<Act, BridgeError> {
    let element = map::element_ref(&p.element)?;
    let reach = Reach::Pid(element.pid);
    let action = Action::Perform {
        element,
        action: map::ax_action(p.action),
    };
    let method = ApprovalAction::ComputerAxPerform;
    Ok(Act {
        costs: p.costs,
        ..Act::new(method, vec![action], reach, p.scope, p.invocation_id)
    })
}

fn set(p: ComputerAxSetParams) -> Result<Act, BridgeError> {
    let element = map::element_ref(&p.element)?;
    let reach = Reach::Pid(element.pid);
    let action = Action::Set {
        element,
        setting: Setting::Value(p.value),
    };
    let method = ApprovalAction::ComputerAxSet;
    Ok(Act::new(
        method,
        vec![action],
        reach,
        p.scope,
        p.invocation_id,
    ))
}

/// `mouse` as it is, or with the keys, the hold and the points it asks for.
fn gesture(
    mouse: Mouse,
    modifiers: Option<&ComputerModifiers>,
    hold: Option<ComputerHold>,
    through: Vec<Point>,
) -> Result<Action, BridgeError> {
    let mut gesture = Gesture::new(mouse);
    if let Some(modifiers) = modifiers {
        gesture.modifiers = map::modifiers(modifiers);
    }
    if let Some(seconds) = hold {
        gesture.hold = Duration::try_from_secs_f64(seconds)
            .map_err(|_| invalid(format!("{seconds} is not how long a button is held")))?;
    }
    gesture.through = through;
    Ok(if gesture.is_plain() {
        Action::Mouse(gesture.mouse)
    } else {
        Action::Gesture(gesture)
    })
}

fn click(p: ComputerInputClickParams) -> Result<Act, BridgeError> {
    let at = Point::new(p.x, p.y);
    let mouse = Mouse::Click {
        at,
        button: map::button(p.button),
        count: p
            .count
            .map_or(1, |count| u8::try_from(count.min(3)).unwrap_or(1)),
    };
    let action = gesture(mouse, p.modifiers.as_ref(), p.hold, Vec::new())?;
    let method = ApprovalAction::ComputerInputClick;
    let reach = Reach::Point(at);
    Ok(Act {
        seen: p.seen,
        costs: p.costs,
        ..Act::new(method, vec![action], reach, p.scope, p.invocation_id)
    })
}

fn pointer_move(p: ComputerInputMoveParams) -> Act {
    let to = Point::new(p.x, p.y);
    let method = ApprovalAction::ComputerInputMove;
    let actions = vec![Action::Mouse(Mouse::Move { to })];
    Act::new(method, actions, Reach::Point(to), p.scope, p.invocation_id)
}

fn drag(p: ComputerInputDragParams) -> Result<Act, BridgeError> {
    let (from, to) = (map::point(&p.from), map::point(&p.to));
    let through = p.through.iter().flatten().map(map::point).collect();
    let mouse = Mouse::Drag { from, to };
    let action = gesture(mouse, p.modifiers.as_ref(), p.hold, through)?;
    let method = ApprovalAction::ComputerInputDrag;
    let reach = Reach::Drag(from, to);
    Ok(Act {
        seen: p.seen,
        costs: p.costs,
        ..Act::new(method, vec![action], reach, p.scope, p.invocation_id)
    })
}

fn scroll(p: ComputerInputScrollParams) -> Act {
    let at = p.at.as_ref().map(map::point);
    let lines = |n: Option<i64>| i32::try_from(n.unwrap_or(0).clamp(-100, 100)).unwrap_or(0);
    let action = Action::Mouse(Mouse::Scroll {
        at,
        dx: lines(p.dx),
        dy: lines(p.dy),
    });
    let method = ApprovalAction::ComputerInputScroll;
    let reach = at.map_or(Reach::Pointer, Reach::Point);
    Act {
        seen: p.seen,
        ..Act::new(method, vec![action], reach, p.scope, p.invocation_id)
    }
}

fn typed(p: ComputerInputTypeParams) -> Act {
    let method = ApprovalAction::ComputerInputType;
    let actions = vec![Action::Text(p.text)];
    let reach = Reach::Frontmost;
    Act {
        seen: p.seen,
        costs: p.costs,
        paste: p.paste == Some(true),
        ..Act::new(method, actions, reach, p.scope, p.invocation_id)
    }
}

fn keys(p: ComputerInputKeysParams) -> Result<Act, BridgeError> {
    let chords = p.keys.iter().map(|k| Chord::parse(k).map(Action::Key));
    let actions = chords.collect::<Result<Vec<_>, _>>().map_err(sys_error)?;
    let method = ApprovalAction::ComputerInputKeys;
    let reach = Reach::Frontmost;
    Ok(Act {
        costs: p.costs,
        ..Act::new(method, actions, reach, p.scope, p.invocation_id)
    })
}
