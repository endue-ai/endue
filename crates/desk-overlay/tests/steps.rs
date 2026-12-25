//! The teaching marks that stay (ADR 0787): kept by step, at most nine, each with its step's
//! number on the ring's corner, and a dotted arrow from each step to the next one there is.

use desk_overlay::{Display, Frame, KEPT, Marks, Ring, STEP, arrows, plan};

fn display(key: &str, frame: Frame) -> Display {
    Display {
        key: key.to_owned(),
        frame,
        scale: 2.0,
    }
}

fn main() -> Display {
    display("main", Frame::new(0.0, 0.0, 1440.0, 900.0))
}

fn mark(step: Option<u32>, x: f64, y: f64) -> Ring {
    Ring {
        frame: Frame::new(x, y, 100.0, 40.0),
        caption: Some(format!("step {step:?}")),
        step,
    }
}

fn kept(rings: Vec<Ring>) -> Marks {
    let mut marks = Marks::default();
    for ring in rings {
        marks.keep(ring);
    }
    marks
}

#[test]
fn a_mark_with_the_same_step_replaces_the_one_there_and_nine_stay_at_most() {
    let marks = kept(vec![
        mark(Some(1), 100.0, 100.0),
        mark(Some(1), 300.0, 300.0),
    ]);
    assert_eq!(marks.kept.len(), 1, "one step 1");
    assert_eq!(marks.kept[0].frame.x, 300.0, "the newer one");
    let many: Vec<Ring> = (0..12)
        .map(|i| mark(None, 40.0 * f64::from(i), 10.0))
        .collect();
    let marks = kept(many);
    assert_eq!(marks.kept.len(), KEPT);
    assert_eq!(marks.kept[0].frame.x, 120.0, "the three oldest went first");
    assert!(!marks.is_empty());
    assert!(Marks::default().is_empty());
}

#[test]
fn a_teaching_mark_is_ringed_with_its_note_and_its_step_on_the_corner() {
    let marks = kept(vec![mark(Some(3), 200.0, 150.0)]);
    let plans = plan(&marks, &[main()]);
    assert_eq!(plans.len(), 1);
    let ringed = &plans[0].kept[0];
    assert!(plans[0].ring.is_none(), "not the passing ring");
    assert!(ringed.caption.is_some(), "its note beside it");
    let (step, badge) = ringed.step.as_ref().expect("its step");
    assert_eq!(*step, 3);
    assert_eq!((badge.width, badge.height), (STEP, STEP));
    let ring = ringed.ring;
    assert!(
        badge.holds((ring.x + 2.0, ring.y + 2.0)),
        "on the ring's top left corner: {badge:?} {ring:?}"
    );
    // A step at a display's corner stays on it.
    let marks = kept(vec![mark(Some(1), 0.0, 0.0)]);
    let badge = plan(&marks, &[main()])[0].kept[0]
        .step
        .as_ref()
        .map(|s| s.1);
    let badge = badge.expect("its step");
    assert!(
        badge.x >= 0.0 && badge.y >= 0.0,
        "kept on the display: {badge:?}"
    );
}

#[test]
fn an_arrow_of_dots_runs_from_each_step_to_the_next_one_there_is() {
    let (one, three) = (mark(Some(1), 100.0, 100.0), mark(Some(3), 700.0, 100.0));
    let dots = arrows(&[three.clone(), mark(None, 400.0, 600.0), one.clone()]);
    assert!(dots.len() > 20, "a dotted line: {}", dots.len());
    let around = |ring: &Ring| ring.frame.grown(6.0);
    for dot in &dots {
        assert!(
            !around(&one).holds(*dot) && !around(&three).holds(*dot),
            "never on a ring: {dot:?}"
        );
        assert!(
            dot.0 > around(&one).right() && dot.0 < around(&three).x,
            "{dot:?}"
        );
    }
    // The tip is by step 3, and the chevron's arms open back from it on both sides.
    let tip = dots[0];
    assert!(
        around(&three).x - tip.0 < 10.0,
        "the tip by step 3: {tip:?}"
    );
    let (above, below) = (
        dots.iter().filter(|d| d.1 < tip.1 - 1.0).count(),
        dots.iter().filter(|d| d.1 > tip.1 + 1.0).count(),
    );
    assert_eq!((above, below), (2, 2), "a chevron of four dots");
    assert!(
        arrows(std::slice::from_ref(&one)).is_empty(),
        "one step points nowhere"
    );
    assert!(
        arrows(&[mark(None, 100.0, 100.0), mark(None, 700.0, 100.0)]).is_empty(),
        "marks without steps are not joined"
    );
    let touching = mark(Some(2), 210.0, 100.0);
    assert!(arrows(&[one, touching]).is_empty(), "too close to point");
}

#[test]
fn an_arrow_across_two_displays_puts_each_dot_on_the_one_that_holds_it() {
    let side = display("side", Frame::new(1440.0, 0.0, 1440.0, 900.0));
    let marks = kept(vec![
        mark(Some(1), 1200.0, 400.0),
        mark(Some(2), 1700.0, 400.0),
    ]);
    let plans = plan(&marks, &[main(), side]);
    assert_eq!(plans.len(), 2, "both displays draw");
    let (left, right) = (&plans[0], &plans[1]);
    assert!(
        !left.dots.is_empty() && !right.dots.is_empty(),
        "dots on each"
    );
    for dot in left.dots.iter().chain(&right.dots) {
        assert!(
            dot.x >= -3.0 && dot.x <= 1440.0,
            "in the display's own points: {dot:?}"
        );
    }
    assert_eq!(left.kept.len() + right.kept.len(), 2);
}
