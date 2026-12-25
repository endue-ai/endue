//! Acceptance tests of #969: numbers for what can be pressed, and menu bar items by name, on
//! scripted trees and through `Control` over the fake.

use std::sync::Arc;

use desk_computer::ax::{
    AxAction, Budget, Element, ElementRef, Node, Tree, menu_item, numbered, pressable,
};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::{Action, Computer, Control, ErrorCode, Rect, Verdict};

fn button(title: &str, x: f64, y: f64) -> Node {
    Node::new(
        Element::new("AXButton")
            .title(title)
            .frame(Rect::new(x, y, 60.0, 20.0))
            .actions(&["AXPress"]),
    )
}

/// A tree with every element's path filled in, as a walk leaves it.
fn tree(root: Node) -> Tree {
    fn paths(node: &mut Node, path: Vec<u32>) {
        node.element.path = path.clone();
        for (at, child) in node.children.iter_mut().enumerate() {
            let mut below = path.clone();
            below.push(at as u32);
            paths(child, below);
        }
    }
    let mut root = root;
    paths(&mut root, Vec::new());
    let nodes = root.flatten().len() as u32;
    Tree {
        pid: 7,
        root,
        nodes,
        truncated: false,
    }
}

fn mail() -> Tree {
    let window =
        Node::new(Element::new("AXWindow").frame(Rect::new(0.0, 0.0, 800.0, 600.0))).with(vec![
            // Out of reading order on purpose.
            button("Delete", 220.0, 14.0),
            button("New", 10.0, 10.0),
            button("Reply", 80.0, 12.0),
            Node::new(
                Element::new("AXStaticText")
                    .title("Inbox")
                    .frame(Rect::new(10.0, 50.0, 80.0, 16.0)),
            ),
            button("Archive", 150.0, 10.0).with(vec![]),
            Node::new(
                Element::new("AXLink")
                    .title("endue.ai")
                    .frame(Rect::new(10.0, 100.0, 80.0, 16.0)),
            ),
            Node::new(
                Element::new("AXButton")
                    .title("Send")
                    .frame(Rect::new(10.0, 140.0, 60.0, 20.0))
                    .enabled(false),
            ),
            button("Hidden", 10.0, 900.0),
            Node::new(
                Element::new("AXButton")
                    .title("No frame")
                    .actions(&["AXPress"]),
            ),
            Node::new(Element::new("AXTextField").frame(Rect::new(10.0, 180.0, 300.0, 22.0))),
        ]);
    tree(Node::new(Element::new("AXApplication")).with(vec![window]))
}

#[test]
fn controls_are_numbered_in_reading_order() {
    let tree = mail();
    let found = numbered(&tree, Some(Rect::new(0.0, 0.0, 800.0, 600.0)));
    let titles: Vec<(u32, &str)> = found
        .iter()
        .map(|n| {
            (
                n.number,
                n.element.title.as_deref().unwrap_or(&n.element.role),
            )
        })
        .collect();
    assert_eq!(
        titles,
        [
            (1, "New"),
            (2, "Reply"),
            (3, "Archive"),
            (4, "Delete"),
            (5, "endue.ai"),
            (6, "AXTextField")
        ]
    );
    // The same tree gives the same numbers, and a number names its element again.
    assert_eq!(
        numbered(&tree, Some(Rect::new(0.0, 0.0, 800.0, 600.0))),
        found
    );
    let reply = found[1].reference(tree.pid);
    assert_eq!(
        (reply.pid, reply.path.as_slice(), reply.role.as_deref()),
        (7, &[0, 2][..], Some("AXButton"))
    );
}

#[test]
fn what_cannot_be_pressed_or_seen_gets_no_number() {
    let tree = mail();
    let all = numbered(&tree, None);
    let titles: Vec<&str> = all
        .iter()
        .filter_map(|n| n.element.title.as_deref())
        .collect();
    // Without an area the control far below is counted; the disabled, the text and the
    // frameless never are.
    assert!(titles.contains(&"Hidden"));
    for title in ["Send", "Inbox", "No frame"] {
        assert!(!titles.contains(&title), "{title}");
    }
    assert!(!pressable(
        &Element::new("AXGroup").frame(Rect::new(0.0, 0.0, 10.0, 10.0))
    ));
    assert!(pressable(
        &Element::new("AXGroup")
            .frame(Rect::new(0.0, 0.0, 10.0, 10.0))
            .actions(&["AXPress"])
    ));
}

/// An element as WebKit tells it: every one on a page has a menu, and what lies in a link is
/// pressed as the link is.
fn on_page(role: &str, says: &str, y: f64, pressed: bool) -> Node {
    let actions: &[&str] = match pressed {
        true => &["AXPress", "AXShowMenu", "AXScrollToVisible"],
        false => &["AXShowMenu", "AXScrollToVisible"],
    };
    let element = Element::new(role)
        .value(says)
        .frame(Rect::new(10.0, y, 200.0, 18.0))
        .actions(actions);
    Node::new(element)
}

#[test]
fn a_page_s_text_gets_no_number_and_a_link_gets_one() {
    let link = on_page("AXLink", "기사", 60.0, true).with(vec![
        on_page("AXImage", "사진", 62.0, true),
        on_page("AXStaticText", "제목", 60.0, true),
        on_page("AXButton", "저장", 90.0, true),
    ]);
    let page =
        Node::new(Element::new("AXWebArea").frame(Rect::new(0.0, 0.0, 800.0, 600.0))).with(vec![
            on_page("AXHeading", "오늘의 뉴스", 10.0, false),
            on_page("AXStaticText", "본문 첫 줄", 30.0, false),
            link,
            on_page("AXGroup", "눌리는 칸", 120.0, true).with(vec![on_page(
                "AXStaticText",
                "그 안의 글",
                121.0,
                false,
            )]),
            on_page("AXTextField", "", 150.0, false),
            on_page("AXGroup", "", 180.0, false),
        ]);
    let tree = tree(Node::new(Element::new("AXApplication")).with(vec![page]));
    let roles: Vec<String> = numbered(&tree, None)
        .into_iter()
        .map(|n| n.element.role)
        .collect();
    assert_eq!(roles, ["AXLink", "AXButton", "AXGroup", "AXTextField"]);
}

#[test]
fn of_two_at_the_same_place_the_one_a_press_does_something_to_is_numbered() {
    let words = on_page("AXTextField", "검색", 10.0, false);
    let cell = on_page("AXCell", "", 10.0, true).with(vec![words]);
    let tree = tree(Node::new(Element::new("AXApplication")).with(vec![cell]));
    let found = numbered(&tree, None);
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].element.role, "AXCell");
}

#[test]
fn a_control_wrapping_another_at_the_same_place_is_numbered_once() {
    let inner = button("Open", 10.0, 10.0);
    let outer = Node::new(
        Element::new("AXCell")
            .frame(Rect::new(10.0, 10.0, 60.0, 20.0))
            .actions(&["AXPress"]),
    )
    .with(vec![inner]);
    let tree = tree(Node::new(Element::new("AXApplication")).with(vec![outer]));
    let found = numbered(&tree, None);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].element.role, "AXButton");
}

fn menus() -> Node {
    let item = |title: &str| {
        Node::new(
            Element::new("AXMenuItem")
                .title(title)
                .actions(&["AXPress"]),
        )
    };
    let bar_item = |title: &str, items: Vec<Node>| {
        Node::new(Element::new("AXMenuBarItem").title(title))
            .with(vec![Node::new(Element::new("AXMenu")).with(items)])
    };
    let export = item("Export As").with(vec![
        Node::new(Element::new("AXMenu")).with(vec![item("PDF…"), item("PNG…")]),
    ]);
    let bar = Node::new(Element::new("AXMenuBar")).with(vec![
        bar_item("File", vec![item("New Window"), export, item("Print…")]),
        bar_item(
            "Edit",
            vec![
                item("Undo"),
                Node::new(Element::new("AXMenuItem").title("Redo").enabled(false)),
            ],
        ),
    ]);
    tree(
        Node::new(Element::new("AXApplication"))
            .with(vec![Node::new(Element::new("AXWindow").title("File")), bar]),
    )
    .root
}

#[test]
fn a_menu_item_is_found_by_the_titles_down_to_it() {
    let root = menus();
    let print = menu_item(&root, &["File", "Print"]).expect("File > Print");
    assert_eq!(print.title.as_deref(), Some("Print…"));
    assert_eq!(print.path, [1, 0, 0, 2]);
    assert_eq!(
        menu_item(&root, &["file", "export as", "pdf..."]).and_then(|e| e.title.as_deref()),
        Some("PDF…")
    );
    // From the menu bar itself too.
    assert!(menu_item(&root.children[1], &["Edit", "Undo"]).is_some());
}

#[test]
fn a_missing_disabled_or_empty_path_finds_nothing() {
    let root = menus();
    assert!(menu_item(&root, &["File", "Export"]).is_none());
    assert!(menu_item(&root, &["Edit", "Redo"]).is_none());
    assert!(menu_item(&root, &["View"]).is_none());
    assert!(menu_item::<&str>(&root, &[]).is_none());
    // A window titled like a menu is no menu.
    assert!(menu_item(&root, &["File", "New Window", "x"]).is_none());
}

#[test]
fn a_number_and_a_menu_item_are_pressed_through_control_behind_its_guard() {
    let root = Node::new(Element::new("AXApplication")).with(vec![
        Node::new(Element::new("AXWindow").frame(Rect::new(0.0, 0.0, 400.0, 300.0)))
            .with(vec![button("New", 10.0, 10.0), button("Reply", 80.0, 10.0)]),
        menus().children.remove(1),
    ]);
    let fake = Arc::new(FakeComputer::new().with_tree(7, root));
    let read = fake
        .tree(&ElementRef::app(7), Budget::new(8, 500))
        .expect("the tree reads");

    let reply = numbered(&read, None)
        .into_iter()
        .find(|n| n.number == 2)
        .expect("number 2");
    let undo = menu_item(&read.root, &["Edit", "Undo"])
        .expect("Edit > Undo")
        .reference(7);

    let refuse = Control::new(fake.clone(), |_: &Action| Verdict::Refuse("not now".into()));
    let press = Action::Perform {
        element: reply.reference(7),
        action: AxAction::Press,
    };
    assert_eq!(
        refuse.act(press.clone()).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    assert!(fake.acts().is_empty());

    let control = Control::new(fake.clone(), |_: &Action| Verdict::Allow);
    control.act(press).expect("number 2 is pressed");
    control
        .act(Action::Perform {
            element: undo.clone(),
            action: AxAction::Press,
        })
        .expect("Undo is picked");
    assert_eq!(
        fake.acts(),
        [
            Call::Perform(reply.reference(7), AxAction::Press),
            Call::Perform(undo, AxAction::Press),
        ]
    );
}
