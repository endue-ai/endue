//! What moves over other apps (ADR 0953): her light glides to where she acts, as slowly as an eye needs
//! and with a tail (ADR 1006) since no act waits for it (ADR 0978), presses once it is there and leaves a
//! ring; a thread comes and goes softly with small lights on it that never show over a window; and
//! nothing is drawn again while nothing moves.

use std::time::{Duration, Instant};

use desk_overlay::glide::{
    ALONG, COMES, FULL, GOES, PRESS, RIPPLE, STRAND_COMES, STRAND_GOES, TAIL, takes,
};
use desk_overlay::{
    BEND, Display, Frame, Hand, Hue, Marks, Motion, Plan, RESTING, Step, Strand, plan,
};

/// Two places 500 points apart.
const A: (f64, f64) = (300.0, 200.0);
const B: (f64, f64) = (700.0, 500.0);

fn ms(ms: u64) -> Duration {
    Duration::from_millis(ms)
}

fn displays() -> Vec<Display> {
    vec![Display {
        key: "main".to_owned(),
        frame: Frame::new(0.0, 0.0, 1440.0, 900.0),
        scale: 2.0,
    }]
}

fn planned(marks: &Marks) -> Plan {
    plan(marks, &displays()).pop().unwrap_or_default()
}

/// Her light at `at`, in her `nth` step, which presses.
fn hand(at: (f64, f64), nth: u32) -> Marks {
    let step = Step {
        nth,
        presses: true,
        along: false,
    };
    Marks {
        hand: Some(Hand {
            at,
            acting: true,
            step,
            ..Hand::default()
        }),
        ..Marks::default()
    }
}

/// Where her light is drawn at `now`, how clear and how far into a press.
fn light(motion: &mut Motion, now: Instant) -> Option<((f64, f64), f32, f32)> {
    let hand = motion.at(now).hand?;
    Some((hand.light.centre(), hand.clear, hand.press))
}

fn thread(id: &str, to: Frame, hue: Hue) -> Marks {
    Marks {
        strands: vec![Strand {
            id: id.to_owned(),
            from: Some((720.0, 40.0)),
            to,
            hue,
            level: 0.9,
            bend: BEND,
            rich: true,
            ..Strand::default()
        }],
        covers: vec![to],
        ..Marks::default()
    }
}

#[test]
fn her_light_glides_from_one_place_to_the_next_and_presses_once_it_is_there() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    let (at, clear, _) = light(&mut motion, start).unwrap();
    assert_eq!((at, clear), (A, 0.0), "it comes softly");
    let (_, clear, _) = light(&mut motion, start + COMES).unwrap();
    assert_eq!(clear, 1.0);

    let next = start + ms(2000);
    motion.set(planned(&hand(B, 2)), true, next);
    assert_eq!(light(&mut motion, next).unwrap().0, A);
    let way = takes(500.0);
    let (early, ..) = light(&mut motion, next + way / 4).unwrap();
    assert!((350.0..400.0).contains(&early.0), "softly off: {early:?}");
    let (half, ..) = light(&mut motion, next + way / 2).unwrap();
    assert!((half.0 - 500.0).abs() < 0.1, "{half:?}");
    let (late, _, press) = light(&mut motion, next + way * 9 / 10).unwrap();
    assert!(late.0 > 680.0 && late.0 < B.0, "and softly there: {late:?}");
    assert_eq!(press, 0.0);
    let (there, _, press) = light(&mut motion, next + way).unwrap();
    assert_eq!((there, press), (B, 0.0));
    assert!(motion.at(next + way).ripples.is_empty());
    let (_, _, press) = light(&mut motion, next + way + PRESS).unwrap();
    assert_eq!(press, 1.0);

    let ring = motion.at(next + way + PRESS + RIPPLE / 2).ripples;
    assert_eq!(ring.len(), 1);
    assert_eq!(ring[0].at, B);
    assert!((ring[0].width - 29.0).abs() < 0.1 && (ring[0].clear - 0.5).abs() < 0.01);
    let over = next + way + PRESS + RIPPLE;
    assert!(motion.at(over).ripples.is_empty());
    assert_eq!(motion.next(over), None, "nothing moves, nothing is drawn");
}

#[test]
fn a_tail_shows_the_way_it_came_and_is_in_a_moment_after_it() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let tail = |motion: &mut Motion, now| motion.at(now).hand.unwrap().tail;
    motion.set(planned(&hand(A, 1)), true, start);
    assert!(
        tail(&mut motion, start + COMES / 2).is_empty(),
        "it came from nowhere"
    );
    let next = start + ms(2000);
    motion.set(planned(&hand(B, 2)), true, next);
    assert!(tail(&mut motion, next).is_empty());
    let way = takes(500.0);
    let halfway = next + way / 2;
    let lights = tail(&mut motion, halfway);
    let (at, ..) = light(&mut motion, halfway).unwrap();
    assert!((10..=40).contains(&lights.len()), "{}", lights.len());
    let mut before = (at.0, 1.0, 14.0);
    for spark in &lights {
        let now = (spark.at.0, spark.clear, spark.width);
        assert!(now.0 < before.0 && now.0 >= A.0, "back along its way");
        assert!(before.0 - now.0 < 14.0, "one streak, no row of dots");
        assert!(now.1 < before.1 && now.2 < before.2, "fainter and smaller");
        before = now;
    }
    // It draws in behind the light, and is drawn until it has.
    let there = next + way;
    let last = tail(&mut motion, there);
    assert!(!last.is_empty() && last.len() <= lights.len());
    assert!(motion.next(there + TAIL / 2).is_some());
    assert!(!tail(&mut motion, there + TAIL / 2).is_empty());
    assert!(tail(&mut motion, there + TAIL).is_empty());
    let over = there + PRESS + RIPPLE;
    assert!(motion.at(over).ripples.is_empty());
    assert_eq!(motion.next(over), None, "nothing moves, nothing is drawn");
}

#[test]
fn what_takes_it_along_draws_no_tail() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    let later = start + ms(1500);
    motion.set(planned(&hand((340.0, 200.0), 1)), true, later);
    for now in [ms(10), ms(30), ms(60)] {
        assert!(motion.at(later + now).hand.unwrap().tail.is_empty());
    }
}

#[test]
fn a_new_step_before_it_arrived_goes_on_from_where_it_is() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    motion.set(planned(&hand(B, 2)), true, start + ms(1500));
    let cut = start + ms(1560);
    let (at, ..) = light(&mut motion, cut).unwrap();
    assert!(at.0 > A.0 && at.0 < B.0, "{at:?}");
    motion.set(planned(&hand(A, 3)), true, cut);
    let (now, ..) = light(&mut motion, cut).unwrap();
    assert!((now.0 - at.0).hypot(now.1 - at.1) < 0.001, "no jump");
    let there = cut + takes(500.0);
    assert_eq!(light(&mut motion, there).unwrap().0, A);
    // The press it never came to leaves no ring: the one there is is of the step it went on to.
    let rings = motion.at(there).ripples;
    assert!(rings.iter().all(|ring| ring.at == A), "{rings:?}");
}

#[test]
fn the_first_step_sets_off_from_the_persons_pointer() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let mut marks = hand(B, 1);
    if let Some(hand) = &mut marks.hand {
        hand.from = Some(A);
    }
    motion.set(planned(&marks), true, start);
    assert_eq!(light(&mut motion, start).unwrap().0, A);
    assert_eq!(light(&mut motion, start + takes(500.0)).unwrap().0, B);
}

#[test]
fn a_drag_takes_it_along_without_a_press_of_its_own() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    let later = start + ms(1500);
    motion.set(planned(&hand((340.0, 200.0), 1)), true, later);
    let (at, _, press) = light(&mut motion, later + ms(60)).unwrap();
    assert_eq!((at, press), ((340.0, 200.0), 0.0));
}

#[test]
fn it_stays_full_a_moment_after_an_act_then_dims_and_goes_softly() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    let mut rests = hand(A, 1);
    if let Some(hand) = &mut rests.hand {
        hand.acting = false;
    }
    let ended = start + ms(2000);
    motion.set(planned(&rests), true, ended);
    assert_eq!(light(&mut motion, ended + FULL).unwrap().1, 1.0);
    let wait = motion.next(ended + ms(200)).unwrap();
    assert_eq!(wait, FULL - ms(200), "drawn again only when it dims");
    let dim = ended + ms(1700);
    assert!((light(&mut motion, dim).unwrap().1 - RESTING).abs() < 1e-6);
    assert_eq!(motion.next(dim), None);

    motion.set(Plan::default(), true, dim);
    assert!(!motion.is_over(dim) && motion.next(dim).is_some());
    let fading = light(&mut motion, dim + GOES / 2).unwrap().1;
    assert!((fading - RESTING / 2.0).abs() < 0.01, "{fading}");
    assert!(motion.at(dim + GOES).hand.is_none());
    assert!(motion.is_over(dim + GOES));
    assert_eq!(motion.next(dim + GOES), None);
}

#[test]
fn a_window_that_takes_it_along_at_rest_has_it_full_again_and_presses_nothing() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let rests = |at, nth| {
        let mut marks = hand(at, nth);
        if let Some(hand) = &mut marks.hand {
            (hand.acting, hand.step.presses) = (false, false);
            hand.step.along = nth > 2;
        }
        planned(&marks)
    };
    motion.set(rests(A, 1), true, start);
    let dim = start + ms(4000);
    assert!((light(&mut motion, dim).unwrap().1 - RESTING).abs() < 1e-6);
    motion.set(rests(B, 2), true, dim);
    assert_eq!(light(&mut motion, dim).unwrap().0, A, "it sets off");
    let there = light(&mut motion, dim + ms(600)).unwrap();
    assert_eq!(there, (B, 1.0, 0.0), "seen in full on its way");
    // The window goes on: the light is on it, and there by the next look.
    motion.set(rests(A, 3), true, dim + ms(700));
    assert_eq!(light(&mut motion, dim + ms(760)).unwrap().0, A);
    assert!((light(&mut motion, dim + ms(4000)).unwrap().1 - RESTING).abs() < 1e-6);
    assert!(motion.at(dim + ms(900)).ripples.is_empty(), "no ring");
}

#[test]
fn a_thread_comes_and_goes_softly_and_stays_one_while_its_window_moves() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let window = Frame::new(900.0, 300.0, 400.0, 300.0);
    motion.set(planned(&thread("a", window, Hue::Gold)), true, start);
    assert_eq!(motion.at(start).strands[0].clear, 0.0);
    let half = motion.at(start + STRAND_COMES / 2).strands[0].clear;
    assert!((half - 0.5).abs() < 0.01);
    let moved = Frame::new(500.0, 400.0, 400.0, 300.0);
    let later = start + ms(1000);
    motion.set(planned(&thread("a", moved, Hue::Gold)), true, later);
    let strands = motion.at(later).strands;
    assert_eq!((strands.len(), strands[0].clear), (1, 1.0), "no blink");
    // Another takes its place: the first goes as the second comes.
    motion.set(planned(&thread("b", window, Hue::Gold)), true, later);
    let both = motion.at(later + STRAND_GOES / 2).strands;
    assert_eq!(both.len(), 2);
    assert_eq!(motion.at(later + STRAND_GOES).strands.len(), 1);
}

#[test]
fn three_small_lights_run_from_her_to_the_window_and_never_over_one() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let window = Frame::new(900.0, 300.0, 400.0, 300.0);
    let front = Frame::new(780.0, 100.0, 60.0, 100.0);
    let mut marks = thread("a", window, Hue::Gold);
    marks.covers.push(front);
    motion.set(planned(&marks), true, start);
    let mut most = 0;
    let mut before = None;
    for step in 0..60 {
        let now = start + STRAND_COMES + ms(step * 33);
        let grains = motion.at(now).strands[0].grains.clone();
        for grain in &grains {
            for frame in [window, front] {
                assert!(!frame.grown(8.0).holds(grain.at), "{grain:?} over a window");
            }
        }
        most = most.max(grains.len());
        if let (Some(last), [first, ..]) = (before, grains.as_slice()) {
            let (dx, dy): (f64, f64) = (first.at.0 - last, first.at.1);
            assert!(dx.abs() < 1440.0 && dy > 0.0);
        }
        before = grains.first().map(|g| g.at.0);
    }
    assert!((2..=3).contains(&most), "{most} at once");
    // One goes the whole way in two seconds: it is where it was, a third of the way on.
    let (a, b) = (start + ms(800), start + ms(800) + ALONG);
    let at = |plan: Plan| {
        plan.strands[0]
            .grains
            .iter()
            .map(|g| g.at)
            .collect::<Vec<_>>()
    };
    let (first, again) = (at(motion.at(a)), at(motion.at(b)));
    assert_eq!(first.len(), again.len());
    for (x, y) in first.iter().zip(&again) {
        assert!((x.0 - y.0).abs() < 0.01 && (x.1 - y.1).abs() < 0.01);
    }
}

#[test]
fn a_thread_that_waits_for_the_person_or_is_cut_has_no_lights_and_is_not_drawn_again() {
    let start = Instant::now();
    let window = Frame::new(900.0, 300.0, 400.0, 300.0);
    for hue in [Hue::Amber, Hue::Red, Hue::Grey] {
        let mut motion = Motion::default();
        motion.set(planned(&thread("a", window, hue)), true, start);
        let there = start + STRAND_COMES;
        assert!(motion.at(there).strands[0].grains.is_empty());
        assert_eq!(motion.next(there), None, "{hue:?}");
    }
    let mut works = Motion::default();
    works.set(planned(&thread("a", window, Hue::Blue)), true, start);
    assert!(works.next(start + STRAND_COMES).is_some());
}

#[test]
fn where_her_work_is_still_all_is_there_at_once_and_gone_at_once() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    let window = Frame::new(900.0, 300.0, 400.0, 300.0);
    let mut marks = thread("a", window, Hue::Gold);
    marks.hand = hand(B, 1).hand;
    let plan = planned(&marks);
    motion.set(plan.clone(), false, start);
    assert_eq!(motion.at(start), plan);
    assert_eq!(motion.next(start), None);
    motion.set(Plan::default(), false, start);
    assert!(motion.is_over(start));
    // Turned off while a light is on its way: nothing goes on moving.
    motion.set(plan.clone(), true, start);
    motion.set(plan.clone(), false, start + ms(100));
    assert_eq!(motion.at(start + ms(100)), plan);
}

#[test]
fn a_light_that_goes_before_its_press_leaves_no_ring() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    motion.set(planned(&hand(A, 1)), true, start);
    motion.set(Plan::default(), true, start + COMES);
    let later = start + COMES + GOES;
    assert!(motion.at(later).ripples.is_empty());
    assert!(motion.is_over(later));
}

#[test]
fn many_quick_presses_leave_only_a_few_rings() {
    let (mut motion, start) = (Motion::default(), Instant::now());
    // On one control, so that each has pressed when the next begins.
    let every = PRESS + ms(5);
    for nth in 1..=12 {
        motion.set(planned(&hand(A, nth)), true, start + every * nth);
    }
    let all = motion.at(start + every * 12 + PRESS).ripples.len();
    assert_eq!(all, 4);
    assert_eq!(takes(0.0), Duration::ZERO);
}
