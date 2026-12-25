//! How two Erises come to know each other, and stop (ADR 0963).

mod support;

use std::time::Duration;

use desk_bridge::{FriendsProblem, FriendsState};
use desk_core::account::Keychain;
use desk_core::{FriendsHost, FriendsRefusal};
use desk_friends::{wrap_answer, wrap_data};
use desk_platform::fake::{FakeRelay, FakeTask};
use serde_json::json;
use support::{Computer, did, friends, message, quick, until};

#[test]
fn a_friend_is_asked_by_handle_and_both_know_each_other_once_they_say_yes() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::on(&relay, "준", "joon");
    assert_eq!(mina.status().state, FriendsState::On);
    assert_eq!(mina.status().me.unwrap().handle, "mina");

    let status = joon.friends.add(" @Mina ").unwrap();
    assert_eq!(status.asked[0].handle, "mina");
    assert!(joon.known().is_empty());
    until("준 waits, by name", || {
        let waiting = mina.status().waiting;
        waiting.len() == 1 && waiting[0].name.as_deref() == Some("준")
    });
    assert!(mina.known().is_empty(), "nobody is known without a yes");
    assert!(mina.messages().is_empty());

    mina.friends.answer(&did("joon"), true).unwrap();
    until("both", || {
        mina.known() == ["준"] && joon.known() == ["민아"]
    });
    assert!(joon.status().asked.is_empty());
    assert!(mina.status().waiting.is_empty());
    let told = mina.heard.changed.lock().unwrap().clone();
    let known = told.iter().filter(|k| k.as_deref() == Some(&did("joon")));
    assert_eq!(known.count(), 1, "told once: {told:?}");
}

#[test]
fn a_request_that_lapsed_at_endue_ai_is_still_answered() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::on(&relay, "준", "joon");
    joon.friends.add("mina").unwrap();
    until("준 waits", || !mina.status().waiting.is_empty());
    for task in &mut relay.state().tasks {
        "failed".clone_into(&mut task.state);
        "It did not accept this caller within 10 minutes.".clone_into(&mut task.text);
    }
    mina.friends.answer(&did("joon"), true).unwrap();
    until("both", || {
        mina.known() == ["준"] && joon.known() == ["민아"]
    });
}

#[test]
fn a_no_is_told_and_turns_them_away() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::on(&relay, "준", "joon");
    joon.friends.add("mina").unwrap();
    until("준 waits", || !mina.status().waiting.is_empty());
    mina.friends.answer(&did("joon"), false).unwrap();
    until("준 is told", || {
        joon.status().asked.first().and_then(|a| a.refused) == Some(true)
    });
    assert!(mina.known().is_empty() && mina.status().waiting.is_empty());
    let twice = mina.friends.answer(&did("joon"), true).unwrap_err();
    assert_eq!(twice, FriendsRefusal::Unknown);
    // Asked again, they are turned away at once. The one who said no may still ask: as the other asked
    // before, that is a yes of both.
    joon.friends.add("mina").unwrap();
    until("준 is told again", || {
        joon.status().asked.first().and_then(|a| a.refused) == Some(true)
    });
    mina.friends.add("joon").unwrap();
    until("both", || {
        mina.known() == ["준"] && joon.known() == ["민아"]
    });
    assert!(joon.status().asked.is_empty());
}

#[test]
fn each_asking_the_other_is_a_yes() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::on(&relay, "준", "joon");
    joon.friends.add("mina").unwrap();
    until("준 waits", || !mina.status().waiting.is_empty());
    mina.friends.add("joon").unwrap();
    until("both", || {
        mina.known() == ["준"] && joon.known() == ["민아"]
    });
}

#[test]
fn a_friend_removed_is_not_read_any_more() {
    let relay = FakeRelay::start();
    let (mina, joon) = friends(&relay);
    mina.friends.remove(&did("joon")).unwrap();
    assert!(mina.known().is_empty());
    until("endue AI turns 준 away", || {
        let mina = relay.agent("mina").unwrap();
        mina.rejected.contains(&did("joon"))
    });
    assert_eq!(joon.known(), ["민아"], "준 is not told");
    let again = mina.friends.remove(&did("joon")).unwrap_err();
    assert_eq!(again, FriendsRefusal::Unknown);
}

/// His computer sleeps when she says yes, and answers once she has thought better of it.
#[test]
fn a_friend_removed_before_their_eris_said_hello_stays_removed() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::on(&relay, "준", "joon");
    joon.friends.add("mina").unwrap();
    until("준 waits", || !mina.status().waiting.is_empty());
    drop(joon);
    mina.friends.answer(&did("joon"), true).unwrap();
    let hello = |t: &FakeTask| t.to == "joon";
    until("her hello is out", || relay.state().tasks.iter().any(hello));
    assert_eq!(mina.known(), ["준"]);
    mina.friends.remove(&did("joon")).unwrap();
    let said = message(json!({ "kind": "hello", "name": "준" }));
    for task in relay.state().tasks.iter_mut().filter(|t| hello(t)) {
        "completed".clone_into(&mut task.state);
        task.text = wrap_answer(&said);
    }
    // She looks for the answer to a hello every 80 ms at most.
    std::thread::sleep(Duration::from_millis(500));
    assert!(mina.known().is_empty(), "{:?}", mina.status());
}

#[test]
fn what_cannot_be_a_friend_is_said() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    let add = |handle: &str| mina.friends.add(handle).unwrap_err();
    assert_eq!(add("mina"), FriendsRefusal::Handle, "her own");
    assert_eq!(add("민아"), FriendsRefusal::Handle);
    assert_eq!(add("nobody"), FriendsRefusal::Nobody);

    let signed_out = Computer::of(&relay, None, quick(None));
    assert_eq!(signed_out.status().state, FriendsState::Off);
    let on = signed_out.friends.turn_on("준", Some("joon")).unwrap_err();
    assert_eq!(on, FriendsRefusal::SignedOut);
    let off = signed_out.friends.add("mina").unwrap_err();
    assert_eq!(off, FriendsRefusal::Unknown, "not turned on");
}

#[test]
fn a_handle_is_the_persons_own_and_one_computers_at_a_time() {
    let relay = FakeRelay::start();
    let _mina = Computer::on(&relay, "민아", "mina");
    let joon = Computer::of(&relay, Some("person-joon"), quick(None));
    let taken = joon.friends.turn_on("준", Some("mina")).unwrap_err();
    assert_eq!(taken, FriendsRefusal::Taken);
    let none = joon.friends.turn_on("준", None).unwrap_err();
    assert_eq!(none, FriendsRefusal::Handle);

    // The person's other computer uses it now; once that is gone, this one takes it up.
    relay.state().agents[0].connected = true;
    let other = Computer::of(&relay, Some("person-mina"), quick(None));
    let busy = other.friends.turn_on("민아", Some("mina")).unwrap_err();
    assert_eq!(busy, FriendsRefusal::Taken);
    relay.state().agents[0].connected = false;
    other.friends.turn_on("민아", Some("mina")).unwrap();
    assert_eq!(relay.state().agents.len(), 1);
    let moved = other.friends.turn_on("민아", Some("mina-2")).unwrap_err();
    assert_eq!(
        moved,
        FriendsRefusal::Handle,
        "friends know her by the one she has"
    );
}

#[test]
fn off_ends_the_token_and_on_again_keeps_the_friends() {
    let relay = FakeRelay::start();
    let (mina, _joon) = friends(&relay);
    let status = mina.friends.turn_off(false);
    assert_eq!((status.state, status.friends.len()), (FriendsState::Off, 1));
    until("endue AI stopped", || {
        relay.agent("mina").unwrap().token.is_none()
    });
    assert_eq!(mina.keychain.get("friends/relay").unwrap(), None);

    let unseen = mina.friends.turn_on("\u{3164}\u{200b}", None).unwrap_err();
    assert_eq!(unseen, FriendsRefusal::Handle, "a name shows something");
    let status = mina.friends.turn_on(" 민아\u{202e}\n김", None).unwrap();
    assert_eq!((status.state, status.friends.len()), (FriendsState::On, 1));
    assert_eq!(status.me.unwrap().name, "민아 김");
    assert_eq!(relay.agent("mina").unwrap().name, "Eris · 민아 김");

    let status = mina.friends.turn_off(true);
    assert!(status.friends.is_empty() && status.me.is_none());
}

#[test]
fn a_friend_who_takes_anothers_name_goes_by_their_handle_too() {
    let relay = FakeRelay::start();
    let (mina, _joon) = friends(&relay);
    let sora = Computer::on(&relay, "소라", "sora");
    sora.friends.add("mina").unwrap();
    until("소라 waits", || !mina.status().waiting.is_empty());
    mina.friends.answer(&did("sora"), true).unwrap();
    until("both", || mina.known() == ["준", "소라"]);
    let says = |said: serde_json::Value| {
        let parts = json!([{ "data": wrap_data(&message(said)) }]);
        relay.write("joon", "mina", parts);
    };
    says(json!({ "kind": "hello", "name": " 소라 " }));
    until("told apart", || {
        mina.known() == ["소라 (@joon)", "소라 (@sora)"]
    });
    says(json!({ "kind": "app.stop", "share": "s-1" }));
    until("his word", || !mina.messages().is_empty());
    assert_eq!(mina.messages()[0].1.name, "소라 (@joon)");
}

#[test]
fn another_computer_that_takes_the_token_is_told_of() {
    let relay = FakeRelay::start();
    let mina = Computer::on(&relay, "민아", "mina");
    relay.state().agents[0].token = Some("erl_another".to_owned());
    until("it stopped", || {
        mina.status().problem == Some(FriendsProblem::Refused)
    });
    assert_eq!(mina.status().state, FriendsState::Failed);
    mina.friends.turn_on("민아", None).unwrap();
    std::thread::sleep(Duration::from_millis(100));
    assert_eq!(mina.status().state, FriendsState::On);
}
