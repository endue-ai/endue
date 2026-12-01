//! init.yaml's parse, its file and the template.
use super::*;
use serde_json::json;

#[test]
fn the_template_is_the_defaults() {
    assert_eq!(Init::parse(INIT_TEMPLATE), Ok(Init::default()));
    assert_eq!(Init::parse(""), Ok(Init::default()));
    assert_eq!(Init::parse("# only a comment\n"), Ok(Init::default()));
}

#[test]
fn reads_keys_and_leaves_the_rest_at_their_defaults() {
    let init = Init::parse(
        "profile: focus\napps: { disabled: [endue.sidebar] }\nsettings:\n  eris.voice: true\n",
    )
    .unwrap();
    assert_eq!(init.profile, "focus");
    assert_eq!(init.apps.disabled, ["endue.sidebar"]);
    assert_eq!(init.setting("eris.voice"), Some(&json!(true)));
    assert!(!init.sync.enabled);
}

#[test]
fn refuses_files_it_cannot_read() {
    assert!(Init::parse("version: 1\n").unwrap_err().contains("newer"));
    assert!(Init::parse("profile: [\n").unwrap_err().contains("line"));
    assert!(Init::parse("- profile\n").is_err());
}

#[test]
fn refuses_what_the_spec_refuses_and_says_where() {
    let unknown = Init::parse("profile: focus\ntheme: dark\n").unwrap_err();
    assert!(unknown.contains("theme"), "{unknown}");
    let id = Init::parse("apps: { disabled: [Sidebar] }\n").unwrap_err();
    assert!(id.starts_with("init.yaml/apps/disabled/0: "), "{id}");
    let flag = Init::parse("sync: { enabled: yes }\n").unwrap_err();
    assert!(flag.starts_with("init.yaml/sync/enabled: "), "{flag}");
}

#[test]
fn turning_sync_on_keeps_a_setup_default() {
    assert!(
        Init::parse("sync: { enabled: true }\n")
            .unwrap()
            .is_default()
    );
    assert!(!Init::parse("profile: focus\n").unwrap().is_default());
}

#[test]
fn names_the_remote_copy_after_the_file() {
    let file = InitFile {
        path: Some(PathBuf::from("/x/init.yaml")),
        ..InitFile::memory()
    };
    assert_eq!(
        file.remote_copy_path(),
        Some(PathBuf::from("/x/init.remote.yaml"))
    );
    assert_eq!(InitFile::memory().remote_copy_path(), None);
}
