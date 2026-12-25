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
fn a_query_meets_the_id_the_title_the_keywords_and_the_description() {
    use crate::tool_rank::{Said, terms};
    let state = Said::of(&info("endue.git.state", None), &[]);
    let score = |line: &str| state.score(&terms(line));
    assert!(score("git branch") > score("git"));
    assert!(score("does") > 0);
    assert!(
        score("branch") > score("does"),
        "a keyword says more than the description"
    );
    assert_eq!(score("push"), 0);
}

#[test]
fn a_direct_tool_takes_an_object_schema_and_says_it_only_reads() {
    let tool = direct(&info("endue.git.state", None), None).unwrap();
    assert_eq!(tool.name, "endue_git_state");
    assert_eq!(tool.schema["type"], "object");
    assert!(tool.description.ends_with("It only reads."));
    let typed = direct(
        &info("endue.git.diff", Some(json!({ "properties": {} }))),
        None,
    )
    .unwrap();
    assert_eq!(typed.schema["type"], "object");
    assert!(
        direct(
            &info("endue.git.log", Some(json!({ "type": "array" }))),
            None
        )
        .is_none()
    );
}

#[test]
fn a_direct_tool_names_its_app_when_its_description_does_not() {
    let named = direct(&info("endue.git.state", None), Some("Git")).unwrap();
    assert!(named.description.starts_with("Git: Does it."));
    let mut said = info("endue.git.state", None);
    said.description = Some("The git branch.".to_owned());
    let kept = direct(&said, Some("Git")).unwrap();
    assert!(kept.description.starts_with("The git branch."));
}
