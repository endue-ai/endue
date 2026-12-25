//! What the practice window shows and says: where its parts are, and the line of JSON it writes for
//! every press, move, turn of the wheel and key that reaches it. The window and the checks share it.

use serde::{Deserialize, Serialize};

/// The size of the window's own parts.
pub const WIDTH: i16 = 640;
pub const HEIGHT: i16 = 440;
/// Its title, with a word in another script: a title is matched as it is written.
pub const TITLE: &str = "Practice window 연습";
pub const BACKGROUND: u32 = 0x00f4_f4f5;

/// A part of the window, from the top left of its content.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Part {
    pub x: i16,
    pub y: i16,
    pub width: i16,
    pub height: i16,
    pub color: u32,
}

/// Turns `PRESSED` with the first press and back with the next.
pub const PAD: Part = part(20, 20, 280, 160, 0x003b_82f6);
pub const PRESSED: u32 = 0x0016_a34a;
/// Shows nothing of a press: an act in vain.
pub const STILL: Part = part(320, 20, 300, 160, 0x00d4_d4d8);
/// Gets one bar for each character typed.
pub const FIELD: Part = part(20, 200, 600, 40, 0x00ff_ffff);
pub const BAR: u32 = 0x0018_181b;
/// Stripes that move with the wheel.
pub const LIST: Part = part(20, 260, 280, 160, 0x00fd_e68a);
pub const STRIPE: u32 = 0x00f5_9e0b;
/// A knob that follows a drag.
pub const TRACK: Part = part(320, 260, 300, 160, 0x00e4_e4e7);
pub const KNOB: u32 = 0x00dc_2626;
pub const KNOB_SIDE: i16 = 24;
/// Where the knob is before the first drag.
pub const KNOB_AT: (i16, i16) = TRACK.at(30, 30);

/// The window's content with the system's own controls, which stand under those parts on macOS.
#[cfg(target_os = "macos")]
pub const ALL_OF_IT: (i16, i16) = (WIDTH, HEIGHT + 60);
#[cfg(not(target_os = "macos"))]
pub const ALL_OF_IT: (i16, i16) = (WIDTH, HEIGHT);
#[cfg(target_os = "macos")]
pub const BUTTON: Part = part(20, HEIGHT + 10, 180, 32, BACKGROUND);
#[cfg(target_os = "macos")]
pub const BUTTON_TITLE: &str = "Practice button 단추";
#[cfg(target_os = "macos")]
pub const ENTRY: Part = part(220, HEIGHT + 14, 200, 24, BACKGROUND);
#[cfg(target_os = "macos")]
pub const WORDS: Part = part(440, HEIGHT + 16, 180, 20, BACKGROUND);
#[cfg(target_os = "macos")]
pub const WORDS_TEXT: &str = "Practice words 73";

pub const fn part(x: i16, y: i16, width: i16, height: i16, color: u32) -> Part {
    Part {
        x,
        y,
        width,
        height,
        color,
    }
}

impl Part {
    /// Its middle, in the window.
    pub const fn middle(self) -> (i16, i16) {
        self.at(self.width / 2, self.height / 2)
    }

    /// A place in it, in the window.
    pub const fn at(self, x: i16, y: i16) -> (i16, i16) {
        (self.x + x, self.y + y)
    }

    pub fn holds(self, x: i16, y: i16) -> bool {
        (self.x..self.x + self.width).contains(&x) && (self.y..self.y + self.height).contains(&y)
    }
}

/// One line of the window's.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Seen {
    pub what: What,
    /// Where in the window; for `Ready`, where the window's content is on the screen.
    pub x: f64,
    pub y: f64,
    /// `left`, `right` or `middle`.
    pub button: String,
    /// Which press of several in a row at one place it is.
    pub clicks: u32,
    /// The keys held, in the order `cmd`, `ctrl`, `option`, `shift`.
    pub held: Vec<String>,
    /// What a key types, or its name (`return`, `f5`); one key may type several characters.
    pub text: String,
    /// Lines the wheel turned: down and right are more than nothing.
    pub dx: i32,
    pub dy: i32,
    /// Milliseconds since the window came up.
    pub ms: u64,
    /// `Ready` only: the window's own number.
    pub window: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum What {
    /// The window is up, in front and drawn.
    #[default]
    Ready,
    Down,
    Up,
    /// A move with a button down.
    Drag,
    Scroll,
    Key,
    /// The clipboard's text was put in.
    Pasted,
    /// The window's own button was pressed, by whichever way (macOS).
    #[cfg(target_os = "macos")]
    Pressed,
}

impl Seen {
    /// What a person typed, when it is text rather than a chord or a key with a name.
    pub fn typed(&self) -> Option<&str> {
        let chord = self.held.iter().any(|key| key != "shift");
        let named = NAMED.contains(&self.text.as_str());
        (self.what == What::Key && !chord && !named).then_some(self.text.as_str())
    }

    pub fn line(&self) -> String {
        serde_json::to_string(self).expect("a line is JSON")
    }
}

/// A place in the window to the nearest point.
#[allow(
    dead_code,
    reason = "X11 tells whole pixels: only the Mac's window and the computer tasks round"
)]
pub fn whole(n: f64) -> i16 {
    n.round().clamp(f64::from(i16::MIN), f64::from(i16::MAX)) as i16
}

/// The keys that type nothing.
pub const NAMED: [&str; 10] = [
    "return",
    "tab",
    "escape",
    "delete",
    "left",
    "right",
    "up",
    "down",
    "f5",
    "forward-delete",
];
