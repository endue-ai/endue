use super::*;
use crate::draw_list::{self, Textures};
use crate::node::{GroupNode, RectNode};
use crate::text::TextSystem;
use crate::types::Color;

fn glass(x: f32) -> RectNode {
    RectNode {
        backdrop: 20.0,
        ..RectNode::new(Rect::new(x, 100.0, 80.0, 60.0), Color::WHITE.fade(0.5))
    }
}

/// What is drawn of `scene`, in which a layer has a target, and its backdrops where there are
/// targets for the first `count` that they take.
fn planned(scene: &Scene, count: usize) -> (DrawList, Backdrops) {
    let mut list = DrawList::default();
    let mut textures = Textures {
        size: &|_| None,
        copy: &mut |_, _, _| false,
        target: &mut |_| Some(100),
    };
    draw_list::build(scene, &mut textures, &mut TextSystem::default(), &mut list);
    let mut taken = 0;
    let mut backdrops = Backdrops::default();
    let take = |_: &mut Targets, _| {
        taken += 1;
        (taken <= count).then_some(taken - 1)
    };
    backdrops.plan(scene, &mut list, &mut Targets::default(), take);
    (list, backdrops)
}

#[test]
fn a_backdrop_there_is_no_target_for_is_not_drawn_and_nor_is_what_it_would_read() {
    let mut scene = Scene::new(800, 600);
    let root = scene.root();
    let window = RectNode::new(Rect::new(0.0, 0.0, 400.0, 300.0), Color::WHITE);
    scene.insert(root, window).unwrap();
    scene.insert(root, glass(100.0)).unwrap();
    scene.insert(root, glass(300.0)).unwrap();
    let (list, all) = planned(&scene, usize::MAX);
    let items = list.items.len();
    let each = all.all[0].targets.len();
    assert_eq!(all.all.len(), 2);
    assert!(each > 2, "{each}");
    // The frame's own target, and then those of each blur. With the first alone, what is drawn
    // into it would be read by nothing, and it holds what it did before.
    for (count, drawn) in [
        (0, 0),
        (1, 0),
        (each, 0),
        (1 + each, 1),
        (2 * each, 1),
        (1 + 2 * each, 2),
    ] {
        let (list, backdrops) = planned(&scene, count);
        assert_eq!(backdrops.all.len(), drawn, "{count}");
        let steps: usize = backdrops.all.iter().map(|b| b.steps.len()).sum();
        assert_eq!(backdrops.blocks.len(), steps, "{count}");
        if drawn == 0 {
            assert_eq!(backdrops.under, None, "{count}");
            assert_eq!(list.items.len(), items - 1, "{count}: nothing shows it");
            continue;
        }
        assert_eq!(backdrops.under, Some((0, items - 1)), "{count}");
        let shows = list.items.last().map(|item| item.kind);
        assert!(matches!(shows, Some(ItemKind::Layer { target: 0 })));
        for (n, backdrop) in backdrops.all.iter().enumerate() {
            assert_eq!(backdrop.block, n * backdrop.steps.len(), "{count}");
            let of = backdrops.of(backdrop.item).map(|b| b.item);
            assert_eq!(of, Some(backdrop.item), "{count}");
            assert!(backdrop.result().is_some(), "{count}");
        }
        assert_eq!(backdrops.of(items - 1).map(|b| b.item), None);
    }
}

#[test]
fn a_backdrop_in_a_layer_takes_no_target_for_the_frame() {
    let mut scene = Scene::new(800, 600);
    let fading = GroupNode {
        opacity: 0.5,
        ..GroupNode::default()
    };
    let fading = scene.insert(scene.root(), fading).unwrap();
    let page = RectNode::new(Rect::new(0.0, 0.0, 400.0, 300.0), Color::WHITE);
    scene.insert(fading, page).unwrap();
    scene.insert(fading, glass(100.0)).unwrap();
    let (list, backdrops) = planned(&scene, usize::MAX);
    assert_eq!((list.layers.len(), list.own), (1, 1));
    assert_eq!((backdrops.all.len(), backdrops.under), (1, None));
    assert!(list.layers[0].items.contains(&backdrops.all[0].item));
    assert_eq!(list.items.len(), list.layers[0].items.end);
    let each = backdrops.all[0].targets.len();
    assert_eq!(planned(&scene, each).1.all.len(), 1, "as many as it needs");
    // The layers' come first, as they are drawn first.
    scene.insert(scene.root(), glass(300.0)).unwrap();
    let (list, backdrops) = planned(&scene, usize::MAX);
    let items: Vec<usize> = backdrops.all.iter().map(|b| b.item).collect();
    assert!(
        list.own <= items[0] && items[1] < list.own,
        "{items:?}: {}",
        list.own
    );
    assert!(backdrops.under.is_some());
}

#[test]
fn what_changes_behind_a_backdrop_changes_all_that_shows_it() {
    let mut scene = Scene::new(800, 600);
    scene.insert(scene.root(), glass(300.0)).unwrap();
    let (_, backdrops) = planned(&scene, usize::MAX);
    let Blur { shown, area, .. } = backdrops.all[0].blur;
    let at = |x: f32| Some(Rect::new(x, 120.0, 4.0, 4.0));
    assert_eq!(backdrops.spread(None), None);
    let far = at(area.x - 5.0);
    assert_eq!(backdrops.spread(far), far);
    // Next to it, where the blur reads but nothing is shown.
    let near = at(shown.x - 10.0);
    assert_eq!(backdrops.spread(near), union(near, Some(shown)));
}
