//! What a command's answer says of its time, its line and the files it changed.

use super::*;

#[test]
fn times_are_short() {
    let said = |ms| duration(Duration::from_millis(ms));
    assert_eq!(
        [said(40), said(3_210), said(61_000)],
        ["0.0 s", "3.2 s", "61 s"]
    );
    assert_eq!([said(125_000), said(7_260_000)], ["2 min 5 s", "2 h 1 min"]);
}

#[test]
fn changed_files_are_named_up_to_a_limit() {
    let file = |path: &str, change| WorkFileChange {
        path: path.to_owned(),
        change,
        to: None,
        added: None,
        removed: None,
    };
    let files = [
        file("a", Fate::Added),
        file("b", Fate::Changed),
        file("c", Fate::Deleted),
    ];
    assert_eq!(
        changed(&files, 5),
        "\n[changed in the folder: A a, M b, D c]"
    );
    assert_eq!(
        changed(&files, 1),
        "\n[changed in the folder: A a, and 2 more]"
    );
}
