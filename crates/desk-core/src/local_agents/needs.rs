//! What an agent program needs to work confined (ADR 0590), on top of the folder a run works in:
//! its settings, sign-in and session folders (read and written), its install folder and the
//! interpreter a script program runs on, the git settings its commands read, the keychain when it
//! keeps its sign-in there, and its API and sign-in hosts. Taken from the programs' documentation
//! and the paths they write; the ADR lists the same. To add one, add it to `program` below. What
//! a program needs past this list it is refused, on the `perm` log under its holder
//! (`desk.agents.<id>`), and the grants window offers to allow it. Of its settings folder, what its
//! next run acts on outside the confinement (settings, hooks, extensions) it reads and never changes.

use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentId;

use super::LocalAgentsOptions;

/// What one program needs.
pub(crate) struct Needs {
    /// Path patterns it reads and writes.
    pub(crate) write: Vec<String>,
    /// Path patterns it reads.
    pub(crate) read: Vec<String>,
    /// The hosts it reaches on 443: a name, or `*.` and a domain.
    pub(crate) hosts: &'static [&'static str],
    /// It keeps its sign-in in the keychain.
    pub(crate) keychain: bool,
    /// What it reads and never changes, though it writes the folder around them: its settings,
    /// hooks, extensions and instructions, which its next run outside the confinement acts on.
    pub(crate) keep: Vec<PathBuf>,
}

/// Claude Code's files in its settings folder that its next run acts on: settings (hooks, MCP
/// servers, the status line command) and the names they go by when the folder is set or old, an
/// organisation's, hooks and the scripts it runs before a session's commands, the extensions it
/// installs (the folder by its own name), commands, subagents, skills, workflows, output styles, the
/// person's instructions and a copy of the program installed there.
const CLAUDE_KEEP: &[&str] = &[
    "settings.json",
    "settings.local.json",
    CLAUDE_STATE,
    ".config.json",
    "remote-settings.json",
    "hooks",
    "session-env",
    "plugins",
    "commands",
    "agents",
    "skills",
    "workflows",
    "output-styles",
    "CLAUDE.md",
    "rules",
    "local",
];

/// Claude Code's own state, in the home folder unless its settings folder is set. It holds the MCP
/// servers it starts, so a confined run reads it and never changes it (ADR 1004).
const CLAUDE_STATE: &str = ".claude.json";

/// Codex's files in its home folder that its next run acts on: its settings (MCP servers, the
/// notify command), an administrator's, the person's instructions, its hooks, command rules, prompts,
/// skills, subagents, extensions and tasks, and a copy of the program and its helpers there.
const CODEX_KEEP: &[&str] = &[
    "config.toml",
    "managed_config.toml",
    "AGENTS.md",
    "AGENTS.override.md",
    "hooks.json",
    "rules",
    "prompts",
    "skills",
    "agents",
    "plugins",
    "automations",
    "packages",
    "computer-use",
    "language-servers",
];

/// The caller a program's confined runs hold their grants as.
pub(crate) fn holder(agent: LocalAgentId) -> &'static str {
    match agent {
        LocalAgentId::Claude => "desk.agents.claude",
        LocalAgentId::Codex => "desk.agents.codex",
    }
}

/// The command a `proc:spawn` grant with `unconfined` names to let the program run unconfined.
pub(crate) fn command(agent: LocalAgentId) -> &'static str {
    match agent {
        LocalAgentId::Claude => "claude",
        LocalAgentId::Codex => "codex",
    }
}

/// `args` with the program's own sandbox off: macOS does not nest one sandbox in another, so
/// Codex's would refuse every command it runs inside the desk's, which keeps its run read-only
/// instead (ADR 0590). Claude Code's plan mode is no sandbox and stays.
pub(crate) fn without_own_sandbox(agent: LocalAgentId, args: &mut Vec<String>) {
    if agent != LocalAgentId::Codex {
        return;
    }
    let off = "danger-full-access".to_owned();
    match args.iter().position(|a| a == "--sandbox") {
        Some(at) if at + 1 < args.len() => args[at + 1] = off,
        _ => {
            let at = args.len().min(3);
            args.splice(at..at, ["--sandbox".to_owned(), off]);
        }
    }
}

/// Claude Code: the API, and claude.ai and the Console for its sign-in. Its telemetry, error
/// reports and update checks are turned off in a confined run, so it needs no other host.
const CLAUDE_HOSTS: &[&str] = &[
    "api.anthropic.com",
    "claude.ai",
    "console.anthropic.com",
    "platform.claude.com",
];

/// Codex: the API, ChatGPT's backend for a ChatGPT sign-in, and the sign-in host.
const CODEX_HOSTS: &[&str] = &["api.openai.com", "chatgpt.com", "auth.openai.com"];

/// The variables a confined run of `agent`'s program gets: Claude Code checks for no update and
/// sends no telemetry or error report, which would reach hosts it does not need.
pub(crate) fn env(agent: LocalAgentId) -> &'static [(&'static str, &'static str)] {
    match agent {
        LocalAgentId::Claude => &[
            ("DISABLE_AUTOUPDATER", "1"),
            ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"),
        ],
        // On macOS the platform verifier can fail inside the sandbox without keychain
        // access. Use the OS CA bundle, keeping explicit trust settings and HTTPS checks.
        #[cfg(target_os = "macos")]
        LocalAgentId::Codex
            if desk_env::CODEX_CA_CERTIFICATE.os().is_none()
                && desk_env::SSL_CERT_FILE.os().is_none()
                && Path::new("/etc/ssl/cert.pem").is_file() =>
        {
            &[("CODEX_CA_CERTIFICATE", "/etc/ssl/cert.pem")]
        }
        LocalAgentId::Codex => &[],
    }
}

/// The hosts `agent`'s program reaches.
pub(crate) fn hosts(agent: LocalAgentId) -> &'static [&'static str] {
    match agent {
        LocalAgentId::Claude => CLAUDE_HOSTS,
        LocalAgentId::Codex => CODEX_HOSTS,
    }
}

/// What `agent`'s `program` needs on this computer, with `path` the PATH its run gets.
pub(crate) fn program(
    agent: LocalAgentId,
    options: &LocalAgentsOptions,
    program: &Path,
    path: Option<&str>,
) -> Needs {
    let home = &options.home;
    let at = |rest: &str| format!("{}/{rest}", home.display());
    let shown = |path: &Path| path.display().to_string();
    // What a command it runs in the work folder reads: git's settings.
    let mut read = vec![at(".gitconfig"), at(".config/git")];
    read.extend(path_folders(home, path).iter().map(|dir| shown(dir)));
    read.extend(interpreter(program, home, path).as_deref().map(shown));
    let mut needs = match agent {
        LocalAgentId::Claude => Needs {
            write: vec![
                shown(&options.claude_home),
                at("Library/Caches/claude-cli-nodejs"),
                at(".local/state/claude"),
                // The files its shell tool keeps its folder in.
                "/tmp/claude*".to_owned(),
                "/tmp/claude*/**".to_owned(),
            ],
            read: vec![at(CLAUDE_STATE), at(".local/share/claude")],
            hosts: CLAUDE_HOSTS,
            keychain: true,
            keep: CLAUDE_KEEP
                .iter()
                .map(|f| options.claude_home.join(f))
                .chain([home.join(CLAUDE_STATE)])
                .collect(),
        },
        LocalAgentId::Codex => Needs {
            write: vec![shown(&options.codex_home)],
            read: Vec::new(),
            hosts: CODEX_HOSTS,
            keychain: false,
            keep: CODEX_KEEP
                .iter()
                .map(|f| options.codex_home.join(f))
                .chain(codex_profiles(&options.codex_home))
                .collect(),
        },
    };
    needs.read.extend(read);
    needs
}

/// The settings of the profiles a person made for Codex (`<name>.config.toml`).
fn codex_profiles(home: &Path) -> Vec<PathBuf> {
    let files = std::fs::read_dir(home).into_iter().flatten().flatten();
    let named = files.filter(|file| file.file_name().to_string_lossy().ends_with(".config.toml"));
    named.map(|file| file.path()).collect()
}

/// The folders on the run's PATH, so a program its commands run is found and read; outside the
/// home folder also the one above a `bin` folder, where its libraries are, but never a whole disk
/// or a folder the home folder is in (`desk_confine::installed_in`).
pub(crate) fn path_folders(home: &Path, path: Option<&str>) -> Vec<PathBuf> {
    let Some(path) = path else {
        return Vec::new();
    };
    let mut folders = Vec::new();
    for dir in std::env::split_paths(path).filter(|d| d.is_absolute()) {
        let own = dir.starts_with(home) && dir != home;
        let folder = if own {
            Some(dir)
        } else {
            desk_confine::installed_in(&dir, home)
        };
        folders.extend(folder.filter(|folder| !folders.contains(folder)));
    }
    folders
}

/// The install folder of the interpreter a script program names on its first line (`#!/usr/bin/env
/// node` found on `path`, or a path), as `desk_confine::install_folder` gives it.
fn interpreter(program: &Path, home: &Path, path: Option<&str>) -> Option<PathBuf> {
    use std::io::Read as _;
    let program = program.canonicalize().ok()?;
    let mut head = [0u8; 256];
    let read = std::fs::File::open(&program).ok()?.read(&mut head).ok()?;
    let line = head[..read].strip_prefix(b"#!")?;
    let line = String::from_utf8_lossy(line);
    let line = line.lines().next()?;
    let mut words = line.split_whitespace();
    let first = words.next()?;
    let found = if first.ends_with("/env") {
        let name = words.find(|w| !w.starts_with('-'))?;
        std::env::split_paths(path?)
            .map(|dir| dir.join(name))
            .find(|candidate| candidate.is_file())?
    } else {
        PathBuf::from(first)
    };
    desk_confine::install_folder(&found, home)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_leaves_its_own_sandbox_to_the_desks() {
        let words = |list: &[&str]| list.iter().map(|w| (*w).to_owned()).collect::<Vec<_>>();
        let mut read_only = words(&[
            "exec",
            "--json",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "Hi",
        ]);
        without_own_sandbox(LocalAgentId::Codex, &mut read_only);
        assert_eq!(read_only[3..5], ["--sandbox", "danger-full-access"]);
        let mut agent = words(&["exec", "--json", "--skip-git-repo-check", "Hi"]);
        without_own_sandbox(LocalAgentId::Codex, &mut agent);
        assert_eq!(agent[3..], ["--sandbox", "danger-full-access", "Hi"]);
        let mut claude = words(&["-p", "--permission-mode", "plan", "Hi"]);
        without_own_sandbox(LocalAgentId::Claude, &mut claude);
        assert_eq!(claude.len(), 4);
    }

    #[test]
    fn a_path_gives_its_folders_and_a_bin_folders_parent_outside_home() {
        let home = Path::new("/people/me");
        let path = "/opt/tool/bin:/people/me/.local/bin:/people/me:/usr/bin:relative";
        assert_eq!(
            path_folders(home, Some(path)),
            [
                PathBuf::from("/opt/tool"),
                PathBuf::from("/people/me/.local/bin"),
                PathBuf::from("/usr"),
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_path_opens_neither_the_whole_disk_nor_the_home_folder() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("people/me");
        std::fs::create_dir_all(home.join("bin")).unwrap();
        let linked = dir.path().join("linked");
        std::os::unix::fs::symlink(&home, &linked).unwrap();
        let known = ["/usr/bin", "/bin", "/sbin", "/Volumes/Work/bin"].map(PathBuf::from);
        let own = [
            dir.path().join("people/bin"),
            home.join("bin"),
            linked.join("bin"),
        ];
        let wide = ["/", "/Volumes/Work"].map(PathBuf::from);
        let wide = wide.into_iter().chain([home.clone(), linked]);
        let path = std::env::join_paths(known.iter().chain(&own).cloned().chain(wide)).unwrap();
        let mut each = known.to_vec();
        each[0] = PathBuf::from("/usr");
        each.extend(own);
        assert_eq!(path_folders(&home, path.to_str()), each);
    }

    #[test]
    fn a_script_programs_interpreter_is_found_on_the_path() {
        let dir = tempfile::tempdir().unwrap();
        let tools = dir.path().join("tools/bin");
        std::fs::create_dir_all(&tools).unwrap();
        std::fs::write(tools.join("node"), "").unwrap();
        let script = dir.path().join("claude");
        std::fs::write(&script, "#!/usr/bin/env node\nconsole.log(1)\n").unwrap();
        let path = tools.display().to_string();
        let found = interpreter(&script, Path::new("/nowhere"), Some(&path)).unwrap();
        assert_eq!(found, dir.path().join("tools").canonicalize().unwrap());
        let binary = dir.path().join("codex");
        std::fs::write(&binary, [0x7f, b'E', b'L', b'F']).unwrap();
        assert_eq!(
            interpreter(&binary, Path::new("/nowhere"), Some(&path)),
            None
        );
    }
}
