//! The scene flattened into draw items in paint order: one uniform block each, drawn by one of five
//! pipelines (shapes, surfaces filtered or texel for texel, backdrops, glyphs). Group transforms and
//! clips are folded in here, and a group's opacity too, or it is drawn as a layer (ADR 0425).

use crate::blur::Blur;
use crate::camera::Camera;
use crate::node::{NodeId, NodeKind};
use crate::scene::{Scene, Wallpaper};
use crate::smaller::Layout;
use crate::text::{TextNode, TextSystem};
use crate::types::{Color, Corners, Rect, TextureId};
use glam::Mat4;

mod backdrop;
mod layer;
mod shape;
mod surface;

pub(crate) use layer::{DrawList, composite};

/// The shader's per-item block (`Item` in `shaders.wgsl`): 256 bytes, the usual uniform offset
/// alignment, so items sit back to back in one buffer.
#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub(crate) struct ItemUniform {
    mvp: [[f32; 4]; 4],
    clip_from_local: [[f32; 4]; 4],
    /// The area drawn, `x0 y0 x1 y1` in local units: the shape grown by antialiasing or blur.
    geometry: [f32; 4],
    /// The rounded box, `x0 y0 x1 y1`.
    shape: [f32; 4],
    /// The clip rectangle in the clip's space, `x0 y0 x1 y1`.
    clip: [f32; 4],
    /// The colour, a gradient's first.
    fill: [f32; 4],
    stroke: [f32; 4],
    /// A gradient's second colour, or the only one again; what a surface shows of its texture.
    uv: [f32; 4],
    /// Corner radius, stroke width, opacity, shadow sigma (a surface's greying).
    params: [f32; 4],
    /// Mode (see `MODE_*`); the square corners (bit 0 the top left, then clockwise); the bits of
    /// [`Fill::step`](crate::Fill)'s two numbers.
    ///
    /// A shadow is cut out by its rectangle (ADR 0427): `uv` is that one's box, `stroke` its
    /// radius and the alphas of its first colour, its second and its stroke, `params.y` its
    /// stroke's width, and `mode.zw` its gradient's.
    ///
    /// A surface has no colours of its own: read texel for texel, `stroke.xy` is the
    /// target pixel its first texel lands on (ADR 0209); filtered, `fill` is where in the texture
    /// or its copy it may be read, `x0 y0 x1 y1`, and `stroke.x` the copy's level. A backdrop is
    /// read as one: `stroke.xy` is the target pixel its blur's first texel lands on, and `stroke.z`
    /// how many of its texels a pixel is (ADR 0426).
    mode: [u32; 4],
}

pub(crate) const MODE_SHAPE: u32 = 0;
pub(crate) const MODE_SHADOW: u32 = 1;
pub(crate) const MODE_SURFACE: u32 = 2;
pub(crate) const MODE_TEXT: u32 = 3;

const NO_CLIP: [f32; 4] = [-1e9, -1e9, 1e9, 1e9];

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ItemKind {
    Shape,
    Surface {
        texture: TextureId,
        read: Read,
    },
    /// Glyph instances `first..first + count` of the frame's text.
    Text {
        first: u32,
        count: u32,
    },
    /// A layer as it was drawn into target `target`, texel for texel.
    Layer {
        target: usize,
    },
    /// What is drawn before it, blurred.
    Backdrop {
        blur: Blur,
    },
}

/// How a surface's texture is read.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Read {
    /// Texel for texel (ADR 0209).
    Exact,
    /// Filtered where it lands.
    Filtered,
    /// Filtered, from its smaller copy (ADR 0424).
    Smaller,
}

/// What [`build`] asks about the textures surfaces show, and for what to draw layers into.
pub(crate) struct Textures<'a> {
    /// The size of a registered one.
    pub size: &'a dyn Fn(TextureId) -> Option<(u32, u32)>,
    /// Have the smaller copy of one, to read as many of its levels: whether there is one.
    pub copy: &'a mut dyn FnMut(TextureId, Layout, usize) -> bool,
    /// Have a target at least this large for a layer, one no other layer of the frame has.
    pub target: &'a mut dyn FnMut((u32, u32)) -> Option<usize>,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct DrawItem {
    pub kind: ItemKind,
    pub uniform: ItemUniform,
    /// Screen pixels the item may touch (the clips' bounds); `None` for the whole target.
    pub scissor: Option<Rect>,
}

/// What [`build`] produced besides the items.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct BuildCounts {
    pub nodes_drawn: usize,
    /// Surfaces skipped because their texture is not registered.
    pub missing_textures: usize,
}

#[derive(Clone, Copy)]
struct Clip {
    /// Maps the current space into the clip's space.
    from_here: Mat4,
    rect: Rect,
}

#[derive(Clone, Copy)]
struct State {
    world: Mat4,
    clip: Option<Clip>,
    scissor: Option<Rect>,
}

/// Flatten `scene` into `out` (cleared first). `text` lays out text nodes and queues their glyphs.
pub(crate) fn build(
    scene: &Scene,
    textures: &mut Textures<'_>,
    text: &mut TextSystem,
    out: &mut DrawList,
) -> BuildCounts {
    out.clear();
    let camera = scene.camera();
    let mut counts = BuildCounts::default();
    wallpaper(scene, &camera, textures, &mut out.items);
    let state = State {
        world: Mat4::IDENTITY,
        clip: None,
        scissor: None,
    };
    let mut walk = Walk {
        scene,
        camera: &camera,
        textures,
        text,
        out,
        counts: &mut counts,
    };
    walk.visit(scene.root(), state);
    out.finish();
    counts
}

fn wallpaper(scene: &Scene, camera: &Camera, textures: &Textures<'_>, out: &mut Vec<DrawItem>) {
    let full = camera.full();
    let base = ItemUniform::new(camera.view_projection, full, full, None);
    match scene.wallpaper() {
        Wallpaper::Solid(_) => {}
        Wallpaper::Gradient(gradient) => out.push(DrawItem {
            kind: ItemKind::Shape,
            uniform: shape::filled(base, Corners::ALL, gradient.into(), full),
            scissor: None,
        }),
        Wallpaper::Texture(id) => {
            let Some((tw, th)) = (textures.size)(id) else {
                return;
            };
            let (view, tex) = (full.width / full.height, tw as f32 / th.max(1) as f32);
            let uv = if tex > view {
                let w = view / tex;
                Rect::new((1.0 - w) / 2.0, 0.0, w, 1.0)
            } else {
                let h = tex / view;
                Rect::new(0.0, (1.0 - h) / 2.0, 1.0, h)
            };
            out.push(DrawItem {
                kind: ItemKind::Surface {
                    texture: id,
                    read: Read::Filtered,
                },
                uniform: ItemUniform {
                    uv: corners(&uv),
                    fill: surface::inside(uv, (tw, th)),
                    mode: [MODE_SURFACE, 0, 0, 0],
                    ..base
                },
                scissor: None,
            });
        }
    }
}

struct Walk<'a, 't> {
    scene: &'a Scene,
    camera: &'a Camera,
    textures: &'a mut Textures<'t>,
    text: &'a mut TextSystem,
    out: &'a mut DrawList,
    counts: &'a mut BuildCounts,
}

impl Walk<'_, '_> {
    fn visit(&mut self, id: NodeId, state: State) {
        let Some(entry) = self.scene.entry_of(id) else {
            return;
        };
        match &entry.node.kind {
            NodeKind::Group(group) => self.group(group, &entry.children, &state),
            NodeKind::Rect(rect) => self.rect(rect, &state),
            NodeKind::Surface(surface) => self.surface(surface, &state),
            NodeKind::Text(text) => self.text(text, &state),
        }
    }

    fn base(&self, state: &State, geometry: Rect, shape: Rect) -> ItemUniform {
        ItemUniform::new(
            self.camera.view_projection * state.world,
            geometry,
            shape,
            state.clip,
        )
    }

    fn push(&mut self, kind: ItemKind, uniform: ItemUniform, state: &State) {
        self.out.items.push(DrawItem {
            kind,
            uniform,
            scissor: state.scissor,
        });
    }

    fn text(&mut self, node: &TextNode, state: &State) {
        // Text no camera shows is neither laid out nor rasterised.
        if self
            .camera
            .screen_bounds(&state.world, &node.rect)
            .is_none()
        {
            return;
        }
        let Some(glyphs) = self.text.queue(node, &state.world) else {
            return;
        };
        let uniform = ItemUniform {
            mode: [MODE_TEXT, 0, 0, 0],
            ..self.base(state, node.rect, node.rect)
        };
        let kind = ItemKind::Text {
            first: glyphs.start,
            count: glyphs.end - glyphs.start,
        };
        self.push(kind, uniform, state);
        self.counts.nodes_drawn += 1;
    }
}

impl ItemUniform {
    fn new(mvp: Mat4, geometry: Rect, shape: Rect, clip: Option<Clip>) -> ItemUniform {
        let (clip_from_local, clip) = match clip {
            Some(c) => (c.from_here, corners(&c.rect)),
            None => (Mat4::IDENTITY, NO_CLIP),
        };
        ItemUniform {
            mvp: mvp.to_cols_array_2d(),
            clip_from_local: clip_from_local.to_cols_array_2d(),
            geometry: corners(&geometry),
            shape: corners(&shape),
            clip,
            fill: Color::TRANSPARENT.to_array(),
            stroke: Color::TRANSPARENT.to_array(),
            uv: corners(&Rect::UNIT),
            params: [0.0, 0.0, 1.0, 0.0],
            mode: [MODE_SHAPE, 0, 0, 0],
        }
    }
}

fn corners(rect: &Rect) -> [f32; 4] {
    let (min, max) = (rect.min(), rect.max());
    [min.x, min.y, max.x, max.y]
}

/// Local units per screen pixel and a half, so the antialiased edge has room whatever the scale.
fn antialias_margin(world: &Mat4) -> f32 {
    let scale = world
        .x_axis
        .truncate()
        .length()
        .min(world.y_axis.truncate().length());
    (1.5 / scale.max(1e-3)).min(64.0)
}

#[cfg(test)]
#[path = "draw_list_tests.rs"]
mod tests;
