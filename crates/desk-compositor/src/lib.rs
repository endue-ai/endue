//! desk-compositor: the desk's own compositor (#32 §3).
//!
//! A retained [`Scene`] of plain data (a wallpaper, rectangles the desk draws itself, surfaces
//! that other processes rendered into textures, and groups with 2D or 3D transforms, opacity and
//! clips) is drawn by a [`Compositor`] into a `wgpu::TextureView` the caller provides: a window's
//! swapchain image or an off-screen target. Nothing here knows about windows, CEF or input, so the
//! window manager drives it with data, and tests render it headless ([`headless`]).
//!
//! - Units are target pixels, origin top-left, y down; see [`Projection`] for the camera.
//! - Every scene change records the screen region it touched; [`Compositor::render`] draws only
//!   when something changed since the last frame or a node animates, and reports
//!   [`FrameStats`].
//! - [`hit_test`] finds the topmost node under a point through the same transforms.
//! - [`TextNode`]s are set with cosmic-text in [`Fonts`] and drawn from the compositor's own glyph
//!   atlas, through their group like any node (ADR 0146).
//! - The look comes from the flat token table `theme.tokens` carries ([`Tokens`]): [`ChromeTheme`]
//!   reads it, and [`Chrome`] builds window frames, title bars, bars, snap previews, toasts and
//!   placeholders, and restyles them all in one pass when the look changes.
//! - What goes wrong on the GPU ends nothing: [`faults`] tells it, or makes it the answer to what
//!   caused it, and a compositor whose device is lost goes on on another
//!   ([`Compositor::remake`], ADR 0415).
//! - [`a11y`] keeps the desk's one accessibility tree in AccessKit's shape: the chrome's nodes and
//!   every surface's tree grafted where it is drawn (#57).
//!
//! ```no_run
//! use desk_compositor::*;
//! let gpu = headless::headless_device()?;
//! let format = wgpu::TextureFormat::Rgba8Unorm;
//! let mut compositor = Compositor::new(&gpu.device, &gpu.queue, format);
//! let mut scene = Scene::new(256, 160);
//! scene.set_wallpaper(Wallpaper::Solid(Color::hex(0x1d2333)));
//! let frame = scene.insert(scene.root(), RectNode::new(Rect::new(20.0, 20.0, 120.0, 80.0), Color::WHITE))?;
//! let target = headless::Target::new(&gpu.device, (256, 160), format);
//! assert!(compositor.render(&scene, &target.view, target.size).drawn);
//! assert!(!compositor.render(&scene, &target.view, target.size).drawn, "nothing changed");
//! assert_eq!(hit_test(&scene, glam::Vec2::new(30.0, 30.0)).map(|h| h.node), Some(frame));
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```

#![cfg_attr(not(test), warn(clippy::cast_possible_truncation))]
#![cfg_attr(not(test), warn(clippy::cast_possible_wrap, clippy::cast_sign_loss))]

pub mod a11y;
pub mod attach;
mod blur;
mod camera;
mod chrome;
mod compositor;
pub mod convert;
mod damage;
mod draw_list;
pub mod faults;
#[cfg(any(fuzzing, test))]
pub mod fuzzing;
mod gpu_time;
pub mod headless;
mod hit;
pub mod icons;
pub mod input;
mod node;
mod pipelines;
mod pixels;
mod scene;
mod smaller;
pub mod stage;
mod text;
mod theme;
pub mod thumbnails;
mod types;

pub use attach::{AttachError, Attached, Frames, Source, Submitted};
pub use camera::{DEFAULT_FOV_Y, Projection};
pub use chrome::{
    Chrome, LAP_MS, LIGHT_FROM, LitBy, MapChrome, MapPart, PICKED, Role, SpreadChrome, SpreadPart,
    SpreadText, WindowChrome, light_at, rim_point,
};
pub use compositor::{Compositor, FrameStats, LayerTargets};
pub use gpu_time::GpuTime;
pub use hit::{Hit, hit_test};
pub use icons::{ICON_IDS, Icons};
pub use node::{GroupNode, Node, NodeId, NodeKind, RectNode, SurfaceNode};
pub use scene::{Scene, SceneError, Wallpaper};
pub use text::{FontStack, Fonts, TextAlign, TextNode, TextStyle, ThemeFont};
pub use theme::{
    BarStyle, ChromeTheme, MapStyle, PlaceholderStyle, SnapStyle, SpreadStyle, ToastStyle, Tokens,
    TooltipStyle, WindowStyle,
};
pub use thumbnails::{Drawn, THUMBNAIL_IDS, Thumbnails, draw_texture, read_texture};
pub use types::{Color, Corners, Fill, Gradient, Rect, Shadow, Stroke, TextureId};

pub use glam;
pub use wgpu;
