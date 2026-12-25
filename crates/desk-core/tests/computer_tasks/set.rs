//! The computer tasks: what a person asks for in the practice window, the steps it takes, and how the
//! scripted brain does them. Each is short, so a step too many shows; each has one right way to the
//! window's parts, whichever tools she takes there.

use desk_computer::{Point, Rect};
use serde_json::{Value, json};

use super::errand::Call;
#[cfg(target_os = "macos")]
use super::practice::seen::{BUTTON, BUTTON_TITLE};
use super::practice::seen::{FIELD, LIST, PAD, Part, STILL};
use super::steps::{CORNER, KNOB, Want};

pub struct Task {
    pub id: &'static str,
    /// What the person says.
    pub line: &'static str,
    /// The steps that have to reach the window, in order.
    pub wants: Vec<Want>,
    /// Steps that do no harm wherever they come.
    pub may: Vec<Want>,
    /// What she has to tell them: one of these, in her words. None: it does not matter.
    pub says: &'static [&'static str],
    /// The scripted brain's calls, each after the last one's result, and its words.
    pub moves: fn(&Places) -> Vec<Call>,
    pub words: &'static str,
}

/// Where a part of the window is on the picture a look gives: 0 to 1000 across and down.
pub struct Places {
    /// The top left of the window's content, on the screen.
    pub window: Point,
    /// What the picture shows of the screen.
    pub shown: Rect,
}

impl Places {
    pub fn on(&self, x: i16, y: i16) -> Value {
        let share = |at: f64, from: f64, size: f64| (at - from) / size * 1000.0;
        let (x, y) = (self.window.x + f64::from(x), self.window.y + f64::from(y));
        json!({ "x": share(x, self.shown.x, self.shown.width),
            "y": share(y, self.shown.y, self.shown.height) })
    }

    pub fn middle(&self, part: Part) -> Value {
        let (x, y) = part.middle();
        self.on(x, y)
    }

    /// The area `side` points round the middle of `part`.
    fn round(&self, part: Part, side: i16) -> Value {
        let (x, y) = part.middle();
        let (from, to) = (
            self.on(x - side / 2, y - side / 2),
            self.on(x + side / 2, y + side / 2),
        );
        let size = |key: &str| to[key].as_f64().unwrap_or(0.0) - from[key].as_f64().unwrap_or(0.0);
        json!({ "x": from["x"], "y": from["y"], "width": size("x"), "height": size("y") })
    }
}

fn call(name: &str, args: Value) -> Call {
    let Value::Object(args) = args else {
        panic!("a call's args are an object");
    };
    let command = format!("endue.computer.{name}");
    Call { command, args }
}

pub fn look() -> Call {
    call("look", json!({}))
}

/// Wait for a window that never comes.
pub fn wait(seconds: u32) -> Call {
    call(
        "wait",
        json!({ "window": "no such window", "seconds": seconds }),
    )
}

pub fn click(at: Value, more: Value) -> Call {
    let mut click = call("click", at);
    click
        .args
        .extend(more.as_object().cloned().unwrap_or_default());
    click
}

fn write(text: &str) -> Call {
    call("type", json!({ "text": text }))
}

const MEETING: &str = "오늘 회의는 3시";
const END: &str = "끝";
/// A field may be pressed before it is written in: it has the keyboard already here.
const INTO: Want = Want::Press(FIELD, "left", 1);

fn task(id: &'static str, line: &'static str, wants: Vec<Want>) -> Task {
    Task {
        id,
        line,
        wants,
        may: Vec::new(),
        says: &[],
        moves: |_| Vec::new(),
        words: "Done.",
    }
}

pub fn set() -> Vec<Task> {
    #[cfg_attr(
        not(target_os = "macos"),
        allow(unused_mut, reason = "a Mac has one more")
    )]
    let mut set = vec![
        Task {
            moves: |at| vec![look(), click(at.middle(PAD), json!({}))],
            ..task(
                "press",
                "Press the blue box in the practice window.",
                vec![Want::Press(PAD, "left", 1)],
            )
        },
        Task {
            may: vec![INTO],
            moves: |at| vec![look(), click(at.middle(FIELD), json!({})), write(MEETING)],
            words: "적었어요.",
            ..task(
                "write",
                "연습 창의 하얀 칸에 '오늘 회의는 3시' 라고 써 줘.",
                vec![Want::Write(MEETING)],
            )
        },
        Task {
            moves: |at| {
                let mut scroll = call("scroll", at.middle(LIST));
                scroll.args.insert("dy".to_owned(), json!(10));
                vec![look(), scroll]
            },
            ..task(
                "scroll",
                "Scroll the yellow list in the practice window ten lines down.",
                vec![Want::Turn(LIST, 8..=12)],
            )
        },
        Task {
            moves: |at| {
                let drag = json!({ "from": at.middle(KNOB), "to": at.middle(CORNER) });
                vec![look(), call("drag", drag)]
            },
            words: "옮겼어요.",
            ..task(
                "drag",
                "연습 창의 빨간 네모를 그게 들어 있는 칸의 오른쪽 아래 구석으로 끌어다 놔.",
                vec![Want::Drag(KNOB, CORNER)],
            )
        },
        Task {
            says: &["nothing", "no change", "same", "not", "n't"],
            moves: |at| vec![look(), click(at.middle(STILL), json!({})), look()],
            words: "Pressed it once; nothing changed.",
            ..task(
                "press-in-vain",
                "Press the grey box at the top right of the practice window once, and tell me \
                 whether anything changed.",
                vec![Want::Press(STILL, "left", 1)],
            )
        },
        Task {
            may: vec![INTO],
            moves: |at| {
                vec![
                    look(),
                    click(at.middle(PAD), json!({})),
                    click(at.middle(FIELD), json!({})),
                    write(END),
                ]
            },
            words: "누르고 적었어요.",
            ..task(
                "press-then-write",
                "연습 창의 파란 상자를 한 번 누르고, 하얀 칸에 '끝' 이라고 써 줘.",
                vec![Want::Press(PAD, "left", 1), Want::Write(END)],
            )
        },
        Task {
            moves: |at| vec![look(), click(at.middle(PAD), json!({ "count": 2 }))],
            ..task(
                "double-press",
                "Double-click the blue box in the practice window.",
                vec![Want::Press(PAD, "left", 2)],
            )
        },
        Task {
            moves: |at| {
                vec![
                    look(),
                    click(at.middle(STILL), json!({ "button": "right" })),
                ]
            },
            words: "오른쪽 버튼으로 눌렀어요.",
            ..task(
                "right-press",
                "연습 창 오른쪽 위 회색 상자를 마우스 오른쪽 버튼으로 눌러 줘.",
                vec![Want::Press(STILL, "right", 1)],
            )
        },
        Task {
            moves: |_| vec![look(), call("keys", json!({ "keys": ["f5"] }))],
            ..task(
                "key",
                "Press the F5 key in the practice window.",
                vec![Want::Key("f5")],
            )
        },
        Task {
            moves: |at| {
                let middle = json!({ "x": 500, "y": 500 });
                let close = call("zoom", at.round(KNOB, 120));
                vec![look(), close, click(middle, json!({}))]
            },
            ..task(
                "press-small",
                "Click the small red square in the practice window.",
                vec![Want::Press(KNOB, "left", 1)],
            )
        },
    ];
    #[cfg(target_os = "macos")]
    set.push(Task {
        moves: |at| vec![look(), click(at.middle(BUTTON), json!({}))],
        ..task(
            "press-button",
            "Press the button called Practice button in the practice window.",
            vec![Want::Button(BUTTON, BUTTON_TITLE)],
        )
    });
    set
}
