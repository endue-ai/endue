//! The glyph atlas as properties (#928, proptest), on a real adapter: whatever glyphs a run of
//! frames uses, its pages growing and letting others go, no two share a texel and each is there
//! until its frame is drawn. The seed is fixed (`PROPTEST_RNG_SEED` picks another; `PROPTEST_CASES`
//! runs more), and failures are not written back into the tree.

use std::cell::Cell;
use std::sync::OnceLock;

use cosmic_text::{CacheKey, SwashContent, SwashImage};
use proptest::prelude::*;
use proptest::test_runner::{RngSeed, TestCaseError, TestRunner};

use super::tests::key;
use super::{Atlas, Kind, Page, Slot, bytes};
use crate::headless::{Headless, headless_device};

const SEED: u64 = 0x0928_c0de_5eed;

fn config() -> ProptestConfig {
    let default = ProptestConfig::default();
    let rng_seed = if std::env::var_os("PROPTEST_RNG_SEED").is_some() {
        default.rng_seed
    } else {
        RngSeed::Fixed(SEED)
    };
    let cases = if std::env::var_os("PROPTEST_CASES").is_some() {
        default.cases
    } else {
        32
    };
    ProptestConfig {
        cases,
        failure_persistence: None,
        rng_seed,
        ..default
    }
}

/// The device the properties share, or `None` with the reason printed where there is no adapter.
fn gpu() -> Option<&'static Headless> {
    static GPU: OnceLock<Option<Headless>> = OnceLock::new();
    let made = GPU.get_or_init(|| match headless_device() {
        Ok(gpu) => Some(gpu),
        Err(why) if std::env::var_os("DESK_COMPOSITOR_REQUIRE_GPU").is_some() => {
            panic!("{why} (DESK_COMPOSITOR_REQUIRE_GPU is set)")
        }
        Err(why) => {
            eprintln!("atlas_properties: skipped, {why}");
            None
        }
    });
    made.as_ref()
}

/// A glyph's size, nothing to draw among them, and whether it has colours.
type Glyph = (u32, u32, bool);

/// What a run draws: its glyphs, how large its pages may be, and which glyphs each frame uses, by
/// their place in the list and round it. Some frames are the first in new fonts.
#[derive(Clone, Debug)]
struct Run {
    glyphs: Vec<Glyph>,
    max_side: u32,
    frames: Vec<(bool, Vec<u16>)>,
}

fn runs() -> impl Strategy<Value = Run> {
    let glyphs = prop::collection::vec((0u32..160, 0u32..160, any::<bool>()), 1..64);
    let max_side = prop::sample::select(vec![256u32, 1024]);
    let used = prop::collection::vec(0u16..64, 1..48);
    let frames = prop::collection::vec((prop::bool::weighted(0.1), used), 1..8);
    (glyphs, max_side, frames).prop_map(|(glyphs, max_side, frames)| Run {
        glyphs,
        max_side,
        frames,
    })
}

/// A glyph a frame uses, and where the atlas said it is.
struct Used {
    key: CacheKey,
    image: SwashImage,
    slot: Slot,
}

/// How often the atlas grew, and how often it let glyphs go.
#[derive(Default)]
struct Seen {
    grown: Cell<usize>,
    evicted: Cell<usize>,
}

/// Glyph `n`, its texels unlike those of the others.
fn image(n: u16, (w, h, colour): Glyph) -> SwashImage {
    let (content, kind) = if colour {
        (SwashContent::Color, Kind::Color)
    } else {
        (SwashContent::Mask, Kind::Mask)
    };
    let mut image = SwashImage::new();
    image.content = content;
    (image.placement.width, image.placement.height) = (w, h);
    let texels = (1..=255).cycle().skip(n.into());
    image.data = texels.take(long(w * h * bytes(kind))).collect();
    image
}

/// Use the glyphs of `run`'s frames, and `check` each frame before it would be drawn.
fn draw(
    gpu: &Headless,
    run: &Run,
    seen: &Seen,
    check: impl Fn(&Atlas, &[Used]) -> Result<(), TestCaseError>,
) -> Result<(), TestCaseError> {
    let mut atlas = Atlas::up_to(&gpu.device, run.max_side);
    for (frame, (new_fonts, picks)) in (1..).zip(&run.frames) {
        if *new_fonts {
            atlas.clear();
        }
        let mut used: Vec<Used> = Vec::new();
        for pick in picks {
            let n = pick % u16::try_from(run.glyphs.len()).unwrap();
            let glyph = run.glyphs[usize::from(n)];
            let (key, image) = (key(n), image(n, glyph));
            let (generation, held) = (atlas.generation, atlas.len());
            let slot = atlas
                .get(&key, frame)
                .or_else(|| atlas.insert(&gpu.device, &gpu.queue, key, Some(&image), frame));
            seen.grown
                .update(|n| n + usize::from(atlas.generation > generation));
            seen.evicted.update(|n| n + usize::from(atlas.len() < held));
            match slot {
                Some(slot) => used.push(Used { key, image, slot }),
                // Only a frame that takes the page itself leaves a glyph no room.
                None => prop_assert!(!used.is_empty(), "no room for {glyph:?}"),
            }
        }
        check(&atlas, &used)?;
    }
    Ok(())
}

/// Hold `check` for the frames of any run; the runs make the atlas grow and evict.
fn hold(gpu: &Headless, check: impl Fn(&Atlas, &[Used]) -> Result<(), TestCaseError>) {
    let seen = Seen::default();
    let mut runner = TestRunner::new(config());
    if let Err(failed) = runner.run(&runs(), |run| draw(gpu, &run, &seen, &check)) {
        panic!("{failed}\n{runner}");
    }
    let (grown, evicted) = (seen.grown.get(), seen.evicted.get());
    assert!(
        grown > 0 && evicted > 0,
        "grew {grown} times, evicted {evicted} times"
    );
}

/// The texels of `page`, row by row: any of a run's is as wide as a copy's rows must be.
fn rows(gpu: &Headless, page: &Page, kind: Kind) -> Vec<Vec<u8>> {
    let (side, across) = (page.side(), page.side() * bytes(kind));
    let buffer = gpu.device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("atlas readback"),
        size: u64::from(across * side),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    let layout = wgpu::TexelCopyBufferLayout {
        offset: 0,
        bytes_per_row: Some(across),
        rows_per_image: None,
    };
    encoder.copy_texture_to_buffer(
        page.texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout,
        },
        page.texture.size(),
    );
    gpu.queue.submit([encoder.finish()]);
    buffer.map_async(wgpu::MapMode::Read, .., |_| {});
    (gpu.device.poll(wgpu::PollType::wait_indefinitely())).expect("the copy");
    let data = buffer.get_mapped_range(..).expect("the copy");
    data.chunks(long(across)).map(<[u8]>::to_vec).collect()
}

fn long(texels: u32) -> usize {
    usize::try_from(texels).unwrap()
}

/// With the texel of space each has all around.
#[test]
fn no_two_glyphs_texels_overlap() {
    let Some(gpu) = gpu() else { return };
    hold(gpu, |atlas, _| {
        let held = atlas.glyphs.values().filter(|e| e.alloc.is_some());
        let slots: Vec<Slot> = held.map(|e| e.slot).collect();
        for (i, a) in slots.iter().enumerate() {
            let ([x, y, w, h], side) = (a.texels, atlas.page(a.kind).side());
            let inside = x > 0 && y > 0 && x + w < side && y + h < side;
            prop_assert!(inside, "{a:?} is on a page of {side}");
            for b in slots[..i].iter().filter(|b| b.kind == a.kind) {
                let [bx, by, bw, bh] = b.texels;
                let beside = x + w + 1 < bx || bx + bw + 1 < x;
                let above = y + h + 1 < by || by + bh + 1 < y;
                prop_assert!(beside || above, "{a:?} and {b:?}");
            }
        }
        Ok(())
    });
}

#[test]
fn every_glyph_a_frame_used_is_there_when_it_is_drawn() {
    let Some(gpu) = gpu() else { return };
    hold(gpu, |atlas, used| {
        for kind in [Kind::Mask, Kind::Color] {
            let rows = rows(gpu, atlas.page(kind), kind);
            for Used { key, image, slot } in used.iter().filter(|u| u.slot.kind == kind) {
                let now = atlas.glyphs.get(key).map(|e| e.slot.texels);
                prop_assert_eq!(now, Some(slot.texels));
                let [x, y, w, h] = slot.texels.map(long);
                let bytes = long(bytes(kind));
                let there = rows[y..y + h]
                    .iter()
                    .flat_map(|row| &row[x * bytes..(x + w) * bytes]);
                prop_assert!(there.eq(&image.data), "{slot:?} has other texels");
            }
        }
        Ok(())
    });
}
