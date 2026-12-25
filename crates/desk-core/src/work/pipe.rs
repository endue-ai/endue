//! How each program of a line's last pipe ended. A shell answers with the last one's code alone, so
//! `npm test | tail` ends with 0 whatever the tests came to: bash leaves them all in a file as it
//! ends, and the answer says when one before the last failed.

use std::fs::{self, OpenOptions};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

/// The most that is read of the file, which the line can write to as well.
const MOST: u64 = 1_000;
/// How a program ends that writes to one that reads no more, as `head` does once it has enough.
const UNREAD: i32 = 128 + 13;

/// `line` as `shell` runs it to leave the codes of its last pipe, and the file they come in, in
/// `folder`. None for a line without a pipe, or in a shell that knows no such codes.
pub(super) fn leaves_codes(
    shell: &Path,
    line: &str,
    folder: &Path,
    id: &str,
) -> Option<(String, PathBuf)> {
    let bash = shell.file_stem().is_some_and(|name| name == "bash");
    if !bash || !line.replace("||", "").contains('|') {
        return None;
    }
    let file = folder.join(format!("pipe-{id}"));
    let mut name = String::new();
    for c in file.display().to_string().chars() {
        match c {
            '\\' | '"' | '$' | '`' => name.extend(['\\', c]),
            // The whole is in single quotes.
            '\'' => name.push_str("'\\''"),
            _ => name.push(c),
        }
    }
    // On the line's own first line, so that the numbers bash names lines by are the line's.
    let kept =
        format!("trap '{{ echo \"${{PIPESTATUS[@]}}\" > \"{name}\"; }} 2>/dev/null' EXIT; {line}");
    Some((kept, file))
}

/// The codes left in `file`, which goes.
pub(super) fn codes(file: &Path) -> Vec<i32> {
    let text = read(file).unwrap_or_default();
    let _ = fs::remove_file(file);
    let codes = text.split_whitespace().map(|code| code.parse().ok());
    codes.collect::<Option<_>>().unwrap_or_default()
}

/// The start of a plain file: what the line put in its place, a link or a pipe, is not followed and
/// not waited for.
fn read(file: &Path) -> io::Result<String> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(
        &mut options,
        libc::O_NOFOLLOW | libc::O_NONBLOCK,
    );
    let file = options.open(file)?;
    let mut text = String::new();
    if file.metadata()?.is_file() {
        file.take(MOST).read_to_string(&mut text)?;
    }
    Ok(text)
}

/// The code of the first program that failed before the last of a pipe that ended with `codes`, where
/// the line's own `code` is the last one's.
pub(super) fn failed(codes: &[i32], code: Option<i32>) -> Option<i32> {
    let (last, before) = codes.split_last()?;
    let failed = before.iter().find(|one| ![0, UNREAD].contains(one));
    failed.copied().filter(|_| code == Some(*last))
}

/// What is said of a pipe in which one failed before the last.
pub(super) fn told(codes: &[i32], code: Option<i32>) -> Option<String> {
    failed(codes, code)?;
    let all: Vec<String> = codes.iter().map(i32::to_string).collect();
    Some(format!(
        "That is the last program's of its pipe: they ended with {}.",
        all.join(", ")
    ))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::process::Command;

    /// What bash prints of `line`, and how it ended.
    fn plain(line: &str) -> (String, Option<i32>) {
        let done = Command::new("/bin/bash").args(["-c", line]).output();
        let done = done.unwrap();
        let printed = [done.stdout, done.stderr].concat();
        (String::from_utf8(printed).unwrap(), done.status.code())
    }

    /// The codes `line` leaves, what it printed and how it ended.
    fn run(folder: &Path, line: &str) -> (Vec<i32>, String, Option<i32>) {
        let bash = Path::new("/bin/bash");
        let (kept, file) = leaves_codes(bash, line, folder, "w-1").unwrap();
        let (printed, code) = plain(&kept);
        let codes = codes(&file);
        assert!(!file.exists());
        (codes, printed, code)
    }

    #[test]
    fn a_failure_before_the_last_program_of_a_pipe_is_told() {
        // A name that means something to the shell in every quote.
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("it's $HOME `a` \"b\" \\ 폴더");
        fs::create_dir(&folder).unwrap();
        let told_of = |line: &str| {
            let (codes, _, code) = run(&folder, line);
            told(&codes, code)
        };
        let said = |all: &str| {
            Some(format!(
                "That is the last program's of its pipe: they ended with {all}."
            ))
        };
        assert_eq!(told_of("(echo a; exit 3) | tail -1"), said("3, 0"));
        assert_eq!(told_of("cd / && false | cat | cat"), said("1, 0, 0"));
        assert_eq!(told_of("false | (exit 2)"), said("1, 2"));
        for quiet in [
            "true | tail -1",
            // One that reads no more is no failure of the one that writes.
            "yes | head -1",
            "false | cat; echo done",
            "false | cat; exit 4",
            "set -o pipefail; false | cat",
        ] {
            assert_eq!(told_of(quiet), None, "{quiet}");
        }
        assert_eq!(failed(&run(&folder, "false | cat").0, Some(0)), Some(1));
    }

    #[test]
    fn the_line_itself_runs_as_it_would() {
        let dir = tempfile::tempdir().unwrap();
        // Also in how this bash counts the lines it names.
        for line in [
            "echo a | cat\necho $LINENO\nexit 7",
            "echo a | cat\necho b\nno-such-program",
            "set -eu; echo $1 | cat; echo $none | cat",
            "exec cat <<'END' | cat\n$HOME 'a'\nEND",
        ] {
            let (_, printed, code) = run(dir.path(), line);
            assert_eq!((printed, code), plain(line), "{line}");
        }
        // Its own word for when it ends goes before the desk's.
        let (codes, printed, _) = run(dir.path(), "trap 'echo bye' EXIT; false | cat");
        assert_eq!((codes, printed.as_str()), (vec![], "bye\n"));
        // Without the folder nothing is left, and nothing said of it.
        let gone = dir.path().join("gone");
        let (codes, printed, code) = run(&gone, "false | cat");
        assert_eq!((codes, printed.as_str(), code), (vec![], "", Some(0)));
    }

    #[test]
    fn only_a_pipe_in_bash_is_followed() {
        let folder = Path::new("/tmp");
        let follows = |shell: &str, line| leaves_codes(Path::new(shell), line, folder, "w-1");
        assert!(follows("/bin/bash", "npm test").is_none());
        assert!(follows("/bin/bash", "a || b").is_none());
        assert!(follows("/bin/bash", "a || b | c").is_some());
        assert!(follows("/bin/sh", "a | b").is_none());
        assert!(follows("C:\\Git\\bin\\bash.exe", "a | b").is_some() == cfg!(windows));
    }

    #[test]
    fn what_a_line_puts_in_the_files_place_is_not_read() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("pipe-w-1");
        fs::write(dir.path().join("secret"), "4 2").unwrap();
        std::os::unix::fs::symlink(dir.path().join("secret"), &file).unwrap();
        assert!(codes(&file).is_empty() && !file.exists());
        assert!(dir.path().join("secret").exists());
        let made = Command::new("mkfifo").arg(&file).status().unwrap();
        assert!(made.success());
        assert!(codes(&file).is_empty() && !file.exists());
        fs::write(&file, "1 zero").unwrap();
        assert!(codes(&file).is_empty());
        fs::write(&file, "1 0\n").unwrap();
        assert_eq!(codes(&file), [1, 0]);
    }
}
