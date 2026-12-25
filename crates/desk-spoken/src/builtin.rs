//! The connectors that ship with the desk: the apps most days are spent in. Each is a file in
//! `connectors/`; shortcuts only, since menu titles follow the system language.

use crate::connector::{Connector, ConnectorError, Connectors};

const FILES: [(&str, &str); 22] = [
    ("safari", include_str!("../connectors/safari.yaml")),
    ("chrome", include_str!("../connectors/chrome.yaml")),
    ("edge", include_str!("../connectors/edge.yaml")),
    ("brave", include_str!("../connectors/brave.yaml")),
    ("arc", include_str!("../connectors/arc.yaml")),
    ("whale", include_str!("../connectors/whale.yaml")),
    ("finder", include_str!("../connectors/finder.yaml")),
    ("mail", include_str!("../connectors/mail.yaml")),
    ("messages", include_str!("../connectors/messages.yaml")),
    ("slack", include_str!("../connectors/slack.yaml")),
    ("calendar", include_str!("../connectors/calendar.yaml")),
    ("zoom", include_str!("../connectors/zoom.yaml")),
    ("music", include_str!("../connectors/music.yaml")),
    ("spotify", include_str!("../connectors/spotify.yaml")),
    ("kakaotalk", include_str!("../connectors/kakaotalk.yaml")),
    ("notion", include_str!("../connectors/notion.yaml")),
    ("teams", include_str!("../connectors/teams.yaml")),
    ("vscode", include_str!("../connectors/vscode.yaml")),
    ("word", include_str!("../connectors/word.yaml")),
    ("excel", include_str!("../connectors/excel.yaml")),
    ("powerpoint", include_str!("../connectors/powerpoint.yaml")),
    ("outlook", include_str!("../connectors/outlook.yaml")),
];

/// Every built-in connector. A file that does not read is a bug a test catches.
pub fn builtin() -> Result<Connectors, ConnectorError> {
    let mut connectors = Connectors::new();
    for (name, yaml) in FILES {
        let connector =
            Connector::parse(yaml).map_err(|why| ConnectorError(format!("{name}: {why}")))?;
        connectors.add(connector);
    }
    Ok(connectors)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::connector::Resolution;
    use crate::tier::Tier;

    #[test]
    fn every_built_in_connector_reads_and_names_its_app() {
        let connectors = builtin().expect("the built-in connectors read");
        assert_eq!(connectors.apps().len(), FILES.len());
    }

    #[test]
    fn sending_takes_the_number_in_every_app_that_sends() {
        let connectors = builtin().expect("the built-in connectors read");
        for app in [
            "com.apple.mail",
            "com.apple.MobileSMS",
            "com.tinyspeck.slackmacgap",
            "com.kakao.KakaoTalkMac",
            "com.microsoft.teams2",
            "com.microsoft.Outlook",
        ] {
            let Resolution::Ladder(ladder) = connectors.resolve(Some(app), "send") else {
                panic!("{app} sends");
            };
            assert_eq!(ladder.tier, Tier::Code, "{app}");
        }
    }

    #[test]
    fn a_built_in_verb_that_runs_unasked_opens_shows_or_saves() {
        // The verbs no other app shares, each looked over: none of them sends, pays or deletes.
        const OWN: [&str; 9] = [
            "chats",
            "command",
            "friends",
            "open",
            "present",
            "reply.all",
            "search",
            "slide.new",
            "terminal",
        ];
        let connectors = builtin().expect("the built-in connectors read");
        for app in connectors.apps() {
            for (verb, ladder) in connectors.verbs(Some(&app.bundle)) {
                let shared = crate::verb_tier(&verb).is_some();
                assert!(
                    shared || ladder.tier != Tier::Now || OWN.contains(&verb.as_str()),
                    "{verb} of {}",
                    app.bundle
                );
            }
        }
    }
}
