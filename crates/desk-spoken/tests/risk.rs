//! What a press may cost, from the control's name alone (ADR 0896): the shared table in the desk's
//! six languages, the names that only look costly, long text, repeats and empty names.

use desk_spoken::{Risk, Tier, press_tier};

#[track_caller]
fn named(expected: Option<Risk>, names: &[&str]) {
    for name in names {
        assert_eq!(Risk::named(name), expected, "{name:?}");
    }
}

#[test]
fn a_button_that_costs_something_says_what_in_every_language() {
    named(
        Some(Risk::Pay),
        &[
            "Pay now",
            "Place Order",
            "결제하기",
            "지금 구매",
            "注文を確定する",
            "立即购买",
            "Payer",
            "S'abonner",
            "Jetzt kaufen",
            "Zahlungspflichtig bestellen",
        ],
    );
    named(
        Some(Risk::Delete),
        &[
            "Delete",
            "DELETE",
            "Move to Trash",
            "Don’t Save",
            "Don't Save",
            "삭제",
            "휴지통으로 이동",
            "저장 안 함",
            "削除",
            "删除",
            "Supprimer",
            "Löschen",
            "Nicht sichern",
            "Empty Trash",
        ],
    );
    named(
        Some(Risk::Send),
        &[
            "Send",
            "Send Message",
            "보내기",
            "送信",
            "发送",
            "Envoyer",
            "Senden",
            "공유하기",
        ],
    );
    named(
        Some(Risk::Run),
        &["Run", "실행", "実行", "运行", "Ausführen"],
    );
    named(
        Some(Risk::Record),
        &["Record", "녹음", "화면 녹화 시작", "録画"],
    );
    named(
        Some(Risk::Move),
        &["Rename", "이름 변경", "移动", "Umbenennen"],
    );
    named(
        Some(Risk::Agree),
        &["Allow", "허용", "설치", "許可", "I Agree", "Installieren"],
    );
}

#[test]
fn a_word_inside_another_or_a_name_that_only_looks_costly_is_none() {
    named(
        None,
        &[
            "Postpone",
            "Sender",
            "Resend later",
            "Reply",
            "Bookmarks",
            "Orders",
            "Order History",
            "Sort order",
            "Unsubscribe from thread view",
            "Run time",
            "Payments",
            "Removed items",
            "닫기",
            "주문 내역",
            "결제 수단",
            "게시판",
            "실행 취소",
            "다시 실행",
            "이동",
            "확인",
            "Enregistrer",
            "Sichern",
            "保存",
            "移動",
            "",
            "   ",
            "…",
            "OK",
            "Cancel",
            "12",
        ],
    );
}

#[test]
fn the_dearest_reading_wins_and_what_is_left_after_a_harmless_phrase_still_counts() {
    named(Some(Risk::Pay), &["Order and send", "주문 삭제"]);
    named(
        Some(Risk::Delete),
        &["Delete order history", "게시물 삭제", "Delete and share"],
    );
}

#[test]
fn an_ellipsis_opens_a_sheet_except_for_what_pays_or_deletes() {
    named(
        None,
        &["Share…", "공유...", "Rename…", "Move to…", "Install… "],
    );
    named(Some(Risk::Delete), &["Delete…", "삭제…"]);
    named(Some(Risk::Pay), &["Buy…"]);
}

#[test]
fn a_role_that_only_opens_or_holds_costs_nothing_and_long_text_is_no_name() {
    for role in [
        "AXMenuButton",
        "popupbutton",
        "AXTextField",
        "AXWindow",
        "AXGroup",
        "AXMenuBarItem",
    ] {
        assert_eq!(Risk::control(role, "Send"), None, "{role}");
    }
    for role in [
        "AXButton",
        "button",
        "AXMenuItem",
        "AXLink",
        "AXStaticText",
        "AXImage",
        "",
    ] {
        assert_eq!(Risk::control(role, "Send"), Some(Risk::Send), "{role:?}");
    }
    let line = "Could you please send me the report before the end of the day?";
    assert_eq!(Risk::control("AXLink", line), None);
    let button = "Delete all 1,204 items in this folder from this Mac for good";
    assert_eq!(Risk::control("AXButton", button), Some(Risk::Delete));
    let exact = format!("{}send", " ".repeat(3) + &"가".repeat(35) + " ");
    assert_eq!(
        Risk::control("AXCell", &exact),
        Some(Risk::Send),
        "40 characters are a name"
    );
    let over = format!("{} send", "가".repeat(36));
    assert_eq!(
        Risk::control("AXCell", &over),
        None,
        "41 are a line of text"
    );
}

#[test]
fn a_spoken_press_takes_the_number_a_yes_or_nothing() {
    let tiers = |names: &[&str], tier: Tier| {
        for name in names {
            assert_eq!(press_tier(name), tier, "{name}");
        }
    };
    tiers(&["Send", "Remove", "Discard", "공유", "結帳"], Tier::Code);
    tiers(&["Run", "녹화"], Tier::Confirm);
    tiers(&["Allow", "Rename", "Reply", "확인"], Tier::Now);
}

#[test]
fn a_button_that_only_agrees_costs_what_the_words_over_it_ask_for() {
    for name in [
        "OK",
        "ok",
        "확인",
        " 확인 ",
        "네",
        "계속하기",
        "はい",
        "确定",
        "Oui",
        "D’accord",
        "Ja",
        "Weiter",
        "Yes",
        "Continue…",
    ] {
        assert!(Risk::says_yes("AXButton", name), "{name}");
    }
    for name in [
        "",
        "Cancel",
        "취소",
        "확인하고 삭제",
        "OK, delete it",
        "Not now",
        "네이버",
        "다음",
        "Next",
        "12",
    ] {
        assert!(!Risk::says_yes("AXButton", name), "{name}");
    }
    assert!(
        Risk::says_yes("AXLink", "확인"),
        "a page draws one as a button"
    );
    assert!(!Risk::says_yes("AXTextField", "확인") && !Risk::says_yes("AXGroup", "확인"));
}

#[test]
fn a_question_and_a_heading_ask_for_all_they_name_and_a_sentence_for_what_is_dear() {
    let asked = |expected: Option<Risk>, heading: bool, lines: &[&str]| {
        for line in lines {
            assert_eq!(Risk::asked(line, heading), expected, "{line}");
        }
    };
    asked(
        Some(Risk::Delete),
        false,
        &[
            "정말 삭제하시겠습니까?",
            "이 대화를 삭제할까요",
            "선택한 항목이 삭제됩니다.",
            "Are you sure you want to permanently erase the items in the Trash?",
            "この項目を削除しますか",
            "确定要删除吗",
            "Voulez-vous vraiment supprimer ce fichier ?",
            "Möchten Sie die Datei wirklich löschen?",
        ],
    );
    asked(
        Some(Risk::Pay),
        false,
        &["12,000원을 결제할까요?", "Transfer 100 to Dana?"],
    );
    asked(
        Some(Risk::Send),
        false,
        &["메시지를 보내시겠습니까?", "Send it anyway?"],
    );
    asked(Some(Risk::Send), true, &["Share this album"]);
    asked(
        Some(Risk::Agree),
        false,
        &["Allow downloads from this site?"],
    );
    // A sentence that only tells of it, a page's prose and what costs nothing.
    asked(
        None,
        false,
        &[
            "We share data with our partners.",
            "Your message was sent. Open the shared folder to see it.",
            "변경 내용을 저장할까요?",
            "저장했습니다.",
            "",
            "   ",
        ],
    );
    let prose = format!(
        "{} You can delete cookies at any time.",
        "We use cookies. ".repeat(6)
    );
    asked(None, false, &[prose.as_str()]);
    let long = format!("{} 삭제할까요?", "가".repeat(200));
    asked(None, false, &[long.as_str()]);
}

#[test]
fn a_line_break_sends_a_message_or_a_comment_and_not_the_body_of_a_letter() {
    for name in [
        "메시지 입력",
        "메세지를 입력하세요",
        "답글 추가...",
        "댓글을 남겨주세요",
        "Message #general",
        "Write a comment…",
        "Reply to Dana",
        "メッセージを入力",
        "发表评论",
        "Écrire un message",
        "Nachricht schreiben",
    ] {
        assert_eq!(Risk::line_break(name), Some(Risk::Send), "{name}");
    }
    for name in [
        "Message Body",
        "메시지 본문",
        "メッセージ本文",
        "Corps du message",
        "Nachrichtentext",
        "Search messages",
        "메시지 검색",
        "Notes",
        "제목",
        "Chateau",
        "",
    ] {
        assert_eq!(Risk::line_break(name), None, "{name}");
    }
    for name in [
        "주소창 및 검색창",
        "Address and search bar",
        "스마트 검색 필드",
        "Google で検索、または URL を入力",
        "Adress- und Suchleiste",
        "Barre d’adresse et de recherche",
    ] {
        assert!(Risk::searches(name), "{name}");
    }
    assert!(!Risk::searches("Amount") && !Risk::searches("받는 주소"));
    assert!(Risk::clears("금액 지우기") && Risk::clears("Clear") && Risk::clears("Zurücksetzen"));
    assert!(!Risk::clears("계정 삭제") && !Risk::clears("Delete") && !Risk::clears("Clearly"));
}

#[test]
fn a_menu_item_that_quits_logs_out_or_turns_off_is_known_and_full_screen_is_none() {
    for name in [
        "Quit Safari",
        "Exit",
        "Log Out Dana…",
        "Shut Down…",
        "Safari 종료",
        "끝내기",
        "시스템 종료…",
        "Safariを終了",
        "退出 Safari",
        "結束 Safari",
        "Quitter Safari",
        "Safari beenden",
    ] {
        assert!(Risk::quits("AXMenuItem", name), "{name}");
        assert_eq!(
            Risk::named(name),
            None,
            "asked as a quit, it costs nothing: {name}"
        );
    }
    for name in [
        "Exit Full Screen",
        "전체 화면 종료",
        "退出全屏幕",
        "Quitter le mode plein écran",
        "Vollbild beenden",
        "Quite Fast",
        "New Tab",
        "",
    ] {
        assert!(!Risk::quits("AXMenuItem", name), "{name}");
    }
    assert!(
        !Risk::quits("AXButton", "통화 종료"),
        "a button says it itself"
    );
    assert!(!Risk::quits("AXMenuBarItem", "종료"), "it only opens");
}
