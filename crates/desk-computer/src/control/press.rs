//! An element's own act. A press is what a person means by it also where the app offers none: the
//! keys go to a text field, a row is chosen, a control that has only a menu opens it.

use crate::ax::{AxAction, Budget, Element, ElementRef, Instead, Setting, instead};
use crate::{Computer, Error, ErrorCode, Permit};

/// Perform `action` on `target`; for a press that its app does not offer, what stands in for one.
pub(super) fn perform(
    computer: &dyn Computer,
    target: &ElementRef,
    action: AxAction,
    permit: &Permit,
) -> Result<Element, Error> {
    let done = computer.perform(target, action, permit);
    let unoffered = matches!(&done, Err(error) if error.code == ErrorCode::InvalidParams);
    if action != AxAction::Press || !unoffered {
        return done;
    }
    let read = computer.tree(target, Budget::new(0, 1)).ok();
    match read.and_then(|tree| instead(&tree.root.element)) {
        Some(Instead::Focus) => computer.set(target, &Setting::Focused(true), permit),
        Some(Instead::Act(other)) => computer.perform(target, other, permit),
        None => done,
    }
}
