//! What a crash report may say: paths under the person's home become `~`, and long text is cut, so
//! neither a name nor a file's contents ride along whole.

/// The longest message a report keeps, in characters.
pub const MESSAGE_MAX: usize = 512;
/// The most backtrace lines a report keeps.
pub const BACKTRACE_MAX: usize = 64;

/// Where the homes are on macOS, Linux and Windows. Two of Windows' separators in a row, as `{:?}`
/// writes a path, are found by the inner one of each two.
const ROOTS: [&str; 4] = ["/Users/", "/home/", "\\Users\\", "\\users\\"];

/// `text` with `home` and every home folder in it (`/Users/<name>`, `/home/<name>`, `C:\Users\<name>`)
/// as `~`, however the path is written: with `/` on Windows too, or with each `\` twice.
pub fn redact(text: &str, home: Option<&str>) -> String {
    let home = home.map(|h| h.trim_end_matches(['/', '\\']));
    let home = home.filter(|h| h.len() > 1);
    let own = home.and_then(|h| h.rsplit(['/', '\\']).next());
    let mut out = text.to_owned();
    for root in ROOTS {
        out = replace_homes(&out, root, own);
    }
    // A home that is somewhere else.
    if let Some(home) = home {
        for written in [home, &home.replace('\\', "\\\\"), &home.replace('\\', "/")] {
            out = replace_home(&out, written);
        }
    }
    out
}

/// Every home folder of `root` in `text` as `~`, with its drive's letter. `own` is the name of the
/// person's own.
fn replace_homes(text: &str, root: &str, own: Option<&str>) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(root) {
        let (mut before, mut after) = (&rest[..at], &rest[at + root.len()..]);
        if root.starts_with('\\') {
            before = before.trim_end_matches('\\');
            after = after.trim_start_matches('\\');
        }
        let drive = without_drive(before);
        let end = name_end(after, drive.is_some() || root.starts_with('\\'), own);
        if end == 0 {
            out.push_str(&rest[..rest.len() - after.len()]);
        } else {
            out.push_str(drive.unwrap_or(before));
            out.push('~');
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

/// `before` without the letter of a drive it ends with (`C:`), when it ends with one.
fn without_drive(before: &str) -> Option<&str> {
    let start = before.strip_suffix(':')?;
    let start = start.strip_suffix(|c: char| c.is_ascii_alphabetic())?;
    (!start.ends_with(char::is_alphanumeric)).then_some(start)
}

/// Where the name of a home folder ends in `after`, which begins with it: at a separator, a quote or a
/// space. A name on Windows may hold a space or an apostrophe, so there it is all up to the next
/// separator, unless what no name may hold comes first; and the person's `own` name is known.
fn name_end(after: &str, windows: bool, own: Option<&str>) -> usize {
    let ends = |text: &str| {
        text.find(['/', '\\', '"', '\'', ' ', ')', ':', '\n'])
            .unwrap_or(text.len())
    };
    let never = |c: char| c.is_control() || "\\/:*?\"<>|".contains(c);
    let whole = after
        .find(never)
        .filter(|at| windows && after[*at..].starts_with(['/', '\\']));
    let own = own.and_then(|own| Some(own.len() + ends(after.strip_prefix(own)?)));
    whole.unwrap_or_else(|| ends(after)).max(own.unwrap_or(0))
}

/// Every `home` in `text` as `~`, with the rest of a name that only begins as it does.
fn replace_home(text: &str, home: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find(home) {
        out.push_str(&rest[..at]);
        out.push('~');
        let named = |c: char| c.is_alphanumeric() || matches!(c, '-' | '_');
        rest = rest[at + home.len()..].trim_start_matches(named);
    }
    out.push_str(rest);
    out
}

/// At most `max` characters of `text`, with `…` when it was cut.
pub fn cut(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max).collect();
    out.push('…');
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn homes_become_a_tilde() {
        assert_eq!(redact("/Users/mira/Notes/a.md", None), "~/Notes/a.md");
        assert_eq!(
            redact("at /home/ci/x and C:\\Users\\Kai\\y", None),
            "at ~/x and ~\\y"
        );
        assert_eq!(redact("/srv/me/a", Some("/srv/me")), "~/a");
        assert_eq!(redact("/Users/", None), "/Users/");
    }

    #[test]
    fn a_windows_home_becomes_one_however_it_is_written() {
        for (text, told) in [
            (r"C:\Users\Lee Min\a b\c.md", r"~\a b\c.md"),
            (r"D:\Users\Kai\y", r"~\y"),
            (r"c:\users\kai\y", r"~\y"),
            ("C:/Users/Lee Min/a", "~/a"),
            ("file:///C:/Users/Lee%20Min/a.js:3:9", "file:///~/a.js:3:9"),
            // As `{:?}` writes a path.
            (r#"open "C:\\Users\\Lee Min\\a""#, r#"open "~\\a""#),
            (r"\\?\C:\Users\Kai O'Brien\a", r"\\?\~\a"),
            // Without a separator after it, the name is told from the words after it by a space.
            (r"C:\Users\Kai and D:\x", r"~ and D:\x"),
            (r"no C:\Users\Kai", "no ~"),
            // No name at all.
            (r"C:\Users\", r"C:\Users\"),
            (r#""C:\\Users\\""#, r#""C:\\Users\\""#),
        ] {
            assert_eq!(redact(text, None), told, "{text}");
        }
    }

    #[test]
    fn the_persons_own_home_goes_whole() {
        let home = Some(r"C:\Users\Mira Kim");
        for (text, told) in [
            (r"C:\Users\Mira Kim: denied", "~: denied"),
            (r"C:\Users\Mira Kim is gone", "~ is gone"),
            (r#"("C:\\Users\\Mira Kim")"#, r#"("~")"#),
            (r"C:\Users\Mira Kimball\x", r"~\x"),
            ("C:/Users/Mira Kim", "~"),
        ] {
            assert_eq!(redact(text, home), told, "{text}");
        }
        // Another name that begins as the person's does.
        assert_eq!(redact("/Users/mira/x", Some("/Users/mir")), "~/x");
        assert_eq!(redact("/srv/me2/x", Some("/srv/me/")), "~/x");
        // A home that is not where homes are.
        let away = Some(r"D:\Profiles\mira");
        assert_eq!(redact(r#""D:\\Profiles\\mira\\a""#, away), r#""~\\a""#);
        assert_eq!(redact("D:/Profiles/mira/a", away), "~/a");
    }

    #[test]
    fn a_word_before_a_path_is_no_drive() {
        assert_eq!(redact("path:/Users/mira/x y/z", None), "path:~/x y/z");
        assert_eq!(redact("한글:/Users/민아/사진", None), "한글:~/사진");
        assert_eq!(redact("in /Users/mira and /etc/x", None), "in ~ and /etc/x");
    }

    #[test]
    fn long_text_is_cut() {
        assert_eq!(cut("abcdef", 3), "abc…");
        assert_eq!(cut("abc", 3), "abc");
    }
}
