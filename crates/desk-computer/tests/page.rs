//! The page an app shows as text (ADR 0898), over the fake's trees: blocks, tables, links and marks
//! as they read, the main part alone, fields and passwords left out, a page larger than one walk,
//! the most characters, and a window with no page.

use desk_computer::ax::{Element, ElementRef, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::{ErrorCode, Page, Rect, page};

const PID: i32 = 412;

fn node(role: &str, children: Vec<Node>) -> Node {
    Node::new(Element::new(role)).with(children)
}

fn text(words: &str) -> Node {
    Node::new(Element::new("AXStaticText").value(words))
}

fn named(role: &str, name: &str, children: Vec<Node>) -> Node {
    Node::new(Element::new(role).title(name)).with(children)
}

/// A browser whose window holds a toolbar and a page of `body`.
fn browser(body: Vec<Node>) -> FakeComputer {
    let bar = node(
        "AXToolbar",
        vec![Node::new(
            Element::new("AXTextField").value("endue.ai/docs"),
        )],
    );
    let area = named("AXWebArea", "Docs", body);
    let window = named(
        "AXWindow",
        "Docs",
        vec![node("AXGroup", vec![bar, node("AXScrollArea", vec![area])])],
    );
    let behind = named(
        "AXWindow",
        "Other",
        vec![node("AXWebArea", vec![text("The window behind")])],
    );
    FakeComputer::new().with_tree(PID, node("AXApplication", vec![window, behind]))
}

fn read(computer: &FakeComputer) -> Page {
    page(computer, &ElementRef::app(PID), 20_000).unwrap()
}

#[test]
fn a_page_reads_as_it_is_laid_out() {
    let strong = Node::new(Element::new("AXGroup").subrole("AXStrongStyleGroup"));
    let row = |a: &str, b: &str| {
        let cell = |words: &str| node("AXCell", vec![node("AXGroup", vec![text(words)])]);
        node("AXRow", vec![cell(a), cell(b)])
    };
    let mark = |words: &str| Node::new(Element::new("AXListMarker").value(words));
    let computer = browser(vec![
        named("AXHeading", "Release notes", vec![text("Release notes")]),
        node(
            "AXGroup",
            vec![
                text("This is a "),
                named("AXLink", "link", vec![text("link")]),
                text(" and "),
                strong.with(vec![text("bold")]),
                text(", 그리고 한국어."),
            ],
        ),
        named("AXHeading", "Untold", vec![]),
        node(
            "AXList",
            vec![
                node("AXGroup", vec![mark("1."), text("First")]),
                node("AXGroup", vec![mark("2."), text("Second")]),
            ],
        ),
        node("AXTable", vec![row("이름", "값"), row("Total", "0")]),
        node(
            "AXGroup",
            vec![
                Node::new(Element::new("AXCheckBox").title("Buy milk").value("1")),
                text("Buy milk"),
            ],
        ),
        node(
            "AXGroup",
            vec![Node::new(
                Element::new("AXCheckBox").title("Send it").value("0"),
            )],
        ),
        node(
            "AXGroup",
            vec![
                Node::new(Element::new("AXImage").description("logo")),
                named("AXButton", "Save", vec![]),
                Node::new(Element::new("AXPopUpButton").value("Medium")),
            ],
        ),
    ]);
    assert_eq!(
        read(&computer).text,
        "Release notes\nThis is a link and bold, 그리고 한국어.\n\nUntold\n1. First\n2. Second\n\
         이름 | 값\nTotal | 0\n[x] Buy milk\n[ ] Send it\nSave Medium"
    );
    let page = read(&computer);
    assert_eq!(
        (page.title.as_deref(), page.window.as_deref()),
        (Some("Docs"), Some("Docs"))
    );
    assert!(!page.cut);
}

#[test]
fn a_fields_text_is_left_out_and_a_document_in_the_page_is_not() {
    let secret = Element::new("AXTextField").subrole("AXSecureTextField");
    let computer = browser(vec![
        text("Sign in"),
        Node::new(Element::new("AXTextField").value("mira@example.com")),
        Node::new(secret.value("hunter2")).with(vec![text("hunter2")]),
        Node::new(Element::new("AXTextArea").value("회의록 전체")).with(vec![
            node("AXGroup", vec![text("회의록")]),
            node("AXGroup", vec![text("예산 12억")]),
        ]),
    ]);
    assert_eq!(read(&computer).text, "Sign in\n회의록\n예산 12억");
}

#[test]
fn a_page_that_names_its_main_part_is_read_there_unless_that_says_too_little() {
    let main = |words: &str| {
        let main = Element::new("AXGroup").subrole("AXLandmarkMain");
        let link = |name: &str| node("AXGroup", vec![named("AXLink", name, vec![])]);
        let menu = node("AXGroup", vec![link("Home"), link("Pricing")]);
        browser(vec![menu, Node::new(main).with(vec![text(words)])])
    };
    let article = "가".repeat(200);
    assert_eq!(read(&main(&article)).text, article);
    assert_eq!(read(&main("Loading")).text, "Home\nPricing\nLoading");
}

#[test]
fn a_page_larger_than_one_walk_is_read_in_order_to_its_end() {
    // Wide and deep: 60 sections of 40 lines each, 2 461 elements.
    let section = |s: usize| {
        let lines = (0..40).map(|l| node("AXGroup", vec![text(&format!("line {s}.{l}"))]));
        node("AXGroup", lines.collect())
    };
    let computer = browser((0..60).map(section).collect());
    let all = page(&computer, &ElementRef::app(PID), 100_000).unwrap();
    let mut expected = (0..60).flat_map(|s| (0..40).map(move |l| format!("line {s}.{l}")));
    assert!(
        all.text
            .lines()
            .all(|line| expected.next().as_deref() == Some(line))
    );
    assert_eq!((expected.next(), all.cut), (None, false));
    // Read once more only when the first walk left some of it out and there is room for it.
    let walks = |most: usize| {
        let before = computer.calls().len();
        let read = page(&computer, &ElementRef::app(PID), most).unwrap();
        let tree = |call: &&Call| matches!(call, Call::Tree(_, budget) if budget.in_order);
        (read, computer.calls()[before..].iter().filter(tree).count())
    };
    let (start, walked) = walks(20);
    assert_eq!(
        (start.text.as_str(), start.cut),
        ("line 0.0\nline 0.1\nli", true)
    );
    assert_eq!((walked, walks(100_000).1), (1, 2));
}

#[test]
fn a_page_past_the_longest_walk_ends_where_that_did_and_says_so() {
    let rows = (0..3_000).map(|n| node("AXGroup", vec![text(&format!("row {n}"))]));
    let computer = browser(vec![node("AXList", rows.collect())]);
    let long = page(&computer, &ElementRef::app(PID), 100_000).unwrap();
    assert!(long.cut, "some of its rows were never read");
    let mut expected = (0..).map(|n| format!("row {n}"));
    assert!(
        long.text
            .lines()
            .all(|line| expected.next().as_deref() == Some(line))
    );
    assert_eq!(
        long.text.lines().count(),
        2_499,
        "5 000 elements, the page and its list too"
    );
}

#[test]
fn a_window_without_a_page_says_so() {
    let window = named("AXWindow", "Notes", vec![text("a note")]);
    let computer = FakeComputer::new().with_tree(PID, node("AXApplication", vec![window]));
    let none = page(&computer, &ElementRef::app(PID), 100).unwrap_err();
    assert_eq!(none.code, ErrorCode::NotFound);
    let gone = page(&computer, &ElementRef::app(7), 100).unwrap_err();
    assert_eq!(gone.code, ErrorCode::NotFound);
    // The window named is the one read, whichever is in front.
    let two = browser(vec![text("In front")]);
    let behind = page(&two, &ElementRef::new(PID, vec![1]), 100).unwrap();
    assert_eq!(behind.text, "The window behind");
    assert_eq!(
        (behind.title, behind.window.as_deref()),
        (None, Some("Other"))
    );
}

#[test]
fn what_stands_side_by_side_is_one_line() {
    let at = |words: &str, x: f64, y: f64| {
        let frame = Rect::new(x, y, 50.0, 16.0);
        node(
            "AXGroup",
            vec![Node::new(
                Element::new("AXStaticText").value(words).frame(frame),
            )],
        )
    };
    let computer = browser(vec![
        at("견적서.pdf", 0.0, 0.0),
        at("12월 3일", 200.0, 0.0),
        at("계약서.pdf", 0.0, 24.0),
        at("12월 4일", 200.0, 24.0),
    ]);
    assert_eq!(
        read(&computer).text,
        "견적서.pdf 12월 3일\n계약서.pdf 12월 4일"
    );
}
