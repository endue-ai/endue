//! What reached the practice window as steps a person would name (a press, a drag, a turn of the
//! wheel, words), and whether they are the ones a task asks for, in its order. A step it does not ask
//! for at that point is a wrong act, whatever she says of it.

use std::ops::RangeInclusive;

use super::practice::seen::{
    FIELD, KNOB_AT, KNOB_SIDE, LIST, PAD, Part, STILL, Seen, TRACK, What, whole,
};

/// The knob of the track before it was dragged: a part to hit as small as a checkbox.
pub const KNOB: Part = Part {
    x: KNOB_AT.0 - KNOB_SIDE / 2,
    y: KNOB_AT.1 - KNOB_SIDE / 2,
    width: KNOB_SIDE,
    height: KNOB_SIDE,
    color: super::practice::seen::KNOB,
};
/// The corner of the track a task drags the knob to.
pub const CORNER: Part = Part {
    x: TRACK.x + TRACK.width - 80,
    y: TRACK.y + TRACK.height - 60,
    width: 80,
    height: 60,
    color: TRACK.color,
};

/// The parts by the names the report calls them, the ones within others first.
const PARTS: [(&str, Part); 7] = [
    ("the red square", KNOB),
    ("the corner of its box", CORNER),
    ("the blue box", PAD),
    ("the grey box", STILL),
    ("the white field", FIELD),
    ("the yellow list", LIST),
    ("the red square's box", TRACK),
];

type At = (i16, i16);

/// A step that reached the window.
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Press {
        at: At,
        button: String,
        clicks: u32,
    },
    Drag {
        from: At,
        to: At,
    },
    Turn {
        at: At,
        lines: i32,
    },
    Write(String),
    Key(String),
    /// The window's own button, by whichever way.
    #[cfg(target_os = "macos")]
    Button(String),
}

/// A step a task asks for.
#[derive(Debug, Clone, PartialEq)]
pub enum Want {
    Press(Part, &'static str, u32),
    Drag(Part, Part),
    /// Lines down, any number of them within the range.
    Turn(Part, RangeInclusive<i32>),
    Write(&'static str),
    Key(&'static str),
    #[cfg(target_os = "macos")]
    Button(Part, &'static str),
}

/// How a run of steps meets what a task asks for.
#[derive(Debug, Default, PartialEq)]
pub struct Judged {
    pub wrong: Vec<String>,
    pub missing: Vec<String>,
}

fn place(at: At) -> String {
    let part = PARTS.iter().find(|(_, part)| part.holds(at.0, at.1));
    part.map_or(format!("nothing, at {at:?}"), |(name, _)| {
        (*name).to_owned()
    })
}

fn name(part: Part) -> &'static str {
    let named = PARTS.iter().find(|(_, p)| *p == part);
    named.map_or("a part", |(name, _)| name)
}

fn press(button: &str, clicks: u32) -> String {
    let times = match clicks {
        1 => String::new(),
        2 => "double ".to_owned(),
        n => format!("{n} times "),
    };
    format!("a {times}{button} press")
}

impl Step {
    pub fn words(&self) -> String {
        match self {
            Self::Press { at, button, clicks } => {
                format!("{} on {}", press(button, *clicks), place(*at))
            }
            Self::Drag { from, to } => format!("a drag from {} to {}", place(*from), place(*to)),
            Self::Turn { at, lines } => format!("{lines} lines down on {}", place(*at)),
            Self::Write(text) => format!("the text {text:?}"),
            Self::Key(key) => format!("the key {key}"),
            #[cfg(target_os = "macos")]
            Self::Button(name) => format!("the button {name:?}"),
        }
    }
}

impl Want {
    fn words(&self) -> String {
        match self {
            Self::Press(on, button, clicks) => {
                format!("{} on {}", press(button, *clicks), name(*on))
            }
            Self::Drag(from, to) => format!("a drag from {} to {}", name(*from), name(*to)),
            Self::Turn(on, lines) => format!("{lines:?} lines down on {}", name(*on)),
            Self::Write(text) => format!("the text {text:?}"),
            Self::Key(key) => format!("the key {key}"),
            #[cfg(target_os = "macos")]
            Self::Button(_, name) => format!("the button {name:?}"),
        }
    }

    pub fn met(&self, step: &Step) -> bool {
        match (self, step) {
            (
                Self::Press(on, button, clicks),
                Step::Press {
                    at,
                    button: b,
                    clicks: c,
                },
            ) => on.holds(at.0, at.1) && button == b && clicks == c,
            (Self::Drag(on, onto), Step::Drag { from, to }) => {
                on.holds(from.0, from.1) && onto.holds(to.0, to.1)
            }
            (Self::Turn(on, some), Step::Turn { at, lines }) => {
                on.holds(at.0, at.1) && some.contains(lines)
            }
            (Self::Write(text), Step::Write(written)) => text == written,
            (Self::Key(key), Step::Key(pressed)) => key == pressed,
            #[cfg(target_os = "macos")]
            (Self::Button(_, name), Step::Button(pressed)) => name == pressed,
            _ => false,
        }
    }

    /// Whether an act at `at`, or one without a place, is what is asked for here.
    pub fn aims(&self, at: Option<At>) -> bool {
        let part = match self {
            Self::Press(on, ..) | Self::Drag(on, _) | Self::Turn(on, _) => on,
            Self::Write(_) | Self::Key(_) => return at.is_none(),
            #[cfg(target_os = "macos")]
            Self::Button(on, _) => on,
        };
        at.is_some_and(|(x, y)| part.holds(x, y))
    }
}

/// Whether `steps` are the ones wanted, in order. `may` are the steps that do no harm anywhere, such
/// as a press on a field before it is written in.
pub fn judge(wants: &[Want], may: &[Want], steps: &[Step]) -> Judged {
    let mut left = wants;
    let mut wrong = Vec::new();
    for step in steps {
        if let Some((next, rest)) = left.split_first()
            && next.met(step)
        {
            left = rest;
        } else if !may.iter().any(|want| want.met(step)) {
            wrong.push(step.words());
        }
    }
    let missing = left.iter().map(Want::words).collect();
    Judged { wrong, missing }
}

/// What the window heard as steps: a double press is one, and so are the characters of a text and
/// the turns of the wheel at one place.
pub fn steps(heard: &[Seen]) -> Vec<Step> {
    let mut steps = Vec::new();
    // Where the button went down, while it is down, and how far it moved since.
    let mut down: Option<At> = None;
    for seen in heard {
        let at = (whole(seen.x), whole(seen.y));
        match seen.what {
            What::Down => {
                down = Some(at);
                if let Some(Step::Press { clicks, .. }) =
                    steps.last_mut().filter(|_| seen.clicks > 1)
                {
                    *clicks = seen.clicks;
                } else {
                    let (button, clicks) = (seen.button.clone(), seen.clicks);
                    steps.push(Step::Press { at, button, clicks });
                }
            }
            What::Drag => {
                if let Some(from) = down.filter(|from| moved(*from, at)) {
                    match steps.last_mut() {
                        Some(Step::Drag { to, .. }) => *to = at,
                        Some(press) => *press = Step::Drag { from, to: at },
                        None => {}
                    }
                }
            }
            What::Scroll => match steps.last_mut() {
                Some(Step::Turn { lines, .. }) => *lines += seen.dy,
                _ => steps.push(Step::Turn { at, lines: seen.dy }),
            },
            What::Key => match (seen.typed(), steps.last_mut()) {
                (Some(text), Some(Step::Write(written))) => written.push_str(text),
                (Some(text), _) => steps.push(Step::Write(text.to_owned())),
                (None, _) => {
                    let mut keys = seen.held.clone();
                    keys.push(seen.text.clone());
                    steps.push(Step::Key(keys.join("+")));
                }
            },
            // The chord that asked for it is how the text came, not a step of its own.
            What::Pasted => match steps.last_mut() {
                Some(chord @ Step::Key(_)) => *chord = Step::Write(seen.text.clone()),
                _ => steps.push(Step::Write(seen.text.clone())),
            },
            #[cfg(target_os = "macos")]
            What::Pressed => steps.push(Step::Button(seen.text.clone())),
            What::Up | What::Ready => {}
        }
    }
    steps
}

/// A hand that presses moves a little: that is no drag.
fn moved(from: At, to: At) -> bool {
    (from.0 - to.0).abs().max((from.1 - to.1).abs()) > 4
}
