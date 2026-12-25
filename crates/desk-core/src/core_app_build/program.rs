//! How a build's program starts (ADR 0952): its arguments and the few variables it gets.
//!
//! Claude Code runs in print mode, edits files in its folder without asking (the sandbox keeps it
//! there), and loads no MCP server and no setting but its folder's own: none of the person's hooks,
//! extensions or allowed tools. Codex runs `exec` with no MCP server; neither program offers a switch
//! for the person's global instructions that keeps its sign-in, so the sandbox is what holds them in.

use std::path::Path;

use desk_bridge::LocalAgentId;

use crate::local_agents::prompt_arg;

/// The program's arguments for a build told `prompt`.
pub(super) fn args(agent: LocalAgentId, prompt: &str) -> Vec<String> {
    let words: &[&str] = match agent {
        LocalAgentId::Claude => &[
            "-p",
            "--output-format",
            "stream-json",
            "--verbose",
            "--permission-mode",
            "acceptEdits",
            "--strict-mcp-config",
            "--setting-sources",
            "project",
        ],
        LocalAgentId::Codex => &[
            "exec",
            "--json",
            "--skip-git-repo-check",
            "-c",
            "mcp_servers={}",
        ],
    };
    let mut args: Vec<String> = words.iter().map(|w| (*w).to_owned()).collect();
    args.push(prompt_arg(prompt));
    args
}

/// The desk's variables a build's program keeps: who and where the person is, the language, and
/// where the program keeps its own sign-in when the person moved it. Nothing else of the desk's.
const KEPT: &[&str] = &[
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TERM",
    "CLAUDE_CONFIG_DIR",
    "CODEX_HOME",
];

/// The key a program signs in with when the person gave it one in the environment: its login.
fn own_key(agent: LocalAgentId) -> &'static str {
    match agent {
        LocalAgentId::Claude => "ANTHROPIC_API_KEY",
        LocalAgentId::Codex => "OPENAI_API_KEY",
    }
}

/// The names of the desk's variables `agent`'s build may keep: `KEPT` and its own key.
pub(super) fn names(agent: LocalAgentId) -> impl Iterator<Item = &'static str> {
    KEPT.iter().copied().chain([own_key(agent)])
}

/// The variables `agent`'s build starts with, from `from` (the desk's): those `KEPT` and its own
/// key, HOME the person's home whatever the desk was given, and its temporary files in `tmp`,
/// inside its folder, since the sandbox lets it write nowhere else: TMPDIR for most programs and
/// TMPPREFIX for zsh, whose here-documents otherwise go to `/tmp/zsh`.
pub(super) fn env(
    agent: LocalAgentId,
    home: &Path,
    tmp: &Path,
    from: impl Iterator<Item = (String, String)>,
) -> Vec<(String, String)> {
    let keeps = |key: &str| KEPT.contains(&key) || key == own_key(agent);
    let mut kept: Vec<(String, String)> = from
        .filter(|(key, value)| keeps(key) && !value.is_empty() && key != "HOME")
        .collect();
    kept.push(("HOME".to_owned(), home.display().to_string()));
    kept.push(("TMPDIR".to_owned(), tmp.display().to_string()));
    kept.push((
        "TMPPREFIX".to_owned(),
        tmp.join("zsh").display().to_string(),
    ));
    kept.sort();
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_edits_in_its_folder_with_no_mcp_server_and_no_setting_of_the_persons() {
        let args = args(LocalAgentId::Claude, "-build a weather app");
        assert_eq!(&args[4..6], ["--permission-mode", "acceptEdits"]);
        assert!(args.contains(&"--strict-mcp-config".to_owned()));
        let sources = args.iter().position(|a| a == "--setting-sources").unwrap();
        assert_eq!(args[sources + 1], "project");
        // The prompt is one argument and never an option.
        assert_eq!(args.last().unwrap(), " -build a weather app");
        assert!(!args.iter().any(|a| a.contains("dangerously")));
    }

    #[test]
    fn codex_runs_exec_with_no_mcp_server() {
        let args = args(LocalAgentId::Codex, "Build it");
        assert_eq!(&args[..3], ["exec", "--json", "--skip-git-repo-check"]);
        assert_eq!(&args[3..5], ["-c", "mcp_servers={}"]);
        assert_eq!(args.last().unwrap(), "Build it");
    }

    #[test]
    fn only_the_kept_variables_go_and_home_is_the_persons() {
        let desk = [
            ("HOME", "/elsewhere"),
            ("USER", "a"),
            ("LANG", "ko_KR.UTF-8"),
            ("DESK_SOCKET", "/home/a/.desk/desk.sock"),
            ("ENDUE_BRAIN_TOKEN", "secret"),
            ("OPENAI_API_KEY", "sk-test"),
            ("CODEX_HOME", "/home/a/.codex-work"),
            ("TMPDIR", "/var/folders/xy/T/"),
            ("TERM", ""),
        ]
        .map(|(k, v)| (k.to_owned(), v.to_owned()));
        let home = Path::new("/home/a");
        let tmp = Path::new("/data/builds/local.weather/.tmp");
        let claude = env(LocalAgentId::Claude, home, tmp, desk.clone().into_iter());
        let keys: Vec<&str> = claude.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(
            keys,
            ["CODEX_HOME", "HOME", "LANG", "TMPDIR", "TMPPREFIX", "USER"]
        );
        assert!(claude.contains(&("HOME".to_owned(), "/home/a".to_owned())));
        // Its temporary files go in its own folder, never the person's temporary folder.
        let tmpdir = ("TMPDIR".to_owned(), tmp.display().to_string());
        assert!(claude.contains(&tmpdir), "{claude:?}");
        let zsh = (
            "TMPPREFIX".to_owned(),
            tmp.join("zsh").display().to_string(),
        );
        assert!(claude.contains(&zsh), "{claude:?}");
        // Codex keeps its own key, its login, and no other program's.
        let codex = env(LocalAgentId::Codex, home, tmp, desk.into_iter());
        let keys: Vec<&str> = codex.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(
            keys,
            [
                "CODEX_HOME",
                "HOME",
                "LANG",
                "OPENAI_API_KEY",
                "TMPDIR",
                "TMPPREFIX",
                "USER"
            ]
        );
    }
}
