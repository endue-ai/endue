//! Acceptance tests of #967: a connector file's ladder, the general ladder, invalid files refused.

use desk_spoken::{Connector, Connectors, Ladder, Path, Resolution, Tier};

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
            Path::Keys("cmd+[".into()),
        ]
    );
}

#[test]
fn an_app_without_a_connector_gets_the_general_ladder_and_then_eris() {
    let connectors = connectors();
    let general = Resolution::Ladder(Ladder {
        paths: vec![Path::Keys("cmd+t".into())],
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
            paths: vec![Path::Keys("cmd+r".into())],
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
    assert!(!refused("app: a.b\nverbs: { back: { paths: [{ shell: rm }] } }").is_empty());
    assert!(
        !refused("app: a.b\nscript: x\nverbs: { back: { paths: [{ keys: cmd+t }] } }").is_empty()
    );
}
