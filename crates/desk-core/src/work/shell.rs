//! The shell a line runs in, and the variables it runs with: those that keep a program from asking,
//! paging, colouring and opening an editor, and none of the desk's own or that name a secret.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::approval_preview::secret_name;

/// What keeps a program's output plain and its questions unasked.
const PLAIN: [(&str, &str); 15] = [
    ("NO_COLOR", "1"),
    ("TERM", "dumb"),
    ("PAGER", "cat"),
    ("GIT_PAGER", "cat"),
    ("GH_PAGER", "cat"),
    ("MANPAGER", "cat"),
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_EDITOR", "true"),
    ("EDITOR", "true"),
    ("VISUAL", "true"),
    // What it prints comes as it is printed, though nobody watches a terminal.
    ("PYTHONUNBUFFERED", "1"),
    ("HOMEBREW_NO_AUTO_UPDATE", "1"),
    ("HOMEBREW_NO_ENV_HINTS", "1"),
    // No tool looks for a newer one of itself, which would ask for a host nobody needs.
    ("NO_UPDATE_NOTIFIER", "1"),
    ("npm_config_update_notifier", "false"),
];
/// Where Go keeps what it built, and clang and Swift the modules they compiled.
const CACHES: [(&str, &str); 2] = [
    ("GOCACHE", "go-build"),
    ("CLANG_MODULE_CACHE_PATH", "clang"),
];
/// What keeps a tool that reaches no host from asking for one again and again, a minute long.
const ONCE: [(&str, &str); 6] = [
    ("npm_config_fetch_retries", "0"),
    ("PIP_RETRIES", "0"),
    ("CARGO_NET_RETRY", "0"),
    ("UV_HTTP_RETRIES", "0"),
    ("BUNDLE_RETRY", "0"),
    ("YARN_HTTP_RETRY", "0"),
];
/// The person's sign-in to other computers: only a line that runs with their full rights gets it.
const SIGN_IN: [&str; 2] = ["SSH_AUTH_SOCK", "GPG_AGENT_INFO"];

/// The shell, or why there is none, in words for her.
pub(super) fn shell(path: Option<&str>) -> Result<PathBuf, String> {
    if cfg!(windows) {
        return windows_bash(path).ok_or_else(|| {
            "this computer has no bash to run it: the person can install Git for Windows, which \
             brings one"
                .to_owned()
        });
    }
    let shells = ["/bin/bash", "/usr/bin/bash", "/bin/sh"];
    let found = shells.iter().map(PathBuf::from).find(|one| one.is_file());
    found.ok_or_else(|| "this computer has no shell to run it".to_owned())
}

/// Git for Windows' bash: not Windows' own, which starts another system.
fn windows_bash(path: Option<&str>) -> Option<PathBuf> {
    let known = [
        "C:\\Program Files\\Git\\bin",
        "C:\\Program Files (x86)\\Git\\bin",
    ];
    let known = known.iter().map(PathBuf::from);
    let listed = path.map(std::env::split_paths).into_iter().flatten();
    let own = |dir: &Path| {
        let dir = dir.to_string_lossy().to_ascii_lowercase();
        dir.contains("system32") || dir.contains("windowsapps")
    };
    known
        .chain(listed.filter(|dir| !own(dir)))
        .map(|dir| dir.join("bash.exe"))
        .find(|one| one.is_file())
}

/// What a confined line has.
pub(super) struct Confined<'a> {
    /// Where it keeps what it would else keep in the home folder.
    pub(super) caches: &'a Path,
    /// Whether it reaches any host.
    pub(super) hosts: bool,
}

/// The variables a line gets on top of the desk's own environment. `home` is the home folder, the
/// one what it may reach is written for.
pub(super) fn variables(
    path: Option<String>,
    home: &Path,
    confined: Option<&Confined<'_>>,
) -> BTreeMap<String, String> {
    let mut set: BTreeMap<String, String> = PLAIN
        .iter()
        .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
        .collect();
    if let Some(path) = path {
        set.insert("PATH".to_owned(), path);
    }
    // Windows' own bash names it another way.
    if cfg!(unix) {
        set.insert("HOME".to_owned(), home.display().to_string());
    }
    let told = |name: &str| desk_env::named(name).filter(|value| !value.is_empty());
    let lang = told("LC_ALL")
        .or_else(|| told("LC_CTYPE"))
        .or_else(|| told("LANG"));
    let utf8 = lang.is_some_and(|lang| {
        let lang = lang.to_string_lossy().to_ascii_lowercase();
        lang.contains("utf-8") || lang.contains("utf8")
    });
    if !utf8 {
        let lang = if cfg!(target_os = "macos") {
            "en_US.UTF-8"
        } else {
            "C.UTF-8"
        };
        set.insert("LANG".to_owned(), lang.to_owned());
        set.insert("LC_ALL".to_owned(), lang.to_owned());
    }
    if let Some(confined) = confined {
        // The rest go by `XDG_CACHE_HOME`, which the confinement sets.
        for (name, folder) in CACHES {
            let folder = confined.caches.join(folder).display().to_string();
            set.insert(name.to_owned(), folder);
        }
        let once = ONCE.iter().filter(|_| !confined.hosts);
        set.extend(once.map(|(name, value)| ((*name).to_owned(), (*value).to_owned())));
    }
    set
}

/// The variables of `names`, the desk's own environment, a line does not get; one the person let run
/// with their `full` rights keeps their sign-ins.
pub(super) fn withheld(names: Vec<String>, full: bool) -> Vec<String> {
    let goes = |name: &String| {
        desk_env::is_ours(name)
            || name == "COLORTERM"
            || (!full && (secret_name(name) || SIGN_IN.contains(&name.as_str())))
    };
    names.into_iter().filter(goes).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_runs_in_a_shell_that_is_there() {
        if cfg!(unix) {
            assert!(shell(None).unwrap().is_file());
        }
    }

    #[test]
    fn variables_that_name_a_secret_stay_with_the_desk() {
        let names = [
            "HOME",
            "PATH",
            "DESK_SOCKET",
            "ENDUE_BRAIN_URL",
            "OPENAI_API_KEY",
            "GITHUB_TOKEN",
            "SSH_AUTH_SOCK",
            "PWD",
            "LANG",
        ];
        let names = || names.map(str::to_owned).to_vec();
        assert_eq!(
            withheld(names(), false),
            [
                "DESK_SOCKET",
                "ENDUE_BRAIN_URL",
                "OPENAI_API_KEY",
                "GITHUB_TOKEN",
                "SSH_AUTH_SOCK"
            ]
        );
        assert_eq!(withheld(names(), true), ["DESK_SOCKET", "ENDUE_BRAIN_URL"]);
    }

    #[test]
    fn output_is_plain_and_in_utf_8() {
        let home = Path::new("/home/a");
        let path = Some("/opt/x/bin:/usr/bin".to_owned());
        let confined = |hosts| Confined {
            caches: Path::new("/tmp/w"),
            hosts,
        };
        let set = variables(path, home, Some(&confined(false)));
        assert_eq!(set["PATH"], "/opt/x/bin:/usr/bin");
        if cfg!(unix) {
            assert_eq!(set["HOME"], "/home/a");
        }
        assert_eq!(set["GOCACHE"], "/tmp/w/go-build");
        assert_eq!(set["CLANG_MODULE_CACHE_PATH"], "/tmp/w/clang");
        assert_eq!(
            (set["NO_COLOR"].as_str(), set["GIT_EDITOR"].as_str()),
            ("1", "true")
        );
        assert!(!variables(None, home, None).contains_key("GOCACHE"));
        // One that reaches no host asks for it once; one that does tries again as it would.
        assert_eq!(set["PIP_RETRIES"], "0");
        for free in [Some(&confined(true)), None] {
            assert!(!variables(None, home, free).contains_key("PIP_RETRIES"));
        }
    }
}
