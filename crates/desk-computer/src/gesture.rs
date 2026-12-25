//! A click or a drag with more to it (ADR 0899): keys held down through it (Command to add to a
//! selection, Option to copy what is dragged), the button held before it moves or is let go, and
//! the points a drag passes on its way. Planned as beats: an event to post, or a wait with the
//! button down. Pure, as `input`'s plans are.

use std::time::Duration;

use crate::input::{Button, DRAG_STEP, Event, MAX_DRAG_STEPS, Mouse, plan_mouse};
use crate::keys::Modifiers;
use crate::{Error, Point, invalid};

/// The longest a button is held before it moves or is let go.
pub const MAX_HOLD: Duration = Duration::from_secs(5);
/// The most points a drag passes between its ends.
pub const MAX_THROUGH: usize = 50;
/// The most moves of a drag with points on its way: four seconds at the default rate.
pub const MAX_PATH_STEPS: usize = 240;

/// A mouse action, and what is done with it.
#[derive(Debug, Clone, PartialEq)]
pub struct Gesture {
    /// A click or a drag.
    pub mouse: Mouse,
    /// Keys held down through it.
    pub modifiers: Modifiers,
    /// How long the button stays down before it moves or is let go; zero for as long as it takes.
    pub hold: Duration,
    /// The points a drag passes, in order.
    pub through: Vec<Point>,
}

impl Gesture {
    pub fn new(mouse: Mouse) -> Self {
        Self {
            mouse,
            modifiers: Modifiers::default(),
            hold: Duration::ZERO,
            through: Vec::new(),
        }
    }

    /// Whether it is nothing but its mouse action.
    pub fn is_plain(&self) -> bool {
        self.modifiers.is_empty() && self.hold.is_zero() && self.through.is_empty()
    }
}

/// One step of a gesture.
#[derive(Debug, Clone, PartialEq)]
pub enum Beat {
    Post(Event),
    Wait(Duration),
}

/// The beats of a gesture: its keys pressed, its mouse events with the wait after the first press,
/// its keys released. `invalid_params` for a move or a scroll, a hold of a double click or of more
/// than `MAX_HOLD`, and points on the way of anything but a drag.
pub fn plan_gesture(gesture: &Gesture) -> Result<Vec<Beat>, Error> {
    let mouse = match gesture.mouse {
        Mouse::Drag { from, to } => drag(from, &gesture.through, to)?,
        Mouse::Click { .. } if !gesture.through.is_empty() => {
            return Err(invalid("a click passes no points: that is a drag"));
        }
        Mouse::Click { count, .. } if count > 1 && !gesture.hold.is_zero() => {
            return Err(invalid("only a single click can be held"));
        }
        Mouse::Click { .. } => plan_mouse(&gesture.mouse)?,
        Mouse::Move { .. } | Mouse::Scroll { .. } => {
            return Err(invalid("only a click or a drag is held or takes keys"));
        }
    };
    if gesture.hold > MAX_HOLD {
        let most = MAX_HOLD.as_secs();
        return Err(invalid(format!(
            "a button is held for at most {most} seconds"
        )));
    }
    let mut beats = Vec::with_capacity(mouse.len() + 11);
    let mut held = Modifiers::default();
    let keys = gesture.modifiers.keys();
    for key in &keys {
        held = held.with(*key, true);
        beats.push(Beat::Post(Event::KeyDown {
            key: *key,
            modifiers: held,
        }));
    }
    let mut waits = !gesture.hold.is_zero();
    for event in mouse {
        let pressed = matches!(event, Event::Down { .. });
        beats.push(Beat::Post(event));
        if pressed && std::mem::take(&mut waits) {
            beats.push(Beat::Wait(gesture.hold));
        }
    }
    for key in keys.iter().rev() {
        held = held.with(*key, false);
        beats.push(Beat::Post(Event::KeyUp {
            key: *key,
            modifiers: held,
        }));
    }
    Ok(beats)
}

/// A drag from `from` past `through` to `to`, in steps of about `DRAG_STEP` points.
fn drag(from: Point, through: &[Point], to: Point) -> Result<Vec<Event>, Error> {
    if through.is_empty() {
        return plan_mouse(&Mouse::Drag { from, to });
    }
    if through.len() > MAX_THROUGH {
        return Err(invalid(format!(
            "a drag passes at most {MAX_THROUGH} points"
        )));
    }
    let stops: Vec<Point> = through.iter().copied().chain([to]).collect();
    if let Some(odd) = stops.iter().chain([&from]).find(|p| !p.is_finite()) {
        return Err(invalid(format!("{odd} is not a point on the screen")));
    }
    let most = (MAX_PATH_STEPS / stops.len()).clamp(1, MAX_DRAG_STEPS);
    let button = Button::Left;
    let clicks = 1;
    let mut events = vec![
        Event::Move { to: from },
        Event::Down {
            at: from,
            button,
            clicks,
        },
    ];
    let mut at = from;
    for stop in stops {
        let steps = (1..most).find(|n| at.distance(stop) <= DRAG_STEP * count(*n));
        let steps = steps.unwrap_or(most);
        for step in 1..=steps {
            let to = at.lerp(stop, count(step) / count(steps));
            events.push(Event::Drag { to, button });
        }
        at = stop;
    }
    events.push(Event::Up {
        at: to,
        button,
        clicks,
    });
    Ok(events)
}

fn count(n: usize) -> f64 {
    u32::try_from(n).map_or(f64::MAX, f64::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keys::Key;

    fn click(count: u8) -> Mouse {
        Mouse::Click {
            at: Point::new(5.0, 6.0),
            button: Button::Left,
            count,
        }
    }

    fn command() -> Modifiers {
        Modifiers::default().with(Key::Command, true)
    }

    #[test]
    fn keys_go_down_before_the_click_and_up_after_it() {
        let both = command().with(Key::Shift, true);
        let gesture = Gesture {
            modifiers: both,
            ..Gesture::new(click(1))
        };
        let beats = plan_gesture(&gesture).unwrap();
        let down = |key, modifiers| Beat::Post(Event::KeyDown { key, modifiers });
        let up = |key, modifiers| Beat::Post(Event::KeyUp { key, modifiers });
        let shift = Modifiers::default().with(Key::Shift, true);
        assert_eq!(beats.len(), 7);
        assert_eq!(beats[0], down(Key::Shift, shift));
        assert_eq!(beats[1], down(Key::Command, both));
        assert!(matches!(beats[2], Beat::Post(Event::Move { .. })));
        assert_eq!(beats[5], up(Key::Command, shift));
        assert_eq!(beats[6], up(Key::Shift, Modifiers::default()));
    }

    #[test]
    fn a_held_click_waits_with_the_button_down_and_only_once() {
        let hold = Duration::from_millis(800);
        let held = |mouse| Gesture {
            hold,
            ..Gesture::new(mouse)
        };
        let beats = plan_gesture(&held(click(1))).unwrap();
        assert!(matches!(beats[1], Beat::Post(Event::Down { .. })));
        assert_eq!(beats[2], Beat::Wait(hold));
        assert!(matches!(beats[3], Beat::Post(Event::Up { .. })));
        assert!(plan_gesture(&held(click(2))).is_err());
        let long = Gesture {
            hold: MAX_HOLD + Duration::from_millis(1),
            ..Gesture::new(click(1))
        };
        assert!(plan_gesture(&long).is_err());
        let drag = Mouse::Drag {
            from: Point::new(0.0, 0.0),
            to: Point::new(100.0, 0.0),
        };
        let beats = plan_gesture(&held(drag)).unwrap();
        assert_eq!(beats[2], Beat::Wait(hold));
        assert!(matches!(beats[3], Beat::Post(Event::Drag { .. })));
        let waits = beats.iter().filter(|b| matches!(b, Beat::Wait(_)));
        assert_eq!(waits.count(), 1);
    }

    #[test]
    fn a_drag_passes_each_point_in_order_and_stays_within_its_steps() {
        let through = vec![Point::new(100.0, 0.0), Point::new(100.0, 100.0)];
        let mouse = Mouse::Drag {
            from: Point::new(0.0, 0.0),
            to: Point::new(0.0, 100.0),
        };
        let gesture = Gesture {
            through: through.clone(),
            ..Gesture::new(mouse)
        };
        let beats = plan_gesture(&gesture).unwrap();
        let passed: Vec<Point> = beats
            .iter()
            .filter_map(|beat| match beat {
                Beat::Post(Event::Drag { to, .. }) => Some(*to),
                _ => None,
            })
            .collect();
        let at = |point: Point| passed.iter().position(|p| *p == point);
        assert!(at(through[0]).unwrap() < at(through[1]).unwrap());
        assert_eq!(passed.last(), Some(&Point::new(0.0, 100.0)));
        // The same place twice is one step, not none.
        let still = Gesture {
            through: vec![Point::new(0.0, 0.0)],
            ..Gesture::new(mouse)
        };
        assert!(plan_gesture(&still).unwrap().len() > 4);
        let far = Gesture {
            through: [Point::new(9_000.0, 9_000.0), Point::new(0.0, 0.0)].repeat(MAX_THROUGH / 2),
            ..Gesture::new(mouse)
        };
        assert!(plan_gesture(&far).unwrap().len() <= MAX_PATH_STEPS + 3);
        let many = Gesture {
            through: vec![Point::new(1.0, 1.0); MAX_THROUGH + 1],
            ..Gesture::new(mouse)
        };
        assert!(plan_gesture(&many).is_err());
        let odd = Gesture {
            through: vec![Point::new(f64::NAN, 1.0)],
            ..Gesture::new(mouse)
        };
        assert!(plan_gesture(&odd).is_err());
    }

    #[test]
    fn a_move_a_scroll_and_a_click_with_points_are_no_gestures() {
        let to = Point::new(1.0, 1.0);
        for mouse in [
            Mouse::Move { to },
            Mouse::Scroll {
                at: None,
                dx: 0,
                dy: 1,
            },
        ] {
            let gesture = Gesture {
                modifiers: command(),
                ..Gesture::new(mouse)
            };
            assert!(plan_gesture(&gesture).is_err());
        }
        let through = Gesture {
            through: vec![to],
            ..Gesture::new(click(1))
        };
        assert!(plan_gesture(&through).is_err());
        assert!(Gesture::new(click(1)).is_plain());
    }
}
