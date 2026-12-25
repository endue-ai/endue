//! The command line, matched by hand (no parser dependency). `--json` may stand anywhere. Words
//! that are no action say why (`usage::Wrong`): the value that is wrong, or where they stop fitting.

use std::path::PathBuf;

use serde_json::{Map, Value};

use crate::usage::{self, Wrong};

mod forms;

use forms::{
    CHANNELS, KINDS, ask, carry, cmd_run, fs, mcp, name, number, one_of, submit_options, theme,
};

pub struct Args {
    pub action: Action,
    pub json: bool,
}

pub enum Action {
    Help,
    Run(String),
    Validate(PathBuf),
    /// Offline: what the data folder says went wrong (`--data` names another one).
    Doctor(Option<PathBuf>),
    /// `doctor --last-crash`: the newest crash report in the data folder (#322).
    LastCrash(Option<PathBuf>),
    /// `env`: the environment variables a person may set, or `all` of them (#922).
    Env {
        all: bool,
    },
    /// `app list --lock`: `~/.desk/apps.lock` from disk.
    Lock,
    /// `app test <dir>`: the folder's tests, on the harness or the SDK's test host.
    Test(PathBuf),
    /// `doctor --trace <file>`: a start-up trace, summarized offline.
    Trace(PathBuf),
    /// `export <dir|file.zip>`: the desk folder, and with `with_data` the data files, as files.
    Export {
        target: PathBuf,
        with_data: bool,
        data: Option<PathBuf>,
    },
    /// `import <dir|file.zip>`: an export restored into this HOME.
    Import {
        source: PathBuf,
        with_data: bool,
        data: Option<PathBuf>,
    },
    /// `mcp`: an MCP server on stdin and stdout for another app, as an agent (ADR 0086).
    Mcp {
        agent: Option<String>,
        apps: Vec<String>,
    },
    /// `open <path|link>`: hand it to the running desk, or start the desk with it (#310).
    Open(String),
    /// `ask <line>`: the running desk's agent loop takes the line as an agent's own turn (ADR 0496).
    Ask(Ask),
    Remote(Remote),
}

/// A subcommand the running desk answers over its socket.
pub enum Remote {
    Ping,
    CmdList,
    /// `cmd tools [<words>]`: cmd.tools, narrowed by the words when there are any.
    CmdTools {
        query: Option<String>,
    },
    CmdRun {
        id: String,
        args: Option<Map<String, Value>>,
        /// `--timeout`: the seconds to wait for the answer at most.
        timeout: Option<u64>,
    },
    AppList,
    /// `app sync`: on and off as `~/.desk/apps.lock` says (ADR 0079).
    AppSync,
    /// `market list` and `market install <id> [--accept]` (ADR 0107).
    MarketList,
    MarketInstall {
        id: String,
        accept: bool,
    },
    AppSetEnabled {
        id: String,
        enabled: bool,
    },
    /// `app export <app> <id> <file> [--yes]`: an app made on the desk, tried and packed as `id`
    /// into a `.desk-app` for a market's review (ADR 0961).
    AppExport {
        app: String,
        id: String,
        file: PathBuf,
        yes: bool,
    },
    /// `app submit <app> <id> [--market <url>] [--yes]`: an app made on the desk, tried, packed as
    /// `id` and sent to a market on this computer (ADR 0967); without `--market`, the one
    /// `desk.market.submit` names.
    AppSubmit {
        app: String,
        id: String,
        market: Option<String>,
        yes: bool,
    },
    PermList,
    PermRevoke {
        grant_id: String,
    },
    /// The `perm` log channel, or one agent's entries in it (ADR 0072).
    PermLog {
        agent: Option<String>,
    },
    /// update.status, or update.check, update.download or update.apply.
    Update(UpdateStep),
    /// What a key, command, setting, app or grant is: the runtime's desk.describe.open answers.
    Describe {
        kind: &'static str,
        name: String,
    },
    /// The installed themes and the person's own (ADR 0058).
    Theme(ThemeStep),
    /// What the desk holds now, one section or all, as the inspector exports it.
    Inspect {
        section: Option<&'static str>,
    },
    /// A file's kept versions (ADR 0076).
    Fs(FsStep),
    /// log.tail.
    Log {
        count: Option<u64>,
    },
    /// cmd.undo, or cmd.redo (ADR 0077).
    Undo {
        redo: bool,
    },
}

/// What `endue ask` gives the desk: the line, the files that go with it, as which agent, how long
/// to wait for the person, and whether to start a desk when none runs.
pub struct Ask {
    pub line: String,
    pub agent: Option<String>,
    pub files: Vec<PathBuf>,
    pub wait: Option<u64>,
    pub start: bool,
}

/// What `desk fs` asks of the desk's history of a file.
pub enum FsStep {
    History { path: PathBuf, limit: Option<u64> },
    Restore { path: PathBuf, version: String },
}

/// What `desk update` asks of the desk's updater (ADR 0054).
pub enum UpdateStep {
    Status,
    Check,
    Download,
    Apply,
    /// update.setChannel: stable, beta or canary.
    Channel(&'static str),
}

/// What `desk theme` asks of the desk.
pub enum ThemeStep {
    List,
    Apply(String),
    Import(PathBuf),
    Export { id: String, file: Option<PathBuf> },
    Remove(String),
}

/// The action the arguments ask for, or what was wrong with them.
pub fn parse(args: Vec<String>) -> Result<Args, Wrong> {
    let is_run = args
        .iter()
        .find(|word| *word != "--json")
        .is_some_and(|word| word == "run" || word == "ask");
    // A prompt after the run or ask command's -- is literal, including the word --json.
    let end = args
        .iter()
        .position(|word| is_run && word == "--")
        .unwrap_or(args.len());
    let flags = &args[..end];
    let json = flags.iter().any(|arg| arg == "--json");
    // ask keeps its -- so a line that starts with a dash is still the line.
    let marker = (end < args.len() && flags.iter().any(|word| word == "ask")).then_some("--");
    let words: Vec<&str> = flags
        .iter()
        .filter(|word| *word != "--json")
        .map(String::as_str)
        .chain(marker)
        .chain(
            args.get(end + 1..)
                .unwrap_or_default()
                .iter()
                .map(String::as_str),
        )
        .collect();
    let message = match action(&words) {
        Ok(action) => return Ok(Args { action, json }),
        Err(Miss::Wrong(message)) => message,
        Err(Miss::Unmatched) => unmatched(&words),
    };
    let command = words.first().filter(|word| usage::knows(word));
    Err(Wrong {
        message,
        command: command.map(|word| (*word).to_owned()),
    })
}

/// Why words are no action: no form of any command matches them, or one does and a value in it is
/// wrong (that sentence).
enum Miss {
    Unmatched,
    Wrong(String),
}

impl From<String> for Miss {
    fn from(message: String) -> Self {
        Self::Wrong(message)
    }
}

type Parsed<T> = Result<T, Miss>;

fn action(words: &[&str]) -> Parsed<Action> {
    Ok(match words {
        ["--help" | "-h" | "help"] => Action::Help,
        ["run", prompt] if !prompt.trim().is_empty() => Action::Run((*prompt).to_owned()),
        ["run", ..] => return Err(Miss::Wrong("run needs one nonempty prompt argument".into())),
        ["app", "validate", dir] => Action::Validate(PathBuf::from(dir)),
        ["doctor"] => Action::Doctor(None),
        ["doctor", "--data", dir] => Action::Doctor(Some(PathBuf::from(name(dir)?))),
        ["doctor", "--last-crash"] => Action::LastCrash(None),
        ["doctor", "--last-crash", "--data", dir] | ["doctor", "--data", dir, "--last-crash"] => {
            Action::LastCrash(Some(PathBuf::from(name(dir)?)))
        }
        ["env"] => Action::Env { all: false },
        ["env", "--all"] => Action::Env { all: true },
        ["app", "test", dir] => Action::Test(PathBuf::from(dir)),
        ["doctor", "--trace", file] => Action::Trace(PathBuf::from(file)),
        ["export", target, rest @ ..] => {
            let (with_data, data) = carry("export", rest)?;
            Action::Export {
                target: PathBuf::from(target),
                with_data,
                data,
            }
        }
        ["import", source, rest @ ..] => {
            let (with_data, data) = carry("import", rest)?;
            Action::Import {
                source: PathBuf::from(source),
                with_data,
                data,
            }
        }
        ["open", target] => Action::Open((*target).to_owned()),
        ["mcp", rest @ ..] => mcp(rest)?,
        ["ask", rest @ ..] => Action::Ask(ask(rest)?),
        ["ping"] => Action::Remote(Remote::Ping),
        ["cmd", "list"] => Action::Remote(Remote::CmdList),
        ["cmd", "tools", words @ ..] => Action::Remote(Remote::CmdTools {
            query: (!words.is_empty()).then(|| words.join(" ")),
        }),
        ["cmd", "run", rest @ ..] => Action::Remote(cmd_run(rest)?),
        ["app", "list"] => Action::Remote(Remote::AppList),
        ["app", "list", "--lock"] => Action::Lock,
        ["app", "sync"] => Action::Remote(Remote::AppSync),
        ["market", "list"] => Action::Remote(Remote::MarketList),
        ["market", "install", id] => Action::Remote(Remote::MarketInstall {
            id: name(id)?,
            accept: false,
        }),
        ["market", "install", id, "--accept"] => Action::Remote(Remote::MarketInstall {
            id: name(id)?,
            accept: true,
        }),
        ["app", "export", app, id, file, yes @ ..] if matches!(yes, [] | ["--yes"]) => {
            Action::Remote(Remote::AppExport {
                app: name(app)?,
                id: name(id)?,
                file: PathBuf::from(file),
                yes: !yes.is_empty(),
            })
        }
        ["app", "submit", app, id, rest @ ..] => {
            let (market, yes) = submit_options(rest)?;
            Action::Remote(Remote::AppSubmit {
                app: name(app)?,
                id: name(id)?,
                market,
                yes,
            })
        }
        ["app", toggle @ ("enable" | "disable"), id] => Action::Remote(Remote::AppSetEnabled {
            id: name(id)?,
            enabled: *toggle == "enable",
        }),
        ["perm", "list"] => Action::Remote(Remote::PermList),
        ["perm", "revoke", grant] => Action::Remote(Remote::PermRevoke {
            grant_id: name(grant)?,
        }),
        ["perm", "log"] => Action::Remote(Remote::PermLog { agent: None }),
        ["perm", "log", "--agent", agent] => Action::Remote(Remote::PermLog {
            agent: Some(name(agent)?),
        }),
        ["update"] => Action::Remote(Remote::Update(UpdateStep::Status)),
        ["update", "check"] => Action::Remote(Remote::Update(UpdateStep::Check)),
        ["update", "download"] => Action::Remote(Remote::Update(UpdateStep::Download)),
        ["update", "apply"] => Action::Remote(Remote::Update(UpdateStep::Apply)),
        ["update", "channel", channel] => Action::Remote(Remote::Update(UpdateStep::Channel(
            one_of(&CHANNELS, channel, "channel")?,
        ))),
        ["describe", kind, thing] => Action::Remote(Remote::Describe {
            kind: one_of(&KINDS, kind, "kind describe knows")?,
            name: name(thing)?,
        }),
        ["theme", rest @ ..] => Action::Remote(Remote::Theme(theme(rest)?)),
        ["fs", rest @ ..] => Action::Remote(Remote::Fs(fs(rest)?)),
        ["log"] => Action::Remote(Remote::Log { count: None }),
        ["undo"] => Action::Remote(Remote::Undo { redo: false }),
        ["redo"] => Action::Remote(Remote::Undo { redo: true }),
        ["log", "--count", count] => Action::Remote(Remote::Log {
            count: Some(number("--count", count)?),
        }),
        ["inspect"] => Action::Remote(Remote::Inspect { section: None }),
        ["inspect", section] => Action::Remote(Remote::Inspect {
            section: Some(one_of(&SECTIONS, section, "section")?),
        }),
        _ => return Err(Miss::Unmatched),
    })
}

/// What is wrong with words no form matches: an unknown command, a flag with no value at the end,
/// the first word past the longest start that is a whole command, or that they stop short.
fn unmatched(words: &[&str]) -> String {
    let Some(first) = words.first() else {
        return String::new();
    };
    if !usage::knows(first) {
        return format!("no command '{first}'");
    }
    let whole = (1..words.len())
        .rev()
        .find(|&k| action(&words[..k]).is_ok());
    let name = crate::name();
    match whole {
        Some(k) if k + 1 == words.len() && usage::takes_value(words[k]) => {
            format!("{} needs a value", words[k])
        }
        Some(k) => format!(
            "'{}' is not expected after '{name} {}'",
            words[k],
            words[..k].join(" ")
        ),
        None => format!("'{name} {}' is not complete", words.join(" ")),
    }
}

/// The inspector's sections, in its order (`apps/inspector/ui/sections.js`).
pub const SECTIONS: [&str; 7] = [
    "tree", "surfaces", "commands", "grants", "settings", "apps", "calls",
];
