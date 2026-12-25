//! Hiding an app (ADR 0662) through `Control` over `FakeComputer`: the app named is hidden, the
//! running list says so, the others stay as they were, and activating it shows it again.

use desk_computer::Action;
use desk_computer::Control;
use desk_computer::apps::AppOp;
use desk_computer::fake::Call;

mod support;
use support::{PID, allow, fake};

#[test]
fn hide_hides_the_app_named_and_the_list_reports_it_hidden() {
    let fake = fake();
    let control = Control::new(fake.clone(), allow);
    let before = fake.running();
    assert!(before.iter().all(|app| !app.hidden), "{before:?}");

    let done = control
        .act(Action::App {
            pid: PID,
            op: AppOp::Hide,
        })
        .unwrap();
    assert!(
        done.summary.starts_with("hide the app of pid 412"),
        "{}",
        done.summary
    );
    assert_eq!(fake.acts(), [Call::App(PID, AppOp::Hide)]);
    let listed = desk_computer::Computer::apps(fake.as_ref()).unwrap();
    for app in &listed {
        assert_eq!(app.hidden, app.pid == PID, "{app:?}");
    }

    // Showing it again undoes the hide.
    control
        .act(Action::App {
            pid: PID,
            op: AppOp::Activate,
        })
        .unwrap();
    assert!(fake.running().iter().all(|app| !app.hidden));
}
