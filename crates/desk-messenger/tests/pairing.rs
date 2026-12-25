//! Connecting a bot and pairing the person's chat (ADR 0960): the token in the keychain alone, a bot
//! of another service refused, one link for one chat, and forgetting it all.

mod support;

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::{MessengerProblem, MessengerState};
use desk_core::{MessengerHost, MessengerRefusal};
use desk_messenger::{Messenger, Options};
use desk_sys::keychain::fake::FakeKeychain;
use serde_json::json;
use support::{
    Heard, ME, OTHER, TOKEN, Telegram, code, folder, pair, paired, setup, until, with, words,
};

#[test]
fn off_until_a_bot_is_connected() {
    let s = setup();
    let status = s.messenger.status();
    assert_eq!(status.state, MessengerState::Off);
    assert!(status.bot.is_none() && status.pairing.is_none() && status.problem.is_none());
    assert_eq!(s.messenger.pair(), Err(MessengerRefusal::NoBot));
    assert_eq!(s.messenger.typing(), Err(MessengerRefusal::NoBot));
    assert_eq!(
        s.messenger.send(&words("안녕하세요")),
        Err(MessengerRefusal::NoBot)
    );
    assert!(s.telegram.asked().is_empty(), "nothing is read while off");
}

#[test]
fn the_link_pairs_the_first_chat_that_brings_it() {
    let s = setup();
    let status = s.messenger.connect(TOKEN).unwrap();
    assert_eq!(status.state, MessengerState::Pairing);
    let bot = status.bot.unwrap();
    assert_eq!(
        (bot.username.as_str(), bot.name.as_str()),
        ("my_eris_bot", "Eris")
    );
    let pairing = status.pairing.unwrap();
    assert!(pairing.url.starts_with("https://t.me/my_eris_bot?start="));
    let link = code(&pairing.url);
    // What the messenger takes in a link: up to 64 letters, digits, _ and -.
    assert!(link.len() >= 20 && link.len() <= 64);
    assert!(
        link.chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-".contains(c))
    );
    assert_eq!(pairing.qr.rows.len() as u64, pairing.qr.size);

    // Neither a line, nor Start alone, nor another code pairs anyone.
    s.telegram.types(99, "안녕");
    s.telegram.types(99, "/start");
    s.telegram.types(99, "/start wrong-code");
    s.telegram.types(ME, &format!("/start {link}"));
    until("the chat pairs", || s.messenger.status().person.is_some());
    let status = s.messenger.status();
    assert_eq!(status.state, MessengerState::On);
    assert_eq!(status.person.unwrap().name, "민지");
    assert!(status.pairing.is_none(), "one link pairs one chat");
    assert_eq!(*s.desk.changes.lock().unwrap(), [false, true]);

    // The same link again, by another: nothing.
    s.telegram.types(99, &format!("/start {link}"));
    s.telegram.types(ME, "이제 시작");
    until("the line comes", || !s.desk.texts().is_empty());
    assert_eq!(s.desk.texts(), [Some("이제 시작".to_owned())]);
    assert_eq!(s.messenger.status().person.unwrap().name, "민지");
    let log = s.desk.log.lock().unwrap().clone();
    let strangers = log.iter().filter(|e| e.target == "chat").count();
    assert_eq!(
        strangers, 1,
        "a chat that is no one's is logged once: {log:?}"
    );
}

#[test]
fn a_link_past_its_end_pairs_no_one() {
    let telegram = Telegram::start();
    let options = Options {
        base: telegram.base.clone(),
        hold: Duration::from_secs(1),
        pairing_window: Duration::ZERO,
        ..Options::default()
    };
    let s = with(telegram, options, Arc::new(FakeKeychain::new()));
    s.messenger.connect(TOKEN).unwrap();
    let status = s.messenger.status();
    assert!(status.pairing.is_none());
    assert_eq!(status.state, MessengerState::Pairing);
}

#[test]
fn another_pairing_moves_the_chat_only_once_it_is_opened() {
    let s = paired();
    let status = s.messenger.pair().unwrap();
    assert_eq!(status.state, MessengerState::On, "the chat before holds");
    let link = code(&status.pairing.unwrap().url);
    s.telegram.types(ME, "아직 나야");
    until("the line comes", || s.desk.texts().len() == 1);
    s.telegram.types(8, &format!("/start {link}"));
    until("it moves", || s.messenger.status().pairing.is_none());
    s.telegram.types(ME, "이제는 아니야");
    s.telegram.types(8, "새 휴대폰이야");
    until("the line comes", || s.desk.texts().len() == 2);
    assert_eq!(s.desk.texts()[1].as_deref(), Some("새 휴대폰이야"));
}

#[test]
fn the_token_is_in_the_keychain_alone() {
    let dir = folder("token");
    let file = dir.join("messenger.json");
    let telegram = Telegram::start();
    let options = Options {
        file: Some(file.clone()),
        base: telegram.base.clone(),
        hold: Duration::from_secs(1),
        ..Options::default()
    };
    let s = with(telegram, options, Arc::new(FakeKeychain::new()));
    pair(&s);
    let kept = s.keychain.secrets();
    assert_eq!(
        kept.get("messenger/telegram").map(String::as_str),
        Some(TOKEN)
    );
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(!text.contains(TOKEN) && !text.contains("AAabc"), "{text}");
    assert!(!format!("{:?}", s.messenger.status()).contains("AAabc"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    let off = s.messenger.disconnect();
    assert_eq!(off.state, MessengerState::Off);
    assert!(off.bot.is_none() && off.person.is_none());
    assert!(s.keychain.secrets().is_empty());
    assert!(
        !std::fs::read_to_string(&file)
            .unwrap()
            .contains("my_eris_bot")
    );
    let heard = s.desk.texts().len();
    s.telegram.types(ME, "아직 듣고 있어?");
    std::thread::sleep(Duration::from_millis(700));
    assert_eq!(s.desk.texts().len(), heard, "a forgotten chat is not heard");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_refused_connect_leaves_the_chat_as_it_was() {
    let s = paired();
    let cases = [
        ("getMe", 401, MessengerRefusal::Token),
        ("getMe", 404, MessengerRefusal::Token),
        ("getMe", 502, MessengerRefusal::Offline),
    ];
    for (method, status, refusal) in cases {
        s.telegram.refuse(method, status, json!({ "ok": false }));
        assert_eq!(s.messenger.connect(TOKEN), Err(refusal));
    }
    // A bot that answers for a web service stays that service's.
    s.telegram.hooked("https://shop.example/hook");
    assert_eq!(s.messenger.connect(TOKEN), Err(MessengerRefusal::Taken));
    assert_eq!(s.messenger.status().state, MessengerState::On);
    assert_eq!(s.keychain.secrets()["messenger/telegram"], TOKEN);
}

#[test]
fn another_bot_takes_the_place_of_the_first() {
    let s = paired();
    s.telegram.token(OTHER);
    let status = s.messenger.connect(OTHER).unwrap();
    assert_eq!(status.state, MessengerState::Pairing);
    assert!(status.person.is_none(), "its chat is not the other's");
    assert_eq!(s.keychain.secrets()["messenger/telegram"], OTHER);
}

#[test]
fn without_a_keychain_no_bot_is_connected() {
    let telegram = Telegram::start();
    let options = Options {
        base: telegram.base.clone(),
        ..Options::default()
    };
    let none = Messenger::new(Arc::new(Heard::default()), None, options.clone());
    assert_eq!(none.connect(TOKEN), Err(MessengerRefusal::NoKeychain));
    let s = with(telegram, options, Arc::new(FakeKeychain::unavailable()));
    assert_eq!(
        s.messenger.connect(TOKEN),
        Err(MessengerRefusal::NoKeychain)
    );
    assert_eq!(s.messenger.status().state, MessengerState::Off);
}

#[test]
fn a_restart_reads_on_from_where_it_stopped() {
    let dir = folder("restart");
    let telegram = Telegram::start();
    let options = Options {
        file: Some(dir.join("messenger.json")),
        base: telegram.base.clone(),
        hold: Duration::from_secs(1),
        ..Options::default()
    };
    let first = with(telegram, options, Arc::new(FakeKeychain::new()));
    pair(&first);
    first.telegram.types(ME, "첫 번째");
    until("the first line", || first.desk.texts().len() == 1);
    let (telegram, options, keychain) = (first.telegram, first.options, first.keychain);
    drop(first.messenger);
    telegram.types(ME, "꺼져 있을 때");
    let again = with(telegram, options.clone(), keychain);
    until("the second line", || !again.desk.texts().is_empty());
    std::thread::sleep(Duration::from_millis(300));
    let heard = again.desk.texts();
    // The first run's last read may still have taken it: it is done at most once.
    assert_eq!(heard, [Some("꺼져 있을 때".to_owned())]);

    // The token gone from the keychain: the chat says so and nothing is read.
    let bare = with(Telegram::start(), options, Arc::new(FakeKeychain::new()));
    until("it is told", || {
        bare.messenger.status().problem == Some(MessengerProblem::Token)
    });
    assert_eq!(bare.messenger.status().state, MessengerState::Failed);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_file_that_does_not_read_is_kept_aside() {
    let dir = folder("broken");
    let file = dir.join("messenger.json");
    std::fs::write(&file, "{ not json").unwrap();
    let options = Options {
        file: Some(file),
        ..Options::default()
    };
    let none = Messenger::new(Arc::new(Heard::default()), None, options);
    assert_eq!(none.status().state, MessengerState::Off);
    assert!(dir.join("messenger.json.broken").exists());
    let _ = std::fs::remove_dir_all(dir);
}
