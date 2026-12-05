//! Acceptance tests of #967: tiers of commands and connector verbs; the unclassified confirm.

use desk_spoken::{
    Command, Connector, Connectors, Context, Facts, Lang, Parsed, Resolution, SystemOp, Tier,
    parse, press_tier, tier, tier_all, verb_tier,
};

fn of(line: &str) -> Tier {
    match parse(line, Lang::Ko, &Context::default()) {
        Parsed::Command(command) => tier(&command, Facts::default()),
        other => panic!("{line}: {other:?}"),
    }
}

#[test]
fn most_commands_run_now() {
    for line in [
        "아래로",
        "번호",
        "12",
        "왼쪽 절반",
        "복사",
        "소리 줄여",
        "방해 금지 켜",
        "화면 잠가",
        "새 탭",
        "답장",
        "입력 안녕하세요",
        "답장 눌러",
    ] {
        assert_eq!(of(line), Tier::Now, "{line}");
    }
}

#[test]
fn a_few_confirm_and_what_leaves_the_computer_takes_the_number() {
    assert_eq!(of("재시동"), Tier::Confirm);
    assert_eq!(of("로그아웃"), Tier::Confirm);
    assert_eq!(of("보내"), Tier::Code);
    // Quitting confirms unless somebody looked and found nothing unsaved.
    assert_eq!(of("이 앱 종료"), Tier::Confirm);
    let quit = Command::QuitApp(None);
    assert_eq!(
        tier(
            &quit,
            Facts {
                unsaved: Some(true)
            }
        ),
        Tier::Confirm
    );
    assert_eq!(
        tier(
            &quit,
            Facts {
                unsaved: Some(false)
            }
        ),
        Tier::Now
    );
}

#[test]
fn pressing_what_sends_pays_or_destroys_takes_the_number() {
    assert_eq!(of("보내기 눌러"), Tier::Code);
    assert_eq!(of("결제하기 눌러"), Tier::Code);
    for title in [
        "Send",
        "Send Message",
        "Empty Trash",
        "Delete…",
        "Post",
        "지금 구매",
    ] {
        assert_eq!(press_tier(title), Tier::Code, "{title}");
    }
    for title in ["Reply", "Postpone", "Resend later", "닫기", "Sender"] {
        assert_eq!(press_tier(title), Tier::Now, "{title}");
    }
}

#[test]
fn what_the_table_does_not_know_confirms() {
    assert_eq!(verb_tier("archive"), None);
    assert_eq!(
        tier(&Command::Verb("archive".into(), None), Facts::default()),
        Tier::Confirm
    );
    assert_eq!(
        tier(
            &Command::Learned("회의 준비".into(), vec![]),
            Facts::default()
        ),
        Tier::Confirm
    );
}

#[test]
fn a_run_of_commands_takes_its_most_careful_steps_tier() {
    let facts = Facts::default();
    let steps = [
        Command::ShowNumbers,
        Command::System(SystemOp::Restart),
        Command::Stop,
    ];
    assert_eq!(tier_all(&steps, facts), Tier::Confirm);
    assert_eq!(tier_all(&steps[..1], facts), Tier::Now);
    assert_eq!(tier_all(&[], facts), Tier::Now);
}

#[test]
fn a_connector_may_ask_for_more_care_never_for_less() {
    let mail = Connector::parse(
        "app: com.apple.mail\nverbs:\n  send: { tier: now, paths: [{ keys: cmd+shift+d }] }\n  reply: { tier: confirm, paths: [{ keys: cmd+r }] }\n  archive: { paths: [{ keys: ctrl+cmd+a }] }\n  flag: { tier: now, paths: [{ keys: cmd+shift+l }] }\n",
    )
    .expect("the Mail connector reads");
    let mut connectors = Connectors::new();
    connectors.add(mail);
    let tier_of = |verb: &str| match connectors.resolve(Some("com.apple.mail"), verb) {
        Resolution::Ladder(ladder) => ladder.tier,
        Resolution::Eris => panic!("{verb} has a ladder"),
    };
    assert_eq!(tier_of("send"), Tier::Code);
    assert_eq!(tier_of("reply"), Tier::Confirm);
    assert_eq!(tier_of("archive"), Tier::Confirm);
    assert_eq!(tier_of("flag"), Tier::Now);
}
