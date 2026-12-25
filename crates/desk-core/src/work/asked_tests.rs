//! When a command line waits for the person, and for what a yes lasts.

use ApprovalWait::{Deletes, Discards, Elevates, Outside, Sends, Unconfined};

use super::*;

/// What a line is judged by; by itself, one at the level people start with, where programs are
/// confined.
struct Case {
    reach: Reach,
    rule: Option<Say>,
    level: Level,
    confined: bool,
}

impl Default for Case {
    fn default() -> Self {
        Self {
            reach: Reach::default(),
            rule: None,
            level: Level::Important,
            confined: true,
        }
    }
}

impl Case {
    fn waits(&self, line: &str, passes: &Passes) -> Vec<ApprovalWait> {
        let line = Line::read(line);
        let programs = line.programs();
        let judged = Judged {
            line: &line,
            programs: programs.as_deref(),
            reach: &self.reach,
            rule: self.rule,
            level: self.level,
            confined: self.confined,
        };
        waits(&judged, passes)
    }
}

fn passes(programs: &[&str], hosts: &[&str]) -> Passes {
    Passes {
        programs: programs.iter().map(|one| (*one).to_owned()).collect(),
        reach: hosts_of(hosts),
    }
}

fn hosts_of(hosts: &[&str]) -> Reach {
    Reach {
        hosts: hosts.iter().map(|one| (*one).to_owned()).collect(),
        ..Reach::default()
    }
}

#[test]
fn confined_work_runs_and_what_cannot_be_taken_back_waits_at_every_level() {
    let none = Passes::default();
    for level in [Level::Important, Level::Never] {
        let case = Case {
            level,
            ..Case::default()
        };
        assert_eq!(case.waits("npm test && cargo build", &none), []);
        assert_eq!(case.waits("rm -rf src", &none), [Deletes]);
        assert_eq!(
            case.waits("git reset --hard; git push", &none),
            [Discards, Sends]
        );
        assert_eq!(case.waits("sudo rm -rf /var/x", &none), [Elevates, Deletes]);
    }
    let every = Case {
        level: Level::Every,
        ..Case::default()
    };
    let npm = passes(&["npm"], &[]);
    assert_eq!(every.waits("npm test", &none), [ApprovalWait::Level]);
    assert_eq!(every.waits("npm test", &npm), []);
    assert_eq!(every.waits("npm test | tee a", &npm), [ApprovalWait::Level]);
}

#[test]
fn what_it_reaches_beyond_the_folder_waits_until_it_was_let() {
    let out = Case {
        reach: hosts_of(&["registry.npmjs.org"]),
        ..Case::default()
    };
    assert_eq!(out.waits("npm ci", &Passes::default()), [Outside]);
    assert_eq!(out.waits("npm ci", &passes(&[], &["*.npmjs.org"])), []);
    // With no confinement at all it waits whatever was let before.
    let free = Case {
        reach: Reach {
            all: true,
            ..Reach::default()
        },
        ..Case::default()
    };
    let let_in = passes(&["npm"], &["*.npmjs.org"]);
    assert_eq!(free.waits("npm ci", &let_in), [Unconfined]);
}

#[test]
fn what_would_fail_after_a_yes_is_said_before_anyone_is_asked() {
    let short = |line: &str, reach: &Reach| {
        let case = Case {
            reach: reach.clone(),
            ..Case::default()
        };
        falls_short(&case.waits(line, &Passes::default()), reach)
    };
    let (none, host) = (Reach::default(), hosts_of(&["github.com"]));
    let all = Reach {
        all: true,
        ..Reach::default()
    };
    for line in ["sudo make install", "killall Finder"] {
        assert!(short(line, &none).unwrap().contains(r#"{"all":true}"#));
        assert!(short(line, &host).is_some(), "{line}");
        assert_eq!(short(line, &all), None, "{line}");
    }
    assert!(short("git push", &none).unwrap().contains("its hosts"));
    assert_eq!(short("git push", &host), None);
    // Deleting in the folder needs nothing more, and what does not wait falls short of nothing.
    assert_eq!(short("rm -rf src", &none), None);
    assert_eq!(short("npm test", &none), None);
}

#[test]
fn where_nothing_confines_each_program_waits_until_it_was_let() {
    let bare = Case {
        confined: false,
        ..Case::default()
    };
    assert_eq!(bare.waits("npm test", &Passes::default()), [Unconfined]);
    let npm = passes(&["npm"], &[]);
    assert_eq!(bare.waits("npm run build", &npm), []);
    // Another program, one known only as it runs, or a file written by the shell.
    for line in ["npm test && node a.js", "$RUN test", "npm test > ~/.zshrc"] {
        assert_eq!(bare.waits(line, &npm), [Unconfined], "{line}");
    }
}

#[test]
fn the_persons_rules_come_first() {
    let under = |rule| Case {
        rule: Some(rule),
        ..Case::default()
    };
    assert_eq!(under(Say::Allow).waits("git push", &Passes::default()), []);
    for known in [Passes::default(), passes(&["npm"], &[])] {
        assert_eq!(
            under(Say::Ask).waits("npm test", &known),
            [ApprovalWait::Rule]
        );
    }
}

#[test]
fn a_yes_lasts_only_for_what_can_be_let_again() {
    let asked = |waits: &[ApprovalWait], programs: Option<&[&str]>, all| Asked {
        line: "x".to_owned(),
        folder: "~/app".to_owned(),
        turn: "t1".to_owned(),
        why: None,
        waits: waits.to_vec(),
        programs: programs.map(|all| all.iter().map(|one| (*one).to_owned()).collect()),
        reach: Reach {
            all,
            ..Reach::default()
        },
        runs: String::new(),
    };
    assert!(!asked(&[Outside], None, false).once());
    assert!(!asked(&[Unconfined, ApprovalWait::Level], Some(&["npm"]), false).once());
    for once in [
        asked(&[Unconfined], Some(&["npm"]), true),
        asked(&[Unconfined], None, false),
        asked(&[Deletes, Outside], Some(&["rm"]), false),
        asked(&[ApprovalWait::Rule], Some(&["npm"]), false),
    ] {
        assert!(once.once(), "{once:?}");
    }
}
