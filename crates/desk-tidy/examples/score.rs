//! How well the models of an Ollama do as the one that keeps the person's memory (ADR 1008):
//!
//! ```bash
//! cargo run --release -p desk-tidy --example score -- qwen3.5:4b gemma4:e4b
//! cargo run --release -p desk-tidy --example score -- --languages ko,en --all qwen3.5:4b
//! ```
//!
//! Each model takes the exam in every language, one after the other. What it got wrong is shown with all
//! it said to it, and so is what it got right with `--all`. The server is `OLLAMA_HOST`'s, as Ollama's
//! own program takes it.

use std::cell::RefCell;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_brain_local::{DEFAULT_BASE_URL, OllamaOnce, Unanswered};
use desk_tidy::{Asks, Exam, Grade, NoAnswer, Question, Report};
use serde_json::Value;

const LANGUAGES: &str = "ko,en,ja,zh,fr,de";

/// A model of Ollama, how long each question took it, and what it said since the last mark.
struct Timed {
    model: OllamaOnce,
    took: RefCell<Vec<Duration>>,
    said: RefCell<Vec<String>>,
}

impl Asks for Timed {
    fn ask(&self, question: &Question) -> Result<Value, NoAnswer> {
        let since = Instant::now();
        let Question {
            system,
            user,
            schema,
            most,
        } = question;
        let answer = self.model.ask(system, user, schema, *most);
        self.took.borrow_mut().push(since.elapsed());
        self.said
            .borrow_mut()
            .extend(answer.as_ref().map(Value::to_string));
        answer.map_err(|why| match why {
            Unanswered::Stopped => NoAnswer::Stopped,
            Unanswered::Unreachable(why) => NoAnswer::Gone(why),
            Unanswered::Unread(why) => NoAnswer::Unread(why),
        })
    }
}

fn main() -> ExitCode {
    let mut languages = LANGUAGES.to_owned();
    let (mut all, mut models) = (false, Vec::new());
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--all" => all = true,
            "--languages" => languages = args.next().unwrap_or(languages),
            _ => models.push(arg),
        }
    }
    if models.is_empty() {
        eprintln!("score [--all] [--languages ko,en] MODEL...");
        return ExitCode::FAILURE;
    }
    let mut code = ExitCode::SUCCESS;
    for model in models {
        if let Err(why) = score(&model, &languages, all) {
            eprintln!("{model}: {why}");
            code = ExitCode::FAILURE;
        }
    }
    code
}

/// Where Ollama listens: `OLLAMA_HOST` may leave out the scheme and the port, and give the address the
/// server binds, which is no address to ask.
fn address() -> String {
    let host = std::env::var("OLLAMA_HOST").unwrap_or_default();
    let host = host
        .trim()
        .trim_start_matches("http://")
        .replace("0.0.0.0", "127.0.0.1");
    match host.as_str() {
        "" => DEFAULT_BASE_URL.to_owned(),
        host if host.contains(':') => format!("http://{host}"),
        host => format!("http://{host}:11434"),
    }
}

fn score(name: &str, languages: &str, all: bool) -> Result<(), String> {
    let model = Timed {
        model: OllamaOnce::new(&address(), name, Arc::default())?,
        took: RefCell::default(),
        said: RefCell::default(),
    };
    println!("\n== {name}");
    let mut whole = Report::default();
    for language in languages.split(',') {
        let exam = Exam::of(&[language]);
        let report = exam.take(&model, &mut |mark| {
            let said = model.said.take();
            if all || mark.grade != Grade::Right {
                println!("  {:?}: {} -> {}", mark.grade, mark.question, mark.answer);
                said.iter().for_each(|said| println!("      {said}"));
            }
        });
        let report = report.map_err(|why| why.to_string())?;
        println!("{language}: {}", told(&report));
        whole.add(report);
    }
    model.model.let_go();
    println!("all: {}", told(&whole));
    let mut took = model.took.into_inner();
    let first = took.first().copied().unwrap_or_default();
    took.sort();
    let at = |part: usize| {
        took.get(took.len() * part / 100)
            .copied()
            .unwrap_or_default()
    };
    println!(
        "first {first:.1?}, middle {:.2?}, 95 % within {:.2?}, {} questions in {:.0?}",
        at(50),
        at(95),
        took.len(),
        took.iter().sum::<Duration>()
    );
    Ok(())
}

fn told(report: &Report) -> String {
    let Report {
        lines,
        wrong,
        facts,
        found,
        notes,
        right,
        lost,
        unread,
    } = report;
    let passes = if report.passes() { "passes" } else { "fails" };
    format!(
        "{passes}. {lines} lines: {found} of {facts} facts, {wrong} wrong. {notes} pairs: {right} right, {lost} lost. {unread} without an answer"
    )
}
