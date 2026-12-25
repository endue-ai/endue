//! The forms of the subcommands that take flags or steps (export and import, theme, fs, mcp, ask,
//! cmd run) and the values in them. Each says what is wrong with a value in one sentence.

use std::path::PathBuf;

use serde_json::{Map, Value};

use super::{Action, Ask, FsStep, Miss, Parsed, Remote, ThemeStep};

/// What `desk describe` can name.
pub(super) const KINDS: [&str; 5] = ["key", "command", "setting", "app", "grant"];

/// The update channels.
pub(super) const CHANNELS: [&str; 3] = ["stable", "beta", "canary"];

/// `[--with-data] [--data <dir>]` in either order, for export and import.
pub(super) fn carry(command: &str, rest: &[&str]) -> Parsed<(bool, Option<PathBuf>)> {
    let (mut with_data, mut data) = (false, None);
    let mut words = rest.iter();
    while let Some(word) = words.next() {
        match *word {
            "--with-data" if with_data => return Err(twice(word)),
            "--with-data" => with_data = true,
            "--data" if data.is_some() => return Err(twice(word)),
            "--data" => {
                let dir = words.next().ok_or("--data needs a folder".to_owned())?;
                data = Some(PathBuf::from(name(dir)?));
            }
            word => {
                let takes = "one folder or .zip, --with-data and --data <dir>";
                return Err(format!("'{word}' is not expected: {command} takes {takes}").into());
            }
        }
    }
    Ok((with_data, data))
}

/// `theme list | apply <id> | import <file> | export <id> [file] | remove <id>`.
pub(super) fn theme(rest: &[&str]) -> Parsed<ThemeStep> {
    Ok(match rest {
        ["list"] => ThemeStep::List,
        ["apply", id] => ThemeStep::Apply(name(id)?),
        ["import", file] => ThemeStep::Import(PathBuf::from(name(file)?)),
        ["export", id] => ThemeStep::Export {
            id: name(id)?,
            file: None,
        },
        ["export", id, file] => ThemeStep::Export {
            id: name(id)?,
            file: Some(PathBuf::from(name(file)?)),
        },
        ["remove", id] => ThemeStep::Remove(name(id)?),
        _ => return Err(Miss::Unmatched),
    })
}

/// `fs history <path> [--limit <n>]` (the flag before or after the path) or `fs restore <path>
/// <version>`.
pub(super) fn fs(rest: &[&str]) -> Parsed<FsStep> {
    Ok(match rest {
        ["history", path] => FsStep::History {
            path: PathBuf::from(name(path)?),
            limit: None,
        },
        ["history", path, "--limit", limit] | ["history", "--limit", limit, path] => {
            FsStep::History {
                path: PathBuf::from(name(path)?),
                limit: Some(number("--limit", limit)?),
            }
        }
        ["restore", path, version] => FsStep::Restore {
            path: PathBuf::from(name(path)?),
            version: name(version)?,
        },
        _ => return Err(Miss::Unmatched),
    })
}

/// `mcp [--agent <id>] [--app <id>]...`, the flags in any order; the agent id as Desk names one.
pub(super) fn mcp(mut rest: &[&str]) -> Parsed<Action> {
    let mut agent = None;
    let mut apps = Vec::new();
    while let [flag, more @ ..] = rest {
        let (value, more) = match (*flag, more) {
            ("--agent" | "--app", [value, more @ ..]) => (*value, more),
            ("--agent", []) => return Err("--agent needs an agent id".to_owned().into()),
            ("--app", []) => return Err("--app needs an app id or *".to_owned().into()),
            (word, _) => {
                let takes = format!("{} mcp takes --agent <id> and --app <id>", crate::name());
                return Err(format!("'{word}' is not expected: {takes}").into());
            }
        };
        match *flag {
            "--agent" if agent.is_some() => return Err(twice(flag)),
            "--agent" if desk_core::agent_caller(value).is_none() => {
                return Err(format!("--agent: '{value}' is not an agent id").into());
            }
            "--agent" => agent = Some(value.to_owned()),
            _ => apps.push(name(value)?),
        }
        rest = more;
    }
    Ok(Action::Mcp { agent, apps })
}

/// `ask [--agent <id>] [--file <path>]... [--wait <seconds>] [--start] [--] <line>`: the flags
/// first, then the words of the line, joined by spaces. Eris is the person's own agent, not one a
/// script may speak as.
pub(super) fn ask(mut rest: &[&str]) -> Parsed<Ask> {
    let mut ask = Ask {
        line: String::new(),
        agent: None,
        files: Vec::new(),
        wait: None,
        start: false,
    };
    while let [flag, more @ ..] = rest {
        rest = match (*flag, more) {
            ("--", more) => {
                rest = more;
                break;
            }
            ("--start", _) if ask.start => return Err(twice(flag)),
            ("--start", more) => {
                ask.start = true;
                more
            }
            ("--agent" | "--file" | "--wait", []) => {
                return Err(format!("{flag} needs a value").into());
            }
            ("--agent", _) if ask.agent.is_some() => return Err(twice(flag)),
            ("--wait", _) if ask.wait.is_some() => return Err(twice(flag)),
            ("--agent", [value, ..]) if *value == "eris" => {
                return Err("--agent: eris is the person's own agent; name another"
                    .to_owned()
                    .into());
            }
            ("--agent", [value, ..]) if desk_core::agent_caller(value).is_none() => {
                return Err(format!("--agent: '{value}' is not an agent id").into());
            }
            ("--agent", [value, more @ ..]) => {
                ask.agent = Some((*value).to_owned());
                more
            }
            ("--file", [value, more @ ..]) => {
                ask.files.push(PathBuf::from(name(value)?));
                more
            }
            ("--wait", [value, more @ ..]) => {
                ask.wait = Some(number("--wait", value)?);
                more
            }
            (word, _) if word.starts_with("--") => {
                let takes = "ask takes --agent <id>, --file <path>, --wait <seconds> and --start";
                return Err(format!("'{word}' is not expected: {takes}").into());
            }
            _ => break,
        };
    }
    ask.line = rest.join(" ").trim().to_owned();
    if ask.line.is_empty() {
        return Err("ask needs a line to say".to_owned().into());
    }
    Ok(ask)
}

/// `cmd run <id> [--args <json object>] [--timeout <seconds>]`, each flag once, before or after the id.
pub(super) fn cmd_run(mut rest: &[&str]) -> Parsed<Remote> {
    let (mut id, mut args, mut timeout) = (None, None, None);
    while let [word, more @ ..] = rest {
        rest = match (*word, more) {
            ("--args", []) => return Err("--args needs a JSON object".to_owned().into()),
            ("--timeout", []) => {
                return Err("--timeout needs a number of seconds".to_owned().into());
            }
            ("--args", _) if args.is_some() => return Err(twice(word)),
            ("--timeout", _) if timeout.is_some() => return Err(twice(word)),
            ("--args", [value, more @ ..]) => {
                args = Some(object(value)?);
                more
            }
            ("--timeout", [value, more @ ..]) => {
                timeout = Some(number("--timeout", value)?);
                more
            }
            (word, more) if id.is_none() => {
                id = Some(name(word)?);
                more
            }
            (word, _) => {
                let takes = "cmd run takes one command id";
                return Err(format!("'{word}' is not expected: {takes}").into());
            }
        };
    }
    let id = id.ok_or("cmd run needs a command id".to_owned())?;
    Ok(Remote::CmdRun { id, args, timeout })
}

/// `word` as one of `known`, or a sentence that lists them.
pub(super) fn one_of(
    known: &[&'static str],
    word: &str,
    what: &str,
) -> Result<&'static str, String> {
    let found = known.iter().find(|k| **k == word).copied();
    found.ok_or_else(|| format!("'{word}' is not a {what}: {}", known.join(", ")))
}

/// A count of 1 or more, given to `flag`.
pub(super) fn number(flag: &str, word: &str) -> Result<u64, String> {
    let number = word.parse().ok().filter(|n| *n > 0);
    number.ok_or_else(|| format!("{flag} takes a whole number, 1 or more, not '{word}'"))
}

/// An id, a path or a grant id: anything but a flag.
pub(super) fn name(word: &str) -> Result<String, String> {
    if word.is_empty() {
        return Err("an empty word stands where a name or a path belongs".to_owned());
    }
    if word.starts_with('-') {
        return Err(format!("'{word}' stands where a name or a path belongs"));
    }
    Ok(word.to_owned())
}

/// `--args`: a JSON object, or what the text is instead.
fn object(text: &str) -> Result<Map<String, Value>, String> {
    let other = match serde_json::from_str(text) {
        Ok(Value::Object(map)) => return Ok(map),
        Ok(Value::Array(_)) => "an array",
        Ok(Value::String(_)) => "a string",
        Ok(Value::Number(_)) => "a number",
        Ok(Value::Bool(_)) => "true or false",
        Ok(Value::Null) => "null",
        Err(why) => {
            return Err(format!(
                "--args is not JSON ({why}); it takes a JSON object"
            ));
        }
    };
    Err(format!("--args takes a JSON object, not {other}"))
}

/// `app submit <app> <id> [--market <url>] [--yes]`: its flags, each once, in any order.
pub(super) fn submit_options(mut rest: &[&str]) -> Parsed<(Option<String>, bool)> {
    let (mut market, mut yes) = (None, false);
    while let [flag, more @ ..] = rest {
        rest = match (*flag, more) {
            ("--yes", _) if yes => return Err(twice(flag)),
            ("--yes", more) => {
                yes = true;
                more
            }
            ("--market", []) => return Err(format!("{flag} needs a value").into()),
            ("--market", _) if market.is_some() => return Err(twice(flag)),
            ("--market", [value, more @ ..]) => {
                market = Some(name(value)?);
                more
            }
            (word, _) => {
                let takes = "app submit takes --market <url> and --yes";
                return Err(format!("'{word}' is not expected: {takes}").into());
            }
        };
    }
    Ok((market, yes))
}

fn twice(flag: &str) -> Miss {
    Miss::Wrong(format!("{flag} is given twice"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrong<T>(parsed: Parsed<T>) -> String {
        match parsed {
            Err(Miss::Wrong(message)) => message,
            Err(Miss::Unmatched) => "unmatched".to_owned(),
            Ok(_) => "ok".to_owned(),
        }
    }

    #[test]
    fn a_wrong_value_says_what_it_is() {
        let run = |words: &[&str]| wrong(cmd_run(words));
        assert_eq!(
            run(&["x", "--args", "[1,2]"]),
            "--args takes a JSON object, not an array"
        );
        assert!(run(&["x", "--args", "not json"]).starts_with("--args is not JSON ("));
        assert_eq!(
            run(&["x", "--timeout", "0"]),
            "--timeout takes a whole number, 1 or more, not '0'"
        );
        assert_eq!(
            run(&["x", "--timeout", "1", "--timeout", "2"]),
            "--timeout is given twice"
        );
        assert_eq!(
            run(&["x", "y"]),
            "'y' is not expected: cmd run takes one command id"
        );
        assert_eq!(run(&["--timeout", "3"]), "cmd run needs a command id");
        assert_eq!(
            wrong(fs(&["history", "a.md", "--limit", "0"])),
            "--limit takes a whole number, 1 or more, not '0'"
        );
        assert_eq!(
            wrong(mcp(&["--agent", "has space"])),
            "--agent: 'has space' is not an agent id"
        );
        assert_eq!(wrong(carry("export", &["--data"])), "--data needs a folder");
    }
}
