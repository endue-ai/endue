//! Step two sends a line to the brain, with why, before any model is asked.

use desk_intent::{Facts, MOST_CHARS, Reason, rules};

const ALL: Facts = Facts {
    signed_in: true,
    online: true,
    endue_brain: true,
    endue_decisions: false,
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

#[test]
fn another_brain_asks_the_model_only_when_the_person_lets_it() {
    let beside = Facts {
        endue_brain: false,
        endue_decisions: true,
        ..ALL
    };
    assert_eq!(
        rules("too loud", beside),
        None,
        "the person let it be asked"
    );
    // Every other rule still holds.
    for (facts, reason) in [
        (
            Facts {
                signed_in: false,
                ..beside
            },
            Reason::SignedOut,
        ),
        (
            Facts {
                online: false,
                ..beside
            },
            Reason::Offline,
        ),
        (
            Facts {
                noticed: false,
                ..beside
            },
            Reason::Notice,
        ),
        (
            Facts {
                attached: true,
                ..beside
            },
            Reason::Attached,
        ),
    ] {
        assert_eq!(rules("too loud", facts), Some(reason));
    }
    let long = "a".repeat(MOST_CHARS + 1);
    assert_eq!(rules(&long, beside), Some(Reason::Long));
}
