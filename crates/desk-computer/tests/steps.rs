//! A task written as steps by app, role and title (ADR 0833): an app's open only when the app
//! changes, a press into a field and the text after it as one set, a field's later value in place
//! of its earlier one, chords in a row as one keys step, and what no step can say left, a secure
//! field's value above all.

use desk_computer::apps::App;
use desk_computer::ax::Element;
use desk_computer::steps::{Doing, MAX_STEPS, Named, Step, StepApp, Writer, named};

fn app(pid: i32, name: &str, bundle: Option<&str>) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: bundle.map(str::to_owned),
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }
}

fn numbers() -> App {
    app(40, "Numbers", Some("com.apple.Numbers"))
}

fn mail() -> App {
    app(41, "Mail", Some("com.apple.mail"))
}

fn at(app: &App) -> StepApp {
    StepApp::of(app).unwrap()
}

fn element(role: &str, title: &str) -> Named {
    Named {
        role: role.to_owned(),
        title: Some(title.to_owned()),
    }
}

fn open(app: &App) -> Step {
    Step {
        app: at(app),
        element: None,
        doing: Doing::Open,
    }
}

fn press(app: &App, role: &str, title: &str) -> Step {
    Step {
        app: at(app),
        element: Some(element(role, title)),
        doing: Doing::Press,
    }
}

fn set(app: &App, role: &str, title: &str, value: &str) -> Step {
    Step {
        app: at(app),
        element: Some(element(role, title)),
        doing: Doing::Set(value.to_owned()),
    }
}

#[test]
fn steps_name_the_app_the_role_and_the_title_never_a_point() {
    let mut writer = Writer::new();
    let export = Element::new("AXButton").title("Export");
    writer.press(&numbers(), &export);
    writer.press(&numbers(), &Element::new("AXMenuItem").title("PDF"));
    writer.press(&mail(), &Element::new("AXButton").description("Send"));
    let (steps, left) = writer.finish();
    assert_eq!(
        steps,
        [
            open(&numbers()),
            press(&numbers(), "AXButton", "Export"),
            press(&numbers(), "AXMenuItem", "PDF"),
            open(&mail()),
            press(&mail(), "AXButton", "Send"),
        ],
        "an open only where the app changes, a description when there is no title"
    );
    assert_eq!(left, 0);
}

#[test]
fn a_fields_contents_never_name_it_but_a_static_texts_value_does() {
    let field = Element::new("AXTextField").description("Week").value("51");
    assert_eq!(named(&field), element("AXTextField", "Week"));
    let unnamed = Element::new("AXTextField").value("51");
    assert_eq!(
        named(&unnamed),
        Named {
            role: "AXTextField".to_owned(),
            title: None
        }
    );
    let label = Element::new("AXStaticText").value("Total");
    assert_eq!(named(&label), element("AXStaticText", "Total"));
}

#[test]
fn a_press_into_a_field_and_the_text_after_it_are_one_set() {
    let mut writer = Writer::new();
    let week = Element::new("AXTextField").title("Week");
    writer.press(&numbers(), &week);
    writer.text(&numbers(), None, "5");
    writer.text(&numbers(), None, "1");
    writer.keys(&numbers(), &["return".to_owned()]);
    let (steps, left) = writer.finish();
    assert_eq!(
        steps,
        [
            open(&numbers()),
            set(&numbers(), "AXTextField", "Week", "51"),
            Step {
                app: at(&numbers()),
                element: None,
                doing: Doing::Keys(vec!["return".to_owned()]),
            },
        ]
    );
    assert_eq!(left, 0);
}

#[test]
fn typing_goes_into_the_focused_field_and_a_later_value_replaces_the_earlier() {
    let mut writer = Writer::new();
    let total = Element::new("AXTextField").title("Total");
    writer.text(&numbers(), Some(&total), "12");
    writer.set(&numbers(), &total, "1200");
    let (steps, _) = writer.finish();
    assert_eq!(
        steps,
        [
            open(&numbers()),
            set(&numbers(), "AXTextField", "Total", "1200")
        ]
    );
}

#[test]
fn chords_in_a_row_are_one_keys_step() {
    let mut writer = Writer::new();
    writer.keys(&numbers(), &["cmd+a".to_owned()]);
    writer.keys(&numbers(), &["cmd+c".to_owned()]);
    writer.press(&numbers(), &Element::new("AXButton").title("Done"));
    writer.keys(&numbers(), &["cmd+s".to_owned()]);
    let (steps, _) = writer.finish();
    let keys = |chords: &[&str]| Step {
        app: at(&numbers()),
        element: None,
        doing: Doing::Keys(chords.iter().map(|c| (*c).to_owned()).collect()),
    };
    assert_eq!(
        steps,
        [
            open(&numbers()),
            keys(&["cmd+a", "cmd+c"]),
            press(&numbers(), "AXButton", "Done"),
            keys(&["cmd+s"]),
        ]
    );
}

#[test]
fn a_secure_fields_value_is_never_written() {
    let mut writer = Writer::new();
    let password = Element::new("AXTextField")
        .subrole("AXSecureTextField")
        .title("Password");
    writer.press(&mail(), &password);
    writer.text(&mail(), None, "hunter2");
    writer.set(&mail(), &password, "hunter2");
    let (steps, left) = writer.finish();
    assert_eq!(steps, [open(&mail())], "the focus moved, nothing was kept");
    assert_eq!(left, 2, "the typing and the set are both left");
    let text = format!("{steps:?}");
    assert!(!text.contains("hunter2"), "{text}");
}

#[test]
fn what_no_step_can_say_is_left() {
    let mut writer = Writer::new();
    writer.text(&numbers(), None, "into nothing named");
    writer.press(&app(7, "Tool", None), &Element::new("AXButton").title("Go"));
    writer.leave();
    let (steps, left) = writer.finish();
    assert!(steps.is_empty(), "{steps:?}");
    assert_eq!(left, 3);
}

#[test]
fn a_task_holds_at_most_fifty_steps() {
    let mut writer = Writer::new();
    for n in 0..MAX_STEPS + 5 {
        writer.press(
            &numbers(),
            &Element::new("AXButton").title(format!("Button {n}")),
        );
    }
    let (steps, left) = writer.finish();
    assert_eq!(steps.len(), MAX_STEPS);
    assert_eq!(left, 6, "the open took one place");
}
