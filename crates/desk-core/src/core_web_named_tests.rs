//! What an act on a page costs by what the page says it reaches (ADR 0974).

use serde_json::{Value, json};

use super::*;

fn act(action: Value) -> WebAction {
    serde_json::from_value(action).unwrap()
}

fn press() -> WebAction {
    act(json!({ "do": "press", "ref": "e1" }))
}

fn key(key: &str) -> WebAction {
    act(json!({ "do": "key", "key": key }))
}

fn named(said: Value) -> WebNamed {
    serde_json::from_value(said).unwrap()
}

fn button(name: &str) -> WebNamed {
    named(json!({ "kind": "button", "name": name, "buttons": 2 }))
}

#[test]
fn the_ordinary_steps_of_a_search_cost_nothing() {
    for name in [
        "조회하기",
        "다음",
        "Search",
        "열차 선택",
        "로그인",
        "장바구니 담기",
        "닫기",
    ] {
        assert_eq!(button(name).cost(&press()), Cost::None, "{name}");
    }
    let field = named(json!({ "kind": "field", "name": "출발역", "submit": "조회하기" }));
    assert_eq!(field.cost(&press()), Cost::None);
    assert_eq!(field.cost(&key("Enter")), Cost::None);
    assert_eq!(field.cost(&key("Backspace")), Cost::None);
    let search = named(json!({ "kind": "field", "searches": true }));
    let submitted = act(json!({ "do": "type", "ref": "e2", "text": "부산", "submit": true }));
    assert_eq!(search.cost(&submitted), Cost::None);
}

#[test]
fn what_pays_deletes_or_sends_costs_by_its_own_name() {
    for (name, risk) in [
        ("결제하기", Risk::Pay),
        ("Place order", Risk::Pay),
        ("예매하기", Risk::Pay),
        ("계정 삭제", Risk::Delete),
        ("예약 취소", Risk::Delete),
        ("보내기", Risk::Send),
        ("게시", Risk::Send),
        ("전체 동의", Risk::Agree),
    ] {
        assert_eq!(button(name).cost(&press()), Cost::Of(risk), "{name}");
    }
    assert!(Cost::Of(Risk::Pay).every_time() && Cost::Of(Risk::Delete).every_time());
    assert!(!Cost::Of(Risk::Send).every_time() && !Cost::Unread.every_time());
}

#[test]
fn a_link_only_leads_somewhere_unless_its_short_name_pays_deletes_or_sends() {
    let link = |name: &str| named(json!({ "kind": "link", "name": name, "leads": true }));
    for name in [
        "승차권 예매",
        "앱 설치 안내",
        "허용 범위",
        "카카오페이 결제 오류, 오늘 오후 복구 완료돼 정상 이용",
        "",
    ] {
        assert_eq!(link(name).cost(&press()), Cost::None, "{name}");
    }
    assert_eq!(link("삭제").cost(&press()), Cost::Of(Risk::Delete));
    assert_eq!(link("바로 구매").cost(&press()), Cost::Of(Risk::Pay));
    // One that leads nowhere is a button by another name.
    let here = named(json!({ "kind": "link", "name": "설치" }));
    assert_eq!(here.cost(&press()), Cost::Of(Risk::Agree));
    assert_eq!(link("삭제").cost(&key("Space")), Cost::None, "it scrolls");
}

#[test]
fn a_button_that_only_says_yes_costs_what_stands_over_it() {
    let over = |name: &str, lines: Value, buttons: u64| {
        named(json!({ "kind": "button", "name": name, "buttons": buttons, "lines": lines }))
    };
    let line = |text: &str, heading: bool| json!({ "text": text, "heading": heading });
    let pays = over("확인", json!([line("52,800원을 결제할까요?", false)]), 2);
    assert_eq!(pays.cost(&press()), Cost::Of(Risk::Pay));
    let total = over("계속", json!([line("결제 금액 52,800원", false)]), 2);
    assert_eq!(total.cost(&press()), Cost::Of(Risk::Pay));
    let told = over("확인", json!([line("삭제되었습니다.", false)]), 1);
    assert_eq!(told.cost(&press()), Cost::None, "one button only tells");
    let plain = over("확인", json!([line("좌석을 골라 주세요", true)]), 2);
    assert_eq!(plain.cost(&press()), Cost::None);
    let no = over("취소", json!([line("삭제할까요?", true)]), 2);
    assert_eq!(no.cost(&press()), Cost::None);
}

#[test]
fn a_cookie_notice_is_no_agreement() {
    let notice = |name: &str, text: &str| {
        named(json!({ "kind": "button", "name": name, "buttons": 3,
            "lines": [{ "text": text, "heading": false }] }))
    };
    let cookies = "이 사이트는 쿠키를 사용합니다.";
    assert_eq!(notice("모두 허용", cookies).cost(&press()), Cost::None);
    assert_eq!(notice("Allow all cookies", "").cost(&press()), Cost::None);
    let terms = notice("동의하고 계속", "이용약관을 확인하세요");
    assert_eq!(terms.cost(&press()), Cost::Of(Risk::Agree));
    assert_eq!(notice("결제", cookies).cost(&press()), Cost::Of(Risk::Pay));
}

#[test]
fn what_was_written_as_a_comment_is_sent_by_its_button_and_by_return() {
    let beside = |name: &str, written: Value| {
        named(json!({ "kind": "button", "name": name, "buttons": 2, "written": written }))
    };
    assert_eq!(
        beside("등록", json!(["댓글"])).cost(&press()),
        Cost::Of(Risk::Send)
    );
    assert_eq!(
        beside("Reply", json!(["Write a reply"])).cost(&press()),
        Cost::Of(Risk::Send)
    );
    assert_eq!(
        beside("Reply", json!([])).cost(&press()),
        Cost::None,
        "it opens the field"
    );
    assert_eq!(
        beside("등록", json!(["차량 번호"])).cost(&press()),
        Cost::None
    );
    let field = named(json!({ "kind": "field", "name": "메시지 입력" }));
    assert_eq!(field.cost(&key("Enter")), Cost::Of(Risk::Send));
    let pays = named(json!({ "kind": "field", "name": "쿠폰", "submit": "결제하기" }));
    assert_eq!(pays.cost(&key("Enter")), Cost::Of(Risk::Pay));
}

#[test]
fn a_button_with_no_name_sends_only_beside_a_message_that_waits() {
    let bare = |kind: &str, written: Value| named(json!({ "kind": kind, "written": written }));
    for kind in ["button", "item", "link", "checkbox"] {
        assert_eq!(bare(kind, json!([])).cost(&press()), Cost::None, "{kind}");
    }
    let plane = bare("button", json!(["메시지 입력"]));
    assert_eq!(plane.cost(&press()), Cost::Of(Risk::Send));
    let other = bare("button", json!(["출발역"]));
    assert_eq!(other.cost(&press()), Cost::None);
    assert_eq!(bare("field", json!([])).cost(&key("Enter")), Cost::None);
}

#[test]
fn a_key_where_nothing_has_the_keys_presses_nothing_and_a_delete_key_outside_a_field_deletes() {
    let page = WebNamed::default();
    assert_eq!(page.cost(&key("Enter")), Cost::None);
    assert_eq!(page.cost(&key("Space")), Cost::None);
    assert_eq!(page.cost(&key("Delete")), Cost::Of(Risk::Delete));
    let row = named(json!({ "kind": "item", "name": "받은 편지" }));
    assert_eq!(row.cost(&key("Backspace")), Cost::Of(Risk::Delete));
    assert_eq!(button("결제하기").cost(&key("Space")), Cost::Of(Risk::Pay));
}
