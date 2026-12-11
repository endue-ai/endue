use super::*;

#[test]
fn latin_words_lose_their_endings_and_stop_words() {
    assert_eq!(terms("Opening the Notes"), ["open", "not"]);
    assert_eq!(terms("open a note"), ["open", "not"]);
}

#[test]
fn wide_runs_become_pairs_and_a_lone_character_says_nothing() {
    assert_eq!(terms("노트에 추가해 줘"), ["노트", "트에", "추가", "가해"]);
    assert_eq!(
        terms("ノートに追加"),
        ["ノー", "ート", "トに", "に追", "追加"]
    );
}

#[test]
fn a_shared_beginning_counts_as_part() {
    assert_eq!(meets("shelv", "shelf"), PART);
    assert_eq!(meets("open", "open"), WHOLE);
    assert_eq!(meets("not", "now"), 0);
    assert_eq!(meets("노트", "노래"), 0);
}
