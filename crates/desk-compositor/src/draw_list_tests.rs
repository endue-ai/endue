use super::*;
use crate::node::{GroupNode, RectNode, SurfaceNode};

#[test]
fn items_follow_paint_order_and_skip_what_cannot_show() {
    let mut scene = Scene::new(100, 100);
    scene.set_wallpaper(Wallpaper::Gradient(crate::Gradient {
        from: Color::BLACK,
        to: Color::WHITE,
        angle: 180.0,
    }));
    let root = scene.root();
    let mut framed = RectNode::new(Rect::new(0.0, 0.0, 10.0, 10.0), Color::WHITE);
    framed.shadow = Some(crate::Shadow {
        offset: glam::Vec2::ZERO,
        blur: 4.0,
        spread: 0.0,
        color: Color::BLACK,
    });
    scene.insert(root, framed).unwrap();
    scene
        .insert(
            root,
            RectNode::new(Rect::new(0.0, 0.0, 5.0, 5.0), Color::TRANSPARENT),
        )
        .unwrap();
    let hidden = scene
        .insert(
            root,
            GroupNode {
                opacity: 0.0,
                ..GroupNode::default()
            },
        )
        .unwrap();
    scene
        .insert(
            hidden,
            RectNode::new(Rect::new(0.0, 0.0, 5.0, 5.0), Color::WHITE),
        )
        .unwrap();
    scene
        .insert(
            root,
            SurfaceNode::new(Rect::new(0.0, 0.0, 5.0, 5.0), TextureId(7)),
        )
        .unwrap();
    scene
        .insert(
            root,
            SurfaceNode::new(Rect::new(0.0, 0.0, 5.0, 5.0), TextureId(8)),
        )
        .unwrap();
    let known = |id: TextureId| (id == TextureId(7)).then_some((4, 4));
    let mut list = DrawList::default();
    let mut textures = Textures {
        size: &known,
        copy: &mut |_, _, _| false,
        target: &mut |_| None,
    };
    let counts = build(&scene, &mut textures, &mut TextSystem::default(), &mut list);
    let modes: Vec<u32> = list.items.iter().map(|i| i.uniform.mode[0]).collect();
    assert_eq!(modes, [MODE_SHAPE, MODE_SHADOW, MODE_SHAPE, MODE_SURFACE]);
    assert_eq!(counts.nodes_drawn, 2);
    assert_eq!(counts.missing_textures, 1);
}

#[test]
fn a_clip_sets_a_scissor_and_reaches_nested_children() {
    let mut scene = Scene::new(100, 100);
    let clip = GroupNode {
        clip: Some(Rect::new(10.0, 10.0, 20.0, 20.0)),
        ..GroupNode::translated(5.0, 0.0)
    };
    let outer = scene.insert(scene.root(), clip).unwrap();
    let inner = scene
        .insert(outer, GroupNode::translated(3.0, 0.0))
        .unwrap();
    scene
        .insert(
            inner,
            RectNode::new(Rect::new(0.0, 0.0, 50.0, 50.0), Color::WHITE),
        )
        .unwrap();
    let mut list = DrawList::default();
    let mut textures = Textures {
        size: &|_| None,
        copy: &mut |_, _, _| false,
        target: &mut |_| None,
    };
    build(&scene, &mut textures, &mut TextSystem::default(), &mut list);
    let items = &list.items;
    assert_eq!(items[0].scissor, Some(Rect::new(15.0, 10.0, 20.0, 20.0)));
    assert_eq!(items[0].uniform.clip, [10.0, 10.0, 30.0, 30.0]);
    assert_eq!(
        items[0].uniform.clip_from_local[3][0], 3.0,
        "inner's move, into the clip's space"
    );
}

#[test]
fn a_fading_group_is_a_layer_or_fades_each_of_its_items() {
    let mut scene = Scene::new(100, 100);
    let fading = |opacity| GroupNode {
        opacity,
        ..GroupNode::default()
    };
    let at = |x: f32| RectNode::new(Rect::new(x, 20.0, 30.0, 30.0), Color::WHITE);
    let outer = scene.insert(scene.root(), fading(0.5)).unwrap();
    scene.insert(outer, at(10.0)).unwrap();
    let inner = scene.insert(outer, fading(0.25)).unwrap();
    for x in [20.0, 25.0] {
        scene.insert(inner, at(x)).unwrap();
    }
    let mut list = DrawList::default();
    // How many targets there are: what each item is, and its opacity, in the order of the list.
    let mut items = |targets: usize| {
        let mut asked = Vec::new();
        let mut textures = Textures {
            size: &|_| None,
            copy: &mut |_, _, _| false,
            target: &mut |size| {
                asked.push(size);
                (asked.len() <= targets).then(|| asked.len() - 1)
            },
        };
        build(&scene, &mut textures, &mut TextSystem::default(), &mut list);
        let item = |i: &DrawItem| match i.kind {
            ItemKind::Layer { target } => (Some(target), i.uniform.params[2]),
            _ => (None, i.uniform.params[2]),
        };
        let items: Vec<_> = list.items.iter().map(item).collect();
        let layers = list.layers.iter().map(|l| (l.items.start, l.items.end));
        let layers: Vec<_> = layers.collect();
        (asked, list.own, items, layers)
    };
    // The inner one asks first, and for less: the outer one is as tall, but wider.
    let (asked, own, drawn, layers) = items(2);
    assert_eq!(asked.len(), 2);
    assert!(asked[0].0 < asked[1].0 && asked[0].1 == asked[1].1);
    assert_eq!(
        (own, drawn),
        (
            1,
            vec![
                (Some(1), 0.5),
                (None, 1.0),
                (None, 1.0),
                (None, 1.0),
                (Some(0), 0.25),
            ]
        )
    );
    assert_eq!(layers, [(1, 3), (3, 5)], "the inner one is drawn first");
    // One for the inner, and none for the outer: what is in that fades by itself.
    let (_, own, drawn, layers) = items(1);
    assert_eq!(
        (own, drawn),
        (
            2,
            vec![(None, 0.5), (Some(0), 0.125), (None, 1.0), (None, 1.0)]
        )
    );
    assert_eq!(layers, [(2, 4)]);
    let (asked, own, drawn, layers) = items(0);
    assert_eq!((asked.len(), own), (2, 3));
    assert_eq!(drawn, [(None, 0.5), (None, 0.125), (None, 0.125)]);
    assert!(layers.is_empty());
}

#[test]
fn a_layer_is_where_its_items_are_drawn_and_one_item_is_none() {
    // The size asked for by a group at 0.5 with rectangles at `places`, and its items' opacities.
    let asked = |clip: Rect, places: &[Rect]| {
        let mut scene = Scene::new(100, 100);
        let group = GroupNode {
            opacity: 0.5,
            clip: Some(clip),
            ..GroupNode::default()
        };
        let group = scene.insert(scene.root(), group).unwrap();
        for at in places {
            let node = RectNode::new(*at, Color::WHITE);
            scene.insert(group, node).unwrap();
        }
        let (mut list, mut sizes) = (DrawList::default(), Vec::new());
        let mut textures = Textures {
            size: &|_| None,
            copy: &mut |_, _, _| false,
            target: &mut |size| {
                sizes.push(size);
                None
            },
        };
        build(&scene, &mut textures, &mut TextSystem::default(), &mut list);
        let opacities: Vec<f32> = list.items.iter().map(|i| i.uniform.params[2]).collect();
        (sizes, opacities)
    };
    let (a, b) = (
        Rect::new(10.0, 20.0, 30.0, 30.0),
        Rect::new(50.0, 25.0, 30.0, 30.0),
    );
    let whole = Rect::new(0.0, 0.0, 100.0, 100.0);
    // Each with the room of its soft edges: one and a half pixels, so two whole ones.
    assert_eq!(asked(whole, &[a, b]), (vec![(74, 39)], vec![0.5, 0.5]));
    let left = Rect::new(0.0, 0.0, 60.0, 100.0);
    assert_eq!(asked(left, &[a, b]), (vec![(52, 39)], vec![0.5, 0.5]));
    let away = Rect::new(0.0, 60.0, 100.0, 40.0);
    assert_eq!(asked(away, &[a, b]), (vec![], vec![0.5, 0.5]));
    assert_eq!(asked(whole, &[a]), (vec![], vec![0.5]));
}

#[test]
fn a_backdrop_is_worked_out_for_what_its_clips_leave_of_it() {
    let shown = |clip: Rect| {
        let mut scene = Scene::new(100, 100);
        let clip = GroupNode {
            clip: Some(clip),
            ..GroupNode::default()
        };
        let group = scene.insert(scene.root(), clip).unwrap();
        let node = RectNode {
            backdrop: 4.0,
            ..RectNode::new(Rect::new(20.0, 20.0, 60.0, 60.0), Color::TRANSPARENT)
        };
        scene.insert(group, node).unwrap();
        let mut list = DrawList::default();
        let mut textures = Textures {
            size: &|_| None,
            copy: &mut |_, _, _| false,
            target: &mut |_| None,
        };
        build(&scene, &mut textures, &mut TextSystem::default(), &mut list);
        let kinds = list.items.iter().map(|item| item.kind);
        kinds.fold(Vec::new(), |mut shown, kind| {
            if let ItemKind::Backdrop { blur } = kind {
                shown.push(blur.shown);
            }
            shown
        })
    };
    // With the room of its soft edges, as a layer's items have.
    let whole = Rect::new(0.0, 0.0, 100.0, 100.0);
    assert_eq!(shown(whole), [Rect::new(18.0, 18.0, 64.0, 64.0)]);
    let part = Rect::new(30.0, 0.0, 20.0, 50.0);
    assert_eq!(shown(part), [Rect::new(30.0, 18.0, 20.0, 32.0)]);
    assert_eq!(shown(Rect::new(0.0, 0.0, 100.0, 10.0)), []);
}
