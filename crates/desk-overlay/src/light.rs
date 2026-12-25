//! An agent's light (ADR 0925, ADR 0970): a small soft one where the act goes, nearly white in its
//! middle, cream round it and her gold where it ends, with no outline. A deeper gold round it reads as
//! its glow on a dark page and as its shade on a white one. It is full while an act runs and fainter
//! while it rests, and shrinks as it presses, which leaves a ring that spreads. Another agent than Eris
//! has its name on a gold pill beside it.

use desk_compositor::glam::Vec2;
use desk_compositor::{
    Color, Fill, GroupNode, Rect, RectNode, Scene, Shadow, TextAlign, TextNode, TextStyle,
};

use crate::layout::Handed;
use crate::look::{Look, shaded};
use crate::marks::Frame;

/// How much smaller a press makes it (ADR 0953).
const PRESSED: f64 = 0.25;
/// A small light of its tail (ADR 1006): the light's edge and its glow in one.
const TAIL: Soft = Soft {
    reach: 0.8,
    edge: 0.45,
    color: |gold| shaded(gold, 0.56, 0.86),
    clear: 1.0,
};

/// One soft round layer of the light: where it is half gone and how soft that edge is (its standard
/// deviation), both against the light's radius, its colour from her gold, and how clear it is.
struct Soft {
    reach: f32,
    edge: f32,
    color: fn(Color) -> Color,
    clear: f32,
}

/// The light from its widest layer in: a glow far out and one close round it, its edge and its cream.
/// The first three are a deeper gold, seen on a white page and warm on a dark one.
const LAYERS: [Soft; 4] = [
    Soft {
        reach: 1.8,
        edge: 1.05,
        color: |gold| shaded(gold, 0.55, 0.8),
        clear: 0.32,
    },
    Soft {
        reach: 1.08,
        edge: 0.23,
        color: |gold| shaded(gold, 0.53, 0.8),
        clear: 0.37,
    },
    Soft {
        reach: 0.9,
        edge: 0.19,
        color: |gold| shaded(gold, 0.56, 0.86),
        clear: 1.0,
    },
    Soft {
        reach: 0.94,
        edge: 0.2,
        color: |gold| paler(gold, 0.3),
        clear: 1.0,
    },
];
/// How much sooner its middle goes than the rest as the light dims, as a power of how clear it is: a
/// white light half gone is grey, and a cream one is still a light.
const COOLS: i32 = 4;
/// Its nearly white middle, over them.
const MIDDLE: Soft = Soft {
    reach: 0.42,
    edge: 0.31,
    color: |gold| paler(gold, 0.97),
    clear: 1.0,
};
/// How much of its radius each layer fills solid, a point its soft edge is drawn round: as good as
/// nothing, or it would be seen as a disc in the middle.
const POINT: f32 = 0.02;

/// The name on the pill, in points.
const NAME: f64 = 12.0;

/// Draw `hand` into `scene`; `rect` and `px` turn points into its pixels.
pub(crate) fn draw(
    scene: &mut Scene,
    hand: &Handed,
    look: &Look,
    rect: &impl Fn(&Frame) -> Rect,
    px: &impl Fn(f64) -> f32,
) {
    let root = scene.root();
    // It fades as one picture: a layer under another never shows through as it goes.
    let faded = GroupNode {
        opacity: hand.clear,
        ..GroupNode::default()
    };
    if let Ok(light) = scene.insert(root, faded) {
        for spark in hand.tail.iter().rev() {
            let half = spark.width / 2.0;
            let (x, y) = (spark.at.0 - half, spark.at.1 - half);
            let small = Soft {
                clear: TAIL.clear * spark.clear,
                ..TAIL
            };
            let place = rect(&Frame::new(x, y, spark.width, spark.width));
            let _ = scene.insert(light, soft(place, &small, look.hand));
        }
        let smaller = hand.light.width * PRESSED * f64::from(hand.press) / 2.0;
        let whole = rect(&hand.light.grown(-smaller));
        for layer in &LAYERS {
            let _ = scene.insert(light, soft(whole, layer, look.hand));
        }
        let middle = Soft {
            clear: MIDDLE.clear * hand.clear.powi(COOLS),
            ..MIDDLE
        };
        let _ = scene.insert(light, soft(whole, &middle, look.hand));
    }
    let mut add = |node: desk_compositor::Node| {
        let _ = scene.insert(root, node);
    };
    let gold = look.hand;
    let Some((name, frame)) = &hand.name else {
        return;
    };
    let frame = rect(frame);
    let pill = RectNode {
        shadow: Some(Shadow {
            offset: Vec2::new(0.0, px(1.0)),
            blur: px(4.0),
            spread: 0.0,
            color: Color::new(0.0, 0.0, 0.0, 0.35),
        }),
        radius: frame.height / 2.0,
        ..RectNode::new(frame, Fill::from(gold))
    };
    add(pill.into());
    let style = TextStyle {
        size: px(NAME),
        weight: 600,
        color: look.hand_text,
        line_height: 1.2,
        align: TextAlign::Center,
        ..TextStyle::default()
    };
    add(TextNode::new(frame, name, style).into());
}

/// `layer` of the light that fills `whole`, in `gold`'s colours.
fn soft(whole: Rect, layer: &Soft, gold: Color) -> RectNode {
    let radius = whole.height / 2.0;
    let point = whole.inflate(radius * (POINT - 1.0));
    let color = (layer.color)(gold).fade(layer.clear);
    RectNode {
        radius: point.height / 2.0,
        shadow: Some(Shadow {
            offset: Vec2::ZERO,
            // A blur is twice its standard deviation.
            blur: 2.0 * radius * layer.edge,
            spread: radius * (layer.reach - POINT),
            color,
        }),
        ..RectNode::new(point, Fill::from(color))
    }
}

/// `color` with this much of what it lacks of white.
fn paler(color: Color, white: f32) -> Color {
    let lit = |v: f32| v + (1.0 - v) * white;
    Color::new(lit(color.r), lit(color.g), lit(color.b), color.a)
}
