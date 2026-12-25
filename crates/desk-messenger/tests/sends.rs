//! Her messages (ADR 0960): words, a picture, a film and buttons, changing one, and what the
//! messenger refuses.

mod support;

use desk_bridge::MessengerChoice;
use desk_core::{
    MessengerHost, MessengerMessage, MessengerRefusal, MessengerShown, MessengerVideo,
};
use serde_json::{Value, json};
use support::{ME, TOKEN, folder, paired, setup, words};

fn choice(id: &str, label: &str) -> MessengerChoice {
    MessengerChoice {
        id: id.to_owned(),
        label: label.to_owned(),
    }
}

fn last(calls: &[(String, Value)], method: &str) -> Value {
    let found = calls.iter().rfind(|(m, _)| m == method);
    found
        .unwrap_or_else(|| panic!("no {method} in {calls:?}"))
        .1
        .clone()
}

#[test]
fn words_go_to_the_paired_chat_alone() {
    let s = setup();
    s.messenger.connect(TOKEN).unwrap();
    assert_eq!(
        s.messenger.send(&words("안녕하세요")),
        Err(MessengerRefusal::NoChat)
    );
    let s = paired();
    let message = MessengerMessage {
        text: "이렇게 보낼까요? **보내**라고 답해 주세요. <a>".to_owned(),
        choices: vec![choice("send", "보내기"), choice("no", "보내지 않기")],
        quiet: true,
        ..MessengerMessage::default()
    };
    let id = s.messenger.send(&message).unwrap();
    assert!(id > 500);
    let sent = last(&s.telegram.calls(), "sendMessage");
    assert_eq!(sent["chat_id"], ME);
    assert_eq!(
        sent["text"],
        "이렇게 보낼까요? <b>보내</b>라고 답해 주세요. &lt;a&gt;"
    );
    assert_eq!(
        (&sent["parse_mode"], &sent["disable_notification"]),
        (&json!("HTML"), &json!(true))
    );
    let rows = json!([[
        { "text": "보내기", "callback_data": "send" },
        { "text": "보내지 않기", "callback_data": "no" },
    ]]);
    assert_eq!(sent["reply_markup"]["inline_keyboard"], rows);
}

#[test]
fn three_buttons_stand_one_under_the_other() {
    let s = paired();
    let message = MessengerMessage {
        choices: vec![
            choice("a", "첫째"),
            choice("b", "둘째"),
            choice("c", "셋째"),
        ],
        ..words("고르세요")
    };
    s.messenger.send(&message).unwrap();
    let sent = last(&s.telegram.calls(), "sendMessage");
    assert_eq!(
        sent["reply_markup"]["inline_keyboard"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
}

#[test]
fn a_picture_carries_its_words_until_they_are_too_long() {
    let s = paired();
    let picture = MessengerShown::Picture(vec![0x89, b'P', b'N', b'G']);
    let message = MessengerMessage {
        shown: picture.clone(),
        choices: vec![choice("send", "보내기")],
        ..words("이렇게 보낼까요?")
    };
    let id = s.messenger.send(&message).unwrap();
    let form = s.telegram.forms().pop().unwrap();
    assert!(form.contains("name=\"caption\"\r\n\r\n이렇게 보낼까요?"));
    assert!(form.contains("name=\"reply_markup\"\r\n\r\n{\"inline_keyboard\""));
    // Its words are changed as a caption, a message's as text.
    s.messenger.edit(id, Some("보냈어요"), &[]).unwrap();
    assert_eq!(
        last(&s.telegram.calls(), "editMessageCaption")["caption"],
        "보냈어요"
    );

    let long = MessengerMessage {
        shown: picture,
        choices: vec![choice("send", "보내기")],
        ..words(&"가".repeat(1025))
    };
    let id = s.messenger.send(&long).unwrap();
    let form = s.telegram.forms().pop().unwrap();
    assert!(!form.contains("caption") && !form.contains("reply_markup"));
    let after = last(&s.telegram.calls(), "sendMessage");
    assert_eq!(after["text"].as_str().unwrap().chars().count(), 1025);
    assert!(after["reply_markup"].is_object());
    s.messenger.edit(id, Some("보냈어요"), &[]).unwrap();
    assert_eq!(
        last(&s.telegram.calls(), "editMessageText")["text"],
        "보냈어요"
    );
}

#[test]
fn a_film_goes_as_a_video_with_its_length() {
    let s = paired();
    let dir = folder("film");
    let path = dir.join("a.mp4");
    std::fs::write(&path, b"mp4 bytes").unwrap();
    let video = MessengerVideo {
        path,
        seconds: 11.6,
    };
    let message = MessengerMessage {
        shown: MessengerShown::Video(video),
        ..words("한 일이에요")
    };
    s.messenger.send(&message).unwrap();
    let form = s.telegram.forms().pop().unwrap();
    assert!(form.contains("name=\"duration\"\r\n\r\n12\r\n"), "{form}");
    assert!(form.contains("Content-Type: video/mp4\r\n\r\nmp4 bytes\r\n"));
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn changing_a_message_that_is_gone_is_no_error() {
    let s = paired();
    let id = s.messenger.send(&words("하는 중")).unwrap();
    s.telegram
        .refuse("editMessageText", 400, json!({ "ok": false }));
    assert_eq!(s.messenger.edit(id, Some("하는 중"), &[]), Ok(()));
    s.messenger.edit(id, None, &[]).unwrap();
    let bare = last(&s.telegram.calls(), "editMessageReplyMarkup");
    assert!(bare.get("reply_markup").is_none(), "its buttons go");
    assert_eq!(s.messenger.typing(), Ok(()));
    assert_eq!(
        last(&s.telegram.calls(), "sendChatAction")["action"],
        "typing"
    );
}

#[test]
fn a_short_pause_is_waited_out_and_a_long_one_is_told() {
    let s = paired();
    let busy = |seconds: u64| json!({ "ok": false, "parameters": { "retry_after": seconds } });
    s.telegram.refuse("sendMessage", 429, busy(1));
    assert!(s.messenger.send(&words("하나")).is_ok());
    s.telegram.refuse("sendMessage", 429, busy(60));
    assert_eq!(
        s.messenger.send(&words("둘")),
        Err(MessengerRefusal::Offline)
    );
    // The person blocked the bot.
    s.telegram
        .refuse("sendMessage", 403, json!({ "ok": false }));
    assert_eq!(
        s.messenger.send(&words("셋")),
        Err(MessengerRefusal::Offline)
    );
}
