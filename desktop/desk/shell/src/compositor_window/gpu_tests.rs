//! What the window's swapchain is made of is a rule, not the first thing listed, an image the window
//! does not hand out is told once (#896), and a machine without a GPU's adapter is told of (#917).

use desk_bridge::LogLevel;
use wgpu::{CompositeAlphaMode as Alpha, TextureFormat as Format};

use super::{Adapter, Gpu, Refused, alpha, format};
use crate::reported;

#[test]
fn the_format_is_eight_bits_a_channel_and_never_srgb_where_one_is_listed() {
    // As Metal lists them, with and without an order of its own.
    let metal = [
        Format::Bgra8UnormSrgb,
        Format::Rgba16Float,
        Format::Rgb10a2Unorm,
        Format::Bgra8Unorm,
    ];
    assert_eq!(format(&metal), Some(Format::Bgra8Unorm));
    let rgba = [Format::Rgba16Float, Format::Rgba8Unorm];
    assert_eq!(format(&rgba), Some(Format::Rgba8Unorm));
    let wide = [Format::Bgra8UnormSrgb, Format::Rgb10a2Unorm];
    assert_eq!(format(&wide), Some(Format::Rgb10a2Unorm), "not sRGB");
    assert_eq!(
        format(&[Format::Bgra8UnormSrgb]),
        Some(Format::Bgra8UnormSrgb)
    );
    assert_eq!(format(&[]), None, "a window that lists none has no desk");
}

#[test]
fn the_window_is_opaque_where_it_can_be() {
    assert_eq!(
        alpha(&[Alpha::PostMultiplied, Alpha::Opaque]),
        Alpha::Opaque
    );
    assert_eq!(
        alpha(&[Alpha::PostMultiplied, Alpha::PreMultiplied]),
        Alpha::PreMultiplied,
        "what the compositor draws"
    );
    assert_eq!(alpha(&[Alpha::Inherit]), Alpha::Inherit);
    assert_eq!(alpha(&[]), Alpha::Auto);
}

#[test]
fn an_image_not_handed_out_is_told_once_until_the_window_answers_otherwise() {
    let mut refused = Refused::default();
    assert!(refused.first(Some("timeout")));
    assert!(!refused.first(Some("timeout")), "the same again");
    assert!(refused.first(Some("validation")), "another");
    assert!(!refused.first(None), "an image came");
    assert!(refused.first(Some("validation")), "and none again");
}

#[test]
fn a_fallback_adapter_is_in_the_log() {
    reported::start();
    let none = wgpu::Instance::new(wgpu::InstanceDescriptor {
        backends: wgpu::Backends::empty(),
        ..wgpu::InstanceDescriptor::new_without_display_handle()
    });
    let made = Gpu::on(&none, None, (64, 48), Adapter::Any, |_| {});
    assert!(made.is_err(), "it has no software adapter either");
    let said = reported::lines("compositor", "no GPU adapter");
    let last = said.last().expect("it is told of");
    assert_eq!(last.level, LogLevel::Warn);
    assert!(last.message.ends_with("trying a software one"), "{last:?}");
}
