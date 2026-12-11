//! Step two sends a line to the brain, with why, before any model is asked.

use desk_intent::{Facts, MOST_CHARS, Reason, rules};

const ALL: Facts = Facts {
    signed_in: true,
    online: true,
    endue_brain: true,
    noticed: true,
    attached: false,
};

#[test]
fn every_rule_names_its_reason() {
    assert_eq!(rules("too loud", ALL), None);
    let long = "a".repeat(MOST_CHARS + 1);
    assert_eq!(rules(&long, ALL), Some(Reason::Long));
    assert_eq!(
        rules(&"가".repeat(MOST_CHARS), ALL),
        None,
        "characters, not bytes"
    );
    let cases = [
        (
            Facts {
                attached: true,
                ..ALL
            },
            Reason::Attached,
        ),
        (
            Facts {
                signed_in: false,
                ..ALL
            },
            Reason::SignedOut,
        ),
        (
            Facts {
                online: false,
                ..ALL
            },
            Reason::Offline,
        ),
        (
            Facts {
                endue_brain: false,
                ..ALL
            },
            Reason::OtherBrain,
        ),
        (
            Facts {
                noticed: false,
                ..ALL
            },
            Reason::Notice,
        ),
    ];
    for (facts, reason) in cases {
        assert_eq!(rules("too loud", facts), Some(reason));
    }
}
