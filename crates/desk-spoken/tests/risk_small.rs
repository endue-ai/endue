//! What tells a small act from a costly one where nobody is asked for the small ones (ADR 0974):
//! the names on pages that book and cancel, the buttons that hand in a form, and a move that takes
//! the place of something.

use desk_spoken::Risk;

#[test]
fn a_booking_costs_and_so_does_taking_it_back() {
    for name in ["예매하기", "발권하기", "Confirm booking", "승차권 예매하기"] {
        assert_eq!(Risk::named(name), Some(Risk::Pay), "{name}");
    }
    for name in [
        "예매 취소",
        "예약취소",
        "해지하기",
        "환불하기",
        "Cancel subscription",
        "Cancel booking",
    ] {
        assert_eq!(Risk::named(name), Some(Risk::Delete), "{name}");
    }
    for name in [
        "승차권 예매",
        "예매 안내",
        "환불 규정",
        "취소",
        "Cancel",
        "조회하기",
        "다음",
        "Booking details",
        "열차 조회",
    ] {
        assert_eq!(Risk::named(name), None, "{name}");
    }
}

#[test]
fn a_button_that_hands_in_a_form_costs_what_stands_over_it() {
    for name in ["등록", "등록하기", "신청하기", "접수하기"] {
        assert!(Risk::says_yes("button", name), "{name}");
        assert_eq!(Risk::named(name), None, "{name}");
    }
    assert!(!Risk::says_yes("button", "등록번호") && !Risk::says_yes("button", "회원 등록 안내"));
}

#[test]
fn a_move_replaces_only_where_it_says_so() {
    for name in [
        "Replace",
        "대치",
        "置き換え",
        "替换",
        "Remplacer",
        "Ersetzen",
    ] {
        assert!(Risk::replaces(name), "{name}");
        assert_eq!(Risk::named(name), Some(Risk::Move), "{name}");
    }
    assert!(Risk::replaces(
        "\"메모.txt\" 파일이 이미 있습니다. 덮어쓰겠습니까?"
    ));
    for name in [
        "Rename",
        "Move to…",
        "이름 변경",
        "옮기기",
        "Replacement",
        "",
    ] {
        assert!(!Risk::replaces(name), "{name}");
    }
}
