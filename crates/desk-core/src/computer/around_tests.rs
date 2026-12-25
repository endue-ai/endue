//! A plain yes, Return and what stands round them (ADR 0896): dialogs of an app and of a page, a
//! notice, a form, a whole page of other words, a field beside its button, and what nothing tells.

use desk_computer::Rect;
use desk_computer::fake::FakeComputer;
use desk_computer::keys::Chord;

use super::*;

const PID: i32 = 7;

fn node(role: &str, children: Vec<Node>) -> Node {
    Node::new(Element::new(role)).with(children)
}

fn text(said: &str) -> Node {
    Node::new(Element::new("AXStaticText").value(said))
}

fn button(name: &str) -> Node {
    Node::new(Element::new("AXButton").title(name))
}

fn dialog(children: Vec<Node>) -> Node {
    let window = Element::new("AXWindow").subrole("AXDialog");
    Node::new(window).with(children)
}

/// An app with `window`, and what it has at `path`.
fn app(window: Node, path: &[u32]) -> (FakeComputer, Element) {
    let root = node("AXApplication", vec![window]);
    let at = |node: &Node, i: &u32| node.children[usize::try_from(*i).unwrap()].clone();
    let mut element = path.iter().fold(root.clone(), |n, i| at(&n, i)).element;
    element.path = path.to_vec();
    (FakeComputer::new().with_tree(PID, root), element)
}

fn press() -> Action {
    Action::Perform {
        element: ElementRef::new(PID, vec![0]),
        action: AxAction::Press,
    }
}

fn key(chord: &str) -> Action {
    Action::Key(Chord::parse(chord).unwrap())
}

/// What `action` costs on what is at `path` of `window`, and the words that say so.
fn asked(window: Node, path: &[u32], action: &Action) -> Option<(Risk, Option<String>)> {
    let (computer, element) = app(window, path);
    of(&computer, PID, action, Some(&element)).map(|asked| (asked.risk, asked.words))
}

fn says(risk: Risk, words: &str) -> Option<(Risk, Option<String>)> {
    Some((risk, Some(words.to_owned())))
}

#[test]
fn a_plain_yes_costs_what_the_dialog_over_it_asks_for() {
    let (asks, more) = ("정말 삭제하시겠습니까?", "이 동작은 취소할 수 없습니다.");
    let alert = || dialog(vec![text(asks), text(more), button("취소"), button("확인")]);
    let sure = &format!("{asks} {more}");
    let yes = [0, 3];
    assert_eq!(asked(alert(), &yes, &press()), says(Risk::Delete, sure));
    assert_eq!(
        asked(alert(), &yes, &key("space")),
        says(Risk::Delete, sure)
    );
    assert_eq!(
        asked(alert(), &yes, &key("return")),
        says(Risk::Delete, sure)
    );
    // Its other button says itself that nothing happens, and other keys press nothing.
    assert_eq!(asked(alert(), &[0, 2], &press()), None);
    assert_eq!(asked(alert(), &yes, &key("escape")), None);
    assert_eq!(asked(alert(), &yes, &key("shift+return")), None);
    let harmless = dialog(vec![
        text("변경 내용을 저장할까요?"),
        button("취소"),
        button("확인"),
    ]);
    assert_eq!(asked(harmless, &[0, 2], &press()), None);
}

#[test]
fn a_page_asks_in_a_part_of_it_and_its_other_words_are_no_question() {
    let question = |title: &str| {
        node(
            "AXGroup",
            vec![
                Node::new(Element::new("AXHeading").title(title)),
                node("AXGroup", vec![text("되돌릴 수 없어요.")]),
                node("AXGroup", vec![button("취소"), button("확인")]),
            ],
        )
    };
    let page = |title: &str| {
        let mut all: Vec<Node> = (0..12).map(|n| button(&format!("메뉴 {n}"))).collect();
        all.push(text("계정을 삭제하시겠습니까? 여기에서 할 수 있어요."));
        all.push(question(title));
        node("AXWindow", vec![node("AXWebArea", all)])
    };
    let yes = [0, 0, 13, 2, 1];
    let found = asked(page("사진 삭제"), &yes, &press());
    assert_eq!(found, says(Risk::Delete, "사진 삭제"));
    assert_eq!(asked(page("사진 저장"), &yes, &press()), None);
    // A page that has little else is read whole, and one with more than a look reads not at all.
    let long = |n: u32| {
        let rows = (0..n).map(|i| text(&format!("{i}번째 줄"))).collect();
        let list = node("AXGroup", rows);
        let sure = text("모두 삭제할까요?");
        dialog(vec![list, sure, button("취소"), button("확인")])
    };
    let sure = says(Risk::Delete, "모두 삭제할까요?");
    assert_eq!(asked(long(150), &[0, 3], &press()), sure);
    assert_eq!(asked(long(400), &[0, 3], &press()), None);
}

#[test]
fn a_notice_with_one_button_asks_nothing() {
    let notice = dialog(vec![text("파일이 삭제되었습니다."), button("확인")]);
    assert_eq!(asked(notice, &[0, 1], &press()), None);
    // A window's own buttons are no way out of a question.
    let close = Element::new("AXButton").subrole("AXCloseButton");
    let window = node(
        "AXWindow",
        vec![Node::new(close), text("삭제되었습니다."), button("확인")],
    );
    assert_eq!(asked(window, &[0, 2], &press()), None);
}

#[test]
fn a_sentence_in_pieces_and_a_list_of_the_persons_own_are_read_as_they_are() {
    let pieces = node(
        "AXSheet",
        vec![
            text("“여름 사진”을"),
            text("보내"),
            text("시겠습니까?"),
            button("아니요"),
            button("예"),
        ],
    );
    let whole = "“여름 사진”을 보내 시겠습니까?";
    assert_eq!(asked(pieces, &[0, 4], &press()), says(Risk::Send, whole));
    let listed = dialog(vec![
        node("AXTable", vec![text("delete me.txt"), text("삭제할까요?")]),
        text("이 파일들을 열까요?"),
        button("취소"),
        button("확인"),
    ]);
    assert_eq!(asked(listed, &[0, 3], &press()), None);
}

#[test]
fn return_presses_the_button_the_window_has_ready() {
    let save = dialog(vec![
        text("저장하시겠습니까?"),
        Node::new(Element::new("AXTextField").title("이름")),
        button("저장 안 함"),
        button("저장"),
    ]);
    let (computer, name) = app(save, &[0, 1]);
    // Nothing says which button it is: the dearest beside the field.
    let found = of(&computer, PID, &key("return"), Some(&name)).unwrap();
    assert_eq!(found.risk, Risk::Delete);
    let computer = computer.with_default_button(vec![0, 3]);
    assert_eq!(of(&computer, PID, &key("return"), Some(&name)), None);
    let computer = computer.with_default_button(vec![0, 2]);
    let found = of(&computer, PID, &key("return"), None).unwrap();
    let ready = found.button.as_ref().and_then(Element::name);
    assert_eq!((found.risk, ready), (Risk::Delete, Some("저장 안 함")));
    // In a text of several lines it is a new line.
    let note = Element::new("AXTextArea");
    assert_eq!(of(&computer, PID, &key("return"), Some(&note)), None);
}

#[test]
fn return_in_a_field_of_a_page_presses_the_button_beside_it() {
    let form = |field: Element, send: &str| {
        let row = vec![Node::new(field), button("금액 지우기"), button(send)];
        node(
            "AXWindow",
            vec![node("AXWebArea", vec![node("AXGroup", row)])],
        )
    };
    let field = || Element::new("AXTextField").title("받는 사람");
    let at = [0, 0, 0, 0];
    let typed = Action::Text("Dana\n".to_owned());
    for action in [key("return"), typed] {
        let (computer, element) = app(form(field(), "결제하기"), &at);
        let found = of(&computer, PID, &action, Some(&element)).unwrap();
        let pressed = found.button.as_ref().and_then(Element::name);
        assert_eq!((found.risk, pressed), (Risk::Pay, Some("결제하기")));
    }
    assert_eq!(asked(form(field(), "다음"), &at, &key("return")), None);
    assert_eq!(
        asked(
            form(field(), "결제하기"),
            &at,
            &Action::Text("Dana".to_owned())
        ),
        None,
        "typing presses nothing"
    );
    // A search, by its kind or its name, and an address bar, whose window holds a Share button.
    let search = Element::new("AXTextField").subrole("AXSearchField");
    assert_eq!(asked(form(search, "구매"), &at, &key("return")), None);
    let named = Element::new("AXTextField").title("상품 검색");
    assert_eq!(asked(form(named, "구매"), &at, &key("return")), None);
    let bar = node(
        "AXToolbar",
        vec![Node::new(Element::new("AXTextField")), button("공유")],
    );
    let browser = node("AXWindow", vec![bar]);
    assert_eq!(asked(browser, &[0, 0, 0], &key("return")), None);
    let own = node(
        "AXWindow",
        vec![Node::new(Element::new("AXTextField")), button("보내기")],
    );
    assert_eq!(asked(own, &[0, 0], &key("return")), None, "its app decides");
}

#[test]
fn a_click_on_a_yes_finds_its_place_in_the_app_by_the_point() {
    let framed = |mut node: Node, x: f64| {
        node.element.frame = Some(Rect::new(x, 100.0, 80.0, 30.0));
        node
    };
    let alert = dialog(vec![
        text("이 앱을 설치할까요?"),
        framed(button("취소"), 0.0),
        framed(button("확인"), 100.0),
    ]);
    let (computer, mut yes) = app(alert, &[0, 2]);
    yes.path = Vec::new();
    let computer = computer.with_apps(vec![desk_computer::apps::App {
        pid: PID,
        name: "An app".to_owned(),
        bundle_id: None,
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }]);
    let click = |button| {
        let at = Point::new(120.0, 110.0);
        let count = 1;
        let action = Action::Mouse(Mouse::Click { at, button, count });
        of(&computer, PID, &action, Some(&yes)).map(|asked| asked.risk)
    };
    assert_eq!(click(Button::Left), Some(Risk::Agree));
    assert_eq!(click(Button::Right), None, "it only opens a menu");
    // A computer that cannot tell the place says nothing.
    let gone = FakeComputer::new();
    let action = Action::Mouse(Mouse::Click {
        at: Point::new(120.0, 110.0),
        button: Button::Left,
        count: 1,
    });
    assert_eq!(of(&gone, PID, &action, Some(&yes)), None);
}
