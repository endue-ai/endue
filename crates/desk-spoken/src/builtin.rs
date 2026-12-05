//! The connectors that ship with the desk: the apps most days are spent in. Each is a file in
//! `connectors/`; shortcuts only, since menu titles follow the system language.

use crate::connector::{Connector, ConnectorError, Connectors};

const FILES: [(&str, &str); 13] = [
    ("safari", include_str!("../connectors/safari.yaml")),
    ("chrome", include_str!("../connectors/chrome.yaml")),
    ("edge", include_str!("../connectors/edge.yaml")),
    ("brave", include_str!("../connectors/brave.yaml")),
    ("arc", include_str!("../connectors/arc.yaml")),
    ("finder", include_str!("../connectors/finder.yaml")),
    ("mail", include_str!("../connectors/mail.yaml")),
    ("messages", include_str!("../connectors/messages.yaml")),
    ("slack", include_str!("../connectors/slack.yaml")),
    ("calendar", include_str!("../connectors/calendar.yaml")),
    ("zoom", include_str!("../connectors/zoom.yaml")),
    ("music", include_str!("../connectors/music.yaml")),
    ("spotify", include_str!("../connectors/spotify.yaml")),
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
        ] {
            let Resolution::Ladder(ladder) = connectors.resolve(Some(app), "send") else {
                panic!("{app} sends");
            };
            assert_eq!(ladder.tier, Tier::Code, "{app}");
        }
    }
}
