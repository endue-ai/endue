//! Eris thinks and acts with endue AI's models (ADR 0884): the endue brain runs the desk's tools
//! itself, the model it asks is the runtime's `brain.endue-model`, and Codex and Claude Code are
//! delegates, used only when they are on this computer. When endue AI refuses (signed out, a plan
//! without its models, a model not on the plan, no credits) a delegate answers in its place; with
//! none, she says in one sentence why she cannot act and what would fix it, at once and without
//! asking again. Offline, she asks again with a growing wait and gives up in a bounded time.

mod common;
mod eris_brain;
mod support;

use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest, Unavailable,
};
use desk_brain_endue::HttpBrain;
use desk_core::{
    BrainOptions, Brains, DEFAULT_ENDUE_MODEL, FALLBACK_LINE, OFFLINE_LINE, unavailable_line,
};
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

/// endue AI as a brain that fails every turn with `failure`, keeping how often it was asked.
struct Failing {
    inner: HttpBrain,
    failure: BrainFailure,
    asked: AtomicUsize,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Failing {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
        list_spaces() -> desk_brain::SpaceList;
    }
    fn create_turn(
        &self,
        _session: &str,
        _request: &TurnRequest,
        _on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        Err(self.failure.clone())
    }
    fn submit_tool_result(
        &self,
        _session: &str,
        _turn: &str,
        _request: &ToolResultRequest,
        _on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        Err(self.failure.clone())
    }
}

fn failing(echo: &Echo, failure: BrainFailure) -> Arc<Failing> {
    Arc::new(Failing {
        inner: HttpBrain::new(echo.url()).unwrap(),
        failure,
        asked: AtomicUsize::new(0),
    })
}

const REFUSALS: [Unavailable; 4] = [
    Unavailable::SignedOut,
    Unavailable::Plan,
    Unavailable::Model,
    Unavailable::Credits,
];

/// What the turn's steps say, the deltas joined, and its last step's kind.
fn said(steps: &[Value]) -> (String, String) {
    let mut text = String::new();
    for step in steps {
        if step["kind"] == "delta" || step["kind"] == "error" {
            text.push_str(step["text"].as_str().unwrap_or_default());
        }
    }
    let kind = steps.last().unwrap()["kind"].as_str().unwrap().to_owned();
    (text, kind)
}

#[test]
fn a_turn_endue_ai_refuses_goes_to_a_delegate_that_is_here() {
    let echo = Echo::start();
    for (n, refusal) in REFUSALS.into_iter().enumerate() {
        let endue = failing(&echo, refusal.failure());
        let codex = errands(&echo, 1);
        let brains = Brains::default()
            .with_endue(endue.clone())
            .with_codex(codex.clone());
        let (core, deliveries) = core_choosing(brains, &home(&format!("endue-refused-{n}")));
        let turn = say(&core, "Check my latest mail");
        let (text, kind) = said(&play(&core, &deliveries, &turn));
        assert_eq!(kind, "completed", "{refusal:?}");
        assert!(text.starts_with(FALLBACK_LINE), "{refusal:?}: {text:?}");
        // endue AI was asked once; Codex ran the turn and its tool.
        assert_eq!(endue.asked.load(Ordering::SeqCst), 1, "{refusal:?}");
        assert_eq!(codex.asked.lock().unwrap().len(), 1, "{refusal:?}");
    }
}

#[test]
fn with_no_delegate_a_refused_turn_ends_at_once_saying_why_and_the_fix() {
    let echo = Echo::start();
    for (n, refusal) in REFUSALS.into_iter().enumerate() {
        let endue = failing(&echo, refusal.failure());
        let brains = Brains::default().with_endue(endue.clone());
        let (core, deliveries) = core_choosing(brains, &home(&format!("endue-alone-{n}")));
        let started = Instant::now();
        let turn = say(&core, "Check my latest mail");
        let (text, kind) = said(&play(&core, &deliveries, &turn));
        assert_eq!(kind, "error", "{refusal:?}");
        let (line, _) = unavailable_line(&refusal.failure()).unwrap();
        assert_eq!(text, line, "{refusal:?}");
        // Said at once: endue AI is not asked again, and nothing waits out the offline time.
        assert_eq!(endue.asked.load(Ordering::SeqCst), 1, "{refusal:?}");
        assert!(started.elapsed() < Duration::from_secs(5), "{refusal:?}");
    }
}

#[test]
fn offline_with_no_delegate_she_asks_again_with_a_growing_wait_then_says_so() {
    let echo = Echo::start();
    let endue = failing(
        &echo,
        BrainFailure::Unreachable("connection refused".to_owned()),
    );
    let brains = Brains::default().with_endue(endue.clone());
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        give_up: Duration::from_millis(600),
        ..BrainOptions::default()
    };
    let (core, deliveries) = core_choosing_with(brains, &home("endue-offline"), None, options);
    let started = Instant::now();
    let turn = say(&core, "Check my latest mail");
    let (text, kind) = said(&play(&core, &deliveries, &turn));
    assert_eq!(kind, "error");
    assert!(text.ends_with(OFFLINE_LINE), "{text:?}");
    // 50, 100, 200 and 400 ms apart: a handful of asks, never a tight loop, over within seconds.
    let asked = endue.asked.load(Ordering::SeqCst);
    assert!((3..=6).contains(&asked), "{asked}");
    assert!(started.elapsed() < Duration::from_secs(3));
}

#[test]
fn endue_ai_runs_the_desks_tools_itself_with_codex_here() {
    let echo = Echo::start();
    let endue = errands(&echo, 1);
    let codex = errands(&echo, 1);
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_codex(codex.clone());
    let (core, deliveries) = core_choosing(brains, &home("endue-runs-tools"));
    let turn = say(&core, "Check my latest mail");
    let (_, kind) = said(&play(&core, &deliveries, &turn));
    assert_eq!(kind, "completed");
    let asked = endue.asked.lock().unwrap();
    assert_eq!(asked.len(), 1);
    assert!(asked[0].tools.is_some());
    assert!(codex.asked.lock().unwrap().is_empty());
}

#[test]
fn the_model_endue_ai_is_asked_with_is_the_runtimes_setting() {
    let echo = Echo::start();
    let models: Arc<Mutex<Vec<String>>> = Arc::default();
    let kept = Arc::clone(&models);
    let brains = Brains::default()
        .with_endue(errands(&echo, 0))
        .with_endue_model(Arc::new(move |model: &str| {
            kept.lock().unwrap().push(model.to_owned());
        }));
    let (core, deliveries) = core_choosing(brains, &home("endue-model-setting"));
    let turn = say(&core, "Hello");
    play(&core, &deliveries, &turn);
    assert_eq!(models.lock().unwrap().last().unwrap(), DEFAULT_ENDUE_MODEL);
    for (value, model) in [
        ("openai/gpt-5.5", "openai/gpt-5.5"),
        (
            "  anthropic/claude-haiku-5.5 ",
            "anthropic/claude-haiku-5.5",
        ),
        ("", DEFAULT_ENDUE_MODEL),
    ] {
        let params = json!({ "key": "brain.endue-model", "value": value });
        call(&core, "desk", "settings.set", params).unwrap();
        let turn = say(&core, "Hello");
        play(&core, &deliveries, &turn);
        assert_eq!(models.lock().unwrap().last().unwrap(), model, "{value:?}");
    }
}

/// The desk's hand-over commands, as the runtime registers them.
const HAND_OVER: [&str; 3] = [
    "desk.agents.ask",
    "desk.agents.work",
    "desk.agents.dispatch",
];

fn register_hand_over(core: &desk_core::Core) {
    for id in HAND_OVER {
        let params = json!({
            "id": id, "title": id, "agent": true, "description": "Hand a local agent work.",
            "argsSchema": { "type": "object" },
        });
        call(core, "desk", "cmd.register", params).unwrap();
    }
}

/// The tool names endue AI was offered in its last turn.
fn offered(brain: &Errands) -> Vec<String> {
    let asked = brain.asked.lock().unwrap();
    let tools = asked.last().unwrap().tools.clone().unwrap_or_default();
    tools.into_iter().map(|t| t.name).collect()
}

/// A program named `name` in `bin` that the desk can run, and its home folder, which signing in
/// makes.
fn agent_here(home: &Path, bin: &Path, name: &str) {
    let program = bin.join(name);
    fs::write(&program, "#!/bin/sh\nexit 0\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    }
    fs::create_dir_all(home.join(format!(".{name}"))).unwrap();
}

#[test]
fn local_agents_are_offered_as_delegates_only_when_one_is_here() {
    let echo = Echo::start();
    // A core that looks for none (no bin) cannot say, and leaves them as registered.
    for (tag, agents, here) in [
        ("endue-no-agents", None, true),
        ("endue-empty-bin", Some(&[][..]), false),
        ("endue-codex-here", Some(&["codex"][..]), true),
        ("endue-claude-here", Some(&["claude"][..]), true),
    ] {
        let home = home(tag);
        let bin = agents.map(|names: &[&str]| {
            let bin = home.join("bin");
            fs::create_dir_all(&bin).unwrap();
            for name in names {
                agent_here(&home, &bin, name);
            }
            bin
        });
        let endue = errands(&echo, 0);
        let brains = Brains::default().with_endue(endue.clone());
        let (core, deliveries) = core_choosing_with(brains, &home, bin, quick_retries());
        register_hand_over(&core);
        let turn = say(&core, "Ask Codex to fix the build");
        play(&core, &deliveries, &turn);
        let names = offered(&endue);
        for id in HAND_OVER {
            let name = id.replace('.', "_");
            assert_eq!(names.contains(&name), here, "{tag}: {name} in {names:?}");
        }
        // The rest of the desk's tools are offered all the same.
        assert!(names.contains(&"example_mail_latest".to_owned()), "{tag}");
    }
}
