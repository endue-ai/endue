use super::*;

#[test]
fn an_act_is_heard_in_six_languages() {
    for line in [
        "update docker",
        "Docker 업데이트해 줘",
        "Docker を更新して",
        "升级 Docker",
        "mets à jour Docker",
        "aktualisiere Docker",
    ] {
        assert_eq!(act(line), Some(Act::Update), "{line}");
    }
    for line in [
        "remove docker",
        "please uninstall Docker",
        "Docker 지워 줘",
        "Docker 앱 삭제해 줘",
        "Dockerを削除して",
        "删除 Docker",
        "supprime Docker",
        "entferne Docker bitte",
    ] {
        assert_eq!(act(line), Some(Act::Remove), "{line}");
    }
}

#[test]
fn a_negation_both_acts_or_an_identifier_ask_nothing() {
    for line in [
        "don't remove docker",
        "do not update docker",
        "Docker 지우지 마",
        "Docker 업데이트 말고",
        "Docker を削除しないで",
        "不要删除 Docker",
        "ne supprime pas Docker",
        "lösche Docker nicht",
        "remove docker and update it",
        "run desk_apps_remove on docker",
        "call desk.apps.update for docker",
        "what time is it",
    ] {
        assert_eq!(act(line), None, "{line}");
    }
}

#[test]
fn all_is_said_or_apps_are_spoken_of_without_a_name() {
    assert!(all("update all my apps", false));
    assert!(all("앱 전부 업데이트해 줘", false));
    assert!(all("更新所有应用", false));
    assert!(all("update my apps", false));
    assert!(!all("update my apps", true));
    assert!(!all("update docker", true));
    assert!(all("앱 다 업데이트해", false));
}

#[test]
fn a_name_is_found_whole_in_the_plain_line() {
    assert!(names("remove docker", "Docker"));
    assert!(names("Dockerを削除して", "docker"));
    assert!(names("notes를 지워 줘", "notes"));
    assert!(!names("remove footnotes", "notes"));
    assert!(
        !names("remove endue.docker", "docker"),
        "an identifier names nothing"
    );
    assert!(!names("remove x", "x"), "one letter names nothing");
    assert!(names("Remove Sticky Notes now", "sticky notes"));
}
