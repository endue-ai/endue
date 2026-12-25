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

/// The light of an act at (120, 100), run or resting, of Eris or of another agent.
fn light(who: Option<&str>, acting: bool) -> Marks {
    Marks {
        hand: Some(desk_overlay::Hand {
            at: (120.0, 100.0),
            who: who.map(str::to_owned),
            acting,
            ..desk_overlay::Hand::default()
        }),
        ..Marks::default()
    }
}

#[test]
fn an_agents_light_is_a_small_round_one_in_her_gold_with_nothing_beside_it() {
    let name = "an_agents_light_is_a_small_round_one_in_her_gold_with_nothing_beside_it";
    let Some(gpu) = gpu(name) else {
        return;
    };
    let rgba = render(gpu, &light(None, true), &look());
    // Pale in its middle, her gold toward its edge, and no arrow showing through.
    let (middle, edge) = (pixel(&rgba, 120, 100), pixel(&rgba, 114, 100));
    assert!(middle[3] > 250 && edge[3] > 200, "{middle:?} {edge:?}");
    assert!(
        middle[2] > edge[2] && edge[0] > edge[2],
        "{middle:?} {edge:?}"
    );
    // Round: the glow is as clear at the same distance on every side, but for the shadow below.
    let clear = |x: u32, y: u32| i32::from(pixel(&rgba, x, y)[3]);
    let beside = clear(108, 100);
    assert!((20..200).contains(&beside), "a glow outside it: {beside}");
    assert!((clear(131, 100) - beside).abs() <= 4);
    let corner = clear(112, 92);
    assert!(
        (corner - beside).abs() < 40,
        "no corners: {corner} {beside}"
    );
    // Small: nothing is drawn forty points from its middle, on any side.
    for (x, y) in [(80, 100), (160, 100), (120, 60), (120, 140), (149, 129)] {
        assert_eq!(pixel(&rgba, x, y), [0, 0, 0, 0], "clear at {x}, {y}");
    }
}

#[test]
fn the_light_is_seen_on_a_white_page_and_a_black_one_and_rests_fainter() {
    let Some(gpu) = gpu("the_light_is_seen_on_a_white_page_and_a_black_one_and_rests_fainter")
    else {
        return;
    };
    let acting = render(gpu, &light(None, true), &look());
    let resting = render(gpu, &light(None, false), &look());
    // How far the most different pixel of the light is from a page of one shade.
    let seen = |rgba: &[u8], page: f64| {
        let mut most: f64 = 0.0;
        for x in 100..140 {
            for y in 80..120 {
                let [r, g, b, a] = pixel(rgba, x, y).map(|c| f64::from(c) / 255.0);
                let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                most = most.max((luma + page * (1.0 - a) - page).abs());
            }
        }
        most
    };
    for page in [1.0, 0.96, 0.12, 0.0] {
        let (full, faint) = (seen(&acting, page), seen(&resting, page));
        assert!(full > 0.2, "seen on {page}: {full}");
        assert!(faint > 0.08 && faint < full, "at rest on {page}: {faint}");
    }
    let [r, _, b, _] = pixel(&resting, 120, 100);
    assert!(r > b + 12, "cream at rest, and not grey: {r} {b}");
}

/// The light at eight pixels a point over a page of one colour: what is seen `out` of its radius to
/// the left of its middle.
fn close_up(gpu: &Headless, page: [f64; 3]) -> impl Fn(f64) -> [f64; 3] {
    let display = Display {
        key: "close".to_owned(),
        frame: Frame::new(0.0, 0.0, 50.0, 37.5),
        scale: 8.0,
    };
    let mut marks = light(None, true);
    marks.hand.as_mut().expect("a light").at = (25.0, 18.75);
    let plans = plan(&marks, &[display]);
    let scene = scene(&plans[0], (400, 300), 8.0, &look());
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let target = Target::new(&gpu.device, (400, 300), FORMAT);
    assert!(compositor.render(&scene, &target.view, (400, 300)).drawn);
    let rgba = target.read_rgba(&gpu.device, &gpu.queue).expect("readback");
    move |out| {
        let left = out * desk_overlay::LIGHT * 8.0;
        let [r, g, b, a] = pixel(&rgba, (200.0 - left) as u32, 150).map(f64::from);
        let under = |v: f64, page: f64| v + page * (1.0 - a / 255.0);
        [under(r, page[0]), under(g, page[1]), under(b, page[2])]
    }
}

#[test]
fn the_light_is_soft_from_a_nearly_white_middle_to_a_faint_glow_with_no_outline() {
    let name = "the_light_is_soft_from_a_nearly_white_middle_to_a_faint_glow_with_no_outline";
    let Some(gpu) = gpu(name) else {
        return;
    };
    // The light it was drawn after (ADR 0970), on its dark page, by how far out of its radius.
    let page = [30.0, 28.0, 25.0];
    let seen = close_up(gpu, page);
    for (out, like) in [
        (0.0, [253.0, 251.0, 244.0]),
        (0.38, [249.0, 239.0, 213.0]),
        (0.64, [243.0, 226.0, 184.0]),
        (0.9, [182.0, 165.0, 129.0]),
        (1.15, [98.0, 87.0, 65.0]),
        (1.41, [55.0, 50.0, 39.0]),
        (1.92, [47.0, 43.0, 35.0]),
    ] {
        let is = seen(out);
        let far = (0..3).map(|c| (is[c] - like[c]).abs()).fold(0.0, f64::max);
        assert!(far <= 16.0, "at {out}: {is:?}, and it was {like:?}");
    }
    // Never lighter further out: a ring would be. And no edge: nothing changes at once.
    let luma = |[r, g, b]: [f64; 3]| 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let out: Vec<f64> = (0..=40).map(|n| luma(seen(f64::from(n) / 14.0))).collect();
    for pair in out.windows(2) {
        let falls = pair[0] - pair[1];
        assert!((-1.0..=45.0).contains(&falls), "{falls} in half a point");
    }
    // On a white page the gold round it is what is seen, as soft.
    let white = close_up(gpu, [255.0; 3]);
    let ring: Vec<f64> = (0..=40).map(|n| luma(white(f64::from(n) / 14.0))).collect();
    let darkest = ring.iter().copied().fold(255.0, f64::min);
    assert!((150.0..=205.0).contains(&darkest), "{darkest}");
    for pair in ring.windows(2) {
        assert!((pair[0] - pair[1]).abs() <= 30.0, "{pair:?}");
    }
}

#[test]
fn another_agents_light_has_its_name_on_a_gold_pill() {
    let Some(gpu) = gpu("another_agents_light_has_its_name_on_a_gold_pill") else {
        return;
    };
    let marks = light(Some("Mira"), true);
    let plans = plan(&marks, &[display()]);
    let hand = plans[0].hand.as_ref().expect("a light");
    let (_, pill) = hand.name.as_ref().expect("a name");
    let rgba = render(gpu, &marks, &look());
    // Inside the pill's rounded left end, before the name.
    let gold = pixel(
        &rgba,
        (pill.x + pill.height * 0.5) as u32 - 4,
        (pill.y + pill.height * 0.5) as u32,
    );
    assert!(near(gold, rgba8(look().hand)), "her gold on it: {gold:?}");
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
            ..Strand::default()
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
