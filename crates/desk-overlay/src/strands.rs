//! Her threads that reach windows outside the desk (ADR 0790): a window popped out of the desk, or
//! another app's window she works in. Each is a strand: a rim three points outside the window's
//! frame, cut where a window in front of it lies, and a line of her dots from where she is to the
//! rim, straight from her point on the desk and bowed from her island (`way`, ADR 0953), drawn only
//! over open desktop, never over a window; and in its margin, ticks beside where her latest answer
//! lies in it (`ticks`, ADR 0792). What moves along it is `motion`'s.
//! All in global points; `layout` puts each on every display it crosses, cut at their edges.

use crate::marks::Frame;
use crate::ticks::{Region, Tick, ticks};
use crate::way::Way;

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
/// Where her work moves (ADR 0953) the rim lies against the frame, its glow reaches farther, and
/// the line is of finer dots.
pub const RICH_RIM: f64 = 1.5;
pub const GLOW: f64 = 8.0;
pub const WIDE_GLOW: f64 = 28.0;
const FINE: (f64, f64) = (7.5, 1.9);
/// How far a line from her island bows, of its length.
pub const BEND: f64 = 0.27;
/// How far from a rim's corner such a line ends, of its side, and how far from the island's end it
/// starts at most.
const CORNER: f64 = 0.35;
const START: f64 = 40.0;
/// How many places along a line its moving light is kept off windows at, and how clear of them.
const FLOW: u16 = 96;
const CLEAR: f64 = 9.0;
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
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Strand {
    /// Which thread it is, so that it stays one while its window moves.
    pub id: String,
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
    /// How far its line bows, of its length: `BEND` from her island, 0 from her point on the desk,
    /// where the page's own part of it runs straight on.
    pub bend: f64,
    /// Whether her work moves out here (ADR 0953): its rim lies close and glows wide, and its lines
    /// are finer and a deeper shade, which reads on a light desktop.
    pub rich: bool,
}

/// A strand as drawn: its rim, whole or in pieces, and its dots' centres.
#[derive(Clone, Debug, PartialEq)]
pub struct Drawn {
    /// The rim's frame, three points outside the window's.
    pub rim: Frame,
    /// `None`: the whole rim shows. `Some`: only these thin pieces of it do.
    pub pieces: Option<Vec<Frame>>,
    pub dots: Vec<(f64, f64)>,
    /// Places along its line, evenly from her to the rim, each with whether a light that moves
    /// along it shows there; none with no line.
    pub flow: Vec<((f64, f64), bool)>,
    /// How far its rim's glow reaches: less where a window in front lies beside it.
    pub glow: f64,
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

/// Where a line to `to` leaves her island: at its foot above the window, or at its side for a window
/// farther out than it reaches.
pub fn foot(island: &Frame, to: &Frame) -> (f64, f64) {
    let inset = (island.height / 2.0).min(island.width / 2.0).min(START);
    let (start, end) = (island.x + inset, island.right() - inset);
    let x = to.centre().0;
    if x < start || x > end {
        (x.clamp(start, end), island.centre().1)
    } else {
        (x, island.bottom())
    }
}

/// Where a line from `from` that bows ends on `rim`: on the side nearest her, clear of its corners.
fn landing(rim: &Frame, from: (f64, f64)) -> (f64, f64) {
    let near = nearest(rim, from);
    let along = |at: f64, start: f64, length: f64| {
        let inset = length * CORNER;
        at.clamp(start + inset, start + length - inset)
    };
    if near.1 != from.1 {
        (along(from.0, rim.x, rim.width), near.1)
    } else {
        (near.0, along(from.1, rim.y, rim.height))
    }
}

/// The line `strand` takes to `rim`, if she is outside it.
fn way(strand: &Strand, rim: &Frame) -> Option<Way> {
    let from = strand.from?;
    if rim.holds(from) {
        return None;
    }
    let to = if strand.bend == 0.0 {
        nearest(rim, from)
    } else {
        landing(rim, from)
    };
    Some(Way::new(from, to, strand.bend))
}

/// How far a glow of `glow` round `rim` reaches before it would lie over a window in `front`.
fn glow(rim: &Frame, glow: f64, front: &[Frame]) -> f64 {
    front.iter().fold(glow, |glow, f| {
        let across = (f.x - rim.right()).max(rim.x - f.right());
        let down = (f.y - rim.bottom()).max(rim.y - f.bottom());
        glow.min(across.max(down).max(0.0))
    })
}

impl Strand {
    /// How far apart its dots are, and how wide each is.
    pub fn beads(&self) -> (f64, f64) {
        if self.rich { FINE } else { (SPACING, BEAD) }
    }
}

/// What `strand` draws among `covers`, every window that shows something, front to back.
pub fn drawn(strand: &Strand, covers: &[Frame]) -> Drawn {
    let rim = strand.to.grown(if strand.rich { RICH_RIM } else { RIM });
    let front = &covers[..strand.depth.min(covers.len())];
    let others: Vec<Frame> = (covers.iter().copied())
        .filter(|f| *f != strand.to)
        .collect();
    let way = way(strand, &rim);
    Drawn {
        rim,
        pieces: pieces(&rim, front),
        dots: way.map_or_else(Vec::new, |way| dots(strand, &way, covers)),
        flow: way.map_or_else(Vec::new, |way| flow(strand, &way, covers)),
        glow: glow(&rim, if strand.rich { WIDE_GLOW } else { GLOW }, front),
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

/// Whether nothing `strand` keeps off lies within `clear` of `p`: no window, the one it reaches
/// included.
fn open(strand: &Strand, covers: &[Frame], p: (f64, f64), clear: f64) -> bool {
    !(covers.iter())
        .chain(std::iter::once(&strand.to))
        .any(|f| f.grown(clear).holds(p))
}

/// Her dots along `way`, evenly apart counting from the rim, only where no window lies, with a
/// gap in a failed one's middle.
fn dots(strand: &Strand, way: &Way, covers: &[Frame]) -> Vec<(f64, f64)> {
    let (apart, wide) = strand.beads();
    (way.every(apart, MOST_DOTS + 1).into_iter())
        .filter(|(p, along)| {
            let cut = strand.hue == Hue::Red && (GAP.0..=GAP.1).contains(along);
            !cut && open(strand, covers, *p, wide / 2.0 + 1.0)
        })
        .map(|(p, _)| p)
        .collect()
}

/// The places a light that moves along `way` passes, and whether it shows there.
fn flow(strand: &Strand, way: &Way, covers: &[Frame]) -> Vec<((f64, f64), bool)> {
    (0..=FLOW)
        .map(|n| way.at(f64::from(n) / f64::from(FLOW)))
        .map(|p| (p, open(strand, covers, p, CLEAR)))
        .collect()
}
