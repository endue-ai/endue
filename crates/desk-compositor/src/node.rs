//! Scene nodes: plain data the window manager and system surfaces fill in without knowing wgpu.

use crate::text::TextNode;
use crate::types::{Corners, Fill, Rect, Shadow, Stroke, TextureId};
use glam::Mat4;

/// A node's handle in its [`crate::Scene`]. Ids are never reused within one scene.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId(pub(crate) u64);

impl NodeId {
    /// The id as a number, for logs and maps outside the scene.
    pub fn raw(self) -> u64 {
        self.0
    }
}

/// A rectangle the compositor draws itself: window frames, title bars, bars, previews.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RectNode {
    pub rect: Rect,
    pub fill: Fill,
    pub stroke: Option<Stroke>,
    pub radius: f32,
    /// Which corners take `radius`, its shadow's too: all of them unless it is joined to something.
    pub corners: Corners,
    pub shadow: Option<Shadow>,
    /// How much what is behind it is blurred in its rounded box, under its shadow and its fill: the
    /// standard deviation in its units, as CSS's `blur()` takes it. 0 for not at all. In a layer
    /// (ADR 0424) only what that layer drew is behind it (ADR 0425).
    pub backdrop: f32,
}

impl RectNode {
    /// A rectangle filled with a colour or a gradient: square corners, no stroke, no shadow and no
    /// backdrop.
    pub fn new(rect: Rect, fill: impl Into<Fill>) -> RectNode {
        RectNode {
            rect,
            fill: fill.into(),
            stroke: None,
            radius: 0.0,
            corners: Corners::ALL,
            shadow: None,
            backdrop: 0.0,
        }
    }
}

/// A texture another process (or the caller) rendered, placed as a quad. `uv` picks the part of the
/// texture shown (normalised, [`Rect::UNIT`] for all of it); the texture is premultiplied alpha.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SurfaceNode {
    pub rect: Rect,
    pub texture: TextureId,
    pub uv: Rect,
    pub opacity: f32,
    /// Rounded corners, as a window's content has under a rounded frame.
    pub radius: f32,
    /// Which corners take `radius`: all of them unless a part of a window says otherwise (#250).
    pub corners: Corners,
    /// How far its colours are drawn towards grey, 0 (as they are) to 1 (luminance only): a sleeping
    /// window's last frame (#54).
    pub grey: f32,
    /// Where its texels map one to one onto the target, it is drawn on whole pixels, each pixel
    /// its texel as rendered (the default: a window at rest, ADR 0209). `false` filters it where it
    /// lands, for a surface on its way (a window held or gliding), which then moves smoothly.
    pub whole_pixels: bool,
}

impl SurfaceNode {
    /// All of `texture`, opaque, square corners, on whole pixels where it maps one to one.
    pub fn new(rect: Rect, texture: TextureId) -> SurfaceNode {
        SurfaceNode {
            rect,
            texture,
            uv: Rect::UNIT,
            opacity: 1.0,
            radius: 0.0,
            corners: Corners::ALL,
            grey: 0.0,
            whole_pixels: true,
        }
    }
}

/// A group of children drawn in order (the last on top) through one transform. The transform maps
/// the children's units to the parent's: 2D (translate, scale, rotate about Z) or 3D (tilts, seen
/// through a perspective camera). It fades as one picture: what another child covers does not show
/// through (ADR 0424). `clip`, in the children's units, hides what falls outside it. Children are
/// kept by the scene ([`crate::Scene::children`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GroupNode {
    pub transform: Mat4,
    pub opacity: f32,
    pub clip: Option<Rect>,
}

impl Default for GroupNode {
    fn default() -> GroupNode {
        GroupNode {
            transform: Mat4::IDENTITY,
            opacity: 1.0,
            clip: None,
        }
    }
}

impl GroupNode {
    /// A group moved by `(x, y)`, nothing else.
    pub fn translated(x: f32, y: f32) -> GroupNode {
        GroupNode {
            transform: Mat4::from_translation(glam::Vec3::new(x, y, 0.0)),
            ..GroupNode::default()
        }
    }
}

/// What a node is. Leaves are data the window manager fills in; text carries its string, so a
/// node is `Clone`, not `Copy`.
#[derive(Clone, Debug, PartialEq)]
pub enum NodeKind {
    Rect(RectNode),
    Surface(SurfaceNode),
    Group(GroupNode),
    Text(TextNode),
}

/// One node: what it is, and whether hit testing sees it. `hit: false` lets the pointer through the
/// node and, for a group, through its whole subtree (an overlay that is not active).
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub kind: NodeKind,
    pub hit: bool,
}

impl Node {
    /// The same node, seen by hit testing or not.
    pub fn with_hit(self, hit: bool) -> Node {
        Node { hit, ..self }
    }

    pub fn is_group(&self) -> bool {
        matches!(self.kind, NodeKind::Group(_))
    }

    /// The rectangle a leaf covers in its parent's units (shadows and strokes aside); `None` for
    /// groups.
    pub fn rect(&self) -> Option<Rect> {
        match &self.kind {
            NodeKind::Rect(r) => Some(r.rect),
            NodeKind::Surface(s) => Some(s.rect),
            NodeKind::Text(t) => Some(t.rect),
            NodeKind::Group(_) => None,
        }
    }

    /// Everything a leaf paints in its parent's units, shadow included; `None` for groups.
    pub(crate) fn paint_bounds(&self) -> Option<Rect> {
        match &self.kind {
            NodeKind::Rect(r) => {
                let own = r.rect;
                Some(match &r.shadow {
                    Some(shadow) => own.union(&shadow.bounds(&own)),
                    None => own,
                })
            }
            NodeKind::Surface(s) => Some(s.rect),
            NodeKind::Text(t) => Some(t.rect),
            NodeKind::Group(_) => None,
        }
    }
}

macro_rules! node_from {
    ($ty:ty, $variant:ident) => {
        impl From<$ty> for Node {
            fn from(value: $ty) -> Node {
                Node {
                    kind: NodeKind::$variant(value),
                    hit: true,
                }
            }
        }
    };
}

node_from!(RectNode, Rect);
node_from!(SurfaceNode, Surface);
node_from!(GroupNode, Group);
node_from!(TextNode, Text);
