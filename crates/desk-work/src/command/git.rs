//! git: which of its commands throw away what it has not kept, and which send.

use super::Danger;
use super::danger::Args;

/// git's own options before its command that take the word after them.
const VALUED: [&str; 7] = [
    "-C",
    "-c",
    "--git-dir",
    "--work-tree",
    "--namespace",
    "--exec-path",
    "--config-env",
];

/// The words of a git line from its command on: `-C app --no-pager push` is `push`.
pub(super) fn own<'a>(args: &Args<'a>) -> Args<'a> {
    let mut at = 0;
    while let Some(word) = args.0.get(at) {
        if !word.text.starts_with('-') {
            break;
        }
        at += 1 + usize::from(VALUED.contains(&word.text.as_str()));
    }
    Args(args.0.get(at..).unwrap_or_default())
}

pub(super) fn danger(args: &Args<'_>) -> Option<Danger> {
    let own = own(args);
    let (verb, rest) = own.0.split_first()?;
    let args = Args(rest);
    let force = args.option("f", &["--force"]);
    let discards = match verb.text.as_str() {
        "push" | "send-email" | "svn" | "p4" => return Some(Danger::Sends),
        "reset" => args.has(&["--hard", "--merge", "--keep"]),
        "clean" => !args.option("n", &["--dry-run"]),
        "checkout" => {
            let files = args.has(&["--", "."]) || args.verb(0).starts_with(":/");
            files || force || args.option("", &["--ours", "--theirs", "--pathspec-from-file"])
        }
        "restore" => !args.option("S", &["--staged"]) || args.option("W", &["--worktree"]),
        "switch" => force || args.option("C", &["--discard-changes", "--force-create"]),
        "stash" => matches!(args.verb(0), "drop" | "clear"),
        "branch" => args.option("D", &[]) || (force && args.option("dM", &["--delete"])),
        "tag" => args.option("d", &["--delete"]),
        "rm" => force,
        "reflog" => matches!(args.verb(0), "expire" | "delete"),
        "gc" => args.texts().any(|text| text.starts_with("--prune")),
        "worktree" => args.verb(0) == "remove",
        "update-ref" => args.option("d", &["--stdin"]),
        "filter-branch" | "filter-repo" | "prune" => true,
        "submodule" => args.verb(0) == "deinit",
        _ => false,
    };
    discards.then_some(Danger::Discards)
}
