//! Which tool of the app in front a line means: what is asked fits the relay for every app there is, a
//! pick is read back to its tool, and the scored set names tools that its windows' apps offer.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use desk_intent::{
    Decision, DecisionRequest, MAX_FALSE_ACTS, MOST_TOOLS, NONE, RecordedTool, Tool, ToolExample,
    ToolSet, likely_tools, picked_tool, score_tools, which_tool,
};
use serde_json::{Value, json};

/// The tools of every built-in app, by its folder.
fn offered() -> BTreeMap<String, Vec<Tool>> {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let folders = std::fs::read_dir(apps).unwrap();
    let tools = folders.filter_map(|folder| {
        let folder = folder.unwrap();
        let text = std::fs::read_to_string(folder.path().join("app.json")).ok()?;
        let manifest: Value = serde_json::from_str(&text).unwrap();
        let name = folder.file_name().into_string().unwrap();
        Some((name, Tool::offered_by(&manifest)))
    });
    tools.collect()
}

/// The tools asked about in the window `example` is in.
fn tools(set: &ToolSet, example: &ToolExample, offered: &BTreeMap<String, Vec<Tool>>) -> Vec<Tool> {
    let window = set.window(example).expect("its window is there");
    let of = window.apps.iter().map(|app| offered[app].clone());
    of.flatten().collect()
}

fn fits(request: &DecisionRequest) {
    assert!((1..=500).contains(&request.text.chars().count()));
    let around = request.context.as_deref().unwrap_or_default();
    assert!(around.chars().count() <= 2000);
    assert!((1..=8).contains(&request.questions.len()));
    for question in request.questions.values() {
        assert!(question.instructions.chars().count() <= 240);
        assert!((2..=64).contains(&question.criteria.len()));
        let mut told = question.criteria.values().map(|what| what.chars().count());
        assert!(told.all(|long| (1..=200).contains(&long)));
    }
}

#[test]
fn a_window_is_asked_about_with_the_tools_of_its_app() {
    let archive = Tool::of("endue.mail.archive", "Archive the open message", "");
    let read = Tool::of("endue.mail.read", "Read", "The whole message. As data.");
    assert_eq!(archive.what, "Archive the open message");
    assert_eq!(read.what, "Read: The whole message. As data.");
    let request = which_tool(
        " 이 메일 보관해 줘 ",
        "The app in front is Mail.",
        &[archive, read],
    );
    assert_eq!(request.text, "이 메일 보관해 줘");
    assert_eq!(
        request.context.as_deref(),
        Some("The app in front is Mail.")
    );
    let criteria = &request.questions["tool_1"].criteria;
    let keys: Vec<&str> = criteria.keys().map(String::as_str).collect();
    assert_eq!(keys, [NONE, "t001", "t002"]);
    assert_eq!(criteria["t001"], "Archive the open message");
    fits(&request);
}

#[test]
fn a_long_description_is_told_in_the_whole_sentences_there_is_room_for() {
    let sentence = format!("{}.", "가".repeat(89));
    let two = Tool::of("a.b", "Title", &[sentence.as_str(); 4].join(" "));
    assert_eq!(two.what, format!("Title: {sentence} {sentence}"));
    // One that has no room for its first sentence says how that begins, and a title alone is cut too.
    let long = "나".repeat(300);
    let begins = Tool::of("a.b", "Title", &format!("{long}. More."));
    assert_eq!(begins.what, format!("Title: {}", "나".repeat(193)));
    assert_eq!(Tool::of("a.b", &long, "More.").what, "나".repeat(200));
}

#[test]
fn only_the_commands_for_agents_are_an_apps_tools() {
    let manifest = json!({ "contributes": { "commands": [
        { "id": "a.new", "title": "New", "description": "Start one.", "agent": true },
        { "id": "a.zoom", "title": "Zoom", "description": "A key of the page's." },
        { "id": "a.erase", "title": "Erase", "agent": false },
        { "id": "a.nameless", "agent": true },
        { "id": "a.list", "title": "목록", "agent": true },
    ] } });
    let tools = Tool::offered_by(&manifest);
    let told: Vec<(&str, &str)> = tools
        .iter()
        .map(|tool| (tool.id.as_str(), tool.what.as_str()))
        .collect();
    assert_eq!(told, [("a.new", "New: Start one."), ("a.list", "목록")]);
    // An app without commands, and a manifest that could not be read.
    for none in [json!({ "contributes": {} }), Value::Null] {
        assert!(Tool::offered_by(&none).is_empty());
    }
}

#[test]
fn the_tools_of_every_app_fit_one_question() {
    let offered = offered();
    let most = offered.values().map(Vec::len).max().unwrap();
    assert!(most >= 30, "the manifests read");
    for (app, tools) in offered.iter().filter(|(_, tools)| !tools.is_empty()) {
        let request = which_tool("이거 닫아 줘", "The app in front is one.", tools);
        fits(&request);
        assert_eq!(request.questions.len(), 1, "{app}");
        assert_eq!(request.questions["tool_1"].criteria.len(), tools.len() + 1);
        let ids: BTreeSet<&str> = tools.iter().map(|tool| tool.id.as_str()).collect();
        assert_eq!(ids.len(), tools.len(), "{app} offers a tool twice");
    }
    // Far more than any window has: what the relay takes, and no more.
    let many: Vec<Tool> = (0..MOST_TOOLS + 40)
        .map(|n| Tool::of("a.b", &format!("Tool {n}"), ""))
        .collect();
    let long = "가".repeat(3000);
    let request = which_tool(&long, &long, &many);
    fits(&request);
    let asked = request.questions.values().map(|q| q.criteria.len() - 1);
    assert_eq!(asked.sum::<usize>(), MOST_TOOLS);
    // No app in front, or one that offers nothing: nothing is asked.
    assert!(which_tool("이거 닫아 줘", " ", &[]).questions.is_empty());
}

#[test]
fn a_pick_is_read_back_to_its_tool() {
    let picked = |answers: &[(&str, &str, f64)], count| {
        let found = picked_tool(&Decision::picked("m", answers), count)?;
        Some((found.at, (found.sure * 100.0).round() / 100.0))
    };
    assert_eq!(picked(&[("tool_1", "t016", 0.97)], 16), Some((15, 0.97)));
    // The line's other questions are answered with it, and are not its answers.
    let beside = [("action", "t001", 0.99), ("tool_1", "t002", 0.9)];
    assert_eq!(picked(&beside, 16), Some((1, 0.9)));
    for key in [NONE, "t017", "t000", "t", "c001", "tt01"] {
        assert_eq!(picked(&[("tool_1", key, 0.99)], 16), None, "{key}");
    }
    assert_eq!(picked_tool(&Decision::undecided("timeout"), 16), None);
}

#[test]
fn the_likeliest_tools_come_first_and_none_is_no_tool() {
    let answered = |answer: Value| -> Decision {
        let answers = json!({ "tool_1": answer });
        let decided = json!({ "decided": true, "model": "m", "answers": answers });
        serde_json::from_value(decided).unwrap()
    };
    let three = answered(json!({
        "choice": "t004", "confidence": 0.5,
        "probabilities": { "t002": 0.1, "none": 0.4, "t004": 0.5 }
    }));
    assert_eq!(likely_tools(&three, 16), [3, 1]);
    // A relay that gives no probabilities leaves the pick, and one that picked none leaves nothing.
    let only = Decision::picked("m", &[("tool_1", "t004", 0.5)]);
    assert_eq!(likely_tools(&only, 16), [3]);
    let none = Decision::picked("m", &[("tool_1", NONE, 0.9)]);
    assert!(likely_tools(&none, 16).is_empty());
    assert!(
        likely_tools(&three, 1).is_empty(),
        "none of those was asked"
    );
}

#[test]
fn every_example_expects_what_its_window_offers() {
    let (set, offered) = (ToolSet::builtin(), offered());
    assert!(set.examples.len() >= 200, "the set reads");
    let mut lines = BTreeSet::new();
    for example in &set.examples {
        let tools = tools(&set, example, &offered);
        for expect in &example.expect {
            let same = tools.iter().filter(|tool| tool.id == *expect).count();
            assert_eq!(same, 1, "{expect} in {}", example.window);
        }
        let window = set.window(example).unwrap();
        fits(&which_tool(&example.line, &window.around, &tools));
        let key = (&example.lang, &example.window, &example.line);
        assert!(lines.insert(key), "{key:?} twice");
    }
    for (name, window) in &set.windows {
        let of = || set.examples.iter().filter(|its| its.window == *name);
        assert!(!window.around.is_empty(), "{name}");
        // Each window hears lines for its tools, and lines that are for none of them.
        assert!(of().any(|its| !its.expect.is_empty()), "{name}");
        assert!(of().any(|its| its.expect.is_empty()), "{name}");
    }
    for (lang, none, some) in [("ko", 40, 120), ("en", 15, 40)] {
        let of = || set.examples.iter().filter(|its| its.lang == lang);
        assert!(of().filter(|its| its.expect.is_empty()).count() >= none);
        assert!(of().filter(|its| !its.expect.is_empty()).count() >= some);
    }
}

/// Each example answered as `answer` says: whether by a tool it means, by another or by none (`None`),
/// and how sure.
fn recorded(answer: impl Fn(&ToolExample) -> (Option<bool>, f64)) -> Vec<RecordedTool> {
    let (set, offered) = (ToolSet::builtin(), offered());
    let answers = set.examples.iter().map(|example| {
        let tools = tools(&set, example, &offered);
        let (right, sure) = answer(example);
        let at = right.and_then(|right| {
            let meant = |tool: &Tool| example.expect.contains(&tool.id);
            tools.iter().position(|tool| meant(tool) == right)
        });
        let key = at.map_or(NONE.to_owned(), |at| format!("t{:03}", at + 1));
        let answer = Decision::picked("m-1", &[("tool_1", &key, sure)]);
        RecordedTool::of(example, &tools, answer)
    });
    answers.collect()
}

#[test]
fn the_threshold_leaves_out_the_tools_that_would_be_run_wrongly() {
    let right = recorded(|its| ((!its.expect.is_empty()).then_some(true), 0.8));
    for its in &right {
        let means = !its.example.expect.is_empty();
        assert_eq!(its.right(), means.then_some(true), "{:?}", its.example.line);
        assert_eq!(its.likely.len(), usize::from(means));
    }
    let scored = score_tools("ko", &right).unwrap();
    assert_eq!((scored.model.as_str(), scored.false_acts), ("m-1", 0.0));
    assert!((scored.threshold - 0.8).abs() < 1e-9, "{scored:?}");
    // A model that takes talk for a request, and is sure of it: only what it is surer of is run.
    let eager = recorded(|its| match its.expect.is_empty() {
        true => (Some(false), 0.93),
        false => (Some(true), if its.line.len() % 2 == 0 { 0.98 } else { 0.7 }),
    });
    let scored = score_tools("ko", &eager).unwrap();
    assert!((scored.threshold - 0.98).abs() < 1e-9, "{scored:?}");
    assert!(scored.acts > 0.2 && scored.false_acts <= MAX_FALSE_ACTS);
    assert_eq!(score_tools("ja", &eager), None);
    // What was recorded reads back as it was written.
    let text = serde_json::to_string(&eager).unwrap();
    assert_eq!(
        serde_json::from_str::<Vec<RecordedTool>>(&text).unwrap(),
        eager
    );
}
