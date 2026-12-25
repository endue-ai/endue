//! Where each mark goes: per display, in that display's own points (its top left at 0, 0). A tag
//! goes to the display that holds its centre, the ring and each teaching mark to the one it
//! overlaps most, each dot of the arrows between steps to the one that holds it, an agent's light to
//! the one that holds its middle; nothing is drawn off a display, and a display with nothing on it
//! has no plan.

use crate::marks::{Display, Frame, Hand, Marks, Ring, Step, Tag};
use crate::size::grows;
use crate::steps::arrows;
use crate::strands::{Drawn, Hue, RIM_LINE, Strand, drawn, sides};
use crate::ticks::Tick;

/// A tag at least this large is a cell of the grid: outlined, its number in its middle.
pub const CELL: (f64, f64) = (120.0, 80.0);
/// A control's badge: its height, and the width of each digit with its padding.
pub const BADGE: f64 = 20.0;
const DIGIT: f64 = 8.0;
const PADDING: f64 = 12.0;
/// A cell's badge is larger.
pub const CELL_BADGE: f64 = 32.0;
const CELL_DIGIT: f64 = 12.0;
/// How far a control's badge sits up and left of its top left corner.
const LIFT: f64 = 6.0;
/// The ring's margin round what it rings, and the caption's gap from the ring.
pub const RING_MARGIN: f64 = 6.0;
const GAP: f64 = 8.0;
/// The caption's box: one line high, between these widths, and its words at most this long.
pub const CAPTION_HEIGHT: f64 = 30.0;
const CAPTION_WIDTH: (f64, f64) = (64.0, 380.0);
const CAPTION_PADDING: f64 = 28.0;
pub const CAPTION_CHARS: usize = 80;
/// Nothing is drawn nearer a display's edge than this.
const EDGE: f64 = 4.0;
/// An agent's light (its radius, before it `grows`), and the name's pill below and right of it for another
/// than Eris, one line high, between these widths, its name at most this long (ADR 0925).
pub const LIGHT: f64 = 7.0;
/// How clear the whole light is while it rests, against one that acts.
pub const RESTING: f32 = 0.75;
pub const NAME_HEIGHT: f64 = 22.0;
const NAME_OFFSET: f64 = 12.0;
const NAME_WIDTH: (f64, f64) = (40.0, 200.0);
const NAME_PADDING: f64 = 20.0;
pub const NAME_CHARS: usize = 24;
/// A step's number: a round badge on the ring's top left corner (ADR 0787), and an arrow's dot.
pub const STEP: f64 = 24.0;
const STEP_IN: f64 = 2.0;
pub const DOT: f64 = 5.0;

/// A number's badge.
#[derive(Clone, Debug, PartialEq)]
pub struct Badge {
    pub number: u32,
    pub frame: Frame,
    /// A cell of the grid: a larger badge in its middle.
    pub cell: bool,
}

/// The ring round what she points at, its caption's words and box, and its step's number and badge.
#[derive(Clone, Debug, PartialEq)]
pub struct Ringed {
    pub ring: Frame,
    pub caption: Option<(String, Frame)>,
    pub step: Option<(u32, Frame)>,
}

/// An agent's light: its box, the name's pill if it has one, how clear it is (full while its act
/// runs), and how far it is into a press, 0 to 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Handed {
    pub light: Frame,
    pub name: Option<(String, Frame)>,
    pub acting: bool,
    pub clear: f32,
    pub press: f32,
    /// Where it sets off from when none shows yet, and the step it is at (`motion`).
    pub from: Option<(f64, f64)>,
    pub step: Step,
    /// The streak of small lights behind it while it is on its way, the nearest first (`motion`).
    pub tail: Vec<Spark>,
}

/// A small light on its way along a thread or behind an agent's, or a ring a press left: its middle and
/// how clear it is, and the ring's width.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Spark {
    pub at: (f64, f64),
    pub clear: f32,
    pub width: f64,
}

/// A thread to a window outside the desk, as one display draws it (ADR 0790): its rim, whole
/// (`pieces` none) or in pieces (none at all where only its dots cross this display), its dots,
/// each a dot's box, and the ticks in its window's margin (ADR 0792).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Strung {
    pub id: String,
    pub hue: Hue,
    pub level: f32,
    pub rim: Frame,
    pub pieces: Option<Vec<Frame>>,
    pub dots: Vec<Frame>,
    pub ticks: Vec<Tick>,
    /// How far its rim's glow reaches, and how clear all of it is.
    pub glow: f64,
    pub clear: f32,
    pub rich: bool,
    /// Where a light along its line passes and shows, and those on their way now (`motion`).
    pub flow: Vec<((f64, f64), bool)>,
    pub grains: Vec<Spark>,
}

/// What one display's window draws.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Plan {
    /// The display's index in the list given.
    pub display: usize,
    /// The outlines of the grid's cells.
    pub cells: Vec<Frame>,
    pub badges: Vec<Badge>,
    pub ring: Option<Ringed>,
    /// The teaching marks that stay, and the dots of the arrows between their steps.
    pub kept: Vec<Ringed>,
    pub dots: Vec<Frame>,
    pub hand: Option<Handed>,
    /// The rings her presses left (`motion`).
    pub ripples: Vec<Spark>,
    /// Her threads to windows outside the desk, drawn under everything else.
    pub strands: Vec<Strung>,
}

impl Plan {
    pub(crate) fn is_empty(&self) -> bool {
        self.cells.is_empty()
            && self.badges.is_empty()
            && self.ring.is_none()
            && self.kept.is_empty()
            && self.dots.is_empty()
            && self.hand.is_none()
            && self.ripples.is_empty()
            && self.strands.is_empty()
    }
}

/// What each display draws, in the order of `displays`; a display with nothing on it has no plan,
/// so its window hides.
pub fn plan(marks: &Marks, displays: &[Display]) -> Vec<Plan> {
    let mut plans: Vec<Plan> = (0..displays.len())
        .map(|display| Plan {
            display,
            ..Plan::default()
        })
        .collect();
    for tag in &marks.tags {
        let centre = tag.frame.centre();
        let Some(at) = displays.iter().position(|d| d.frame.holds(centre)) else {
            continue;
        };
        place_tag(&mut plans[at], tag, &displays[at]);
    }
    if let Some(ring) = &marks.ring
        && let Some(at) = most(&ring.frame, displays)
    {
        plans[at].ring = Some(place_ring(ring, &displays[at]));
    }
    for ring in &marks.kept {
        if let Some(at) = most(&ring.frame, displays) {
            plans[at].kept.push(place_ring(ring, &displays[at]));
        }
    }
    for dot in arrows(&marks.kept) {
        if let Some(at) = displays.iter().position(|d| d.frame.holds(dot)) {
            let half = DOT / 2.0;
            let frame = Frame::new(dot.0 - half, dot.1 - half, DOT, DOT);
            plans[at].dots.push(local(&frame, &displays[at]));
        }
    }
    if let Some(hand) = &marks.hand
        && let Some(at) = displays.iter().position(|d| d.frame.holds(hand.at))
    {
        plans[at].hand = Some(place_hand(hand, &displays[at]));
    }
    for strand in &marks.strands {
        let drawn = drawn(strand, &marks.covers);
        for (at, display) in displays.iter().enumerate() {
            if let Some(strung) = place_strand(&drawn, strand, display) {
                plans[at].strands.push(strung);
            }
        }
    }
    plans.retain(|plan| !plan.is_empty());
    plans
}

/// What of a strand `display` draws (W-15): the dots it holds, and its rim, whole while the rim
/// lies wholly on it, else its pieces cut at the display's edges; none when nothing of it is there.
fn place_strand(drawn: &Drawn, strand: &Strand, display: &Display) -> Option<Strung> {
    let (_, bead) = strand.beads();
    let half = bead / 2.0;
    let dots: Vec<Frame> = (drawn.dots.iter())
        .filter(|p| display.frame.holds(**p))
        .map(|&(x, y)| local(&Frame::new(x - half, y - half, bead, bead), display))
        .collect();
    let line = drawn.rim.grown(RIM_LINE);
    let whole = display.frame.clipped(&line) == Some(line);
    let pieces = if whole {
        drawn.pieces.clone()
    } else {
        let all = drawn
            .pieces
            .clone()
            .unwrap_or_else(|| sides(&drawn.rim).to_vec());
        Some(
            all.iter()
                .filter_map(|f| f.clipped(&display.frame))
                .collect(),
        )
    };
    let ticks: Vec<Tick> = (drawn.ticks.iter())
        .filter(|t| display.frame.holds(t.frame.centre()))
        .map(|t| Tick {
            frame: local(&t.frame, display),
            ..*t
        })
        .collect();
    if dots.is_empty() && ticks.is_empty() && pieces.as_ref().is_some_and(Vec::is_empty) {
        return None;
    }
    let flow = (drawn.flow.iter())
        .map(|&((x, y), shows)| {
            let shows = shows && display.frame.holds((x, y));
            ((x - display.frame.x, y - display.frame.y), shows)
        })
        .collect();
    Some(Strung {
        id: strand.id.clone(),
        hue: strand.hue,
        level: strand.level.clamp(0.0, 1.0),
        rim: local(&drawn.rim, display),
        pieces: pieces.map(|p| p.iter().map(|f| local(f, display)).collect()),
        dots,
        ticks,
        glow: drawn.glow,
        clear: 1.0,
        rich: strand.rich,
        flow,
        grains: Vec::new(),
    })
}

/// The display `frame` overlaps most, if any.
fn most(frame: &Frame, displays: &[Display]) -> Option<usize> {
    (displays.iter().enumerate())
        .map(|(i, d)| (i, d.frame.overlap(frame)))
        .filter(|(_, overlap)| *overlap > 0.0)
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(at, _)| at)
}

fn local(frame: &Frame, display: &Display) -> Frame {
    frame.moved((-display.frame.x, -display.frame.y))
}

/// `frame` moved, not resized, to lie at least `EDGE` inside a display of `size`, as far as it fits.
fn kept(frame: Frame, size: (f64, f64)) -> Frame {
    let clamp = |at: f64, length: f64, room: f64| {
        let most = (room - EDGE - length).max(EDGE);
        at.clamp(EDGE, most)
    };
    Frame {
        x: clamp(frame.x, frame.width, size.0),
        y: clamp(frame.y, frame.height, size.1),
        ..frame
    }
}

fn digits(number: u32) -> f64 {
    f64::from(number.max(1).ilog10() + 1)
}

fn place_tag(plan: &mut Plan, tag: &Tag, display: &Display) {
    let frame = local(&tag.frame, display);
    let size = (display.frame.width, display.frame.height);
    let cell = frame.width >= CELL.0 && frame.height >= CELL.1;
    let badge = if cell {
        plan.cells.push(frame);
        let width = CELL_BADGE.max(PADDING * 1.5 + CELL_DIGIT * digits(tag.number));
        let (x, y) = frame.centre();
        Frame::new(x - width / 2.0, y - CELL_BADGE / 2.0, width, CELL_BADGE)
    } else {
        let width = BADGE.max(PADDING + DIGIT * digits(tag.number));
        Frame::new(frame.x - LIFT, frame.y - LIFT, width, BADGE)
    };
    plan.badges.push(Badge {
        number: tag.number,
        frame: if cell { badge } else { kept(badge, size) },
        cell,
    });
}

/// The caption's words: its first line that has any, trimmed, at most `CAPTION_CHARS` long.
pub fn one_line(caption: &str) -> Option<String> {
    let line = caption.lines().map(str::trim).find(|l| !l.is_empty())?;
    if line.chars().count() <= CAPTION_CHARS {
        return Some(line.to_owned());
    }
    let cut: String = line.chars().take(CAPTION_CHARS - 1).collect();
    Some(format!("{}…", cut.trim_end()))
}

/// Whether `c` is set a square wide (Hangul, kana, CJK).
fn wide(c: char) -> bool {
    matches!(u32::from(c), 0x1100..=0x11ff | 0x2e80..=0xa4cf | 0xac00..=0xd7af | 0xf900..=0xfaff | 0xff00..=0xff60)
}

/// How wide the caption's words are likely set, in points: wide characters take a square, the
/// rest about half of one. The box cuts what is wider with an ellipsis.
fn caption_width(words: &str) -> f64 {
    let set: f64 = words
        .chars()
        .map(|c| if wide(c) { 14.0 } else { 7.5 })
        .sum();
    (set + CAPTION_PADDING).clamp(CAPTION_WIDTH.0, CAPTION_WIDTH.1)
}

/// An agent's light on the display that holds its middle.
fn place_hand(hand: &Hand, display: &Display) -> Handed {
    let (x, y) = (hand.at.0 - display.frame.x, hand.at.1 - display.frame.y);
    let size = (display.frame.width, display.frame.height);
    let grown = grows(&display.frame);
    let name = hand.who.as_deref().map(str::trim).filter(|n| !n.is_empty());
    Handed {
        light: Frame::new(x, y, 0.0, 0.0).grown(LIGHT * grown),
        name: name.map(|name| place_name(name, (x, y), NAME_OFFSET * grown, size)),
        acting: hand.acting,
        clear: if hand.acting { 1.0 } else { RESTING },
        press: 0.0,
        from: (hand.from).map(|(x, y)| (x - display.frame.x, y - display.frame.y)),
        step: hand.step,
        tail: Vec::new(),
    }
}

/// The name's pill `off` a light at `(x, y)`, below and right, or left or up where the display ends.
fn place_name(name: &str, (x, y): (f64, f64), off: f64, size: (f64, f64)) -> (String, Frame) {
    let name: String = if name.chars().count() > NAME_CHARS {
        let cut: String = name.chars().take(NAME_CHARS - 1).collect();
        format!("{}…", cut.trim_end())
    } else {
        name.to_owned()
    };
    let set: f64 = name.chars().map(|c| if wide(c) { 13.0 } else { 7.0 }).sum();
    let width = (set + NAME_PADDING).clamp(NAME_WIDTH.0, NAME_WIDTH.1);
    let right = x + off;
    let left = if right + width <= size.0 - EDGE {
        right
    } else {
        x - off - width
    };
    let below = y + off;
    let top = if below + NAME_HEIGHT <= size.1 - EDGE {
        below
    } else {
        y - off - NAME_HEIGHT
    };
    let pill = kept(Frame::new(left, top, width, NAME_HEIGHT), size);
    (name, pill)
}

fn place_ring(ring: &Ring, display: &Display) -> Ringed {
    let size = (display.frame.width, display.frame.height);
    let around = local(&ring.frame, display).grown(RING_MARGIN);
    let caption = ring.caption.as_deref().and_then(one_line).map(|words| {
        let width = caption_width(&words);
        let (cx, _) = around.centre();
        let below = around.bottom() + GAP;
        let y = if below + CAPTION_HEIGHT <= size.1 - EDGE {
            below
        } else {
            around.y - GAP - CAPTION_HEIGHT
        };
        let frame = Frame::new(cx - width / 2.0, y, width, CAPTION_HEIGHT);
        (words, kept(frame, size))
    });
    let step = ring.step.map(|step| {
        let (x, y) = (around.x + STEP_IN, around.y + STEP_IN);
        let badge = Frame::new(x - STEP / 2.0, y - STEP / 2.0, STEP, STEP);
        (step, kept(badge, size))
    });
    Ringed {
        ring: around,
        caption,
        step,
    }
}
