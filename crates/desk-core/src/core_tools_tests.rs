//! Tests of core_tools.rs: tool names, queries and the direct tools agents call.

use super::*;

fn info(id: &str, args: Option<Value>) -> CommandInfo {
    CommandInfo {
        id: id.to_owned(),
        title: "Title".to_owned(),
        description: Some("Does it.".to_owned()),
        keywords: Some(vec!["Branch".to_owned()]),
        args_schema: args.and_then(|a| a.as_object().cloned()),
        when: None,
        provider: "endue.git".to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(true),
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

#[test]
fn a_tool_name_is_the_id_with_underscores_and_fits_a_turn() {
    assert_eq!(
        tool_name("endue.git.state").as_deref(),
        Some("endue_git_state")
    );
    assert_eq!(tool_name("a.b-c").as_deref(), Some("a_b-c"));
    let long = format!("example.{}", "x".repeat(60));
    assert_eq!(tool_name(&long), None);
}

#[test]
fn every_word_of_a_query_must_appear() {
    let state = info("endue.git.state", None);
    assert!(matches(&state, &[]));
    assert!(matches(&state, &["git", "branch"]));
    assert!(matches(&state, &["does"]));
    assert!(!matches(&state, &["git", "push"]));
}

#[test]
fn a_direct_tool_takes_an_object_schema_and_says_it_only_reads() {
    let tool = direct(&info("endue.git.state", None)).unwrap();
    assert_eq!(tool.name, "endue_git_state");
    assert_eq!(tool.schema["type"], "object");
    assert!(tool.description.ends_with("It only reads."));
    let typed = direct(&info("endue.git.diff", Some(json!({ "properties": {} })))).unwrap();
    assert_eq!(typed.schema["type"], "object");
    assert!(direct(&info("endue.git.log", Some(json!({ "type": "array" })))).is_none());
}
