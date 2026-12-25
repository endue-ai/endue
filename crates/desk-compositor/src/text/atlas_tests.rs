use cosmic_text::{CacheKey, CacheKeyFlags, SwashContent, SwashImage, fontdb};

use super::{Atlas, Kind};
use crate::faults::Health;

/// The side of a test glyph: with a texel of space all around, 2048 texels hold four.
const GLYPH: u32 = 1000;

pub(super) fn key(glyph: u16) -> CacheKey {
    let weight = fontdb::Weight::NORMAL;
    let flags = CacheKeyFlags::empty();
    CacheKey::new(fontdb::ID::dummy(), glyph, 16.0, (0.0, 0.0), weight, flags).0
}

fn image() -> SwashImage {
    let mut image = SwashImage::new();
    image.content = SwashContent::Mask;
    (image.placement.width, image.placement.height) = (GLYPH, GLYPH);
    image.data = vec![255; (GLYPH * GLYPH) as usize];
    image
}

/// A device whose textures go to 2048 texels a side, whatever its adapter could do.
fn small() -> Option<(wgpu::Device, wgpu::Queue)> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::from_env().unwrap_or(wgpu::Backends::PRIMARY),
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let options = wgpu::RequestAdapterOptions::default();
    let made = pollster::block_on(async {
        let adapter = (instance.request_adapter(&options).await).map_err(|e| e.to_string())?;
        let limits = wgpu::Limits::downlevel_defaults();
        assert_eq!(limits.max_texture_dimension_2d, 2048);
        let descriptor = wgpu::DeviceDescriptor {
            required_limits: limits,
            ..Default::default()
        };
        (adapter.request_device(&descriptor).await).map_err(|e| e.to_string())
    });
    match made {
        Ok(made) => Some(made),
        Err(why) if std::env::var_os("DESK_COMPOSITOR_REQUIRE_GPU").is_some() => {
            panic!("{why} (DESK_COMPOSITOR_REQUIRE_GPU is set)")
        }
        Err(why) => {
            eprintln!("skipped, {why}");
            None
        }
    }
}

#[test]
fn a_page_the_gpu_will_not_make_larger_keeps_its_glyphs() {
    let Some((device, queue)) = small() else {
        return;
    };
    let health = Health::watch(&device, |_| {});
    let mut atlas = Atlas::up_to(&device, 8192);
    let image = image();
    let mut first = 0;
    while (atlas.insert(&device, &queue, key(first), Some(&image), 1)).is_some() {
        first += 1;
    }
    assert_eq!(atlas.page(Kind::Mask).side(), 2048);
    assert_eq!(health.faults(), 0, "the refusal is the atlas's to answer");
    let (held, generation) = (atlas.len(), atlas.generation);
    assert!(held >= 1, "a glyph fits a page of 2048");
    for glyph in 0..first {
        assert!(atlas.get(&key(glyph), 1).is_some(), "{glyph} is in place");
    }

    assert!(
        (atlas.insert(&device, &queue, key(first), Some(&image), 2)).is_some(),
        "the next frame's glyph takes the place of one that frame does not use"
    );
    assert_eq!(
        atlas.generation, generation,
        "the page was not asked for again"
    );
    assert_eq!(health.faults(), 0);
}
