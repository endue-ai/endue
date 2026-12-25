//! Programs that reach others or the computer itself: package registries, forges, clouds, other
//! computers, and the services and settings of this one. A verb that only looks is left alone.

use super::Danger;
use super::danger::Args;

/// Verbs that only look, of the tools whose every other verb acts.
const LOOKS: [&str; 34] = [
    "",
    "auth",
    "browse",
    "checkout",
    "checks",
    "clone",
    "completion",
    "config",
    "describe",
    "diff",
    "download",
    "explain",
    "extension",
    "fmt",
    "get",
    "graph",
    "help",
    "history",
    "info",
    "init",
    "inspect",
    "list",
    "log",
    "logs",
    "ls",
    "output",
    "plan",
    "ps",
    "search",
    "show",
    "status",
    "top",
    "validate",
    "version",
];
const MORE_LOOKS: [&str; 7] = [
    "view",
    "watch",
    "template",
    "lint",
    "api-resources",
    "wait",
    "whoami",
];

fn looks(verb: &str) -> bool {
    LOOKS.contains(&verb) || MORE_LOOKS.contains(&verb)
}

pub(super) fn danger(name: &str, args: &Args<'_>) -> Option<Danger> {
    let (first, second) = (args.verb(0), args.verb(1));
    let sends = match name {
        "npm" | "pnpm" | "yarn" | "bun" => {
            let publish = |verb: &str| {
                matches!(
                    verb,
                    "publish" | "unpublish" | "deprecate" | "owner" | "access"
                )
            };
            publish(first) || (first == "npm" && publish(second)) || first == "dist-tag"
        }
        "cargo" => matches!(first, "publish" | "yank" | "owner"),
        "gem" => matches!(first, "push" | "yank" | "owner"),
        "twine" => first == "upload",
        "poetry" | "uv" | "hatch" | "flit" | "pdm" => first == "publish",
        "pod" => first == "trunk",
        "mvn" => args.has(&["deploy"]),
        "gh" | "glab" => forge(first, second, args),
        "kubectl" | "oc" | "helm" | "terraform" | "tofu" | "pulumi" | "cdk" | "flux" | "argocd" => {
            !looks(first) || (name == "terraform" && args.has(&["-destroy"]))
        }
        "vercel" | "netlify" | "wrangler" | "fly" | "flyctl" | "heroku" | "firebase"
        | "railway" | "serverless" | "sls" | "eas" | "fastlane" | "surge" | "render" => {
            !looks(first) && !matches!(first, "dev" | "serve" | "build" | "emulators" | "local")
        }
        "aws" | "gcloud" | "az" | "gsutil" | "doctl" | "s3cmd" | "rclone" => cloud(args),
        "supabase" => match first {
            "db" if second == "reset" => return Some(Danger::Deletes),
            "db" => second == "push",
            "functions" | "secrets" => !looks(second),
            _ => false,
        },
        "ssh" | "scp" | "sftp" | "ftp" | "telnet" | "mosh" | "nc" | "ncat" | "netcat" | "mail"
        | "mutt" | "msmtp" | "sendmail" => true,
        "rsync" => args.plain().any(|word| remote(&word.text)),
        "curl" => curl(args),
        "wget" => args.texts().any(|text| {
            text.starts_with("--post") || text.starts_with("--body") || method(text, "--method=")
        }),
        "http" | "https" | "xh" => !matches!(first, "GET" | "HEAD") && args.plain().count() > 1,
        "docker" | "podman" | "nerdctl" => return docker(args),
        _ => return here(name, args),
    };
    sends.then_some(Danger::Sends)
}

/// `gh pr create`, `gh api -X POST …`: what changes something on the forge.
fn forge(group: &str, verb: &str, args: &Args<'_>) -> bool {
    match group {
        "api" => {
            let gives = args.option("fF", &["--field", "--raw-field", "--input"]);
            gives || acts(args, 'X', "--method")
        }
        "auth" | "config" | "alias" | "extension" | "browse" | "status" | "search" | "help"
        | "" => false,
        _ => !looks(verb),
    }
}

/// A cloud's command line: `aws s3 cp`, `aws ec2 describe-instances`, `gcloud run deploy`.
fn cloud(args: &Args<'_>) -> bool {
    const SAFE: [&str; 9] = [
        "describe",
        "list",
        "get",
        "ls",
        "help",
        "show",
        "configure",
        "cat",
        "wait",
    ];
    const ACTS: [&str; 26] = [
        "add", "apply", "attach", "cancel", "copy", "cp", "create", "delete", "deploy", "detach",
        "invoke", "mv", "publish", "purge", "put", "reboot", "remove", "restart", "rm", "run",
        "send", "set", "start", "stop", "sync", "update",
    ];
    let word = |text: &str| text.split('-').next().unwrap_or(text).to_owned();
    let verbs: Vec<String> = args.plain().take(4).map(|w| word(&w.text)).collect();
    let is = |list: &[&str]| verbs.iter().any(|verb| list.contains(&verb.as_str()));
    is(&ACTS)
        && !verbs
            .last()
            .is_some_and(|last| SAFE.contains(&last.as_str()))
}

/// `host:path` or `user@host:path`, not a path of this computer.
fn remote(path: &str) -> bool {
    path.starts_with("rsync://")
        || path
            .split_once(':')
            .is_some_and(|(host, _)| !host.contains('/'))
}

fn curl(args: &Args<'_>) -> bool {
    let gives = args
        .texts()
        .any(|text| text.starts_with("--data") || text.starts_with("--form") || text == "--json");
    gives || args.option("dFT", &["--upload-file"]) || acts(args, 'X', "--request")
}

/// Whether a request's method, given with `letter` or `long`, is one that changes something.
fn acts(args: &Args<'_>, letter: char, long: &str) -> bool {
    let mut texts = args.texts();
    while let Some(text) = texts.next() {
        let given = if text == long || text == format!("-{letter}") {
            texts.next().unwrap_or_default()
        } else if let Some(given) = text.strip_prefix(&format!("-{letter}")) {
            given
        } else if let Some(given) = text.strip_prefix(&format!("{long}=")) {
            given
        } else {
            continue;
        };
        if !matches!(
            given.to_ascii_uppercase().as_str(),
            "GET" | "HEAD" | "OPTIONS"
        ) {
            return true;
        }
    }
    false
}

fn method(text: &str, before: &str) -> bool {
    (text.strip_prefix(before)).is_some_and(|given| !matches!(given, "GET" | "HEAD"))
}

fn docker(args: &Args<'_>) -> Option<Danger> {
    let (first, second) = (args.verb(0), args.verb(1));
    let volumes = args.option("v", &["--volumes"]);
    match first {
        "push" | "login" => Some(Danger::Sends),
        "rm" | "rmi" | "kill" => Some(Danger::Deletes),
        "volume" | "system" | "image" | "container" | "network" | "builder" | "buildx" => {
            matches!(second, "rm" | "prune" | "remove").then_some(Danger::Deletes)
        }
        "compose" => (second == "rm" || (second == "down" && volumes)).then_some(Danger::Deletes),
        _ => None,
    }
}

/// What changes data or this computer.
fn here(name: &str, args: &Args<'_>) -> Option<Danger> {
    let first = args.verb(0);
    let deletes = match name {
        "prisma" => {
            let reset = first == "migrate" && args.verb(1) == "reset";
            reset || args.has(&["--force-reset", "--accept-data-loss"])
        }
        "rails" | "rake" => args.texts().any(|text| {
            matches!(
                text,
                "db:drop" | "db:reset" | "db:purge" | "db:migrate:reset"
            )
        }),
        "artisan" | "php" => args.texts().any(|text| {
            matches!(
                text,
                "migrate:fresh" | "migrate:reset" | "migrate:refresh" | "db:wipe"
            )
        }),
        "manage.py" | "python" | "python3" => {
            args.texts().any(|text| text.ends_with("manage.py")) && args.has(&["flush"])
        }
        _ => false,
    };
    if deletes {
        return Some(Danger::Deletes);
    }
    let system = match name {
        "shutdown" | "reboot" | "halt" | "poweroff" | "nvram" | "csrutil" | "tccutil" | "spctl"
        | "installer" | "kmutil" | "kextload" | "killall" | "pkill" | "softwareupdate"
        | "networksetup" | "dscl" | "security" | "visudo" | "useradd" | "userdel" | "passwd" => {
            true
        }
        "launchctl" => !matches!(first, "list" | "print" | "blame" | "help"),
        "systemctl" | "service" => !args.has(&["status", "list-units", "show", "is-active"]),
        "crontab" => !args.option("l", &[]),
        "defaults" => matches!(first, "write" | "delete" | "import" | "rename"),
        "pmset" => !args.option("g", &[]),
        _ => false,
    };
    system.then_some(Danger::System)
}
