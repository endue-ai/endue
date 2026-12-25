use desk_brain::Unavailable;
use serde_json::json;

use super::*;

fn tool(name: &str) -> Value {
    json!({ "type": "function", "function": { "name": name, "description": "Does it.",
        "parameters": { "type": "object" } } })
}

fn ran() -> Output {
    Output {
        success: true,
        stdout: String::new(),
        stderr: String::new(),
    }
}

#[test]
fn codex_runs_read_only_reads_stdin_and_names_its_answer_file() {
    let (last, schema) = files_of(7);
    let options = CodexOptions::new("/bin/codex").with_model("o4");
    let args = arguments(&options, &last, Some(&schema));
    assert_eq!(args[0], "exec");
    assert!(args.windows(2).any(|w| w == ["--sandbox", "read-only"]));
    assert!(args.contains(&"--skip-git-repo-check".to_owned()));
    assert!(
        args.windows(2)
            .any(|w| w == ["--output-last-message", last.as_str()])
    );
    assert!(
        args.windows(2)
            .any(|w| w == ["--output-schema", schema.as_str()])
    );
    assert!(args.windows(2).any(|w| w == ["--model", "o4"]));
    assert_eq!(
        args.last().map(String::as_str),
        Some("-"),
        "the prompt is stdin"
    );
    let plain = arguments(&CodexOptions::new("/bin/codex"), &last, None);
    assert!(!plain.contains(&"--output-schema".to_owned()));
    assert!(!plain.contains(&"--model".to_owned()));
}

#[test]
fn codex_thinks_lightly_unless_told_otherwise() {
    let (last, _) = files_of(3);
    let light = arguments(&CodexOptions::new("/bin/codex"), &last, None);
    assert!(
        light
            .windows(2)
            .any(|w| w == ["-c", "model_reasoning_effort=\"low\""])
    );
    let hard = CodexOptions::new("/bin/codex").with_effort(" high ");
    let hard = arguments(&hard, &last, None);
    assert!(
        hard.windows(2)
            .any(|w| w == ["-c", "model_reasoning_effort=\"high\""])
    );
    let own = CodexOptions::new("/bin/codex").with_effort("");
    assert!(!arguments(&own, &last, None).contains(&"-c".to_owned()));
    assert_eq!(
        arguments(&own, &last, None).last().map(String::as_str),
        Some("-")
    );
}

#[test]
fn runs_side_by_side_name_their_files_apart() {
    let (one, one_schema) = files_of(1);
    let (two, two_schema) = files_of(2);
    assert_ne!(one, two);
    assert_ne!(one_schema, two_schema);
}

#[test]
fn the_schema_is_strict_and_arguments_are_json_text() {
    assert_eq!(schema(&[], false), None, "no tools, no schema");
    let schema: Value = serde_json::from_str(&schema(&[tool("a")], true).unwrap()).unwrap();
    assert_eq!(schema["additionalProperties"], false);
    let item = &schema["properties"]["calls"]["items"];
    assert_eq!(item["additionalProperties"], false);
    assert_eq!(item["properties"]["arguments"]["type"], "string");
    assert_eq!(schema["properties"]["calls"]["minItems"], 1);
}

#[test]
fn an_answer_is_words_or_calls_and_a_silent_run_says_why() {
    let words = read(&ran(), "Hello.\n", true).unwrap();
    assert_eq!(
        (words.text.as_str(), words.stop),
        ("Hello.", StopReason::EndTurn)
    );

    let calls = json!({ "say": "", "calls": [{ "tool": "a", "arguments": "{\"x\":1}" }] });
    let answer = read(&ran(), &calls.to_string(), false).unwrap();
    assert_eq!(answer.stop, StopReason::ToolCall);
    assert_eq!(answer.calls[0].arguments["x"], 1);

    assert!(matches!(
        read(&ran(), "", true),
        Err(BrainFailure::Unreachable(_))
    ));
}

/// Nobody is signed in to Codex here, in the words it prints (0.180) at the end of a run.
#[test]
fn a_run_nobody_is_signed_in_to_is_told_from_any_other_failure() {
    let failed = |stderr: &str| {
        let output = Output {
            success: false,
            stdout: String::new(),
            stderr: stderr.to_owned(),
        };
        read(&output, "", true).unwrap_err()
    };
    let shown = "Reading prompt from stdin...\nOpenAI Codex v0.180.0\n--------\nuser\n";
    for said in [
        "Error: Not logged in. Run `codex login` or set CODEX_API_KEY.",
        "ERROR: Your access token could not be refreshed. Please log out and sign in again.",
        "ERROR: unexpected status 401 Unauthorized: Missing bearer or basic authentication",
    ] {
        for stderr in [format!("{said}\n"), format!("{shown}Hello\n\n{said}\n\n")] {
            let failure = failed(&stderr);
            assert_eq!(failure, Unavailable::CodexSignedOut.failure(), "{stderr}");
        }
    }
    // The conversation is printed too: what the person says of a sign-in is no failure to sign in.
    let asks = "Error: 401 Unauthorized, sign in again. Why do I see that after codex login?";
    for said in [
        "ERROR: stream disconnected before completion: error sending request",
        "ERROR: unexpected status 503 Service Unavailable",
    ] {
        let BrainFailure::Unreachable(why) = failed(&format!("{shown}{asks}\n{said}\n")) else {
            panic!("{said} is unreachable");
        };
        assert_eq!(why, format!("Codex stopped: {said}"));
    }
}

#[test]
fn the_prompt_carries_who_eris_is_and_the_conversation() {
    let messages = [json!({ "role": "user", "content": "hello" })];
    let text = prompt(&[], &messages);
    assert!(text.starts_with("You are Eris"));
    assert!(text.contains("hello"));
}

#[test]
fn a_request_too_long_for_codex_is_told_from_what_else_it_prints() {
    let mut output = ran();
    output.success = false;
    output.stderr = "Reading prompt from stdin...\nOpenAI Codex\n--------\nERROR: Your input \
                     exceeds the context window of this model. Please adjust your input.\n"
        .to_owned();
    let failure = read(&output, "", false).unwrap_err();
    assert_eq!(overflow::refused(&failure), Some(None), "{failure:?}");
    output.stderr = "Reading prompt from stdin...\nstream disconnected\n".to_owned();
    let failure = read(&output, "", false).unwrap_err();
    assert_eq!(overflow::refused(&failure), None);
}
