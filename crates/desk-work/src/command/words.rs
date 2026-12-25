//! What stands before a program without being it (`env`, `nohup`, `sudo`, …), the lines given to
//! another shell, and the programs that start others: each inner command is read like the rest.

use super::shell::nested;
use super::{Line, Simple, Word};

/// The shell's own words that start no program and change nothing but the shell.
pub(super) const OWN: [&str; 32] = [
    ":", "[", "[[", "break", "cd", "continue", "declare", "dirs", "echo", "exit", "export",
    "false", "hash", "let", "local", "popd", "printf", "pushd", "pwd", "read", "readonly",
    "return", "set", "shift", "shopt", "test", "true", "type", "typeset", "ulimit", "unset",
    "wait",
];
const SHELLS: [&str; 7] = ["sh", "bash", "zsh", "dash", "ksh", "fish", "ash"];
/// Programs that start the one named after their options, and which options take a value.
const STARTS: [(&str, &str); 13] = [
    ("builtin", ""),
    ("caffeinate", "tw"),
    ("command", ""),
    ("doas", "Cu"),
    ("env", "uCSP"),
    ("exec", "a"),
    ("nice", "n"),
    ("nohup", ""),
    ("setsid", ""),
    ("stdbuf", "ioe"),
    ("sudo", "CDghpRrtTuU"),
    ("time", "fo"),
    ("xargs", "EIJLnPRsad"),
];
/// Package runners: `npx tool`, and `pnpm exec tool` after one of these words.
const RUNNERS: [&str; 3] = ["npx", "bunx", "uvx"];
const EXECS: [(&str, &[&str]); 11] = [
    ("bun", &["x"]),
    ("bundle", &["exec"]),
    ("mise", &["exec", "x"]),
    ("npm", &["exec", "x"]),
    ("pdm", &["run"]),
    ("pipenv", &["run"]),
    ("pnpm", &["exec", "dlx"]),
    ("poetry", &["run"]),
    ("rye", &["run"]),
    ("uv", &["run"]),
    ("yarn", &["exec", "dlx"]),
];

/// A program's name without the folder it is in.
pub(super) fn base(program: &str) -> &str {
    program.rsplit('/').next().unwrap_or(program)
}

/// `command` onto `out`, then every command it starts itself.
pub(super) fn unwrap(command: Simple, depth: usize, out: &mut Line) {
    let name = command.words.first().map(|word| base(&word.text));
    let name = name.unwrap_or_default().to_owned();
    out.commands.push(command.clone());
    if SHELLS.contains(&name.as_str()) {
        shell(&command, depth, out);
    } else if name == "eval" {
        let line: Vec<&str> = command.words[1..].iter().map(|w| w.text.as_str()).collect();
        nested(&line.join(" "), depth + 1, out);
    } else if name == "find" || name == "fd" {
        for inner in found(&command.words) {
            unwrap(inner, depth, out);
        }
    } else if let Some(inner) = started(&name, &command.words).filter(|_| depth < 64) {
        unwrap(inner, depth + 1, out);
    }
}

/// The line another shell is given: after `-c`, or as its input.
fn shell(command: &Simple, depth: usize, out: &mut Line) {
    let mut words = command.words[1..].iter();
    let mut line = None;
    while let Some(word) = words.next() {
        if !word.text.starts_with(['-', '+']) {
            // A script: what it does is in its file.
            break;
        }
        let short = word.text.starts_with('-') && !word.text.starts_with("--");
        if short && word.text.contains('c') {
            line = words.find(|word| !word.text.starts_with('-'));
            break;
        }
        if matches!(word.text.as_str(), "-o" | "+o" | "-O" | "+O") {
            words.next();
        }
    }
    if let Some(line) = line {
        out.unclear |= line.loose && line.text.starts_with('$');
        nested(&line.text, depth + 1, out);
    }
    for given in &command.given {
        nested(given, depth + 1, out);
    }
}

/// The commands `find` runs for what it finds (`-exec … ;`), `fd` too (`-x …`).
fn found(words: &[Word]) -> Vec<Simple> {
    let starts = [
        "-exec",
        "-execdir",
        "-ok",
        "-okdir",
        "-x",
        "-X",
        "--exec",
        "--exec-batch",
    ];
    let mut inner = Vec::new();
    let mut rest = words;
    while let Some(at) = (rest.iter()).position(|word| starts.contains(&word.text.as_str())) {
        rest = &rest[at + 1..];
        let end = rest.iter().position(|w| w.text == ";" || w.text == "+");
        let end = end.unwrap_or(rest.len());
        inner.push(of(&rest[..end]));
        rest = &rest[end..];
    }
    inner
}

/// The command `name` starts with the words after its own options.
fn started(name: &str, words: &[Word]) -> Option<Simple> {
    let rest = &words[1..];
    let at = if RUNNERS.contains(&name) {
        rest.iter().position(|word| !word.text.starts_with('-'))?
    } else if let Some((_, execs)) = EXECS.iter().find(|(program, _)| *program == name) {
        let exec = (rest.iter()).position(|word| execs.contains(&word.text.as_str()))?;
        let after = (rest[exec + 1..].iter()).position(|word| !word.text.starts_with('-'))?;
        exec + 1 + after
    } else if name == "timeout" || name == "gtimeout" {
        // Its first plain word is how long, the next the program.
        1 + past(rest, "ks")
    } else {
        let (_, valued) = STARTS.iter().find(|(program, _)| *program == name)?;
        past(rest, valued)
    };
    let inner = of(rest.get(at..)?);
    (!inner.words.is_empty()).then_some(inner)
}

/// Where the options of a program end, those in `valued` taking the word after them, and the
/// `NAME=value` that `env` and `sudo` take with them.
fn past(words: &[Word], valued: &str) -> usize {
    let mut at = 0;
    while let Some(word) = words.get(at) {
        let text = word.text.as_str();
        if text == "--" {
            return at + 1;
        }
        let option = text.starts_with('-') && text.len() > 1;
        let named = text.contains('=') && !text.starts_with(['/', '.', '=']);
        if !option && !named {
            return at;
        }
        // `-n 5` takes the next word, `-n5` has its own.
        let takes = option
            && !text.starts_with("--")
            && text
                .chars()
                .last()
                .is_some_and(|last| valued.contains(last))
            && text.chars().count() == 2;
        at += 1 + usize::from(takes);
    }
    at
}

fn of(words: &[Word]) -> Simple {
    let sets = words
        .iter()
        .take_while(|word| word.text.contains('='))
        .count();
    Simple {
        words: words[sets..].to_vec(),
        ..Simple::default()
    }
}
