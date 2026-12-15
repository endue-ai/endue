//! The player's helper processes, with shell scripts in place of the helper.
use super::*;
use std::{sync::mpsc, time::Duration};
/// No process starts here: the request is put in place, and nothing plays it.
#[test]
fn a_poisoned_lock_still_answers() {
    let (tx, rx) = mpsc::channel();
    let player = Player::new("no-helper".into(), move |id, ok| tx.send((id, ok)).unwrap());
    player.state.lock().unwrap().request = Some(Request::new("now", "", "", false));

    crate::poison(&player.state);
    player.stop(Some("before"));
    assert!(rx.try_recv().is_err(), "a late stop ended another request");
    player.stop(None);
    assert_eq!(rx.try_recv(), Ok(("now".into(), true)));
}
#[test]
fn every_language_of_the_desk_is_spoken_and_the_local_voice_only_where_it_has_it() {
    assert!(SPOKEN.iter().all(|lang| crate::system_voice::known(lang)));
    let local: Vec<_> = SPOKEN.into_iter().filter(|lang| has_local(lang)).collect();
    assert_eq!(local, ["en", "ko"]);
    let player = Player::new("no-helper".into(), |_, _| {});
    let refused = player.start(None, "id", "hola", "es", "aiden").unwrap_err();
    assert_eq!(refused.to_string(), "invalid voice request");
}

/// A helper that plays each line at once, but a line with `wait`, which it never finishes.
/// Started with `--pipe`, it prints two pieces of the line before its end.
fn helper(dir: &Path) -> PathBuf {
    let helper = dir.join("helper");
    let script = "#!/bin/sh
while read -r line; do
case \"$line\" in
*wait*) echo playing ;;
*) echo playing; [ \"$2\" = --pipe ] && echo pcm AAEC && echo pcm AwQF; echo done ;;
esac
done
";
    // Written by a shell of its own: a file this process held open for writing could still be
    // open in another test's child for a moment, and would not start ("text file busy").
    let written = Command::new("sh")
        .args(["-c", "printf %s \"$1\" > \"$0\" && chmod 700 \"$0\""])
        .arg(&helper)
        .arg(script)
        .status()
        .unwrap();
    assert!(written.success());
    helper
}

#[test]
fn completed_turns_share_a_helper_and_late_stops_cannot_interrupt_the_next_request() {
    let dir = tempfile::tempdir().unwrap();
    let helper = helper(dir.path());
    let (tx, rx) = mpsc::channel();
    let player = Player::new(helper, move |id, ok| tx.send((id, ok)).unwrap());
    let start = |id, text| {
        player
            .start(Some(dir.path()), id, text, "ko", "aiden")
            .unwrap()
    };
    let ended = |id: &str| {
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(5)).unwrap(),
            (id.into(), true)
        )
    };
    player.warm(dir.path());
    let warmed = player.state.lock().unwrap().child.as_ref().unwrap().id();
    start("first", "hello");
    ended("first");
    let pid = || player.state.lock().unwrap().child.as_ref().unwrap().id();
    let first_pid = pid();
    assert_eq!(first_pid, warmed);
    start("second", "wait");
    player.stop(Some("first"));
    assert_eq!(pid(), first_pid);
    start("third", "hello");
    ended("second");
    ended("third");
    assert_ne!(pid(), first_pid);
    player.stop(None);
    assert!(player.state.lock().unwrap().child.is_none());
}

#[test]
fn a_warm_helper_with_nothing_to_say_ends_after_its_idle_time() {
    let dir = tempfile::tempdir().unwrap();
    let idle = Duration::from_secs(2);
    let (tx, rx) = mpsc::channel();
    let player = Player::idling(helper(dir.path()), idle, move |id, ok| {
        tx.send((id, ok)).unwrap()
    });
    let pid = || player.state.lock().unwrap().child.as_ref().map(Child::id);
    let gone = || {
        let until = std::time::Instant::now() + idle * 5;
        while pid().is_some() && std::time::Instant::now() < until {
            thread::sleep(Duration::from_millis(20));
        }
        pid().is_none()
    };
    let say = |id: &str| {
        player
            .start(Some(dir.path()), id, "hello", "ko", "aiden")
            .unwrap();
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(5)).unwrap(),
            (id.into(), true)
        );
    };

    player.warm(dir.path());
    let warmed = pid().unwrap();
    assert!(gone(), "a warm helper nobody used stayed");

    say("first");
    let first = pid().unwrap();
    // A line within the idle time keeps the helper and begins its wait again.
    thread::sleep(idle / 4);
    say("second");
    assert_eq!(pid(), Some(first));
    assert!(gone(), "the helper stayed after its last line");

    // The next line starts it again.
    say("third");
    assert!(pid().is_some_and(|p| p != warmed && p != first));
    player.stop(None);
    assert_eq!(pid(), None);
}

#[test]
fn a_line_under_way_keeps_its_helper_past_the_idle_time() {
    let dir = tempfile::tempdir().unwrap();
    let idle = Duration::from_millis(300);
    let player = Player::idling(helper(dir.path()), idle, |_, _| {});
    player.warm(dir.path());
    player
        .start(Some(dir.path()), "long", "wait", "ko", "aiden")
        .unwrap();
    thread::sleep(idle * 3);
    assert!(player.state.lock().unwrap().child.is_some());
    player.stop(None);
}

#[test]
fn a_piped_line_sends_its_pieces_to_the_desk_and_a_plain_one_does_not() {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = mpsc::channel();
    let (pieces, sent) = mpsc::channel();
    let player = Player::new(helper(dir.path()), move |id, ok| tx.send((id, ok)).unwrap())
        .with_pcm(move |id, data, rate| {
            pieces.send((id.to_owned(), data.to_owned(), rate)).unwrap()
        });
    let ended = |id: &str| {
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(5)).unwrap(),
            (id.into(), true)
        )
    };
    let pid = || player.state.lock().unwrap().child.as_ref().map(Child::id);

    player.warm_piped(dir.path());
    let warmed = pid().unwrap();
    player
        .start_piped(Some(dir.path()), "piped", "hello", "ko", "aiden")
        .unwrap();
    ended("piped");
    assert_eq!(pid(), Some(warmed), "the warm piped helper said it");
    let got: Vec<_> = sent.try_iter().collect();
    assert_eq!(
        got,
        [
            ("piped".into(), "AAEC".into(), 24_000),
            ("piped".into(), "AwQF".into(), 24_000)
        ]
    );

    // A plain line needs a helper that plays: the piped one goes.
    player
        .start(Some(dir.path()), "plain", "hello", "ko", "aiden")
        .unwrap();
    ended("plain");
    assert_ne!(pid(), Some(warmed));
    assert!(sent.try_recv().is_err(), "a plain line sent pieces");
    player.stop(None);
}

#[test]
fn without_a_way_to_the_desk_a_piped_line_plays_as_any_other() {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = mpsc::channel();
    let player = Player::new(helper(dir.path()), move |id, ok| tx.send((id, ok)).unwrap());
    player
        .start_piped(Some(dir.path()), "line", "hello", "ko", "aiden")
        .unwrap();
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(5)).unwrap(),
        ("line".into(), true)
    );
    assert!(!player.state.lock().unwrap().piped);
    player.stop(None);
}
