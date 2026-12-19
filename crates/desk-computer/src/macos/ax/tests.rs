//! The test process has no UI. The driver must reject it before trying to read one.
use super::*;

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

#[test]
fn local_focus_keeps_the_app_without_entering_its_ui() {
    let app = App {
        pid: local(),
        name: "Test".into(),
        bundle_id: None,
        path: None,
        active: true,
        hidden: false,
        regular: true,
    };
    let focus = focus_of(app.clone());
    assert_eq!(focus.app, app);
    assert_eq!(focus.window, None);
    assert_eq!(focus.element, None);
    assert!(super::super::front::front(app.pid).unwrap().is_empty());
}
