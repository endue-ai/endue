//! The walk of a page from its top down: each element with all below it before the next, so what a
//! budget leaves out is the end of the page and not the words of every part of it.

use super::walker::offering;
use super::{Budget, Node, Source, Tree};

struct Walk<'a, S: Source> {
    source: &'a mut S,
    budget: Budget,
    nodes: u32,
    truncated: bool,
}

/// The tree of `pid` below `root` (at `path`) within `budget`, read in order.
pub(super) fn tree<S: Source>(
    source: &mut S,
    pid: i32,
    root: S::Handle,
    path: Vec<u32>,
    budget: Budget,
) -> Tree {
    let mut walk = Walk {
        source,
        budget: budget.clamped(),
        nodes: 0,
        truncated: false,
    };
    let root = walk.node(&root, path, 0);
    Tree {
        pid,
        root,
        nodes: walk.nodes,
        truncated: walk.truncated,
    }
}

impl<S: Source> Walk<'_, S> {
    fn node(&mut self, at: &S::Handle, path: Vec<u32>, depth: u32) -> Node {
        let mut node = Node::new(self.source.element(at));
        node.element.path = path;
        if !self.budget.bare {
            offering(self.source, at, &mut node.element);
        }
        self.nodes += 1;
        if depth >= self.budget.depth || self.nodes >= self.budget.nodes {
            let count = self.source.child_count(at);
            self.truncated |= count > 0;
            node.child_count = Some(count);
            return node;
        }
        let children = self.source.children(at);
        node.child_count = u32::try_from(children.len()).ok();
        for (child, position) in children.iter().zip(0..) {
            if self.nodes >= self.budget.nodes {
                self.truncated = true;
                break;
            }
            let mut path = node.element.path.clone();
            path.push(position);
            node.children.push(self.node(child, path, depth + 1));
        }
        node
    }
}
