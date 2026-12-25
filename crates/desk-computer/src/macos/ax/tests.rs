//! The test process has no UI. The driver must reject it before trying to read one.
use super::*;
use crate::ax::{Budget, Query};

fn local() -> i32 {
    i32::try_from(std::process::id()).unwrap()
}

fn refused<T: std::fmt::Debug>(result: Result<T, Error>) {
    let error = result.unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied, "{error:?}");
    assert!(error.message.contains("other apps"), "{error:?}");
}

#[test]
fn a_search_cannot_read_this_process() {
    let root = ElementRef::app(local());
    refused(find(&root, &Query::any(), Budget::default()));
}

#[test]
fn a_subtree_cannot_read_this_process() {
    let root = ElementRef::new(local(), vec![0]).expecting("AXWindow");
    refused(tree(&root, Budget::default()));
}

#[test]
fn actions_cannot_resolve_elements_in_this_process() {
    let button = ElementRef::new(local(), vec![0, 1]).expecting("AXButton");
    refused(perform(&button, AxAction::Press));
    refused(set(&button, &Setting::Focused(true)));
}
