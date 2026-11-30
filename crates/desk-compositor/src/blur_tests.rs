use super::*;
use glam::Vec3;

fn blur(radius: f32, shown: Rect) -> Option<Blur> {
    Blur::new(radius, &Mat4::IDENTITY, shown)
}

const BOX: Rect = Rect {
    x: 100.0,
    y: 60.0,
    width: 301.0,
    height: 201.0,
};

/// The variance the steps give together along one axis, in pixels: the sum of each one's.
fn variance(blur: &Blur) -> f32 {
    let texel = |halves: u32| (1u64 << (2 * halves)) as f32;
    let down: f32 = (0..blur.halves).map(|half| texel(half) / 4.0).sum();
    let up: f32 = (1..=blur.halves).map(|half| texel(half) * 3.0 / 16.0).sum();
    down + blur.sigma * blur.sigma * texel(blur.halves) + up
}

#[test]
fn its_steps_add_up_to_the_radius() {
    let mut halves = 0;
    for tenths in 3..1200 {
        let radius = tenths as f32 / 10.0;
        let made = blur(radius, BOX).unwrap();
        let off = (variance(&made).sqrt() - radius).abs();
        assert!(off < 1e-3 * radius, "{radius}: {off}");
        assert!(made.halves >= halves, "{radius}: never fewer for more");
        halves = made.halves;
        let enough = made.sigma >= LEAST || made.halves == 0;
        assert!(enough, "{radius}: {}", made.sigma);
        // Once more would be too few.
        assert!((made.sigma * made.sigma - 1.0) / 4.0 < LEAST * LEAST);
        assert!((3.0 * made.sigma).ceil() as usize <= 2 * TAPS, "{radius}");
    }
    assert!(halves >= 4, "{halves}");
}

#[test]
fn one_that_is_not_seen_is_none_and_one_that_is_huge_is_the_largest() {
    for radius in [0.0, 0.24, -5.0, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
        assert_eq!(blur(radius, BOX), None, "{radius}");
    }
    assert!(blur(SEEN, BOX).is_some());
    assert_eq!(blur(1e9, BOX), blur(MOST, BOX));
    // Its radius is the node's, at its scale on the screen: the sides' mean.
    let scaled = Mat4::from_scale(Vec3::new(4.0, 1.0, 1.0));
    assert_eq!(Blur::new(5.0, &scaled, BOX), blur(10.0, BOX));
    let turned = Mat4::from_rotation_z(0.7) * Mat4::from_scale(Vec3::splat(3.0));
    let made = Blur::new(5.0, &turned, BOX).unwrap();
    assert!((variance(&made).sqrt() - 15.0).abs() < 0.02);
    assert_eq!(Blur::new(5.0, &Mat4::ZERO, BOX), None);
}

#[test]
fn its_area_is_on_the_frames_own_grid_and_has_room_for_what_it_reads() {
    for radius in [0.5, 3.0, 9.0, 20.0, 48.0] {
        let made = blur(radius, BOX).unwrap();
        let texel = (1 << made.halves) as f32;
        let room = 3.0 * made.sigma * texel;
        let (min, max) = (made.area.min(), made.area.max());
        for side in [min.x, min.y, max.x, max.y] {
            assert_eq!(side % texel, 0.0, "{radius}: {:?}", made.area);
        }
        assert!((BOX.min() - min).max_element() < room + 4.0 * texel);
        // The texels its first and last pixel need, step by step: each step up reads the two
        // around where it is, the Gaussian reaches further, and each half is of two.
        let reach = (3.0 * made.sigma).ceil();
        let up = |at: f32| (at + 0.5) / 2.0 - 0.5;
        let (mut first, mut last) = (BOX.min(), BOX.max() - 1.0);
        for _ in 0..made.halves {
            first = Vec2::new(up(first.x), up(first.y)).floor();
            last = Vec2::new(up(last.x), up(last.y)).ceil();
        }
        let (first, last) = ((first - reach) * texel, (last + reach + 1.0) * texel);
        assert!(first.cmpge(min).all(), "{radius}: {first} {min}");
        assert!(last.cmple(max).all(), "{radius}: {last} {max}");
        assert_eq!(made.shown, BOX);
        // Moved by whole texels, it moves with them, so its halves meet where they did.
        let moved = blur(radius, BOX.translate(Vec2::new(texel, -texel))).unwrap();
        assert_eq!(moved.area.min() - min, Vec2::new(texel, -texel));
    }
}

#[test]
fn each_step_reads_what_the_one_before_it_drew() {
    let drawn = Rect::new(10.0, 20.0, 600.0, 400.0);
    for radius in [0.5, 3.0, 9.0, 20.0, 48.0, 120.0] {
        let made = blur(radius, BOX).unwrap();
        let (steps, targets) = (made.steps(drawn), made.targets());
        let halves = made.halves as usize;
        let count = if halves == 0 { 2 } else { 2 * halves + 1 };
        assert_eq!(steps.len(), count, "{radius}");
        assert_eq!(targets.len(), halves.max(1) + 1, "{radius}");
        assert_eq!(steps[0].from, From::Drawn);
        let mut last = None;
        for step in &steps {
            assert_eq!(targets[step.into], step.size, "{radius}: {step:?}");
            if let From::Own(number) = step.from {
                assert_eq!(Some(number), last, "{radius}: {step:?}");
                assert_ne!(number, step.into, "{radius}: it would read itself");
            }
            last = Some(step.into);
        }
        assert_eq!(last, Some(made.result().0), "{radius}");
        let size = made.size(u32::from(halves > 0));
        assert_eq!(targets[made.result().0], size, "{radius}");
        assert_eq!(made.result().1, if halves == 0 { 1.0 } else { 0.5 });
        // The first reads where its area is in what is drawn, and nowhere else in its target.
        let first = made.area.min() - drawn.min();
        assert_eq!(steps[0].pass.from[..2], [first.x, first.y]);
        assert_eq!(steps[0].pass.inside, [0.5, 0.5, 599.5, 399.5]);
    }
}

#[test]
fn a_gaussians_weights_add_up_to_one() {
    for sigma in [0.25, 0.5, 1.0, 1.4, 2.0, 2.9, 4.1] {
        let whole = Pass::scaled(Vec2::ZERO, 1.0, BOX);
        let pass = whole.blurred(Vec2::Y, sigma);
        let count = pass.along[2] as usize;
        let sides: f32 = pass.taps[..count].iter().map(|tap| tap[1]).sum();
        assert!((pass.along[3] + 2.0 * sides - 1.0).abs() < 1e-5, "{sigma}");
        assert!(pass.taps[count..].iter().all(|tap| tap[1] == 0.0));
        // Each is between two texels that no other reads, the last one perhaps on one.
        for (n, tap) in pass.taps[..count].iter().enumerate() {
            let near = (2 * n + 1) as f32;
            assert!((near..near + 1.0).contains(&tap[0]), "{sigma}: {tap:?}");
        }
        assert_eq!(pass.along[..2], [0.0, 1.0]);
    }
    assert_eq!(size_of::<Pass>() as u64, crate::pipelines::ITEM_SIZE);
}
