//! What the overlay's scene draws (ADR 0635), rendered headless: its marks where the plan puts them
//! and nothing anywhere else, so the window over other apps hides nothing it does not mark. Skipped
//! where the machine has neither a GPU nor a software adapter.

use std::sync::OnceLock;

use desk_compositor::headless::{Headless, Target, headless_device};
use desk_compositor::{Color, Compositor};
use desk_overlay::{Display, Frame, Hue, Look, Marks, Region, Ring, Strand, Tag, plan, scene};

const FORMAT: desk_compositor::wgpu::TextureFormat =
    desk_compositor::wgpu::TextureFormat::Rgba8Unorm;

fn gpu(test: &str) -> Option<&'static Headless> {
    static GPU: OnceLock<Result<Headless, String>> = OnceLock::new();
    match GPU.get_or_init(|| headless_device().map_err(|e| e.to_string())) {
        Ok(gpu) => Some(gpu),
        Err(e) if std::env::var_os("DESK_COMPOSITOR_REQUIRE_GPU").is_some() => {
            panic!("{test}: {e} (DESK_COMPOSITOR_REQUIRE_GPU is set)")
        }
        Err(e) => {
            eprintln!("{test}: skipped, {e}");
            None
        }
    }
}

/// A small display, at one pixel a point.
fn display() -> Display {
    Display {
        key: "main".to_owned(),
        frame: Frame::new(0.0, 0.0, 400.0, 300.0),
        scale: 1.0,
    }
}

fn render(gpu: &Headless, marks: &Marks, look: &Look) -> Vec<u8> {
    let plans = plan(marks, &[display()]);
    assert_eq!(plans.len(), 1, "one display to draw on");
    let size = (400, 300);
    let scene = scene(&plans[0], size, 1.0, look);
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let target = Target::new(&gpu.device, size, FORMAT);
    assert!(compositor.render(&scene, &target.view, size).drawn);
    target.read_rgba(&gpu.device, &gpu.queue).expect("readback")
}

fn pixel(rgba: &[u8], x: u32, y: u32) -> [u8; 4] {
    let i = ((y * 400 + x) * 4) as usize;
    [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]
}

fn rgba8(c: Color) -> [u8; 4] {
    let b = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    [b(c.r), b(c.g), b(c.b), b(c.a)]
}

fn near(a: [u8; 4], b: [u8; 4]) -> bool {
    a.iter().zip(b).all(|(x, y)| x.abs_diff(y) <= 6)
}

fn look() -> Look {
    Look {
        badge: Color::hex(0x1d4ed8),
        number: Color::WHITE,
        ring: Color::hex(0xf59e0b),
        step_text: Color::hex(0x111216),
        caption: Color::hex(0x111827),
        caption_text: Color::WHITE,
        hand: Color::hex(0xe8c98a),
        hand_text: Color::hex(0x111216),
        ..Look::default()
    }
}

#[test]
fn a_number_is_drawn_where_its_tag_is_and_the_rest_stays_clear() {
    let Some(gpu) = gpu("a_number_is_drawn_where_its_tag_is_and_the_rest_stays_clear") else {
        return;
    };
    let marks = Marks {
        tags: vec![Tag {
            number: 4,
            frame: Frame::new(120.0, 100.0, 100.0, 30.0),
        }],
        ring: None,
        kept: Vec::new(),
        hand: None,
        ..Marks::default()
    };
    let plans = plan(&marks, &[display()]);
    let badge = plans[0].badges[0].frame;
    let rgba = render(gpu, &marks, &look());
    // The badge's left edge, inside its rounded end and away from the digit.
    let (x, y) = (
        badge.x + badge.height * 0.5 - 1.0,
        badge.y + badge.height * 0.5,
    );
    let edge = pixel(&rgba, (badge.x + 3.0) as u32, y as u32);
    let near_digit = pixel(&rgba, x as u32 - 4, y as u32);
    assert!(
        near(edge, rgba8(look().badge)) || near(near_digit, rgba8(look().badge)),
        "the badge's colour at its left: {edge:?} {near_digit:?}"
    );
    for (x, y) in [(10, 10), (390, 290), (300, 200), (170, 160)] {
        assert_eq!(pixel(&rgba, x, y), [0, 0, 0, 0], "clear at {x},{y}");
    }
}

#[test]
fn the_ring_is_drawn_round_the_frame_and_not_inside() {
    let Some(gpu) = gpu("the_ring_is_drawn_round_the_frame_and_not_inside") else {
        return;
    };
    let target = Frame::new(150.0, 80.0, 100.0, 60.0);
    let marks = Marks {
        tags: Vec::new(),
        ring: Some(Ring {
            frame: target,
            caption: None,
            step: None,
        }),
        kept: Vec::new(),
        hand: None,
        ..Marks::default()
    };
    let plans = plan(&marks, &[display()]);
    let ring = plans[0].ring.as_ref().expect("a ring").ring;
    let rgba = render(gpu, &marks, &look());
    let (cx, cy) = target.centre();
    assert_eq!(
        pixel(&rgba, cx as u32, cy as u32),
        [0, 0, 0, 0],
        "what it rings shows through"
    );
    // The middle of its left stroke.
    let stroke = pixel(&rgba, (ring.x + 1.0) as u32, cy as u32);
    assert!(
        near(stroke, rgba8(look().ring)),
        "the ring's colour on its edge: {stroke:?}"
    );
    assert_eq!(pixel(&rgba, 20, 280), [0, 0, 0, 0], "clear far from it");
}

#[test]
fn the_hand_is_drawn_in_her_gold_beside_the_tip_and_the_tip_shows_through() {
    let Some(gpu) = gpu("the_hand_is_drawn_in_her_gold_beside_the_tip_and_the_tip_shows_through")
    else {
        return;
    };
    let marks = Marks {
        hand: Some(desk_overlay::Hand {
            at: (120.0, 100.0),
            who: "Eris".to_owned(),
        }),
        ..Marks::default()
    };
    let plans = plan(&marks, &[display()]);
    let hand = plans[0].hand.as_ref().expect("a hand");
    let rgba = render(gpu, &marks, &look());
    assert_eq!(
        pixel(&rgba, 120, 100),
        [0, 0, 0, 0],
        "the pointer's tip shows through"
    );
    let pill = hand.name.1;
    // Inside the pill's rounded left end, before the name.
    let gold = pixel(
        &rgba,
        (pill.x + pill.height * 0.5) as u32 - 4,
        (pill.y + pill.height * 0.5) as u32,
    );
    assert!(
        near(gold, rgba8(look().hand)),
        "her gold on the pill: {gold:?}"
    );
    // The ring's left edge.
    let halo = hand.halo;
    let ring = pixel(&rgba, (halo.x + 1.0) as u32, 100);
    assert!(ring[3] > 0, "the ring round the tip: {ring:?}");
    assert_eq!(pixel(&rgba, 380, 280), [0, 0, 0, 0], "clear far from it");
}

#[test]
fn a_teaching_marks_step_and_its_arrow_are_drawn_and_what_it_rings_shows_through() {
    let Some(gpu) =
        gpu("a_teaching_marks_step_and_its_arrow_are_drawn_and_what_it_rings_shows_through")
    else {
        return;
    };
    let mut marks = Marks::default();
    for (step, x) in [(1, 40.0), (2, 280.0)] {
        marks.keep(Ring {
            frame: Frame::new(x, 120.0, 60.0, 30.0),
            caption: None,
            step: Some(step),
        });
    }
    let plans = plan(&marks, &[display()]);
    let rgba = render(gpu, &marks, &look());
    let (_, badge) = plans[0].kept[0].step.as_ref().expect("step 1");
    // The badge's fill, left of its number.
    let fill = pixel(
        &rgba,
        (badge.x + 3.0) as u32,
        (badge.y + badge.height / 2.0) as u32,
    );
    assert!(
        near(fill, rgba8(look().ring)),
        "the step's badge in the ring's colour: {fill:?}"
    );
    // A dot of the arrow's line, in the middle of the dot.
    let dot = plans[0].dots[3];
    let (x, y) = dot.centre();
    let seen = pixel(&rgba, x as u32, y as u32);
    assert!(
        near(seen, rgba8(look().ring)),
        "the arrow's dot: {seen:?} at {dot:?}"
    );
    for (x, y) in [(70, 135), (310, 135)] {
        assert_eq!(
            pixel(&rgba, x, y),
            [0, 0, 0, 0],
            "what it rings shows through"
        );
    }
    assert_eq!(pixel(&rgba, 200, 280), [0, 0, 0, 0], "clear far from them");
}

#[test]
fn a_thread_outside_the_desk_draws_its_rim_and_dots_and_nothing_inside_the_window() {
    let Some(gpu) =
        gpu("a_thread_outside_the_desk_draws_its_rim_and_dots_and_nothing_inside_the_window")
    else {
        return;
    };
    let window = Frame::new(200.0, 80.0, 150.0, 120.0);
    let marks = Marks {
        strands: vec![Strand {
            from: Some((40.0, 140.0)),
            to: window,
            depth: 0,
            hue: Hue::Gold,
            level: 0.5,
            // Where her answer wrote in the window: its top part (ADR 0792).
            regions: vec![Region {
                frame: Frame::new(10.0, 20.0, 60.0, 24.0),
                write: true,
                now: true,
            }],
        }],
        covers: vec![window],
        ..Marks::default()
    };
    let rgba = render(gpu, &marks, &look());
    // Inside the window it reaches: clear, so the window's content shows untouched.
    for (x, y) in [(275, 140), (205, 85), (345, 195)] {
        assert_eq!(
            pixel(&rgba, x, y),
            [0, 0, 0, 0],
            "inside the window at {x},{y}"
        );
    }
    // Its rim, three points out from the left edge, is drawn in her gold.
    let rim = pixel(&rgba, 197, 140);
    assert!(rim[3] > 0, "the rim shows at the left edge: {rim:?}");
    // Some of her dots lie on the open desktop between her and the window.
    let drawn = (60..190).filter(|&x| pixel(&rgba, x, 140)[3] > 0).count();
    assert!(
        drawn >= 10,
        "her dots run along the line: {drawn} pixels lit"
    );
    // Off the line and off the rim, nothing.
    assert_eq!(pixel(&rgba, 100, 40), [0, 0, 0, 0]);
    // A tick seven points out of the side facing her, beside the region, full where she wrote;
    // below the region only the rim's faint glow.
    let tick = pixel(&rgba, 193, 112);
    let below = pixel(&rgba, 193, 170);
    assert!(tick[3] > 200, "the tick shows beside the region: {tick:?}");
    assert!(below[3] < 60, "no tick where she did not work: {below:?}");
}
