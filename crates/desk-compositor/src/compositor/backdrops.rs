//! The backdrops of the frame being drawn (ADR 0426): which targets each one's blur has, and in what
//! order its passes come. What is behind one is what the frame, or the layer it is in, has drawn so
//! far, so its passes are in the middle of that. The frame's own target cannot be read: up to its
//! last backdrop a frame is drawn into another one, which begins the frame's own pass.

use crate::blur::{Blur, Pass, Step};
use crate::convert::px_in;
use crate::draw_list::{DrawList, ItemKind, composite};
use crate::scene::Scene;
use crate::types::{Rect, union};

use super::targets::Targets;

/// One of them.
pub(super) struct Backdrop {
    /// Its item, of the list's.
    pub item: usize,
    pub steps: Vec<Step>,
    /// The number of its first step's block after the items', the others' being the next.
    pub block: usize,
    /// The targets of the blur's own.
    targets: Vec<usize>,
    /// Which of them shows it.
    result: usize,
    blur: Blur,
}

impl Backdrop {
    /// The target that its blur's number `own` is.
    pub fn target(&self, own: usize) -> Option<usize> {
        self.targets.get(own).copied()
    }

    /// The target that shows it.
    pub fn result(&self) -> Option<usize> {
        self.target(self.result)
    }
}

/// A frame's backdrops, in the order they are drawn in.
#[derive(Default)]
pub(super) struct Backdrops {
    pub all: Vec<Backdrop>,
    /// What the frame is drawn into up to its last backdrop, and the item that shows it.
    pub under: Option<(usize, usize)>,
    /// The blocks of every step.
    pub blocks: Vec<Pass>,
}

impl Backdrops {
    /// Find the backdrops of `scene`'s frame in `list` and take their targets with `take`. The item
    /// that shows the frame so far is added to the list. One there is no target for is not drawn.
    pub fn plan(
        &mut self,
        scene: &Scene,
        list: &mut DrawList,
        targets: &mut Targets,
        mut take: impl FnMut(&mut Targets, (u32, u32)) -> Option<usize>,
    ) {
        self.all.clear();
        self.blocks.clear();
        self.under = None;
        let camera = scene.camera();
        let (own, full) = (0..list.own, camera.full());
        let layers = list.layers.iter().map(|l| (l.items.clone(), l.bounds));
        for (items, area) in layers.chain([(own.clone(), full)]) {
            for item in items.clone() {
                let ItemKind::Backdrop { blur } = list.items[item].kind else {
                    continue;
                };
                // The frame has one for all of its backdrops.
                if items == own && self.under.is_none() {
                    let size = (px_in(full.width), px_in(full.height));
                    let Some(under) = take(targets, size) else {
                        break;
                    };
                    self.under = Some((under, 0));
                }
                let mut taken = Vec::new();
                for size in blur.targets() {
                    taken.extend(take(targets, size));
                }
                // Its passes are over, and its blur is drawn, before the next one's passes begin.
                taken.iter().for_each(|target| targets.give_back(*target));
                if taken.len() < blur.targets().len() {
                    continue;
                }
                let steps = blur.steps(area);
                let block = self.blocks.len();
                self.blocks.extend(steps.iter().map(|step| step.pass));
                self.all.push(Backdrop {
                    item,
                    steps,
                    block,
                    targets: taken,
                    result: blur.result().0,
                    blur,
                });
            }
        }
        // Nothing is drawn into it where the frame has none that is drawn.
        self.under = (self.under).filter(|_| self.all.iter().any(|b| own.contains(&b.item)));
        if let Some((under, item)) = &mut self.under {
            *item = list.items.len();
            list.items.push(composite(&camera, *under, full, 1.0));
        }
    }

    /// The backdrop that item `item` is, if it is drawn.
    pub fn of(&self, item: usize) -> Option<&Backdrop> {
        self.all.iter().find(|backdrop| backdrop.item == item)
    }

    /// `damage` with where a blur of what it changed is seen.
    pub fn spread(&self, damage: Option<Rect>) -> Option<Rect> {
        self.all
            .iter()
            .fold(damage, |damage, Backdrop { blur, .. }| {
                let changed = damage.filter(|damage| damage.intersect(&blur.area).is_some());
                changed.map_or(damage, |damage| union(Some(damage), Some(blur.shown)))
            })
    }
}

#[cfg(test)]
#[path = "backdrops_tests.rs"]
mod tests;
