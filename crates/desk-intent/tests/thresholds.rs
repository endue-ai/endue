//! The committed thresholds (`thresholds.json`, ADR 0462, ADR 0798) are a scoring's output: each
//! scored language names its model, a threshold that keeps false acts within `MAX_FALSE_ACTS`, and
//! a stricter one for any other model. A file that does not parse would turn step three off
//! silently, so it is read here as the desk reads it.

use desk_intent::{MAX_FALSE_ACTS, Thresholds};

#[test]
fn the_committed_thresholds_are_a_scorings() {
    let text = include_str!("../thresholds.json");
    let parsed: Thresholds = serde_json::from_str(text).expect("thresholds.json parses");
    assert_eq!(parsed, Thresholds::builtin());
    for lang in ["ko", "en"] {
        assert!(
            parsed.0.contains_key(lang),
            "{lang} is listed, scored or null"
        );
        let Some(scored) = parsed.of(lang) else {
            continue;
        };
        assert!(!scored.model.trim().is_empty(), "{lang}: a model");
        assert!(
            scored.threshold > 0.0 && scored.threshold <= 1.0,
            "{lang}: {}",
            scored.threshold
        );
        assert!(
            scored.stricter >= scored.threshold && scored.stricter <= 1.0,
            "{lang}: stricter {} under {}",
            scored.stricter,
            scored.threshold
        );
        assert!(
            scored.false_acts <= MAX_FALSE_ACTS,
            "{lang}: {}",
            scored.false_acts
        );
        assert!(scored.examples > 0, "{lang}: examples");
    }
}
