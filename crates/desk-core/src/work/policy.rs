//! What a confined line may touch (ADR 0892): the folder and git's own folder, read and, with access
//! `edit`, changed; its temporary folder and the shared `/tmp`; the person's installed tools and
//! git's settings to read; and what it was let reach besides. No host unless one was let. Files with
//! secrets stay shut inside all of that, and git's hooks and settings, which would run outside the
//! confinement later, are not changed.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::WorkAccess;
use desk_confine::{HostCheck, Policy, Work as WorkPolicy};
use desk_work::{holds_secrets, secret_patterns};

use super::Bench;
use super::reach::{LOCAL, Reach};
use super::repositories::Kept;
use crate::agent_run_fields::GitFolders;
use crate::handler::Core;
use crate::local_agents::needs::path_folders;

/// Where development tools and what they installed live in the home folder: read, never changed, so
/// one conversation's work poisons no other's.
const TOOLS: [&str; 42] = [
    ".asdf",
    ".bun",
    ".cabal",
    ".cargo",
    ".config/git",
    ".config/mise",
    ".deno",
    ".dotnet",
    ".gem",
    ".ghcup",
    ".gitconfig",
    ".gradle",
    ".julia",
    ".local/bin",
    ".local/lib",
    ".local/share/fnm",
    ".local/share/mise",
    ".local/share/pipx",
    ".local/share/pnpm",
    ".local/share/uv",
    ".m2",
    ".mix",
    ".nuget/packages",
    ".nvm",
    ".opam",
    ".pnpm-store",
    ".proto",
    ".pub-cache",
    ".pyenv",
    ".rbenv",
    ".rustup",
    ".sdkman",
    ".stack",
    ".swiftpm",
    ".volta",
    ".yarn",
    "Library/Android/sdk",
    "Library/Caches/ms-playwright",
    "Library/Python",
    "Library/pnpm",
    "go",
    "sdk",
];
/// Settings among those that may hold a login.
const LOGINS: [&str; 3] = [
    ".gradle/gradle.properties",
    ".m2/settings-security.xml",
    ".m2/settings.xml",
];
/// A package manager's settings in the folder, which may hold a token.
const SETTINGS: [&str; 2] = [".npmrc", ".yarnrc.yml"];
/// The files git's own settings name, which it does without none of.
const NAMED: [&str; 5] = [
    "path",
    "excludesfile",
    "attributesfile",
    "template",
    "allowedsignersfile",
];
/// The most of those that are read.
const MOST_NAMED: usize = 20;

impl Core {
    /// The confinement of a line in the folder of `bench` with `reach`; `temp` is the conversation's
    /// temporary folder and `path` the PATH the line gets.
    pub(super) fn work_policy(
        &self,
        bench: &Bench,
        reach: &Reach,
        temp: &Path,
        path: Option<&str>,
    ) -> Policy {
        let home = self.home();
        let root = bench.folder.root();
        let shown = |path: &Path| path.display().to_string();
        let mut read: Vec<String> = TOOLS.iter().map(|tool| shown(&home.join(tool))).collect();
        read.push("/nix/store".to_owned());
        read.extend(path_folders(home, path).iter().map(|dir| shown(dir)));
        read.extend(installs(home, path).iter().map(|dir| shown(dir)));
        read.extend(git_settings(home).iter().map(|file| shown(file)));
        let mut write = vec!["/tmp".to_owned()];
        let mut kept = Kept::default();
        let mut own = vec![root.to_path_buf()];
        if let Some(git) = GitFolders::of(root) {
            own.extend(kept.around(&git));
        }
        match bench.work.access {
            WorkAccess::Edit => {
                kept.within(root);
                write.extend(own.iter().map(|dir| shown(dir)));
            }
            WorkAccess::Read => read.extend(own.iter().map(|dir| shown(dir))),
        }
        let (more_read, more_write) = (
            self.absolute_of(&reach.read),
            self.absolute_of(&reach.write),
        );
        read.extend(more_read.iter().map(|path| shown(path)));
        for path in &more_write {
            kept.within(path);
            write.push(shown(path));
        }
        // A folder she was let into keeps the secrets in it shut: only one named itself opens.
        let mut open_read = self.absolute_of(&self.seen_secrets());
        open_read.extend(more_read.iter().filter(|path| holds_secrets(path)).cloned());
        let open_write = more_write.iter().filter(|path| holds_secrets(path));
        let open_write = open_write.cloned().collect();
        let logins = LOGINS
            .iter()
            .map(|login| desk_work::real(&home.join(login)));
        let settings = SETTINGS.iter().map(|name| root.join(name));
        let settings = settings.filter(|path| holds_secrets(path));
        let named = |path: &PathBuf| more_read.contains(path) || more_write.contains(path);
        let shut = logins.chain(settings).filter(|path| !named(path)).collect();
        let let_in = reach.clone();
        let hosts: HostCheck = Arc::new(move |host, _| let_in.host(host));
        Policy {
            read,
            write,
            hosts: Some(hosts),
            keep: kept.paths.into_iter().collect(),
            keep_ending: kept.ending,
            work: Some(WorkPolicy {
                temp: temp.to_path_buf(),
                secrets: secret_patterns(),
                shut,
                open_read,
                open_write,
                sockets: own,
                local: reach.hosts.contains(LOCAL),
            }),
            ..Policy::default()
        }
    }

    fn absolute_of<'a>(&self, paths: impl IntoIterator<Item = &'a String>) -> Vec<PathBuf> {
        let real = |path: &String| self.resolve(path).ok().map(|path| desk_work::real(&path));
        paths.into_iter().filter_map(real).collect()
    }
}

/// The folders tools on `path` are installed in inside the home folder, with their libraries beside
/// `bin` (as conda's).
fn installs(home: &Path, path: Option<&str>) -> Vec<PathBuf> {
    let listed = path.map(std::env::split_paths).into_iter().flatten();
    listed
        .filter(|dir| dir.starts_with(home) && dir.ends_with("bin"))
        .filter_map(|dir| dir.parent().map(Path::to_path_buf))
        .filter(|dir| *dir != home && *dir != home.join(".local") && dir.join("lib").is_dir())
        .collect()
}

/// The files the person's git settings name (`include.path`, `core.excludesFile`): git stops at one
/// it may not read.
fn git_settings(home: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = Vec::new();
    let mut next = vec![home.join(".gitconfig"), home.join(".config/git/config")];
    while let Some(file) = next.pop() {
        let text = std::fs::read_to_string(&file).unwrap_or_default();
        for line in text.lines() {
            let Some((name, value)) = line.split_once('=') else {
                continue;
            };
            let name = name.trim().to_ascii_lowercase();
            // A setting on the line of its section: `[include] path = x`.
            let name = name.rsplit([']', ' ']).next().unwrap_or_default();
            let value = value.trim().trim_matches('"');
            let path = match value.strip_prefix("~/") {
                Some(rest) => home.join(rest),
                None => file.parent().unwrap_or(home).join(value),
            };
            let fits = NAMED.contains(&name) && path.is_file() && !holds_secrets(&path);
            if fits && found.len() < MOST_NAMED && !found.contains(&path) {
                if name == "path" {
                    next.push(path.clone());
                }
                found.push(path);
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn put(path: PathBuf, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    /// The strings of a profile, without their quotes; `#"…"` is one as it stands.
    fn strings(profile: &str) -> Vec<String> {
        let (mut all, mut one) = (Vec::new(), None::<String>);
        let mut chars = profile.chars();
        while let Some(c) = chars.next() {
            match (c, &mut one) {
                ('"', Some(_)) => all.extend(one.take()),
                ('"', None) => one = Some(String::new()),
                ('\\', Some(text)) => text.extend(std::iter::once(c).chain(chars.next())),
                (c, Some(text)) => text.push(c),
                _ => {}
            }
        }
        all
    }

    #[test]
    fn the_secrets_names_fit_in_a_profile_the_system_loads() {
        let dir = tempfile::tempdir().unwrap();
        let policy = Policy {
            work: Some(WorkPolicy {
                temp: dir.path().join("t"),
                secrets: secret_patterns(),
                ..WorkPolicy::default()
            }),
            ..Policy::default()
        };
        let quiet = Arc::new(|_| {});
        let made = desk_confine::Confinement::prepare(&policy, dir.path(), quiet).unwrap();
        let strings = strings(made.profile());
        let secrets = strings.iter().filter(|text| text.starts_with("/("));
        assert_eq!(
            secrets.count(),
            secret_patterns().0.len() + secret_patterns().1.len()
        );
        let longest = strings.iter().map(|text| text.chars().count()).max();
        assert!(
            longest <= Some(desk_confine::profile::LONGEST),
            "{longest:?}"
        );
    }

    #[test]
    fn the_files_git_settings_name_are_read_and_secrets_are_not() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        put(
            home.join(".gitconfig"),
            "[user]\n\tname = a\n[include]\n\tpath = ~/.gitconfig-work\n[core]\n\texcludesFile = \
             \"~/.ignore all\"\n[include] path = gone\n[include]\n\tpath = ~/.ssh/config\n",
        );
        put(
            home.join(".gitconfig-work"),
            "[include]\npath = more/git.inc\npath = ~/.gitconfig-work\n",
        );
        put(
            home.join("more/git.inc"),
            "[commit]\n\ttemplate = ../commit.txt\n",
        );
        put(home.join(".ignore all"), "x\n");
        put(home.join("commit.txt"), "x\n");
        put(home.join(".ssh/config"), "x\n");
        let mut names: Vec<String> = git_settings(home)
            .iter()
            .map(|path| {
                desk_work::real(path)
                    .strip_prefix(desk_work::real(home))
                    .unwrap()
                    .display()
                    .to_string()
            })
            .collect();
        names.sort();
        let named = [
            ".gitconfig-work",
            ".ignore all",
            "commit.txt",
            "more/git.inc",
        ];
        assert_eq!(names, named);
    }

    #[test]
    fn a_tool_in_the_home_folder_brings_its_libraries_and_a_folder_of_scripts_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        for folder in [
            "conda/bin",
            "conda/lib",
            "dotfiles/bin",
            "bin",
            "lib",
            ".local/bin",
            ".local/lib",
        ] {
            fs::create_dir_all(home.join(folder)).unwrap();
        }
        let path = ["conda/bin", "dotfiles/bin", "bin", ".local/bin"].map(|dir| home.join(dir));
        let path = std::env::join_paths(path).unwrap().into_string().unwrap();
        assert_eq!(installs(home, Some(&path)), [home.join("conda")]);
        assert!(installs(home, None).is_empty());
    }
}
