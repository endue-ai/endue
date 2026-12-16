//! Her threads that reach windows outside the desk (ADR 0790): a window popped out of the desk, or
//! another app's window she works in. Each is a strand: a still rim three points outside the
//! window's frame, cut where a window in front of it lies, and a still line of her dots from where
//! she is to the point of the rim nearest her, drawn only over open desktop, never over a window;
//! and in its margin, ticks beside where her latest answer lies in it (`ticks`, ADR 0792).
//! All in global points; `layout` puts each on every display it crosses, cut at their edges.

use crate::marks::Frame;
use crate::ticks::{Region, Tick, ticks};

/// How far outside a window's frame its rim lies, as on the desk (ADR 0760).
pub const RIM: f64 = 3.0;
/// How thick the rim is.
pub const RIM_LINE: f64 = 1.5;
/// How far apart her dots are along a strand, and how wide each is, as on the desk.
pub const SPACING: f64 = 7.0;
pub const BEAD: f64 = 2.6;
/// The most dots one strand draws: a line across the widest screens.
pub const MOST_DOTS: usize = 800;
/// A rim piece shorter than this is not drawn.
const PIECE: f64 = 2.0;
/// A failed strand's gap, of its length from her.
const GAP: (f64, f64) = (0.45, 0.55);

/// A thread's colour, as the desk names it (ADR 0760): gold for her own work, blue for handed
/// work, grey for another task, amber while it waits for the person, red where it failed.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Hue {
    #[default]
    Gold,
    Blue,
    Grey,
    Amber,
    Red,
}

impl Hue {
    /// The hue the desk's page names (`threads.ts`); gold for anything else.
    pub fn named(name: &str) -> Hue {
        match name {
            "blue" => Hue::Blue,
            "grey" => Hue::Grey,
            "amber" => Hue::Amber,
            "red" => Hue::Red,
            _ => Hue::Gold,
        }
    }
}

/// A thread to a window outside the desk.
#[derive(Clone, Debug, PartialEq)]
pub struct Strand {
    /// Where it starts: her point on the desk, or her HUD; none, and only the rim shows.
    pub from: Option<(f64, f64)>,
    /// The window it reaches.
    pub to: Frame,
    /// How many of the windows that cover the screen (`Marks::covers`, front to back) lie in front
    /// of it: its place in that list.
    pub depth: usize,
    pub hue: Hue,
    /// How brightly its rim shows, 0 to 1 (the desk sends at most a half outside it).
    pub level: f32,
    /// Where in the window her answers lie, for the ticks in its margin.
    pub regions: Vec<Region>,
}

/// A strand as drawn: its rim, whole or in pieces, and its dots' centres.
#[derive(Clone, Debug, PartialEq)]
pub struct Drawn {
    /// The rim's frame, three points outside the window's.
    pub rim: Frame,
    /// `None`: the whole rim shows. `Some`: only these thin pieces of it do.
    pub pieces: Option<Vec<Frame>>,
    pub dots: Vec<(f64, f64)>,
    /// The ticks in its margin, and the dots of what she read there before.
    pub ticks: Vec<Tick>,
}

/// The point of `frame` nearest `p`: `p` itself when it lies inside.
pub fn nearest(frame: &Frame, (x, y): (f64, f64)) -> (f64, f64) {
    (
        x.clamp(frame.x, frame.right()),
        y.clamp(frame.y, frame.bottom()),
    )
}

/// What `strand` draws among `covers`, every window that shows something, front to back.
pub fn drawn(strand: &Strand, covers: &[Frame]) -> Drawn {
    let rim = strand.to.grown(RIM);
    let front = &covers[..strand.depth.min(covers.len())];
    let others: Vec<Frame> = (covers.iter().copied())
        .filter(|f| *f != strand.to)
        .collect();
    Drawn {
        rim,
        pieces: pieces(&rim, front),
        dots: dots(strand, &rim, covers),
        ticks: ticks(&strand.to, strand.from, &strand.regions, &others),
    }
}

/// The rim's four sides as thin bars, their middles on it: top, bottom, left, right.
pub fn sides(rim: &Frame) -> [Frame; 4] {
    let half = RIM_LINE / 2.0;
    [
        Frame::new(rim.x - half, rim.y - half, rim.width + RIM_LINE, RIM_LINE),
        Frame::new(
            rim.x - half,
            rim.bottom() - half,
            rim.width + RIM_LINE,
            RIM_LINE,
        ),
        Frame::new(rim.x - half, rim.y - half, RIM_LINE, rim.height + RIM_LINE),
        Frame::new(
            rim.right() - half,
            rim.y - half,
            RIM_LINE,
            rim.height + RIM_LINE,
        ),
    ]
}

/// The rim in pieces where a window in front of its window covers some of it; `None` when none
/// does.
fn pieces(rim: &Frame, front: &[Frame]) -> Option<Vec<Frame>> {
    let line = rim.grown(RIM_LINE);
    let over: Vec<&Frame> = front.iter().filter(|f| f.overlap(&line) > 0.0).collect();
    if over.is_empty() {
        return None;
    }
    let mut kept = Vec::new();
    for (i, side) in sides(rim).iter().enumerate() {
        let across = i < 2;
        let (start, end) = if across {
            (side.x, side.right())
        } else {
            (side.y, side.bottom())
        };
        let mut open = vec![(start, end)];
        for f in &over {
            if f.overlap(side) <= 0.0 {
                continue;
            }
            let (a, b) = if across {
                (f.x, f.right())
            } else {
                (f.y, f.bottom())
            };
            open = open
                .into_iter()
                .flat_map(|(s, e)| {
                    let mut left = Vec::with_capacity(2);
                    if a > s {
                        left.push((s, a.min(e)));
                    }
                    if b < e {
                        left.push((b.max(s), e));
                    }
                    left
                })
                .filter(|(s, e)| e - s >= PIECE)
                .collect();
        }
        for (s, e) in open {
            kept.push(if across {
                Frame::new(s, side.y, e - s, side.height)
            } else {
                Frame::new(side.x, s, side.width, e - s)
            });
        }
    }
    Some(kept)
}

/// Her dots from `strand.from` to the point of `rim` nearest her, `SPACING` apart counting from the
/// rim, only where no window lies (the one it reaches included), with a gap in a failed one's
/// middle.
fn dots(strand: &Strand, rim: &Frame, covers: &[Frame]) -> Vec<(f64, f64)> {
    let Some(from) = strand.from else {
        return Vec::new();
    };
    let to = nearest(rim, from);
    let (dx, dy) = (from.0 - to.0, from.1 - to.1);
    let length = dx.hypot(dy);
    if length < SPACING {
        return Vec::new();
    }
    let clear = BEAD / 2.0 + 1.0;
    let open = |p: (f64, f64)| {
        !covers
            .iter()
            .chain(std::iter::once(&strand.to))
            .any(|f| f.grown(clear).holds(p))
    };
    std::iter::successors(Some(0.0_f64), |d| Some(d + SPACING))
        .take_while(|d| *d <= length)
        .take(MOST_DOTS + 1)
        .filter_map(|d| {
            let along = d / length;
            let cut = strand.hue == Hue::Red && (GAP.0..=GAP.1).contains(&(1.0 - along));
            let p = (to.0 + dx * along, to.1 + dy * along);
            (!cut && open(p)).then_some(p)
        })
        .collect()
}
