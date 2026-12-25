//! What an act says on the card, the banner and in the log, in each language.

use desk_computer::Point;
use desk_computer::ax::ElementRef;
use desk_computer::keys::Chord;
use desk_computer::screen::WindowAct;

use super::*;

fn app(name: &str) -> App {
    App {
        pid: 412,
        name: name.to_owned(),
        bundle_id: None,
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }
}

fn on(element: Element) -> Aim {
    Aim {
        element: Some(element),
        ..Aim::default()
    }
}

fn of(language: Option<Language>, action: Action, aim: &Aim) -> Said {
    let kakao = app("카카오톡");
    let at = Where {
        app: Some(&kakao),
        end: None,
    };
    Said::of(language, &[action], aim, &at)
}

fn click(button: Button, count: u8) -> Action {
    let at = Point::new(120.0, 340.0);
    Action::Mouse(Mouse::Click { at, button, count })
}

#[test]
fn a_card_names_the_button_and_the_agent_is_told_the_same() {
    let send = on(Element::new("AXButton").title("보내기"));
    let said = of(Some(Language::Ko), click(Button::Left, 1), &send);
    assert_eq!(said.card, "카카오톡에서 “보내기” 버튼 클릭");
    assert_eq!(said.banner, "“보내기” 버튼 클릭");
    assert_eq!(
        said.summary,
        "click \"보내기\" (button) at (120, 340) in 카카오톡"
    );
    assert_eq!(said.detail, None);
    // What nothing names is said by its place, in the words the driver has for it.
    let said = of(None, click(Button::Left, 1), &Aim::default());
    assert_eq!(said.card, "click left at (120, 340) in 카카오톡");
    let said = of(Some(Language::Ko), click(Button::Left, 1), &Aim::default());
    assert_eq!(said.card, "카카오톡에서 (120, 340) 지점 클릭");
}

#[test]
fn every_act_on_a_control_names_it_in_every_language() {
    let element = || ElementRef::new(412, vec![0, 3]);
    let mut acts: Vec<Action> = AxAction::ALL
        .into_iter()
        .map(|action| Action::Perform {
            element: element(),
            action,
        })
        .collect();
    for button in [Button::Left, Button::Right, Button::Middle] {
        acts.extend((1..=3).map(|count| click(button, count)));
    }
    acts.push(Action::Set {
        element: element(),
        setting: Setting::Focused(true),
    });
    acts.push(Action::Set {
        element: element(),
        setting: Setting::Value("안녕".to_owned()),
    });
    acts.push(Action::Text("안녕".to_owned()));
    acts.push(Action::Mouse(Mouse::Drag {
        from: Point::new(1.0, 1.0),
        to: Point::new(9.0, 9.0),
    }));
    acts.push(Action::Key(Chord::parse("return").unwrap()));
    let aim = on(Element::new("AXRow").title("메모"));
    for language in Language::ALL {
        for act in &acts {
            let said = of(Some(language), act.clone(), &aim);
            for text in [&said.card, &said.banner, &said.summary] {
                assert!(text.contains("메모"), "{language:?}, {act:?}: {text}");
                assert!(!text.contains(['{', '}']), "{language:?}: {text}");
            }
        }
    }
}

#[test]
fn acts_on_apps_windows_and_the_wheel_are_said_in_every_language() {
    let window = Aim {
        window: Some(desk_computer::screen::Window {
            id: 7,
            pid: 412,
            app: "카카오톡".to_owned(),
            bundle_id: None,
            title: Some("메모".to_owned()),
            bounds: desk_computer::Rect::new(0.0, 0.0, 10.0, 10.0),
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        }),
        ..Aim::default()
    };
    for language in Language::ALL {
        for op in [AppOp::Activate, AppOp::Hide, AppOp::Quit, AppOp::ForceQuit] {
            let said = of(Some(language), Action::App { pid: 412, op }, &window);
            assert_eq!(said.card.matches("카카오톡").count(), 1, "{}", said.card);
        }
        for (dx, dy) in [(0, 3), (0, -3), (3, 0), (-3, 0)] {
            let scroll = Mouse::Scroll { at: None, dx, dy };
            let said = of(Some(language), Action::Mouse(scroll), &window);
            assert!(said.banner.contains('3'), "{}", said.banner);
        }
        let frame = desk_computer::Rect::new(0.0, 0.0, 9.0, 9.0);
        for act in [WindowAct::Close, WindowAct::Frame(frame)] {
            let said = of(Some(language), Action::Window { id: 7, act }, &window);
            assert!(said.card.contains("메모"), "{}", said.card);
        }
    }
}

#[test]
fn a_long_text_is_cut_in_the_line_and_whole_below_it_and_a_password_nowhere() {
    let long = "가나다 ".repeat(40);
    let field = on(Element::new("AXTextArea").title("메모"));
    let said = of(Some(Language::Ko), Action::Text(long.clone()), &field);
    assert!(
        said.card.contains('…') && said.card.chars().count() < 100,
        "{}",
        said.card
    );
    assert_eq!(said.detail.as_deref(), Some(long.trim()));
    let two = of(None, Action::Text("a\nb".to_owned()), &field);
    assert_eq!(two.detail.as_deref(), Some("a\nb"), "a line break is shown");
    let endless = of(None, Action::Text("x".repeat(9_000)), &field);
    assert_eq!(endless.detail.unwrap().chars().count(), WHOLE + 1);
    let secret = on(Element::new("AXTextField").subrole("AXSecureTextField"));
    for language in Language::ALL {
        let said = of(Some(language), Action::Text("hunter2 ".repeat(20)), &secret);
        let all = [
            said.card,
            said.banner,
            said.summary,
            said.detail.unwrap_or_default(),
        ];
        assert!(!all.concat().contains("hunter2"), "{all:?}");
    }
}

#[test]
fn a_drag_from_one_app_to_another_names_both() {
    let finder = app("Finder");
    let at = Where {
        app: Some(&finder),
        end: Some("Dock"),
    };
    let drag = [Action::Mouse(Mouse::Drag {
        from: Point::new(1.0, 1.0),
        to: Point::new(9.0, 9.0),
    })];
    let said = Said::of(Some(Language::Ko), &drag, &Aim::default(), &at);
    assert!(
        said.card.ends_with("(Finder에서 Dock까지)"),
        "{}",
        said.card
    );
    assert!(
        said.summary.ends_with("from Finder to Dock"),
        "{}",
        said.summary
    );
}

#[test]
fn several_keys_are_one_line() {
    let chords = ["up", "return"].map(|c| Action::Key(Chord::parse(c).unwrap()));
    let at = Where {
        app: None,
        end: None,
    };
    let ko = Said::of(Some(Language::Ko), &chords, &Aim::default(), &at);
    assert_eq!(ko.card, "up, return 키 누르기");
    assert_eq!(ko.summary, "press up, then press return");
}

#[test]
fn every_verb_of_a_built_in_app_is_said_in_the_desks_language() {
    let connectors = desk_spoken::builtin().unwrap();
    let mail = app("메일");
    let mut seen = std::collections::BTreeSet::new();
    for app in connectors.apps() {
        seen.extend(connectors.verbs(Some(&app.bundle)).into_keys());
    }
    assert!(seen.len() > 20, "{seen:?}");
    for name in &seen {
        assert!(
            find(None, &format!("do.{name}")).is_some(),
            "{name} has no words"
        );
    }
    let said = |language, name: &str, about| verb(language, name, about, &mail).1;
    assert_eq!(said(Some(Language::Ko), "send", None), "메일에서 보내기");
    let find_it = said(Some(Language::Ko), "find", Some("영수증"));
    assert_eq!(find_it, "메일에서 찾기: “영수증”");
    assert_eq!(said(None, "find", Some("bill")), "find: \"bill\" in 메일");
    // A verb of the person's own is told by its name.
    let own = said(Some(Language::Ko), "invoice.pdf", None);
    assert_eq!(own, "메일에서 “invoice.pdf” 실행");
}
