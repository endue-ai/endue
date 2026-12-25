//! The release of attached frames as properties (#928, proptest), on a real adapter: whatever run
//! of frames its surfaces attach, refused ones among them, a frame is released once, by the call
//! that took it when that copied it, else by the one that took the next. The seed is fixed
//! (`PROPTEST_RNG_SEED` picks another; `PROPTEST_CASES` runs more), and failures are not written
//! back into the tree.

mod support;

use std::cell::RefCell;

use desk_compositor::headless::upload_rgba;
use desk_compositor::*;
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfacePixelRect, SurfaceReleaseWhen, SurfaceTexture,
    SurfaceTextureHandle,
};
use proptest::prelude::*;
use proptest::test_runner::{RngSeed, TestCaseError, TestRunner};
use support::{FORMAT, gpu};

const SEED: u64 = 0x0928_c0de_5eed;
const SURFACES: [TextureId; 2] = [TextureId(1), TextureId(2)];
const SIZES: [(u32, u32); 2] = [(32, 16), (16, 24)];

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
        48
    };
    ProptestConfig {
        cases,
        failure_persistence: None,
        rng_seed,
        ..default
    }
}

/// Why a frame is refused.
#[derive(Clone, Copy, Debug)]
enum Refusal {
    /// Its texture is of another size, or another format.
    Size,
    Format,
    /// No texture is that large.
    Large,
    /// Its handle is another process's.
    Handle,
}

#[derive(Clone, Debug)]
enum Step {
    Attach {
        surface: usize,
        copied: bool,
        size: usize,
        damage: Vec<[u64; 4]>,
        refused: Option<Refusal>,
    },
    /// The device went, with the frames on it.
    Clear,
}

fn steps() -> impl Strategy<Value = Vec<Step>> {
    let refused = prop::sample::select(vec![
        Refusal::Size,
        Refusal::Format,
        Refusal::Large,
        Refusal::Handle,
    ]);
    let damage = prop::collection::vec(prop::array::uniform4(0u64..48), 0..3);
    let refused = prop::option::weighted(0.25, refused);
    let frame = (
        0..SURFACES.len(),
        any::<bool>(),
        0..SIZES.len(),
        damage,
        refused,
    );
    let attach = frame.prop_map(|(surface, copied, size, damage, refused)| Step::Attach {
        surface,
        copied,
        size,
        damage,
        refused,
    });
    prop::collection::vec(prop_oneof![12 => attach, 1 => Just(Step::Clear)], 1..24)
}

/// A frame attached, and the frames that call released: `None` when it was refused.
#[derive(Debug)]
struct Frame {
    number: u64,
    surface: usize,
    copied: bool,
    released: Option<Vec<u64>>,
}

/// The attach of frame `number`, with what it is refused for.
fn attach(
    number: u64,
    copied: bool,
    size: usize,
    damage: &[[u64; 4]],
    refused: Option<Refusal>,
) -> SurfaceAttach {
    let (w, h) = SIZES[match refused {
        Some(Refusal::Size) => 1 - size,
        _ => size,
    }];
    let large = matches!(refused, Some(Refusal::Large));
    let other = matches!(refused, Some(Refusal::Format));
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: "s-1".into(),
        frame: number,
        texture: SurfaceTexture {
            id: 3,
            generation: 1,
            width: u64::from(w) + if large { 1 << 32 } else { 0 },
            height: h.into(),
            format: if other {
                SurfaceFormat::Bgra8
            } else {
                SurfaceFormat::Rgba8
            },
            handle: SurfaceTextureHandle::SurfaceIoSurface(SurfaceIoSurfaceHandle {
                kind: SurfaceIoSurfaceHandleKind::Iosurface,
                id: 3,
                port_index: Some(0),
            }),
        },
        damage: (damage.iter())
            .map(|&[x, y, width, height]| SurfacePixelRect {
                x,
                y,
                width,
                height,
            })
            .collect(),
        release: if copied {
            SurfaceReleaseWhen::AfterCopy
        } else {
            SurfaceReleaseWhen::WhenReplaced
        },
        fence_fd_index: None,
    }
}

/// Hold `check` for each frame of any run: the frames, and its place among them.
fn hold(test: &str, check: impl Fn(&[Frame], usize) -> Result<(), TestCaseError>) {
    let Some(gpu) = gpu(test) else { return };
    let compositor = RefCell::new(Compositor::new(&gpu.device, &gpu.queue, FORMAT));
    let textures = SIZES.map(|size| {
        let black = vec![0; (size.0 * size.1 * 4) as usize];
        upload_rgba(&gpu.device, &gpu.queue, size, &black)
    });
    let mut runner = TestRunner::new(config());
    let held = runner.run(&steps(), |steps| {
        let (mut compositor, mut frames) = (compositor.borrow_mut(), Frames::new());
        let mut all: Vec<Frame> = Vec::new();
        for (number, step) in (1..).zip(steps) {
            let Step::Attach {
                surface,
                copied,
                size,
                damage,
                refused,
            } = step
            else {
                frames.clear();
                continue;
            };
            let attach = attach(number, copied, size, &damage, refused);
            let source = match refused {
                Some(Refusal::Handle) => Source::Handle,
                _ => Source::Imported(&textures[size]),
            };
            let done = frames.attach(&mut compositor, SURFACES[surface], &attach, source);
            prop_assert_eq!(
                done.is_err(),
                refused.is_some(),
                "{:?}: {:?}",
                refused,
                done
            );
            let released = done.ok().map(|done| done.released);
            all.push(Frame {
                number,
                surface,
                copied,
                released,
            });
        }
        (0..all.len()).try_for_each(|n| check(&all, n))
    });
    if let Err(failed) = held {
        panic!("{failed}\n{runner}");
    }
}

/// The frames whose calls released frame `number`, as often as they did.
fn released_by(frames: &[Frame], number: u64) -> Vec<u64> {
    let calls = frames
        .iter()
        .flat_map(|f| f.released.iter().flatten().map(|r| (f.number, *r)));
    calls
        .filter(|(_, released)| *released == number)
        .map(|(by, _)| by)
        .collect()
}

#[test]
fn a_frame_sampled_until_replaced_is_released_once() {
    hold("a_frame_sampled_until_replaced", |frames, n| {
        let frame = &frames[n];
        if frame.copied {
            return Ok(());
        }
        // The next one its surface attached that was not refused.
        let mut later = frames[n + 1..]
            .iter()
            .filter(|f| f.surface == frame.surface);
        let next = later.find(|f| f.released.is_some()).map(|f| f.number);
        let by = next.filter(|_| frame.released.is_some());
        prop_assert_eq!(
            released_by(frames, frame.number),
            Vec::from_iter(by),
            "{:?}",
            frames
        );
        Ok(())
    });
}

#[test]
fn a_copied_frame_is_released_by_the_call_that_took_it() {
    hold("a_copied_frame", |frames, n| {
        let frame = &frames[n];
        if !frame.copied {
            return Ok(());
        }
        let by = frame.released.is_some().then_some(frame.number);
        prop_assert_eq!(
            released_by(frames, frame.number),
            Vec::from_iter(by),
            "{:?}",
            frames
        );
        Ok(())
    });
}
