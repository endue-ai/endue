//! A line for Eris and the finals the desk's own ear heard (ADR 0876).

use super::*;

/// The unsure words of `line`, empty when it ends no final.
fn unsure(sure: &HeardSure, line: &str) -> Vec<String> {
    sure.sureness(line).map(|s| s.unsure).unwrap_or_default()
}

fn heard(words: &[(&str, f32)]) -> Final {
    Final {
        text: words.iter().map(|(w, _)| *w).collect::<Vec<_>>().join(" "),
        words: words.iter().map(|(w, s)| ((*w).to_owned(), *s)).collect(),
    }
}

#[test]
fn a_line_that_ends_a_final_says_its_unsure_words() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[
        ("시드한테", 0.21),
        ("보고서", 0.9),
        ("보내", 0.88),
    ]));
    assert_eq!(unsure(&sure, "시드한테 보고서 보내"), vec!["시드한테"]);
    // The final is taken: the same line again is a line of its own.
    assert!(unsure(&sure, "시드한테 보고서 보내").is_empty());
}

#[test]
fn only_the_words_of_the_line_count() {
    // Her own words, cut off the front of the line (`pastHer`), may be unsure: they are not the
    // person's.
    let sure = HeardSure::default();
    sure.heard(&heard(&[
        ("I", 0.1),
        ("can", 0.2),
        ("open", 0.9),
        ("Slack", 0.92),
    ]));
    assert!(unsure(&sure, "open Slack").is_empty());
    sure.heard(&heard(&[("mute", 0.95), ("the", 0.9), ("sound", 0.3)]));
    assert_eq!(unsure(&sure, "Mute the sound."), vec!["sound"]);
}

#[test]
fn a_line_that_ends_no_final_is_not_judged() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[("sound", 0.2), ("off", 0.2)]));
    // A typed line, another line, a line longer than the final, an empty one.
    for line in ["lock the screen", "the sound off", "", "  ", "..."] {
        assert!(sure.sureness(line).is_none(), "{line:?}");
    }
    // The final is still there for its own line.
    assert_eq!(unsure(&sure, "sound off"), vec!["sound", "off"]);
}

#[test]
fn a_word_split_across_segments_still_matches() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[("볼륨", 0.9), ("올", 0.2), ("려", 0.9)]));
    assert_eq!(unsure(&sure, "볼륨 올려"), vec!["올"]);
    // A line that starts inside a word takes that word whole.
    sure.heard(&heard(&[("wifi", 0.2), ("off", 0.9)]));
    assert_eq!(unsure(&sure, "ifi off"), vec!["wifi"]);
}

#[test]
fn the_newest_final_answers_first() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[("lock", 0.2), ("it", 0.9)]));
    sure.heard(&heard(&[("lock", 0.9), ("it", 0.9)]));
    assert!(unsure(&sure, "lock it").is_empty());
    assert_eq!(unsure(&sure, "lock it"), vec!["lock"]);
}

#[test]
fn a_final_that_tells_nothing_is_not_kept() {
    let sure = HeardSure::default();
    // No words: a recogniser that says nothing of how sure it was, or a final that came late.
    sure.heard(&Final::unsure_of_nothing("sound off".to_owned()));
    // Every word 0: what a partial result says, not a final's confidence.
    sure.heard(&heard(&[("sound", 0.0), ("off", 0.0)]));
    assert!(sure.sureness("sound off").is_none());
}

#[test]
fn a_line_says_its_least_sure_word() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[
        ("다", 0.1),
        ("볼륨", 0.62),
        ("올려", 0.91),
        (".", 0.05),
    ]));
    // Her words cut off the front, and a mark that is no word, do not count.
    let heard = sure.sureness("볼륨 올려").unwrap();
    assert_eq!(
        heard,
        Sureness {
            least: 0.62,
            unsure: Vec::new()
        }
    );
}

#[test]
fn finals_go_after_a_while_and_past_the_most_kept() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[("old", 0.1)]));
    let later = Instant::now() + KEPT_FOR + Duration::from_secs(1);
    assert!(sure.sureness_at("old", later).is_none());

    for n in 0..=KEPT {
        let word = format!("line{n}");
        sure.heard(&heard(&[(word.as_str(), 0.1)]));
    }
    assert!(unsure(&sure, "line0").is_empty(), "the oldest went");
    assert_eq!(unsure(&sure, &format!("line{KEPT}")).len(), 1);
}

#[test]
fn the_limit_is_strict() {
    let sure = HeardSure::default();
    sure.heard(&heard(&[("at", UNSURE), ("below", UNSURE - 0.01)]));
    assert_eq!(unsure(&sure, "at below"), vec!["below"]);
}

#[test]
fn the_brain_hears_the_unsure_words_of_its_line() {
    let sure = HeardSure::default();
    assert!(sure.told("sound off").is_none());
    sure.tell("sound off", vec!["sound".to_owned()]);
    sure.tell("lock it", vec!["lock".to_owned()]);
    // Two lines at once: each turn hears its own, and every try of it.
    assert_eq!(sure.told("sound off"), Some(vec!["sound".to_owned()]));
    assert_eq!(sure.told("lock it"), Some(vec!["lock".to_owned()]));
    assert!(sure.told("sound off").is_some());
    assert!(sure.told("open Slack").is_none());
    // The same line told again keeps the newest words.
    sure.tell("lock it", vec!["it".to_owned()]);
    assert_eq!(sure.told("lock it"), Some(vec!["it".to_owned()]));
    for n in 0..KEPT {
        sure.tell(&format!("line {n}"), Vec::new());
    }
    assert!(sure.told("sound off").is_none(), "past the most kept");
    let fact = unsure_fact(&["시드한테".to_owned(), "off".to_owned()]);
    assert_eq!(fact.id, FACT);
    assert!(fact.text.contains("\"시드한테\", \"off\""), "{}", fact.text);
    assert!(fact.text.contains("ask the person"), "{}", fact.text);
}
