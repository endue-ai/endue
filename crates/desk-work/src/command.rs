//! What a command line would do, read before it runs: the programs it starts, also inside
//! substitutions, other shells and `xargs`, what of it cannot be taken back (`dangers`), and which of
//! the person's own rules it meets (`rules`). A line is read, never proved: the confinement is what
//! keeps a program in, and this is what decides whether the person is asked first.

mod danger;
mod git;
mod ops;
mod quoted;
mod rules;
mod shell;
mod words;

use std::collections::BTreeSet;

pub use rules::{Rule, Say, ruled, rules};

/// What of a line cannot be taken back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Danger {
    /// It deletes a folder's contents, whatever a pattern matches, or data.
    Deletes,
    /// It throws away changes git has not kept.
    Discards,
    /// It sends, publishes or deploys: others see it.
    Sends,
    /// It takes the administrator's rights.
    Elevates,
    /// It changes the computer itself: its services, settings or other programs.
    System,
}

/// A command line taken apart.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Line {
    commands: Vec<Simple>,
    /// Some of it could not be read: a quote left open, or nested too deep.
    unclear: bool,
}

/// One program with its arguments, as the shell would start it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Simple {
    /// The `NAME=value` before it.
    sets: Vec<String>,
    words: Vec<Word>,
    /// The files it writes by redirection.
    writes: Vec<String>,
    /// The text given to it in the line itself (`<<END`).
    given: Vec<String>,
}

/// One word of a command.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Word {
    text: String,
    /// The shell makes some of it only as it runs: a variable, a substitution, `{a,b}`.
    loose: bool,
    /// It holds a pattern over names (`*`, `?`, `[`).
    pattern: bool,
}

impl Line {
    /// `line` as a POSIX shell would take it apart.
    pub fn read(line: &str) -> Self {
        shell::read(line)
    }

    /// The names of the programs it starts, each once, in their order: what a permission for a line
    /// is about. The shell's own words that only move about or print are left out. `None` when one is
    /// known only as the line runs, or there is none.
    pub fn programs(&self) -> Option<Vec<String>> {
        let mut names: Vec<String> = Vec::new();
        for command in &self.commands {
            let Some(first) = command.words.first() else {
                continue;
            };
            if first.loose || first.pattern {
                return None;
            }
            let name = words::base(&first.text);
            if !words::OWN.contains(&name) && !names.iter().any(|known| known == name) {
                names.push(name.to_owned());
            }
        }
        (!self.unclear && !names.is_empty()).then_some(names)
    }

    /// What of it cannot be taken back.
    pub fn dangers(&self) -> BTreeSet<Danger> {
        self.commands.iter().filter_map(danger::of).collect()
    }

    /// The files it writes by redirection, as the line names them.
    pub fn writes(&self) -> impl Iterator<Item = &str> {
        (self.commands.iter()).flat_map(|command| command.writes.iter().map(String::as_str))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn programs(line: &str) -> Vec<String> {
        Line::read(line).programs().unwrap_or_default()
    }

    fn dangers(line: &str) -> Vec<Danger> {
        Line::read(line).dangers().into_iter().collect()
    }

    #[test]
    fn a_lines_programs_are_all_it_starts() {
        assert_eq!(programs("cargo test -p desk-work"), ["cargo"]);
        assert_eq!(
            programs("cd app && npm ci; ls | grep x || /usr/bin/env FOO=1 node a.js"),
            ["npm", "ls", "grep", "env", "node"]
        );
        assert_eq!(
            programs("echo \"$(git rev-parse HEAD)\" `whoami` $((1 + 2)) | tee a"),
            ["git", "whoami", "tee"]
        );
        assert_eq!(
            programs("bash -lc 'make && make install'"),
            ["bash", "make"]
        );
        assert_eq!(
            programs("find . -name '*.rs' | xargs -0 -n 1 wc -l"),
            ["find", "xargs", "wc"]
        );
        assert_eq!(
            programs("for f in *.md; do wc $f; done"),
            ["wc"],
            "a loop's own words are no program"
        );
        assert_eq!(
            programs("if [ -f a ] && [[ $b == c ]]; then cat a; fi; ((i++))"),
            ["cat"]
        );
        assert_eq!(programs("한글=값 python3 스크립트.py"), ["python3"]);
    }

    #[test]
    fn a_program_known_only_as_it_runs_names_none() {
        for line in [
            "$CMD x",
            "$(which rm) -rf x",
            "{rm,-rf,x}",
            "ls 'open",
            "echo hi",
        ] {
            assert_eq!(Line::read(line).programs(), None, "{line}");
        }
    }

    #[test]
    fn what_cannot_be_taken_back_is_seen_wherever_it_hides() {
        for line in [
            "rm -rf src",
            "rm -r -- src",
            "rm *.log",
            "/bin/rm -fR src",
            "\\rm -rf src",
            "'rm' -rf src",
            "sh -c 'rm -rf src'",
            "bash -ec \"cd x && rm -rf y\"",
            "echo $(rm -rf src)",
            "true && (cd x; rm -rf y)",
            "find . -name '*.tmp' -delete",
            "find . -name a -exec rm -rf {} +",
            "ls | xargs rm -rf",
            "ls | xargs -I{} rm {}",
            "env A=1 nohup nice -n 5 rm -rf src",
            "timeout -k 5 30 rm -rf src",
            "eval 'rm -rf src'",
            "bash <<'END'\nrm -rf src\nEND",
            "npx rimraf src",
            "psql app -c 'DROP TABLE users'",
            "dropdb app",
            "docker volume rm data",
            "npx prisma migrate reset",
            "for d in a b; do rm -rf $d; done",
            "clean() { rm -rf src; }; clean",
            "function clean { rm -rf src; }",
            "case $1 in a) rm -rf src;; esac",
            "echo $((rm -rf src); echo a)",
            "x=1 rm -rf src",
            "rm -rf node_modules src",
        ] {
            assert_eq!(dangers(line), [Danger::Deletes], "{line}");
        }
    }

    #[test]
    fn what_can_be_made_again_or_only_reads_is_no_danger() {
        for line in [
            "rm notes.txt",
            "rm -rf node_modules dist packages/ui/target",
            "rm -f a.txt b.txt",
            "grep -r 'rm -rf' .",
            "echo 'rm -rf /'",
            "git status && git diff",
            "git log --oneline -5",
            "git checkout -b topic",
            "git checkout main",
            "git restore --staged a.rs",
            "git clean -nd",
            "git stash",
            "git branch -a",
            "git commit -m 'git push later'",
            "gh pr view 12",
            "gh api repos/a/b/pulls",
            "npm run build",
            "cargo build --release",
            "docker ps",
            "kubectl get pods",
            "curl -s https://example.com -o page.html",
            "rsync -a src/ out/",
            "ls # rm -rf /",
            "crontab -l",
        ] {
            assert_eq!(dangers(line), [], "{line}");
        }
    }

    #[test]
    fn changes_thrown_away_what_is_sent_and_the_computers_own_are_told_apart() {
        for (line, danger) in [
            ("git reset --hard HEAD~1", Danger::Discards),
            ("git -C app -c a.b=c clean -fdx", Danger::Discards),
            ("git checkout -- .", Danger::Discards),
            ("git checkout .", Danger::Discards),
            ("git restore src/a.rs", Danger::Discards),
            ("git stash drop", Danger::Discards),
            ("git branch -D topic", Danger::Discards),
            ("git push", Danger::Sends),
            ("git --no-pager push --force origin main", Danger::Sends),
            ("gh pr merge 12", Danger::Sends),
            ("gh api -X POST repos/a/b/issues", Danger::Sends),
            ("npm publish", Danger::Sends),
            ("cargo publish -p x", Danger::Sends),
            ("docker push a/b", Danger::Sends),
            ("kubectl apply -f x.yaml", Danger::Sends),
            ("terraform apply", Danger::Sends),
            ("ssh host ls", Danger::Sends),
            ("scp a host:b", Danger::Sends),
            ("rsync -a src/ host:out/", Danger::Sends),
            ("curl -d @a.json https://example.com", Danger::Sends),
            ("curl -XDELETE https://example.com/1", Danger::Sends),
            ("aws s3 sync . s3://bucket", Danger::Sends),
            ("sudo make install", Danger::Elevates),
            ("launchctl load x.plist", Danger::System),
            ("defaults write com.apple.dock x 1", Danger::System),
            ("killall Finder", Danger::System),
        ] {
            assert_eq!(dangers(line), [danger], "{line}");
        }
        assert_eq!(
            dangers("sudo rm -rf /tmp/x && git push"),
            [Danger::Deletes, Danger::Sends, Danger::Elevates]
        );
    }

    #[test]
    fn what_a_line_writes_by_redirection_is_known() {
        let line =
            Line::read("make 2>&1 >out.log 2>/dev/null; echo x >> '~/a b'; ls &> all; cat < in");
        assert_eq!(
            line.writes().collect::<Vec<_>>(),
            ["out.log", "~/a b", "all"]
        );
    }

    #[test]
    fn a_line_nested_past_reason_is_unclear_and_never_hangs() {
        let deep = format!("{}rm -rf x{}", "$(".repeat(200), ")".repeat(200));
        assert_eq!(Line::read(&deep).programs(), None);
        let long = "a ".repeat(100_000);
        assert_eq!(programs(&long), ["a"]);
        for odd in ["", " ", "\n;&|", "'", "\"$(", "<<", ">", "${", "((", "\\"] {
            let _ = Line::read(odd).dangers();
        }
    }
}
