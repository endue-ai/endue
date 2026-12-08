//! The texture import entry (#52): a frame a surface attached (`specs/surface/v0` `attach`) becomes
//! the texture its surface nodes sample. The compositor knows surfaces, not engines: a web surface's
//! host and a native app attach frames the same way.
//!
//! - `after-copy` (an engine's paint callback, whose texture is valid only until it returns): the
//!   damage is copied into a texture of the surface's own, kept across frames, and the GPU copy is
//!   waited for before `attach` returns, so the producer may reuse its texture at once. A first frame,
//!   one of a new size or format, or one that does not follow the last one taken by its number is
//!   copied whole: the damage is what changed since the frame before. [`Frames::submit`] takes a
//!   frame without the wait, which [`Submitted::wait`] makes without the compositor: the GPU makes
//!   the copy before it draws anything submitted later, so a frame composed in between has it
//!   (ADR 0416).
//! - `when-replaced` (zero-copy): the attached texture itself is sampled until a later frame replaces
//!   it, and the replaced frame is released then.
//!
//! The texture reaches this device in one of two ways ([`Source`]): the compositor imports the handle
//! the attach names (an IOSurface by its id in the same process, macOS), once per texture id and
//! generation; or the host imported it already on this device with the engine's own importer.
//!
//! A frame the GPU refuses is refused whole (ADR 0415): what it made is checked before any of it
//! takes the place of what the surface's nodes sample, so they go on sampling that. The next frame
//! taken does not follow the last one taken, nor does it after a frame its host could not hand over.

use std::collections::HashMap;
use std::fmt;

use desk_surface::generated::{
    SurfaceAttach, SurfaceFormat, SurfaceReleaseWhen, SurfaceTexture, SurfaceTextureHandle,
};

use crate::compositor::{Compositor, Registered};
use crate::convert::texture_size;
use crate::faults::{self, Fault};
use crate::types::{Rect, TextureId};

mod copy;
#[cfg(target_os = "macos")]
pub mod iosurface;

use copy::{bounds, clamp, copy, own_texture, whole};

/// Where the texture of an attached frame comes from.
pub enum Source<'a> {
    /// Import the handle the attach names. Supported for `iosurface` handles in the same process on
    /// macOS; other handles need the host's import ([`Source::Imported`]) until #61.
    Handle,
    /// The host imported the handle on this compositor's device already; it matches the attach's
    /// size and format.
    Imported(&'a wgpu::Texture),
}

/// What one [`Frames::attach`] did.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Attached {
    /// Frames the surface may write again now, in frame order: the protocol's `release`s.
    pub released: Vec<u64>,
    /// Texture pixels copied into the surface's own texture (`after-copy`); 0 when sampled as is.
    pub copied_px: u64,
    /// The size of the texture the surface's nodes sample now.
    pub size: (u32, u32),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AttachError {
    /// The attach's texture does not match the texture that holds it (size or format).
    Mismatch(String),
    /// This compositor cannot import that kind of handle.
    Unsupported(&'static str),
    /// The OS refused the handle (gone, or from a process this one cannot read).
    Import(String),
    /// The GPU refused the frame: what was to hold it, or the copy.
    Gpu(Fault),
    /// The copy did not finish, its device being lost. The frame was taken all the same, and
    /// `released` is what [`Attached::released`] would be: the GPU reads none of them any more.
    Wait { why: String, released: Vec<u64> },
}

impl fmt::Display for AttachError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AttachError::Mismatch(why) => write!(f, "the frame does not match its texture: {why}"),
            AttachError::Unsupported(what) => write!(f, "cannot import {what}"),
            AttachError::Import(why) => write!(f, "the texture did not import: {why}"),
            AttachError::Gpu(fault) => write!(f, "the GPU refused the frame: {fault}"),
            AttachError::Wait { why, .. } => write!(f, "the copy did not finish: {why}"),
        }
    }
}

impl std::error::Error for AttachError {}

/// One surface's frames: its own texture for copies, its imports, the frame it samples.
#[derive(Default)]
struct Held {
    own: Option<wgpu::Texture>,
    /// The number of the last frame taken.
    last: Option<u64>,
    /// Imported textures by the producer's texture id and generation.
    imports: HashMap<(u64, u64), wgpu::Texture>,
    /// The `when-replaced` frame on screen, released when the next one comes.
    sampled: Option<u64>,
    /// Of the texture its nodes sample, once a frame came.
    size: Option<(u32, u32)>,
}

/// What an attach made, in the place of nothing yet.
struct Taken {
    /// The texture the handle named, imported just now or before.
    import: Option<wgpu::Texture>,
    /// What the surface's nodes sample from now on: its own texture, or the attached one.
    shown: wgpu::Texture,
    /// `shown` ready to be drawn, when it is not what they sample already.
    drawable: Option<Registered>,
    copied_px: u64,
    /// Where `shown` changed, when only a part of it did.
    part: Option<Rect>,
    /// The copy, when there was something to copy.
    copy: Option<faults::Given>,
}

/// A frame taken whose copy the GPU still has to make ([`Frames::submit`]). It is drawn already.
#[must_use = "the producer may write its texture again only once the copy is waited for"]
pub struct Submitted {
    attached: Attached,
    /// The copy, when there is one to wait for.
    copy: Option<faults::Given>,
}

impl Submitted {
    /// Wait for the copy. The producer may write its texture again from then on, as it may the
    /// frames this answers are released.
    pub fn wait(self) -> Result<Attached, AttachError> {
        match self.copy.map(faults::Given::wait) {
            None | Some(Ok(())) => Ok(self.attached),
            Some(Err(why)) => Err(AttachError::Wait {
                why,
                released: self.attached.released,
            }),
        }
    }
}

/// The frames every surface attached, beside the [`Compositor`] that draws them.
pub struct Frames {
    held: HashMap<TextureId, Held>,
    copy_whole: bool,
}

impl Default for Frames {
    fn default() -> Self {
        Self {
            held: HashMap::new(),
            copy_whole: std::env::var_os("DESK_COPY_WHOLE").is_some(),
        }
    }
}

/// The wgpu format of a protocol format.
pub fn wgpu_format(format: SurfaceFormat) -> wgpu::TextureFormat {
    match format {
        SurfaceFormat::Bgra8 => wgpu::TextureFormat::Bgra8Unorm,
        SurfaceFormat::Rgba8 => wgpu::TextureFormat::Rgba8Unorm,
    }
}

/// The size of an attach's `texture`: refused where no texture is that large.
pub fn size_of(texture: &SurfaceTexture) -> Result<(u32, u32), AttachError> {
    let (width, height) = (texture.width, texture.height);
    texture_size(width, height)
        .ok_or_else(|| AttachError::Mismatch(format!("no texture is {width}x{height}")))
}

impl Frames {
    pub fn new() -> Frames {
        Frames::default()
    }

    /// Take the frame `attach` describes for the surface drawn as `id`, from `source`, and wait for
    /// its copy. For a caller no one else waits for: one that holds a lock others need takes the two
    /// steps apart.
    pub fn attach(
        &mut self,
        compositor: &mut Compositor,
        id: TextureId,
        attach: &SurfaceAttach,
        source: Source<'_>,
    ) -> Result<Attached, AttachError> {
        self.submit(compositor, id, attach, source)?.wait()
    }

    /// Take the frame `attach` describes as [`Frames::attach`] does, its copy given to the GPU and
    /// not waited for. `source` is the producer's until the wait ends.
    pub fn submit(
        &mut self,
        compositor: &mut Compositor,
        id: TextureId,
        attach: &SurfaceAttach,
        source: Source<'_>,
    ) -> Result<Submitted, AttachError> {
        let texture = &attach.texture;
        let size = size_of(texture)?;
        let format = wgpu_format(texture.format);
        let held = self.held.entry(id).or_default();
        // Imports belong to one generation of one texture id: a resize makes a new generation.
        held.imports
            .retain(|(tid, generation), _| *tid != texture.id || *generation == texture.generation);
        let key = (texture.id, texture.generation);
        let copies = attach.release == SurfaceReleaseWhen::AfterCopy;
        let device = compositor.device();
        let taken = faults::scoped(device, || -> Result<Taken, AttachError> {
            let (source, import) = match source {
                Source::Imported(source) => (source.clone(), None),
                Source::Handle => {
                    let import = match held.imports.get(&key) {
                        Some(known) => known.clone(),
                        None => import(device, &texture.handle, size, format)?,
                    };
                    (import.clone(), Some(import))
                }
            };
            matches(&source, size, format)?;
            let own = (copies.then_some(held.own.as_ref()).flatten())
                .filter(|own| (own.width(), own.height()) == size && own.format() == format);
            let follows = held.last.is_some_and(|last| attach.frame == last + 1);
            let (shown, part, (copied_px, copy)) = match (copies, own) {
                (false, _) => (source, None, (0, None)),
                (true, Some(own)) => {
                    let damage = if follows && !self.copy_whole {
                        clamp(&attach.damage, size)
                    } else {
                        vec![whole(size)]
                    };
                    let copied = copy(compositor, &source, own, &damage);
                    (own.clone(), bounds(&damage), copied)
                }
                (true, None) => {
                    let own = own_texture(device, size, format);
                    let copied = copy(compositor, &source, &own, &[whole(size)]);
                    (own, None, copied)
                }
            };
            let drawable = (!compositor.draws(id, &shown)).then(|| compositor.drawable(&shown));
            Ok(Taken {
                import,
                shown,
                drawable,
                copied_px,
                part,
                copy,
            })
        })
        .map_err(AttachError::Gpu)??;
        if let Some(import) = taken.import {
            held.imports.insert(key, import);
        }
        let mut released = Vec::new();
        if copies {
            held.own = Some(taken.shown);
            released.extend(held.sampled.take());
            released.push(attach.frame);
        } else {
            held.own = None;
            released.extend(held.sampled.replace(attach.frame));
        }
        held.last = Some(attach.frame);
        held.size = Some(size);
        match taken.drawable {
            Some(drawable) => compositor.register(id, drawable),
            None => compositor.repainted(id, taken.part),
        }
        Ok(Submitted {
            attached: Attached {
                released,
                copied_px: taken.copied_px,
                size,
            },
            copy: taken.copy,
        })
    }

    /// The device went, and everything on it with it (see [`Compositor::remake`]): no surface has a
    /// picture until its next frame, which is taken whole. A `when-replaced` frame's number stays:
    /// its release comes with that next frame, and the app may draw in its buffer again.
    pub fn clear(&mut self) {
        for held in self.held.values_mut() {
            *held = Held {
                sampled: held.sampled,
                ..Held::default()
            };
        }
    }

    /// The surface's process ended (it sleeps or died): its imports go, its last frame stays drawn.
    /// A sampled `when-replaced` frame stays too; its release never comes (`lifecycle.md`).
    pub fn ended(&mut self, id: TextureId) {
        if let Some(held) = self.held.get_mut(&id) {
            held.imports.clear();
            held.sampled = None;
        }
    }

    /// The surface is destroyed: everything of it goes, and its nodes stop drawing.
    pub fn destroy(&mut self, compositor: &mut Compositor, id: TextureId) {
        self.held.remove(&id);
        compositor.remove_texture(id);
    }

    /// The size of the texture `id`'s nodes sample, once a frame came.
    pub fn size(&self, id: TextureId) -> Option<(u32, u32)> {
        self.held.get(&id)?.size
    }

    /// How many textures of `id` are imported (one per texture id and generation in use).
    pub fn imports(&self, id: TextureId) -> usize {
        self.held.get(&id).map_or(0, |held| held.imports.len())
    }
}

/// Whether `source` is the texture the attach describes.
fn matches(
    source: &wgpu::Texture,
    size: (u32, u32),
    format: wgpu::TextureFormat,
) -> Result<(), AttachError> {
    if (source.width(), source.height()) == size && source.format() == format {
        return Ok(());
    }
    Err(AttachError::Mismatch(format!(
        "{}x{} {:?} attached, {}x{} {:?} given",
        size.0,
        size.1,
        format,
        source.width(),
        source.height(),
        source.format()
    )))
}

/// Import `handle` on `device`, where this compositor can.
fn import(
    device: &wgpu::Device,
    handle: &SurfaceTextureHandle,
    size: (u32, u32),
    format: wgpu::TextureFormat,
) -> Result<wgpu::Texture, AttachError> {
    match handle {
        #[cfg(target_os = "macos")]
        SurfaceTextureHandle::SurfaceIoSurface(h) if h.port_index.is_none() => {
            iosurface::import_by_id(device, h.id, size, format)
        }
        SurfaceTextureHandle::SurfaceIoSurface(_) => {
            let _ = (device, size, format);
            Err(AttachError::Unsupported(
                "an IOSurface from another process or OS",
            ))
        }
        SurfaceTextureHandle::SurfaceD3d11(_) => Err(AttachError::Unsupported(
            "a D3D11 handle (the host imports it, #61)",
        )),
        SurfaceTextureHandle::SurfaceDmaBuf(_) => Err(AttachError::Unsupported(
            "a DMA-BUF (the host imports it, #61)",
        )),
    }
}
