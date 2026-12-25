//! The live accessibility tree under the shared walker. Each element is one message to its app: its
//! children come with its attributes, and what it offers is a second one, sent only for the elements
//! somebody wants to know it of (ADR 0980). A message takes as long whatever it asks, and a window has
//! hundreds of elements.

use std::cell::Cell;

use objc2_core_foundation::{CFArray, CFRetained, CFString};

use super::{
    ATTRIBUTES, CHILDREN, Handle, actions, answers, attributes, child_count, children, handles,
    names, read_bare, resolve_path,
};
use crate::Error;
use crate::ax::{self, Budget, Element, ElementRef, Query, Source, Tree};

/// An element on a walk, with what was told of it before the walk asked.
struct At {
    element: Handle,
    /// Its attributes, read already to see that it is the one a reference means.
    known: Cell<Option<Element>>,
    /// Its children, which came with its attributes.
    below: Cell<Option<Vec<Handle>>>,
}

impl At {
    fn new(element: Handle) -> Self {
        Self {
            element,
            known: Cell::new(None),
            below: Cell::new(None),
        }
    }
}

struct Live {
    names: CFRetained<CFArray<CFString>>,
}

impl Live {
    fn new() -> Self {
        Self {
            names: names(ATTRIBUTES.into_iter().chain([CHILDREN])),
        }
    }

    /// The attributes of `at`, its children put by.
    fn read(&self, at: &At) -> Element {
        // A list may be too long to be told in time: the element alone, then.
        let Some(mut told) = answers(&at.element, &self.names) else {
            return read_bare(&at.element);
        };
        if told.len() > ATTRIBUTES.len() {
            let below = told.pop().flatten();
            at.below.set(Some(below.map(handles).unwrap_or_default()));
        }
        attributes(&told)
    }
}

impl Source for Live {
    type Handle = At;

    fn children(&mut self, of: &At) -> Vec<At> {
        let below = of.below.take().unwrap_or_else(|| children(&of.element));
        below.into_iter().map(At::new).collect()
    }

    fn child_count(&mut self, of: &At) -> u32 {
        match of.below.take() {
            Some(below) => u32::try_from(below.len()).unwrap_or(u32::MAX),
            None => child_count(&of.element),
        }
    }

    fn element(&mut self, of: &At) -> Element {
        of.known.take().unwrap_or_else(|| self.read(of))
    }

    fn actions(&mut self, of: &At) -> Option<Vec<String>> {
        Some(actions(&of.element))
    }
}

/// The element `root` names, checked against what it expects, and a walk to go on from it.
fn from(root: &ElementRef) -> Result<(Live, At), Error> {
    let (live, at) = (Live::new(), At::new(resolve_path(root)?));
    if root.expects() {
        let mut now = live.read(&at);
        now.path.clone_from(&root.path);
        root.check(&now)?;
        at.known.set(Some(now));
    }
    Ok((live, at))
}

pub(in crate::macos) fn tree(root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
    let (mut live, at) = from(root)?;
    let path = root.path.clone();
    Ok(ax::tree(&mut live, root.pid, at, path, budget))
}

pub(in crate::macos) fn find(
    root: &ElementRef,
    query: &Query,
    budget: Budget,
) -> Result<Vec<Element>, Error> {
    let (mut live, at) = from(root)?;
    Ok(ax::find(&mut live, at, root.path.clone(), query, budget))
}
