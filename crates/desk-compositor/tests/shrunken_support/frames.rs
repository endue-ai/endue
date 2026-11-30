//! Frames a surface attaches, of pixels that differ everywhere.

use desk_compositor::headless::{Headless, upload_rgba};
use desk_compositor::{Compositor, Frames, Source, TextureId};
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfacePixelRect, SurfaceReleaseWhen, SurfaceTexture,
    SurfaceTextureHandle,
};

/// Opaque pixels, no two frames' alike.
pub fn noise((w, h): (u32, u32), frame: u32) -> Vec<u8> {
    let mut state = frame.wrapping_mul(0x9e37_79b9) | 1;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        (state >> 8) as u8
    };
    (0..w * h)
        .flat_map(|_| [next(), next(), next(), 255])
        .collect()
}

/// `pixels` over `onto` in `area`, its x, y, width and height.
pub fn paint(onto: &mut [u8], pixels: &[u8], (w, _): (u32, u32), [x, y, aw, ah]: [u32; 4]) {
    for row in y..y + ah {
        let from = ((row * w + x) * 4) as usize;
        let to = from + (aw * 4) as usize;
        onto[from..to].copy_from_slice(&pixels[from..to]);
    }
}

/// A surface whose frames `frames` takes.
pub struct Attached<'a> {
    pub gpu: &'a Headless,
    pub compositor: &'a mut Compositor,
    pub frames: &'a mut Frames,
    pub id: TextureId,
}

impl Attached<'_> {
    /// Take frame `n`, `pixels`, which changed in `area`; its texture.
    pub fn attach(
        &mut self,
        n: u64,
        size: (u32, u32),
        pixels: &[u8],
        [x, y, width, height]: [u32; 4],
        release: SurfaceReleaseWhen,
    ) -> wgpu::Texture {
        let texture = upload_rgba(&self.gpu.device, &self.gpu.queue, size, pixels);
        let attach = SurfaceAttach {
            r#type: SurfaceAttachType::Attach,
            surface: "s-1".into(),
            frame: n,
            texture: SurfaceTexture {
                id: n,
                generation: 1,
                width: u64::from(size.0),
                height: u64::from(size.1),
                format: SurfaceFormat::Rgba8,
                handle: SurfaceTextureHandle::SurfaceIoSurface(SurfaceIoSurfaceHandle {
                    kind: SurfaceIoSurfaceHandleKind::Iosurface,
                    id: n,
                    port_index: None,
                }),
            },
            damage: vec![SurfacePixelRect {
                x: x.into(),
                y: y.into(),
                width: width.into(),
                height: height.into(),
            }],
            release,
            fence_fd_index: None,
        };
        let source = Source::Imported(&texture);
        (self.frames)
            .attach(self.compositor, self.id, &attach, source)
            .expect("the frame is taken");
        texture
    }
}
