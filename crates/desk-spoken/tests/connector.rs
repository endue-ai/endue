//! Acceptance tests of #967 and #1127: a connector file's ladder, the general ladder, invalid files
//! refused, and the built-in apps named in each of the desk's languages.

use desk_spoken::{
    Command, Connector, Connectors, Context, Ladder, Lang, Parsed, Path, Resolution, Then, Tier,
    builtin, parse,
};

const SAFARI: &str = r#"
app: com.apple.Safari
names: [Safari, 사파리]
verbs:
  back:
    paths:
      - keys: "cmd+["
      - menu: [History, Back]
      - api: history.back
  tab.new:
    paths:
      - keys: cmd+t
  go:
    paths:
      - keys: cmd+l
        then: type-enter
      - api: open.location
        args: { url: "{}" }
  reader:
    tier: now
    paths:
      - element: Show Reader
        role: AXButton
"#;

fn connectors() -> Connectors {
    let mut connectors = Connectors::new();
    connectors.add(Connector::parse(SAFARI).expect("the Safari connector reads"));
    connectors
}

#[test]
fn a_connectors_paths_are_tried_from_the_most_direct() {
    let Resolution::Ladder(Ladder { paths, tier }) =
        connectors().resolve(Some("com.apple.Safari"), "back")
    else {
        panic!("back has a ladder in Safari");
    };
    assert_eq!(tier, Tier::Now);
    assert_eq!(
        paths,
        vec![
            Path::Api {
                name: "history.back".into(),
                args: Default::default()
            },
            Path::Menu(vec!["History".into(), "Back".into()]),
            Path::Keys("cmd+[".into(), Then::Nothing),
        ]
    );
}

#[test]
fn an_app_without_a_connector_gets_the_general_ladder_and_then_eris() {
    let connectors = connectors();
    let general = Resolution::Ladder(Ladder {
        paths: vec![Path::Keys("cmd+t".into(), Then::Nothing)],
        tier: Tier::Now,
    });
    assert_eq!(
        connectors.resolve(Some("org.mozilla.firefox"), "tab.new"),
        general
    );
    assert_eq!(connectors.resolve(None, "tab.new"), general);
    // A verb Safari's file leaves out falls back the same way.
    assert_eq!(
        connectors.resolve(Some("com.apple.Safari"), "reload"),
        Resolution::Ladder(Ladder {
            paths: vec![Path::Keys("cmd+r".into(), Then::Nothing)],
            tier: Tier::Now
        })
    );
    // No general path: Eris.
    assert_eq!(
        connectors.resolve(Some("org.mozilla.firefox"), "send"),
        Resolution::Eris
    );
    assert_eq!(
        connectors.resolve(Some("org.mozilla.firefox"), "reader"),
        Resolution::Eris
    );
}

#[test]
fn what_a_verb_was_said_about_goes_into_its_paths() {
    let connectors = connectors();
    let ladder =
        |verb: &str, said: Option<&str>| match connectors.resolve(Some("com.apple.Safari"), verb) {
            Resolution::Ladder(ladder) => ladder.about(said).paths,
            Resolution::Eris => panic!("{verb} has a ladder"),
        };
    assert_eq!(
        ladder("go", Some("endue.ai")),
        vec![
            Path::Api {
                name: "open.location".into(),
                args: [("url".to_owned(), "endue.ai".to_owned())].into(),
            },
            Path::Keys("cmd+l".into(), Then::TypeEnter),
        ]
    );
    // Without words there is nothing to type or to send: no path is left, so Eris asks.
    assert_eq!(ladder("go", None), vec![]);
    assert_eq!(
        ladder("find", Some("견적서")),
        vec![Path::Keys("cmd+f".into(), Then::Type)]
    );
    assert_eq!(ladder("back", None).len(), 3);
}

#[test]
fn connectors_name_their_apps_for_the_grammar() {
    let apps = connectors().apps();
    assert_eq!(apps.len(), 1);
    assert_eq!(apps[0].bundle, "com.apple.Safari");
    assert_eq!(apps[0].names, ["Safari", "사파리"]);
}

#[test]
fn a_file_that_does_not_say_exactly_what_to_do_is_refused() {
    let refused = |yaml: &str| Connector::parse(yaml).expect_err(yaml).to_string();
    assert!(
        refused("app: Safari\nverbs: { back: { paths: [{ keys: cmd+t }] } }").contains("bundle id")
    );
    assert!(refused("app: a.b\nverbs: {}").contains("at least one verb"));
    assert!(refused("app: a.b\nverbs: { back: { paths: [] } }").contains("paths"));
    assert!(refused("app: a.b\nverbs: { back: { paths: [{ keys: hyper+t }] } }").contains("chord"));
    assert!(
        refused("app: a.b\nverbs: { back: { paths: [{ keys: cmd+t, menu: [File] }] } }")
            .contains("one of")
    );
    assert!(refused("app: a.b\nverbs: { back: { paths: [{ menu: [] }] } }").contains("menu"));
    assert!(
        refused("app: a.b\nverbs: { back: { paths: [{ keys: cmd+t, role: AXButton }] } }")
            .contains("field")
    );
    assert!(
        refused("app: a.b\nverbs: { Back!: { paths: [{ keys: cmd+t }] } }").contains("verb name")
    );
    assert!(
        refused("app: a.b\nverbs: { back: { paths: [{ menu: [File], then: type }] } }")
            .contains("field")
    );
    assert!(!refused("app: a.b\nverbs: { back: { paths: [{ shell: rm }] } }").is_empty());
    assert!(
        !refused("app: a.b\nscript: x\nverbs: { back: { paths: [{ keys: cmd+t }] } }").is_empty()
    );
}

#[test]
fn every_connector_names_its_app_in_the_six_languages_where_they_differ() {
    let context = Context {
        apps: builtin().expect("the built-in connectors read").apps(),
        ..Context::default()
    };
    for (lang, line, bundle) in [
        (Lang::Ko, "슬랙 열어", "com.tinyspeck.slackmacgap"),
        (Lang::Ko, "카톡 열어", "com.kakao.KakaoTalkMac"),
        (Lang::Ko, "카카오톡 열어 줘", "com.kakao.KakaoTalkMac"),
        (Lang::Ko, "노션 열어", "notion.id"),
        (Lang::Ko, "팀즈 열어", "com.microsoft.teams2"),
        (Lang::Ko, "엑셀 열어", "com.microsoft.Excel"),
        (Lang::Ko, "웨일 열어", "com.naver.Whale"),
        (Lang::En, "open VS Code", "com.microsoft.VSCode"),
        (Lang::En, "open Microsoft Word", "com.microsoft.Word"),
        (
            Lang::Ja,
            "パワーポイントを開いて",
            "com.microsoft.Powerpoint",
        ),
        (Lang::Fr, "ouvre Outlook", "com.microsoft.Outlook"),
        (Lang::En, "open finder", "com.apple.finder"),
        (Lang::Ja, "スラックを開いて", "com.tinyspeck.slackmacgap"),
        (Lang::Ja, "カレンダーを開いて", "com.apple.iCal"),
        (Lang::Zh, "打开访达", "com.apple.finder"),
        (Lang::Zh, "打开邮件", "com.apple.mail"),
        (Lang::Fr, "ouvre Calendrier", "com.apple.iCal"),
        (Lang::Fr, "ouvre Musique", "com.apple.Music"),
        (Lang::De, "öffne Nachrichten", "com.apple.MobileSMS"),
        (Lang::De, "Kalender öffnen", "com.apple.iCal"),
    ] {
        let Parsed::Command(Command::OpenApp(app)) = parse(line, lang, &context) else {
            panic!("{lang:?}: {line}");
        };
        assert_eq!(app.bundle, bundle, "{lang:?}: {line}");
    }
}
