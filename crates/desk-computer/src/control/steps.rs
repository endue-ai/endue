//! An action as the steps `Control` takes one by one: input events, a wait with a button held, or the
//! one call an AX, app, window, document or page act is. Planning refuses what cannot run before anyone
//! is asked.

use std::time::Duration;

use crate::apps::{AppOp, Launch};
use crate::ax::{AxAction, ElementRef, Setting};
use crate::gesture::{Beat, plan_gesture};
use crate::input::{Button, Event, Mouse, plan_chord, plan_mouse, plan_text};
use crate::open::{Open, check_document, check_opener};
use crate::screen::WindowAct;
use crate::visit::{Visit, check_page};
use crate::{Action, Error, Point};

pub(super) enum Step {
    Post(Event),
    /// Wait with a button held down.
    Wait(Duration),
    Perform(ElementRef, AxAction),
    Set(ElementRef, Setting),
    Launch(Launch),
    App(i32, AppOp),
    Window(u32, WindowAct),
    Open(Open),
    Visit(Visit),
}

/// Keep the presses still held after `event`.
pub(super) fn track(held: &mut Vec<Event>, event: Event) {
    if let Some(index) = held.iter().rposition(|press| event.releases(press)) {
        held.remove(index);
    } else if event.release().is_some() {
        held.push(event);
    }
}

/// A left double click at `at` without its first press and release, which were already made.
pub(super) fn plan_second_click(at: Point) -> Result<(Action, Vec<Step>), Error> {
    let (button, count) = (Button::Left, 2);
    let action = Action::Mouse(Mouse::Click { at, button, count });
    let mut steps = plan(&action)?;
    steps.retain(|step| {
        let first = |event: &Event| {
            matches!(
                event,
                Event::Down { clicks: 1, .. } | Event::Up { clicks: 1, .. }
            )
        };
        !matches!(step, Step::Post(event) if first(event))
    });
    Ok((action, steps))
}

pub(super) fn plan(action: &Action) -> Result<Vec<Step>, Error> {
    let posts = |events: Vec<Event>| events.into_iter().map(Step::Post).collect();
    Ok(match action {
        Action::Mouse(mouse) => posts(plan_mouse(mouse)?),
        Action::Gesture(gesture) => plan_gesture(gesture)?
            .into_iter()
            .map(|beat| match beat {
                Beat::Post(event) => Step::Post(event),
                Beat::Wait(time) => Step::Wait(time),
            })
            .collect(),
        Action::Key(chord) => posts(plan_chord(chord)),
        Action::Text(text) => posts(plan_text(text)?),
        Action::Perform { element, action } => vec![Step::Perform(element.clone(), *action)],
        Action::Set { element, setting } => vec![Step::Set(element.clone(), setting.clone())],
        Action::Launch(launch) => {
            launch.check()?;
            vec![Step::Launch(launch.clone())]
        }
        Action::App { pid, op } => vec![Step::App(*pid, *op)],
        Action::Window { id, act } => {
            if let WindowAct::Frame(frame) = act
                && !frame.is_usable()
            {
                return Err(crate::invalid(format!(
                    "{frame} is not a frame a window can take"
                )));
            }
            vec![Step::Window(*id, *act)]
        }
        Action::Open(open) => {
            check_document(&open.file)?;
            check_opener(&open.app)?;
            vec![Step::Open(open.clone())]
        }
        Action::Visit(visit) => {
            check_page(&visit.url)?;
            check_opener(&visit.browser)?;
            vec![Step::Visit(visit.clone())]
        }
    })
}
