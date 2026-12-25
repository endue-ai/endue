//! The glyph atlas the compositor manages: two textures, one of coverage masks (R8) and one of
//! colour glyphs (RGBA8, emoji), packed with etagere. A page grows (doubling, its glyphs copied
//! along) when a frame's glyphs do not fit; at the device's limit, or when the GPU refuses the larger
//! page (ADR 0415), glyphs the frame does not use are evicted first.

use cosmic_text::{CacheKey, SwashContent, SwashImage};
use etagere::{AllocId, BucketedAtlasAllocator, size2};
use std::collections::HashMap;
use std::io::Write;

use crate::faults;

/// The side a page starts at.
const START: u32 = 512;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    Mask = 0,
    Color = 1,
}

/// Where a glyph's bitmap is: its page, its texels, and how it sits on the glyph's origin.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Slot {
    pub kind: Kind,
    /// Texels in the page, `x y w h`; zero size for a glyph with nothing to draw (a space).
    pub texels: [u32; 4],
    /// From the glyph's origin to the bitmap's top-left, in raster pixels, y down.
    pub left: i32,
    pub top: i32,
}

struct Entry {
    slot: Slot,
    alloc: Option<AllocId>,
    used: u64,
}

pub(crate) struct Page {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    alloc: BucketedAtlasAllocator,
    format: wgpu::TextureFormat,
    /// It grows no further than this side.
    max_side: u32,
}

impl Page {
    fn new(device: &wgpu::Device, format: wgpu::TextureFormat, side: u32, max_side: u32) -> Page {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("desk-compositor glyphs"),
            size: wgpu::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_DST
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let alloc = BucketedAtlasAllocator::new(area(side, side));
        Page {
            texture,
            view,
            alloc,
            format,
            max_side,
        }
    }

    pub fn side(&self) -> u32 {
        self.texture.width()
    }

    /// A page twice the side holding the same texels at the same places.
    fn grown(&self, device: &wgpu::Device, queue: &wgpu::Queue) -> Page {
        let side = self.side() * 2;
        let mut next = Page::new(device, self.format, side, self.max_side);
        next.alloc = self.alloc.clone();
        next.alloc.grow(area(side, side));
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("desk-compositor glyphs grow"),
        });
        encoder.copy_texture_to_texture(
            self.texture.as_image_copy(),
            next.texture.as_image_copy(),
            self.texture.size(),
        );
        queue.submit([encoder.finish()]);
        next
    }
}

/// The two pages and every glyph in them.
pub(crate) struct Atlas {
    pub mask: Page,
    pub color: Page,
    glyphs: HashMap<CacheKey, Entry>,
    /// Bumped whenever a page is replaced, so its bind group is made again.
    pub generation: u64,
}

impl Atlas {
    pub fn new(device: &wgpu::Device) -> Atlas {
        Atlas::up_to(device, device.limits().max_texture_dimension_2d.min(8192))
    }

    /// An atlas whose pages grow up to `max_side`, if the GPU makes them.
    fn up_to(device: &wgpu::Device, max_side: u32) -> Atlas {
        let page = |format| Page::new(device, format, START.min(max_side), max_side);
        Atlas {
            mask: page(wgpu::TextureFormat::R8Unorm),
            color: page(wgpu::TextureFormat::Rgba8Unorm),
            glyphs: HashMap::new(),
            generation: 0,
        }
    }

    /// The glyph's slot, if it is in the atlas; marks it used in `frame`.
    pub fn get(&mut self, key: &CacheKey, frame: u64) -> Option<Slot> {
        let entry = self.glyphs.get_mut(key)?;
        entry.used = frame;
        Some(entry.slot)
    }

    pub fn len(&self) -> usize {
        self.glyphs.len()
    }

    /// Forget every glyph (new fonts).
    pub fn clear(&mut self) {
        self.glyphs.clear();
        self.mask.alloc.clear();
        self.color.alloc.clear();
    }

    /// Put a rasterised glyph in (or an empty slot for `None`): grow its page, or evict glyphs no
    /// frame since `frame` used, when it does not fit. `None` when it cannot fit at all.
    pub fn insert(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        key: CacheKey,
        image: Option<&SwashImage>,
        frame: u64,
    ) -> Option<Slot> {
        let Some(image) = image.filter(|i| i.placement.width > 0 && i.placement.height > 0) else {
            let slot = Slot {
                kind: Kind::Mask,
                texels: [0; 4],
                left: 0,
                top: 0,
            };
            let entry = Entry {
                slot,
                alloc: None,
                used: frame,
            };
            self.glyphs.insert(key, entry);
            return Some(slot);
        };
        let kind = match image.content {
            SwashContent::Color => Kind::Color,
            SwashContent::Mask | SwashContent::SubpixelMask => Kind::Mask,
        };
        let (w, h) = (image.placement.width, image.placement.height);
        let alloc = self.allocate(device, queue, kind, w, h, frame)?;
        let page = self.page(kind);
        let origin = alloc.rectangle.min;
        #[expect(clippy::cast_sign_loss, reason = "a page's first texel is at 0, 0")]
        let (x, y) = (origin.x as u32, origin.y as u32);
        // The space around it is written too (zero): what was there before, an evicted glyph or
        // one of the fonts before, never shows at an edge (ADR 0428).
        let data = padded(&pixels(image, kind), w, h, bytes(kind));
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &page.texture,
                mip_level: 0,
                origin: wgpu::Origin3d { x, y, z: 0 },
                aspect: wgpu::TextureAspect::All,
            },
            &data,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some((w + 2) * bytes(kind)),
                rows_per_image: Some(h + 2),
            },
            wgpu::Extent3d {
                width: w + 2,
                height: h + 2,
                depth_or_array_layers: 1,
            },
        );
        let slot = Slot {
            kind,
            texels: [x + 1, y + 1, w, h],
            left: image.placement.left,
            top: image.placement.top,
        };
        let entry = Entry {
            slot,
            alloc: Some(alloc.id),
            used: frame,
        };
        self.glyphs.insert(key, entry);
        Some(slot)
    }

    pub fn page(&self, kind: Kind) -> &Page {
        match kind {
            Kind::Mask => &self.mask,
            Kind::Color => &self.color,
        }
    }

    fn page_mut(&mut self, kind: Kind) -> &mut Page {
        match kind {
            Kind::Mask => &mut self.mask,
            Kind::Color => &mut self.color,
        }
    }

    fn allocate(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        kind: Kind,
        w: u32,
        h: u32,
        frame: u64,
    ) -> Option<etagere::Allocation> {
        // A texel of space around each glyph keeps linear filtering from bleeding neighbours in.
        let size = area(w + 2, h + 2);
        let mut evicted = false;
        loop {
            if let Some(alloc) = self.page_mut(kind).alloc.allocate(size) {
                return Some(alloc);
            }
            let page = self.page_mut(kind);
            if page.side() < page.max_side {
                match faults::scoped(device, || page.grown(device, queue)) {
                    Ok(grown) => {
                        *page = grown;
                        self.generation += 1;
                    }
                    Err(fault) => {
                        // It is not asked for again, nor told: this is how far the page goes.
                        page.max_side = page.side();
                        let side = page.max_side;
                        // No `eprintln!`: it panics where the log is closed.
                        let _ = writeln!(
                            std::io::stderr(),
                            "endue: the glyphs stay in a page of {side} a side: {fault}"
                        );
                    }
                }
            } else if !evicted {
                self.evict(kind, frame);
                evicted = true;
            } else {
                return None;
            }
        }
    }

    /// Drop every glyph of `kind` no frame since `frame` used.
    fn evict(&mut self, kind: Kind, frame: u64) {
        let stale: Vec<CacheKey> = self
            .glyphs
            .iter()
            .filter(|(_, e)| e.slot.kind == kind && e.used < frame)
            .map(|(k, _)| *k)
            .collect();
        for key in stale {
            if let Some(Entry {
                alloc: Some(id), ..
            }) = self.glyphs.remove(&key)
            {
                self.page_mut(kind).alloc.deallocate(id);
            }
        }
    }
}

fn bytes(kind: Kind) -> u32 {
    match kind {
        Kind::Mask => 1,
        Kind::Color => 4,
    }
}

/// `w` x `h` texels of `bytes` each, with a texel of zeros all around them.
fn padded(texels: &[u8], w: u32, h: u32, bytes: u32) -> Vec<u8> {
    let row = (w * bytes) as usize;
    let across = row + 2 * bytes as usize;
    let mut out = vec![0; across * (h as usize + 2)];
    for (y, line) in texels.chunks_exact(row).take(h as usize).enumerate() {
        let at = (y + 1) * across + bytes as usize;
        out[at..at + row].copy_from_slice(line);
    }
    out
}

/// The image's texels in its page's format: a mask's coverage as is, a colour glyph as RGBA (a
/// subpixel mask, which this compositor never asks for, is averaged to coverage).
fn pixels(image: &SwashImage, kind: Kind) -> Vec<u8> {
    match (image.content, kind) {
        (SwashContent::SubpixelMask, _) => image
            .data
            .as_chunks::<4>()
            .0
            .iter()
            .map(|&[r, g, b, _]| mean(r, g, b))
            .collect(),
        _ => image.data.clone(),
    }
}

#[cfg(test)]
#[path = "atlas_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "atlas_properties.rs"]
mod properties;

#[expect(
    clippy::cast_possible_truncation,
    reason = "no mean of bytes is more than the largest of them"
)]
fn mean(r: u8, g: u8, b: u8) -> u8 {
    ((u16::from(r) + u16::from(g) + u16::from(b)) / 3) as u8
}

/// Texels as the allocator has them. What its type has no room for has no room on a page either.
fn area(width: u32, height: u32) -> etagere::Size {
    let side = |texels| i32::try_from(texels).unwrap_or(i32::MAX);
    size2(side(width), side(height))
}
