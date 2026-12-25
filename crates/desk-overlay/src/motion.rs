//! What moves over other apps (ADR 0953), for one display's window: her light glides to where she
//! acts with a short tail behind it (ADR 1006), shrinks as it presses and leaves a ring there; a thread
//! comes and goes softly, and small lights run along it to the window she works in. [`Motion::set`]
//! takes what is to be seen from now on, [`Motion::at`] gives the plan to draw at a moment, and
//! [`Motion::next`] says when to draw again: never while nothing moves. Where her work is to stay
//! still, what is set is what is drawn.

use std::time::{Duration, Instant};

use desk_compositor::convert::single;

use crate::glide::{
    ALONG, COMES, DIMS, FULL, GOES, GRAINS, PRESS, RIPPLE, STRAND_COMES, STRAND_GOES, TAIL, TAKEN,
    ease, gone, takes,
};
use crate::layout::{Handed, Plan, RESTING, Spark, Strung};
use crate::marks::Frame;
use crate::strands::Hue;

/// How soon to draw again while something glides or fades, and while only small lights run.
const FRAME: Duration = Duration::from_millis(16);
const SLOW_FRAME: Duration = Duration::from_millis(33);
/// The ring a press leaves, in widths of the light: how wide it starts and how much wider it gets.
const RING: (f64, f64) = (1.0, 15.0 / 7.0);
/// How wide a small light is, without its glow.
const GRAIN: f64 = 5.6;
/// How wide her tail is next to her light and at its end, in widths of the light, and how clear next to it.
const TAIL_WIDTH: (f64, f64) = (0.86, 0.29);
const TAIL_CLEAR: f64 = 0.7;
/// How far apart its small lights are, in widths of the light, and how many there are at most.
const TAIL_APART: f64 = 0.6;
const TAILS: f64 = 40.0;
/// The most rings at once: quick steps leave no more behind.
const RINGS: usize = 4;

type At = (f64, f64);

/// A thread, when it came and when it went.
struct Lit {
    strung: Strung,
    came: Instant,
    went: Option<Instant>,
}

/// Her light on its way.
struct Moving {
    hand: Handed,
    from: At,
    set_off: Instant,
    takes: Duration,
    /// How clear it is as it comes: a light that was going comes back from where it had faded to.
    came: Instant,
    went: Option<Instant>,
    /// When its act began to rest.
    rests: Option<Instant>,
    /// When it starts to press.
    presses: Option<Instant>,
}

/// One display's marks over time.
#[derive(Default)]
pub struct Motion {
    plan: Plan,
    moves: bool,
    strands: Vec<Lit>,
    hand: Option<Moving>,
    /// The lights that pressed, and when.
    ripples: Vec<(Frame, Instant)>,
}

fn to(hand: &Handed) -> At {
    hand.light.centre()
}

/// How long the way from `from` to `to` takes.
fn way(from: At, to: At) -> Duration {
    takes((to.0 - from.0).hypot(to.1 - from.1))
}

impl Moving {
    fn new(hand: Handed, now: Instant) -> Moving {
        let at = to(&hand);
        // With nowhere to set off from it comes where it stands, and presses once it is seen.
        let takes = hand.from.map_or(COMES, |from| way(from, at));
        Moving {
            from: hand.from.unwrap_or(at),
            set_off: now,
            takes,
            came: now,
            went: None,
            rests: (!hand.acting).then_some(now),
            presses: (hand.acting && hand.step.presses).then(|| now + takes),
            hand,
        }
    }

    fn at(&self, now: Instant) -> At {
        let p = ease(gone(
            now.saturating_duration_since(self.set_off),
            self.takes,
        ));
        let end = to(&self.hand);
        (
            self.from.0 + (end.0 - self.from.0) * p,
            self.from.1 + (end.1 - self.from.1) * p,
        )
    }

    /// `hand` from now on, from where it is.
    fn goes(&mut self, hand: Handed, now: Instant) {
        let new_step = hand.step.nth != self.hand.step.nth;
        let who = |hand: &Handed| hand.name.as_ref().map(|(name, _)| name.clone());
        if who(&hand) != who(&self.hand) || (self.went.is_some() && new_step) {
            *self = Moving::new(hand, now);
            return;
        }
        if self.went.take().is_some() {
            self.came = now;
        }
        if new_step || to(&hand) != to(&self.hand) {
            self.from = self.at(now);
            self.set_off = now;
            // A drag, a control that moves and a window on its way take it along.
            self.takes = if new_step && !hand.step.along {
                way(self.from, to(&hand))
            } else {
                TAKEN
            };
        }
        if new_step {
            self.presses = hand.step.presses.then(|| now + self.takes);
        }
        self.rests = match (hand.acting, self.rests) {
            (true, _) => None,
            // A window that takes it along at rest is followed in full.
            (false, _) if new_step => Some(now),
            (false, rests) => rests.or(Some(now)),
        };
        self.hand = hand;
    }

    /// How far into a press it is: in for `PRESS` and out again in as long.
    fn press(&self, now: Instant) -> f64 {
        let Some(at) = self.presses.filter(|at| *at <= now) else {
            return 0.0;
        };
        let p = now.duration_since(at).as_secs_f64() / PRESS.as_secs_f64();
        (1.0 - (p - 1.0).abs()).max(0.0)
    }

    fn clear(&self, now: Instant) -> f64 {
        let comes = gone(now.saturating_duration_since(self.came), COMES);
        let goes = (self.went).map_or(0.0, |went| gone(now.saturating_duration_since(went), GOES));
        let dims = self.rests.map_or(0.0, |rests| {
            gone(now.saturating_duration_since(rests + FULL), DIMS)
        });
        let rest = 1.0 - (1.0 - f64::from(RESTING)) * dims;
        comes * (1.0 - goes) * rest
    }

    fn over(&self, now: Instant) -> bool {
        self.went.is_some_and(|went| now >= went + GOES)
    }

    /// How long its way takes until its tail is in too. What takes it along leaves it none.
    fn way(&self) -> Duration {
        let tail = if self.takes > TAKEN {
            TAIL
        } else {
            Duration::ZERO
        };
        self.takes + tail
    }

    /// The way it came in the last moment, as a streak: small lights that lie into one another, each a
    /// little smaller and fainter than the one before it.
    fn tail(&self, now: Instant) -> Vec<Spark> {
        if self.takes <= TAKEN || now >= self.set_off + self.way() {
            return Vec::new();
        }
        let (at, width) = (self.at(now), self.hand.light.width);
        let was = self.at(now.checked_sub(TAIL).unwrap_or(self.set_off));
        let (x, y) = (was.0 - at.0, was.1 - at.1);
        let lights = (x.hypot(y) / (width * TAIL_APART)).min(TAILS);
        (1u32..)
            .map(|n| f64::from(n) / lights)
            .take_while(|back| *back < 1.0)
            .map(|back| Spark {
                at: (at.0 + x * back, at.1 + y * back),
                clear: single(TAIL_CLEAR * (1.0 - back)),
                width: width * (TAIL_WIDTH.0 + (TAIL_WIDTH.1 - TAIL_WIDTH.0) * back),
            })
            .collect()
    }

    /// Whether it still moves or changes, or will.
    fn moves(&self, now: Instant) -> bool {
        let pressing = self.presses.is_some_and(|at| now < at + PRESS * 2);
        now < self.set_off + self.way()
            || now < self.came + COMES
            || pressing
            || self.went.is_some()
    }

    /// When it starts to dim, or go on dimming, if it is still to.
    fn dims(&self, now: Instant) -> Option<Duration> {
        let starts = self.rests? + FULL;
        (now < starts + DIMS).then(|| starts.saturating_duration_since(now).max(FRAME))
    }

    fn drawn(&self, now: Instant) -> Handed {
        let (at, end) = (self.at(now), to(&self.hand));
        let by = (at.0 - end.0, at.1 - end.1);
        Handed {
            light: self.hand.light.moved(by),
            name: (self.hand.name.as_ref()).map(|(name, pill)| (name.clone(), pill.moved(by))),
            clear: single(self.clear(now)),
            press: single(self.press(now)),
            tail: self.tail(now),
            ..self.hand.clone()
        }
    }
}

impl Lit {
    fn over(&self, now: Instant) -> bool {
        self.went.is_some_and(|went| now >= went + STRAND_GOES)
    }

    /// Whether small lights run along it: while she works there, not while it waits for the person,
    /// is cut or belongs to another task.
    fn runs(&self) -> bool {
        matches!(self.strung.hue, Hue::Gold | Hue::Blue)
            && self.strung.flow.iter().any(|(_, shows)| *shows)
    }

    fn clear(&self, now: Instant) -> f64 {
        let comes = gone(now.saturating_duration_since(self.came), STRAND_COMES);
        let goes = (self.went).map_or(0.0, |went| {
            gone(now.saturating_duration_since(went), STRAND_GOES)
        });
        comes * (1.0 - goes)
    }

    fn drawn(&self, now: Instant) -> Strung {
        let clear = self.clear(now);
        let grains = if self.runs() {
            let turn = now.saturating_duration_since(self.came).as_secs_f64() / ALONG.as_secs_f64();
            (0..GRAINS)
                .filter_map(|n| {
                    let along = (turn + f64::from(n) / f64::from(GRAINS)).fract();
                    let shows = clear * (along * std::f64::consts::PI).sin();
                    spark(&self.strung.flow, along, shows)
                })
                .collect()
        } else {
            Vec::new()
        };
        Strung {
            clear: single(clear),
            grains,
            ..self.strung.clone()
        }
    }
}

/// The light `along` of the way through `flow`, if it shows there.
fn spark(flow: &[(At, bool)], along: f64, clear: f64) -> Option<Spark> {
    let pairs = u32::try_from(flow.len().checked_sub(1)?).ok()?;
    let mut left = along * f64::from(pairs);
    for pair in flow.windows(2) {
        if left >= 1.0 {
            left -= 1.0;
            continue;
        }
        let ((a, near), (b, far)) = (pair[0], pair[1]);
        return (near && far && clear > 0.0).then(|| Spark {
            at: (a.0 + (b.0 - a.0) * left, a.1 + (b.1 - a.1) * left),
            clear: single(clear),
            width: GRAIN,
        });
    }
    None
}

impl Motion {
    /// From `now` on `plan` is to be seen, reached by moving where her work `moves`.
    pub fn set(&mut self, plan: Plan, moves: bool, now: Instant) {
        if !moves {
            *self = Motion {
                plan,
                ..Motion::default()
            };
            return;
        }
        self.settle(now);
        for lit in &mut self.strands {
            let stays = plan.strands.iter().any(|s| s.id == lit.strung.id);
            if !stays && lit.went.is_none() {
                lit.went = Some(now);
            }
        }
        for strung in &plan.strands {
            match (self.strands.iter_mut()).find(|lit| lit.strung.id == strung.id) {
                Some(lit) => {
                    if lit.went.take().is_some() {
                        lit.came = now;
                    }
                    lit.strung = strung.clone();
                }
                None => self.strands.push(Lit {
                    strung: strung.clone(),
                    came: now,
                    went: None,
                }),
            }
        }
        match (&mut self.hand, &plan.hand) {
            (Some(moving), Some(hand)) => moving.goes(hand.clone(), now),
            (None, Some(hand)) => self.hand = Some(Moving::new(hand.clone(), now)),
            (Some(moving), None) => {
                moving.went.get_or_insert(now);
                moving.presses = None;
            }
            (None, None) => {}
        }
        self.plan = plan;
        self.moves = true;
    }

    /// Leave out what is over by `now`, and keep the rings of the presses made by then.
    fn settle(&mut self, now: Instant) {
        self.strands.retain(|lit| !lit.over(now));
        if let Some(moving) = &mut self.hand {
            let pressed = moving.presses.map(|at| at + PRESS).filter(|at| *at <= now);
            let ring = pressed.map(|at| (moving.hand.light, at));
            if let Some(ring) = ring.filter(|ring| !self.ripples.contains(ring)) {
                self.ripples.push(ring);
            }
        }
        self.ripples.retain(|(_, at)| now < *at + RIPPLE);
        let extra = self.ripples.len().saturating_sub(RINGS);
        self.ripples.drain(..extra);
        if self.hand.as_ref().is_some_and(|moving| moving.over(now)) {
            self.hand = None;
        }
    }

    /// What is drawn at `now`.
    pub fn at(&mut self, now: Instant) -> Plan {
        if !self.moves {
            return self.plan.clone();
        }
        self.settle(now);
        let ripples = (self.ripples.iter())
            .map(|(light, since)| {
                let p = gone(now.duration_since(*since), RIPPLE);
                Spark {
                    at: light.centre(),
                    clear: single(1.0 - p),
                    width: light.width * (RING.0 + RING.1 * p),
                }
            })
            .collect();
        Plan {
            strands: self.strands.iter().map(|lit| lit.drawn(now)).collect(),
            hand: self.hand.as_ref().map(|moving| moving.drawn(now)),
            ripples,
            ..self.plan.clone()
        }
    }

    /// How long from `now` until it looks otherwise; none while it stays as it is.
    pub fn next(&self, now: Instant) -> Option<Duration> {
        if !self.moves {
            return None;
        }
        let fades = |lit: &Lit| lit.went.is_some() || now < lit.came + STRAND_COMES;
        let hand = self.hand.as_ref();
        if !self.ripples.is_empty()
            || self.strands.iter().any(fades)
            || hand.is_some_and(|moving| moving.moves(now))
        {
            return Some(FRAME);
        }
        let runs = self.strands.iter().any(Lit::runs).then_some(SLOW_FRAME);
        let dims = hand.and_then(|moving| moving.dims(now));
        [runs, dims].into_iter().flatten().min()
    }

    /// Whether nothing is left to draw.
    pub fn is_over(&self, now: Instant) -> bool {
        self.plan.is_empty()
            && self.strands.iter().all(|lit| lit.over(now))
            && self.hand.as_ref().is_none_or(|moving| moving.over(now))
            && (self.ripples.iter()).all(|(_, at)| now >= *at + RIPPLE)
    }
}
