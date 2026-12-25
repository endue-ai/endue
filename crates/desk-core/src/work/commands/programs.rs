//! The commands on programs in the folder, as the core registers them: how a line is run says what
//! keeps it to the folder on this computer.

use serde_json::{Value, json};

use super::{Command, OUTPUT, RUN, SEND, STOP, WAITS, from, path};

/// What a line of `run` is told of its bounds, where this computer confines it and where it does not.
const CONFINED: &str = "It runs confined: it reads the folder and the installed tools, changes only \
    the folder and reaches no network and no local port. When it needs more, as to install \
    packages, say what in outside, with why; the answer says when the confinement was in the way. \
    git push, ssh, gh and Docker need outside all. The person is then asked once, and also before \
    it deletes, throws changes away, sends or takes administrator rights.";
const FREE: &str = "This computer cannot confine it, so the person is asked the first time a program \
    runs, and each time before it deletes, throws changes away, sends or takes administrator rights: \
    say why.";

fn outside() -> Value {
    let list = |what: &str| {
        json!({ "type": "array", "maxItems": 20, "description": what,
            "items": { "type": "string", "minLength": 1, "maxLength": 4096 } })
    };
    json!({
        "type": "object",
        "description": "What it reaches beyond the folder. Name no more than it needs.",
        "properties": {
            "hosts": list("As registry.npmjs.org or *.npmjs.org; localhost for local ports."),
            "read": list("Files or folders elsewhere, or a file of secrets in the folder."),
            "write": list("Folders or files elsewhere it changes, as ~/.cargo."),
            "all": { "type": "boolean",
                "description": "No confinement: everything the person's own programs reach." }
        },
        "additionalProperties": false
    })
}

pub(super) fn running(confined: bool) -> [Command; 4] {
    let mut run = json!({
        "command": { "type": "string", "minLength": 1, "maxLength": 32_000,
            "description": "Run by bash, as a script: pipes, && and several lines work." },
        "why": { "type": "string", "maxLength": 280,
            "description": "One line for the person when they are asked: what it is for, in their \
                language." },
        "folder": path("Start in this folder of the folder."),
        "seconds": { "type": "integer", "minimum": 1, "maximum": WAITS,
            "description": "How long to wait for its end, 120 without it; it then runs on." },
        "background": { "type": "boolean",
            "description": "Do not wait for its end: a server, a watcher, a build beside other work." },
        "tty": { "type": "boolean",
            "description": "Give it a terminal, for a program that asks; answered when it waits." }
    });
    if confined {
        run["outside"] = outside();
    }
    let bounds = if confined { CONFINED } else { FREE };
    let id = |what: &str| json!({ "type": "string", "minLength": 1, "maxLength": 64, "description": what });
    let program = || id("As w-3.");
    [
        Command {
            id: RUN,
            title: "Work folder: run a command",
            description: format!(
                "Run a command line in the folder: build, test, start a program, git. Answers its \
                 exit code, what it printed and which files it changed. Each call is a new shell \
                 that starts in the folder: cd and variables do not last. {bounds} It reads no \
                 input: use flags that answer its questions, or tty and send. Do not cut what it \
                 prints with head or tail: a long one is answered by its start and its end and kept \
                 whole, and output finds the rest. Read, search, find and edit do better than cat, \
                 grep, find and sed."
            )
            .into(),
            properties: run,
            required: &["command"],
            read_only: false,
        },
        Command {
            id: OUTPUT,
            title: "Work folder: read a program's output",
            description: "What a program that run started has printed since you last saw it, and \
                whether it has ended; or the rest of a tool's answer that was too long to show \
                whole. With from, the lines from there, for what an answer left out; with find, \
                only those that match."
                .into(),
            properties: json!({
                "id": id("A program's, as w-3, or an answer's, as a-2."),
                "wait": { "type": "integer", "minimum": 0, "maximum": WAITS,
                    "description": "Seconds to wait for its end, or for something new." },
                "from": from("The first line to show, or to look at with find."),
                "find": { "type": "string", "minLength": 1, "maxLength": 2000,
                    "description": "A regular expression: only the lines it matches, with their \
                        numbers, as error|FAIL." }
            }),
            required: &["id"],
            read_only: true,
        },
        Command {
            id: SEND,
            title: "Work folder: type into a program",
            description: "Type into a program that run started with tty, and see what it then \
                prints. A line ends with \\n; \\u0003 is Ctrl+C and \\u0004 ends its input."
                .into(),
            properties: json!({
                "id": program(),
                "text": { "type": "string", "minLength": 1, "maxLength": 32_000 }
            }),
            required: &["id", "text"],
            read_only: false,
        },
        Command {
            id: STOP,
            title: "Work folder: stop a program",
            description: "End a program that run started, with all it started.".into(),
            properties: json!({ "id": program() }),
            required: &["id"],
            read_only: false,
        },
    ]
}
