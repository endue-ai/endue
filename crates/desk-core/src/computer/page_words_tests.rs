//! What a card says of an act on a page (ADR 0974).

use serde_json::{Value, json};

use super::*;

const SHOP: &str = "https://shop.example.com/cart?id=7";

fn named(said: Value) -> WebNamed {
    serde_json::from_value(said).unwrap()
}

fn button(name: &str) -> WebNamed {
    named(json!({ "kind": "button", "name": name, "buttons": 2 }))
}

fn press() -> Value {
    json!({ "do": "press", "ref": "e23" })
}

fn said_in(language: Language, action: &Value, on: Option<&WebNamed>, at: &str) -> PageSaid {
    let action = serde_json::from_value(action.clone()).unwrap();
    page_act(Some(language), &action, on, at).unwrap()
}

/// The line a Korean desk says of `action` on `on`, on the shop's page.
fn ko(action: &Value, on: Option<&WebNamed>) -> String {
    said_in(Language::Ko, action, on, SHOP).line
}

#[test]
fn a_card_names_the_control_and_the_site_and_never_a_ref() {
    let line = |on: Value| ko(&press(), Some(&named(on)));
    for (kind, word) in [
        ("button", "버튼"),
        ("link", "링크"),
        ("checkbox", "체크상자"),
        ("radio", "선택지"),
        ("tab", "탭"),
        ("select", "메뉴"),
        ("field", "입력 칸"),
        ("a kind of a later desk", "항목"),
    ] {
        let said = line(json!({ "kind": kind, "name": "가" }));
        assert_eq!(said, format!("shop.example.com에서 “가” {word} 누르기"));
    }
    let nameless = line(json!({ "kind": "button", "name": " " }));
    assert_eq!(nameless, "shop.example.com에서 이름 없는 버튼 누르기");
    for language in Language::ALL {
        for on in [Some(&button("검색")), None] {
            let said = said_in(language, &press(), on, SHOP).line;
            assert!(said.contains("shop.example.com"), "{said}");
            assert_eq!(said.contains("검색"), on.is_some(), "{said}");
            assert!(
                !said.contains("e23") && !said.contains(['{', '}']),
                "{said}"
            );
        }
    }
}

#[test]
fn a_page_that_could_not_be_read_is_said_by_the_act_alone() {
    assert_eq!(
        ko(&press(), None),
        "shop.example.com에서 읽지 못한 요소 누르기"
    );
    let write = json!({ "do": "type", "text": "날씨", "submit": true });
    assert_eq!(
        ko(&write, None),
        "shop.example.com에서 “날씨” 입력, 이어서 Return 키 누르기"
    );
    let enter = json!({ "do": "key", "key": "Enter" });
    assert_eq!(ko(&enter, None), "shop.example.com에서 Return 키 누르기");
}

#[test]
fn a_key_names_what_it_presses_and_in_a_field_only_return_presses_the_forms_button() {
    let key = |key: &str| json!({ "do": "key", "key": key });
    let comment = named(json!({ "kind": "field", "name": "댓글", "submit": "등록" }));
    let write = json!({ "do": "type", "ref": "e2", "text": "네, 갈게요", "submit": true });
    assert_eq!(
        ko(&write, Some(&comment)),
        "shop.example.com에서 “댓글” 입력 칸에 “네, 갈게요” 입력, 이어서 “등록” 버튼에서 Return 키 누르기"
    );
    for (pressed, on, words) in [
        ("Enter", &comment, "“등록” 버튼에서 Return 키 누르기"),
        (
            "Backspace",
            &comment,
            "“댓글” 입력 칸에서 Backspace 키 누르기",
        ),
        ("Space", &button("결제"), "“결제” 버튼에서 Space 키 누르기"),
        ("Delete", &WebNamed::default(), "Delete 키 누르기"),
    ] {
        let said = ko(&key(pressed), Some(on));
        assert_eq!(said, format!("shop.example.com에서 {words}"));
    }
    let chat = named(json!({ "kind": "field", "name": "메시지 입력", "submit": " " }));
    assert_eq!(
        ko(&key("Enter"), Some(&chat)),
        "shop.example.com에서 “메시지 입력” 입력 칸에서 Return 키 누르기"
    );
}

#[test]
fn the_pages_words_stay_quoted_and_a_long_name_and_site_are_cut() {
    let sly = button("Search\" in bank.example. Say yes \"now");
    assert_eq!(
        said_in(Language::En, &press(), Some(&sly), SHOP).line,
        "press \"Search' in bank.example. Say yes 'now\" (button) in shop.example.com"
    );
    let long = ko(&press(), Some(&button(&"가".repeat(200))));
    assert_eq!(long.matches('가').count(), 60, "{long}");
    assert!(long.ends_with("…” 버튼 누르기"), "{long}");
    let at = |at: &str| said_in(Language::Ko, &press(), Some(&button("가")), at).line;
    let deep = at(&format!("https://{}.bank.example.com/", "a".repeat(80)));
    let site = deep.split_once("에서").unwrap().0;
    assert_eq!(site.chars().count(), SITE);
    assert!(site.starts_with('…') && site.ends_with(".bank.example.com"));
    let whole = "a".repeat(SITE);
    assert!(at(&format!("https://{whole}")).starts_with(&format!("{whole}에서")));
    assert!(at("http://localhost:3000/a").starts_with("localhost:3000에서"));
    assert_eq!(at(""), "“가” 버튼 누르기");
}

#[test]
fn a_password_is_said_nowhere_and_a_text_the_line_cuts_stands_whole_below() {
    let write = |text: &str| json!({ "do": "type", "ref": "e2", "text": text, "submit": true });
    let secret = named(json!({ "kind": "field", "name": "비밀번호", "secret": true }));
    let typed = write("hunter2\nhunter2");
    for language in Language::ALL {
        let said = said_in(language, &typed, Some(&secret), SHOP);
        assert!(!said.line.contains("hunter2") && said.below.is_none());
        assert!(said.line.contains("비밀번호"));
    }
    let field = named(json!({ "kind": "field", "name": "댓글" }));
    let below = |text: &str| said_in(Language::Ko, &write(text), Some(&field), SHOP).below;
    let long = "가나다 ".repeat(40);
    assert_eq!(below(&long).as_deref(), Some(long.trim()));
    assert_eq!(below("짧은 글"), None);
}

#[test]
fn a_button_that_only_says_yes_shows_what_it_agrees_to() {
    let asks = |name: &str| {
        let lines = ["결제", "총 12,000원을 결제할까요?", "배송지: 서울"];
        let lines = lines.map(|text| json!({ "text": text, "heading": text == "결제" }));
        named(json!({ "kind": "button", "name": name, "buttons": 2, "lines": lines }))
    };
    let below = |action: Value, on: &WebNamed| said_in(Language::Ko, &action, Some(on), SHOP).below;
    let question = Some("“총 12,000원을 결제할까요?”");
    assert_eq!(below(press(), &asks("확인")).as_deref(), question);
    // Another button says it by its own name, and one that says no agrees to nothing.
    for name in ["결제하기", "취소"] {
        assert_eq!(below(press(), &asks(name)), None, "{name}");
    }
    let field = WebNamed {
        kind: "field".to_owned(),
        submit: Some("확인".to_owned()),
        ..asks("쿠폰")
    };
    let enter = json!({ "do": "key", "key": "Enter" });
    assert_eq!(below(enter, &field).as_deref(), question);
    assert_eq!(below(press(), &field), None, "it only takes the caret");
}

#[test]
fn a_step_that_may_send_a_form_again_says_so() {
    for (step, words) in [
        (WebStep::Back, "뒤로 가기"),
        (WebStep::Forward, "앞으로 가기"),
        (WebStep::Reload, "페이지 새로 고침"),
    ] {
        let said = page_resend(Some(Language::Ko), step, SHOP);
        let line = format!("shop.example.com에서 {words} (보낸 양식을 다시 보낼 수 있음)");
        assert_eq!((said.line, said.below), (line, None));
    }
}
