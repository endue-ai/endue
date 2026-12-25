//! A frame states its size in 64 bits and a texture has 32: one that says more than a texture can
//! be is refused, and is never taken for what is left of its size when it is cut to 32 (#920).

mod support;

use desk_compositor::headless::upload_rgba;
use desk_compositor::{AttachError, Compositor, Frames, Source, TextureId};
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfaceReleaseWhen, SurfaceTexture, SurfaceTextureHandle,
};
use support::{FORMAT, gpu};

const SIZE: (u32, u32) = (64, 32);
const SURFACE: TextureId = TextureId(7);
/// What a 64-bit number cut to 32 loses.
const LOST: u64 = 1 << 32;

fn attach(frame: u64, (width, height): (u64, u64), generation: u64) -> SurfaceAttach {
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: "s-1".into(),
        frame,
        texture: SurfaceTexture {
            id: 3,
            generation,
            width,
            height,
            format: SurfaceFormat::Rgba8,
            handle: SurfaceTextureHandle::SurfaceIoSurface(SurfaceIoSurfaceHandle {
                kind: SurfaceIoSurfaceHandleKind::Iosurface,
                id: 3,
                port_index: None,
            }),
        },
        damage: vec![],
        release: SurfaceReleaseWhen::WhenReplaced,
        fence_fd_index: None,
    }
}

#[test]
fn a_frame_whose_size_does_not_fit_32_bits_is_refused_and_the_last_frame_stays() {
    let Some(gpu) = gpu("attach_sizes") else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let mut frames = Frames::new();
    let pixels = [255, 0, 0, 255].repeat((SIZE.0 * SIZE.1) as usize);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &pixels);
    let (w, h) = (u64::from(SIZE.0), u64::from(SIZE.1));
    frames
        .attach(
            &mut compositor,
            SURFACE,
            &attach(1, (w, h), 1),
            Source::Imported(&texture),
        )
        .expect("a frame of its texture's size");

    for (frame, size) in [(2, (w + LOST, h)), (3, (w, h + LOST))] {
        let refused = frames.attach(
            &mut compositor,
            SURFACE,
            &attach(frame, size, 2),
            Source::Imported(&texture),
        );
        assert!(
            matches!(refused, Err(AttachError::Mismatch(_))),
            "{size:?}: {refused:?}"
        );
        assert_eq!(frames.size(SURFACE), Some(SIZE), "the frame it had stays");
    }

    // The next one releases the first: neither refused frame took its place.
    let next = frames
        .attach(
            &mut compositor,
            SURFACE,
            &attach(4, (w, h), 1),
            Source::Imported(&texture),
        )
        .expect("a frame of its texture's size");
    assert_eq!(next.released, vec![1]);
}
