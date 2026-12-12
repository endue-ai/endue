//! Where each mark goes (ADR 0635): on the display that holds it, in that display's own points,
//! never off it.

use desk_overlay::{Display, Frame, Marks, Ring, Tag, plan};

/// The main display at 0, 0 and a second one to its right, larger and at twice the pixels.
fn displays() -> Vec<Display> {
    vec![
        Display {
            key: "main".to_owned(),
            frame: Frame::new(0.0, 0.0, 1440.0, 900.0),
            scale: 2.0,
        },
        Display {
            key: "side".to_owned(),
            frame: Frame::new(1440.0, -120.0, 1920.0, 1080.0),
            scale: 1.0,
        },
    ]
}

fn tag(number: u32, x: f64, y: f64, width: f64, height: f64) -> Tag {
    Tag {
        number,
        frame: Frame::new(x, y, width, height),
    }
}

fn inside(frame: &Frame, display: &Display) -> bool {
    frame.x >= 0.0
        && frame.y >= 0.0
        && frame.right() <= display.frame.width
        && frame.bottom() <= display.frame.height
}

#[test]
fn a_tag_is_drawn_on_the_display_that_holds_its_centre() {
    let marks = Marks {
        tags: vec![
            tag(1, 100.0, 200.0, 60.0, 24.0),
            // Its centre is on the side display, though it starts on the main one.
            tag(2, 1420.0, 300.0, 80.0, 24.0),
        ],
        ring: None,
    };
    let plans = plan(&marks, &displays());
    assert_eq!(plans.len(), 2, "one plan per display with something on it");
    let main = plans.iter().find(|p| p.display == 0).expect("main plan");
    let side = plans.iter().find(|p| p.display == 1).expect("side plan");
    assert_eq!(
        main.badges.iter().map(|b| b.number).collect::<Vec<_>>(),
        [1]
    );
    assert_eq!(
        side.badges.iter().map(|b| b.number).collect::<Vec<_>>(),
        [2]
    );
    // In the side display's own points: 1420 - 1440 = -20 across, 300 + 120 = 420 down.
    let badge = &side.badges[0].frame;
    assert!(
        badge.x >= 0.0 && badge.x <= 8.0,
        "kept on the display: {badge:?}"
    );
    assert!(
        (badge.y - 420.0).abs() <= 8.0,
        "near its tag's top: {badge:?}"
    );
}

#[test]
fn tags_off_every_display_are_left_out() {
    let marks = Marks {
        tags: vec![
            tag(1, -500.0, -500.0, 40.0, 20.0),
            tag(2, 5000.0, 10.0, 40.0, 20.0),
        ],
        ring: None,
    };
    assert!(plan(&marks, &displays()).is_empty());
}

#[test]
fn nothing_to_draw_leaves_every_display_out() {
    assert!(plan(&Marks::default(), &displays()).is_empty());
    assert!(plan(&Marks::default(), &[]).is_empty());
}

#[test]
fn the_grid_numbers_each_cell_in_its_middle() {
    let (w, h) = (1440.0 / 3.0, 900.0 / 3.0);
    let tags = (0..9)
        .map(|i| {
            let (col, row) = (f64::from(i % 3), f64::from(i / 3));
            tag(i + 1, col * w, row * h, w, h)
        })
        .collect();
    let plans = plan(&Marks { tags, ring: None }, &displays());
    assert_eq!(plans.len(), 1);
    let main = &plans[0];
    assert_eq!(main.cells.len(), 9, "every cell is outlined");
    assert_eq!(main.badges.len(), 9);
    for badge in &main.badges {
        assert!(badge.cell, "a cell's badge: {badge:?}");
        let i = f64::from(badge.number - 1);
        let middle = (
            (i % 3.0).floor() * w + w / 2.0,
            (i / 3.0).floor() * h + h / 2.0,
        );
        let (x, y) = badge.frame.centre();
        assert!(
            (x - middle.0).abs() < 1.0 && (y - middle.1).abs() < 1.0,
            "badge {} in its cell's middle: {:?} against {middle:?}",
            badge.number,
            badge.frame.centre()
        );
    }
}

#[test]
fn a_control_gets_its_number_at_its_corner_inside_the_display() {
    let marks = Marks {
        tags: vec![
            tag(7, 300.0, 400.0, 90.0, 30.0),
            tag(12, 0.0, 0.0, 40.0, 20.0),
        ],
        ring: None,
    };
    let plans = plan(&marks, &displays());
    let main = &plans[0];
    assert!(main.cells.is_empty(), "a control is not a grid cell");
    let seven = main.badges.iter().find(|b| b.number == 7).expect("badge 7");
    assert!(!seven.cell);
    assert!(
        seven.frame.holds((300.0, 400.0))
            || seven.frame.overlap(&Frame::new(300.0, 400.0, 90.0, 30.0)) > 0.0,
        "at its top left corner: {:?}",
        seven.frame
    );
    assert!(seven.frame.x < 300.0 + 10.0 && seven.frame.y < 400.0 + 10.0);
    let twelve = main
        .badges
        .iter()
        .find(|b| b.number == 12)
        .expect("badge 12");
    assert!(
        inside(&twelve.frame, &displays()[0]),
        "kept on the display: {:?}",
        twelve.frame
    );
    assert!(
        twelve.frame.width > seven.frame.width,
        "two digits take more room"
    );
}

#[test]
fn the_ring_goes_round_the_frame_with_its_caption_below() {
    let target = Frame::new(700.0, 300.0, 80.0, 28.0);
    let marks = Marks {
        tags: Vec::new(),
        ring: Some(Ring {
            frame: target,
            caption: Some("저장 버튼은 여기 있어요".to_owned()),
        }),
    };
    let plans = plan(&marks, &displays());
    assert_eq!(plans.len(), 1);
    let ringed = plans[0].ring.as_ref().expect("a ring");
    assert!(ringed.ring.x < target.x && ringed.ring.right() > target.right());
    assert!(ringed.ring.y < target.y && ringed.ring.bottom() > target.bottom());
    let (words, caption) = ringed.caption.as_ref().expect("a caption");
    assert_eq!(words, "저장 버튼은 여기 있어요");
    assert!(
        caption.y >= ringed.ring.bottom(),
        "below the ring: {caption:?}"
    );
    let (cx, _) = caption.centre();
    assert!(
        (cx - target.centre().0).abs() < 1.0,
        "centred under it: {caption:?}"
    );
}

#[test]
fn the_caption_goes_above_when_there_is_no_room_below() {
    // On the side display, against its bottom edge (-120 + 1080 = 960) and its right edge.
    let target = Frame::new(3300.0, 920.0, 50.0, 30.0);
    let marks = Marks {
        tags: Vec::new(),
        ring: Some(Ring {
            frame: target,
            caption: Some("Here is the button you asked about".to_owned()),
        }),
    };
    let plans = plan(&marks, &displays());
    assert_eq!(plans.len(), 1);
    assert_eq!(plans[0].display, 1, "the display it is on");
    let ringed = plans[0].ring.as_ref().expect("a ring");
    let (_, caption) = ringed.caption.as_ref().expect("a caption");
    assert!(
        caption.bottom() <= ringed.ring.y,
        "above the ring: {caption:?} {ringed:?}"
    );
    assert!(
        inside(caption, &displays()[1]),
        "kept on the display: {caption:?}"
    );
}

#[test]
fn a_long_caption_is_cut_to_one_line() {
    let long = format!("first line {}\nsecond line", "word ".repeat(40));
    let marks = Marks {
        tags: Vec::new(),
        ring: Some(Ring {
            frame: Frame::new(100.0, 100.0, 40.0, 40.0),
            caption: Some(long),
        }),
    };
    let plans = plan(&marks, &displays());
    let ringed = plans[0].ring.as_ref().expect("a ring");
    let (words, caption) = ringed.caption.as_ref().expect("a caption");
    assert!(!words.contains('\n'), "one line: {words:?}");
    assert!(words.starts_with("first line"));
    assert!(
        words.chars().count() <= 80,
        "at most 80 characters: {}",
        words.chars().count()
    );
    assert!(
        caption.width <= 400.0,
        "a caption box of bounded width: {caption:?}"
    );
    assert!(caption.height <= 40.0, "one line high: {caption:?}");
}

#[test]
fn an_empty_caption_draws_no_box() {
    let marks = Marks {
        tags: Vec::new(),
        ring: Some(Ring {
            frame: Frame::new(100.0, 100.0, 40.0, 40.0),
            caption: Some("  \n ".to_owned()),
        }),
    };
    let plans = plan(&marks, &displays());
    assert!(plans[0].ring.as_ref().expect("a ring").caption.is_none());
}
